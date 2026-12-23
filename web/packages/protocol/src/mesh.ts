// Prepares triangle meshes for mesh colliders.

export interface MeshData { vertexCount: number; triangles: Uint32Array; frames: Float32Array }

/** False if a triangle is so thin that it doesn't face any clear direction. */
export function hasArea(positions: ArrayLike<number>, [a, b, c]: number[]): boolean {
  const side = (from: number, to: number) =>
    [0, 1, 2].map((k) => positions[3 * to + k]! - positions[3 * from + k]!) as [number, number, number];
  const [x1, y1, z1] = side(a!, b!), [x2, y2, z2] = side(a!, c!);
  const doubleArea = Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2);
  const longest = Math.max(...[side(a!, b!), side(b!, c!), side(c!, a!)].map((s) => Math.hypot(...s)));
  return doubleArea > 1e-5 * longest ** 2;
}

/** Merges vertices at the same position, which files often store once per triangle, and
 * removes triangles without area. Returns what a mesh collider needs. */
export function mergeVertices(positions: ArrayLike<number>, triangles: ArrayLike<number>): MeshData {
  const from = Float32Array.from(positions), frames: number[] = [], merged = new Map<string, number>();
  const index = Array.from({ length: from.length / 3 }, (_, i) => {
    const position = from.subarray(3 * i, 3 * i + 3), key = position.join();
    if (!merged.has(key)) {
      merged.set(key, merged.size);
      frames.push(...position);
    }
    return merged.get(key)!;
  });
  const kept: number[] = [];
  for (let t = 0; t < triangles.length; t += 3) {
    const triangle = [0, 1, 2].map((k) => index[triangles[t + k]!]!);
    if (hasArea(frames, triangle)) kept.push(...triangle);
  }
  return { vertexCount: merged.size, triangles: Uint32Array.from(kept), frames: Float32Array.from(frames) };
}
