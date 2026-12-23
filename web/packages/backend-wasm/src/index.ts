// The solver in WebAssembly, for the browser or Node.js. It works without any server.
import { resolveScene, runSimulator } from "@xrtailor/protocol";
import type {
  Backend, Capabilities, ResolvedScene, ResolvedTechnique, Simulator, Technique,
} from "@xrtailor/protocol";

const KINDS = ["solvers", "colliders", "constraints"] as const; // same order as sim_type()
const GRAB = "grab"; // hands are part of the scene, not a constraint that it can list

/** The functions exported by native/sim.c and native/alloc.c. */
export interface Exports {
  memory: WebAssembly.Memory;
  alloc(size: number): number;
  free(ptr: number): void;
  sim_type(kind: number, index: number): number;
  sim_new(vertexCount: number, positions: number, start: number, density: number, inverseMass: number,
    triangleCount: number, triangles: number, solver: number, solverParams: number,
    maxColliders: number, maxConstraints: number): number;
  sim_add_collider(sim: number, type: number, params: number, vertexCount: number, positions: number,
    triangleCount: number, triangles: number): number;
  sim_add_constraint(sim: number, type: number, params: number): number;
  sim_step(sim: number, gx: number, gy: number, gz: number, dt: number): number;
  sim_positions(sim: number): number;
  sim_report(sim: number, constraint: number, values: number): number;
  sim_free(sim: number): void;
}
export type Source = Response | BufferSource;

function readText(memory: WebAssembly.Memory, ptr: number): string {
  const bytes = new Uint8Array(memory.buffer, ptr >>> 0);
  return new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0)));
}

export async function load(source: Source, warn: (message: string, count: number) => void = () => {}): Promise<Exports> {
  let x: Exports;
  const imports = { env: {
    sim_warn: (message: number, count: number) => warn(readText(x.memory, message), count >>> 0),
  } };
  const { instance } = source instanceof Response
    ? await WebAssembly.instantiateStreaming(source, imports)
    : await WebAssembly.instantiate(source, imports);
  x = instance.exports as unknown as Exports;
  return x;
}

/** `source` is the compiled solver, dist/solver.wasm: a fetch Response, or its bytes. */
export async function wasmBackend(source: Source): Promise<Backend> {
  const warnings = new Map<string, number>(); // since the last frame
  const x = await load(source, (message, count) => warnings.set(message, (warnings.get(message) ?? 0) + count));
  const all = readTypes(x);
  const capabilities: Capabilities = { ...all, constraints: all.constraints.filter((t) => t.type !== GRAB) };

  function open(scene: ResolvedScene): Simulator {
    const { fps, gravity, cloth, hands } = scene;
    const report = x.alloc(8) >>> 0; // REPORT_SIZE numbers
    const sim = createSim(x, all, scene);
    return {
      step() {
        const moved = x.sim_step(sim, ...gravity, 1 / fps);
        return {
          moved,
          // Read again each time: the memory moves when it grows.
          positions: new Float32Array(x.memory.buffer, x.sim_positions(sim) >>> 0, cloth.positions.length).slice(),
          hands: hands.flatMap((_, i) => { // they are the first constraints
            x.sim_report(sim, i, report);
            return [...new Float32Array(x.memory.buffer, report, 2)];
          }),
        };
      },
      warnings() {
        const latest = [...warnings];
        warnings.clear();
        return latest;
      },
      free() {
        x.sim_free(sim);
        x.free(report);
      },
    };
  }

  return {
    name: "WebAssembly", capabilities,
    async *run(scene, options) {
      const resolved = resolveScene(scene, capabilities);
      yield* runSimulator(resolved, () => open(resolved), options);
    },
  };
}

// Reads the registered techniques and their settings from the solver's memory.
function readTypes(x: Exports): Capabilities {
  const view = new DataView(x.memory.buffer);
  const u32 = (ptr: number) => view.getUint32(ptr, true);
  const f32 = (ptr: number) => view.getFloat32(ptr, true);
  const PARAM_SIZE = 16; // sizeof(Param)
  const [solvers, colliders, constraints] = KINDS.map((kind, k) => {
    const types: Technique[] = [];
    for (let ptr; (ptr = x.sim_type(k, types.length)); ) {
      const [name, params, count] = [u32(ptr), u32(ptr + 4), u32(ptr + 8)];
      const type: Technique = { type: readText(x.memory, name), settings: {} };
      for (let p = params; p < params + count * PARAM_SIZE; p += PARAM_SIZE) {
        type.settings[readText(x.memory, u32(p))] = {
          default: f32(p + 4), min: f32(p + 8), whole: u32(p + 12) !== 0,
        };
      }
      // Only mesh colliders have the last function of ColliderType, surface().
      if (kind === "colliders") type.mesh = u32(ptr + 36) !== 0;
      types.push(type);
    }
    return types;
  }) as [Technique[], Technique[], Technique[]];
  return { solvers, colliders, constraints };
}

function createSim(x: Exports, types: Capabilities, scene: ResolvedScene): number {
  const { cloth, hands, solver, colliders, constraints } = scene;
  const vertexCount = cloth.positions.length / 3;
  const inverseMass = new Float32Array(vertexCount).fill(1);
  for (const i of cloth.pinned) inverseMass[i] = 0;

  const grab = types.constraints.find((t) => t.type === GRAB)!;
  const grabs = hands.map(({ target: [tx, ty, tz], ...hand }): ResolvedTechnique => {
    const values: Record<string, number> = { ...hand, x: tx, y: ty, z: tz };
    return { type: GRAB, settings: Object.keys(grab.settings).map((name) => values[name]!) };
  });
  const allConstraints = [...grabs, ...constraints];

  const copies: number[] = [];
  const copyIn = (array: Float32Array | Uint32Array) => {
    const ptr = x.alloc(array.byteLength) >>> 0;
    if (!ptr) throw new Error("out of wasm memory");
    copies.push(ptr);
    if (array instanceof Float32Array) new Float32Array(x.memory.buffer, ptr, array.length).set(array);
    else new Uint32Array(x.memory.buffer, ptr, array.length).set(array);
    return ptr;
  };
  // A technique's position in the registry, and its settings.
  const locate = (technique: ResolvedTechnique, registered: Technique[]) =>
    [registered.findIndex((t) => t.type === technique.type), copyIn(Float32Array.from(technique.settings))] as const;
  const none = { vertexCount: 0, triangles: new Uint32Array(), frames: new Float32Array() };
  let sim = 0;
  try {
    sim = x.sim_new(vertexCount, copyIn(cloth.positions), copyIn(cloth.start), cloth.density,
      copyIn(inverseMass), cloth.triangles.length / 3, copyIn(cloth.triangles),
      ...locate(solver, types.solvers), colliders.length, allConstraints.length);
    if (!sim) throw new Error("out of wasm memory");
    for (const collider of colliders) {
      const { vertexCount, triangles, frames } = collider.mesh ?? none;
      if (!x.sim_add_collider(sim, ...locate(collider, types.colliders), vertexCount,
        copyIn(frames), triangles.length / 3, copyIn(triangles))) throw new Error("out of wasm memory");
    }
    for (const constraint of allConstraints) {
      if (!x.sim_add_constraint(sim, ...locate(constraint, types.constraints))) {
        throw new Error("out of wasm memory");
      }
    }
    return sim;
  } catch (e) {
    x.sim_free(sim);
    throw e;
  } finally {
    copies.forEach((ptr) => x.free(ptr));
  }
}
