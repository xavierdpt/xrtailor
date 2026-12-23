// Geometry for the UI, computed in WebAssembly like everything else: see native/view.c.
import type { Vector } from "@xrtailor/protocol";
import { load } from "./index.ts";
import type { Exports, Source } from "./index.ts";

interface ViewExports extends Exports {
  view_blend(vertexCount: number, a: number, b: number, blend: number, triangleCount: number,
    triangles: number, positions: number, normals: number): void;
  view_pick(positions: number, triangleCount: number, triangles: number, ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number, result: number): number;
  view_patch(vertexCount: number, rest: number, triangleCount: number, triangles: number, triangle: number,
    u: number, v: number, radius: number, weights: number): number;
}

export interface Pick { triangle: number; u: number; v: number; distance: number }

/** One mesh, as it is shown. */
export interface MeshView {
  /** Shows a moment between two states, from 0 (a) to 1 (b), in the arrays given. */
  blend(a: Float32Array, b: Float32Array, amount: number, positions: Float32Array, normals: Float32Array): void;
  /** The first point of the mesh on a ray, in the shape last shown. */
  pick(origin: Vector, direction: Vector): Pick | null;
  /** How much a hand grabs each vertex: 0 outside its patch, and 1 in total. */
  patch(grabbed: { triangle: number; u: number; v: number; radius: number }): Float32Array;
  dispose(): void;
}

/** Returns a function that makes views. They share one instance of the module, separate from
 * the one that simulates. */
export async function meshViews(source: Source) {
  const x = await load(source) as ViewExports;
  return (rest: Float32Array, triangles: Uint32Array): MeshView => {
    const size = rest.length, vertexCount = size / 3, triangleCount = triangles.length / 3;
    const pointers: number[] = [];
    const reserve = (count: number) => {
      const ptr = x.alloc(count * 4) >>> 0;
      if (!ptr) throw new Error("out of wasm memory");
      pointers.push(ptr);
      return ptr;
    };
    // Made again each time: the memory moves when it grows.
    const floats = (ptr: number, count = size) => new Float32Array(x.memory.buffer, ptr, count);
    const [restAt, from, to, shown, normalsAt] = [size, size, size, size, size].map(reserve) as
      [number, number, number, number, number];
    const trianglesAt = reserve(triangles.length), weights = reserve(vertexCount), result = reserve(3);
    floats(restAt).set(rest);
    floats(shown).set(rest);
    new Uint32Array(x.memory.buffer, trianglesAt, triangles.length).set(triangles);
    return {
      blend(a, b, amount, positions, normals) {
        floats(from).set(a);
        floats(to).set(b);
        x.view_blend(vertexCount, from, to, amount, triangleCount, trianglesAt, shown, normalsAt);
        positions.set(floats(shown));
        normals.set(floats(normalsAt));
      },
      pick(origin, direction) {
        const triangle = x.view_pick(shown, triangleCount, trianglesAt, ...origin, ...direction, result);
        const [u, v, distance] = floats(result, 3);
        return triangle < 0 ? null : { triangle, u: u!, v: v!, distance: distance! };
      },
      patch({ triangle, u, v, radius }) {
        if (!x.view_patch(vertexCount, restAt, triangleCount, trianglesAt, triangle, u, v, radius, weights)) {
          throw new Error("out of wasm memory");
        }
        return floats(weights, vertexCount).slice();
      },
      dispose() { pointers.splice(0).forEach((ptr) => x.free(ptr)); },
    };
  };
}
