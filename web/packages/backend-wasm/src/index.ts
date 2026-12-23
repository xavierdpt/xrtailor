// The solver in WebAssembly, for the browser or Node.js. It works without any server.
import { resolveScene } from "@xrtailor/protocol";
import type {
  Backend, Capabilities, HandReport, ResolvedScene, ResolvedTechnique, RunOptions, Scene, SimulationEvent,
  Technique,
} from "@xrtailor/protocol";

const KINDS = ["solvers", "colliders", "constraints"] as const; // same order as sim_type()
const GRAB = "grab"; // hands are part of the scene, not a constraint that it can list
const PIECE_MS = 50; // how long to simulate before letting the page or server respond
const STILL_SECONDS = 0.5;
const REACHED = 0.005; // metres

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
  // Simulations can take turns, so each sets this before stepping.
  let warn = (_message: string, _count: number) => {};
  const x = await load(source, (message, count) => warn(message, count));
  const all = readTypes(x);
  const capabilities: Capabilities = { ...all, constraints: all.constraints.filter((t) => t.type !== GRAB) };

  async function* run(scene: Scene, { signal }: RunOptions = {}): AsyncGenerator<SimulationEvent> {
    signal?.throwIfAborted();
    const resolved = resolveScene(scene, capabilities);
    const { fps, frameCount, stillSpeed, gravity, cloth, hands } = resolved;
    const size = cloth.positions.length;
    const warnings = new Warnings();
    const report = x.alloc(8) >>> 0; // REPORT_SIZE numbers
    const sim = createSim(x, all, resolved);
    const state = (index: number): SimulationEvent => ({
      type: "state", index, time: index / fps,
      // Read again each time: the memory moves when it grows.
      positions: new Float32Array(x.memory.buffer, x.sim_positions(sim) >>> 0, size).slice(),
      hands: hands.map((_, i): HandReport => { // they are the first constraints
        x.sim_report(sim, i, report);
        const [distance, force] = new Float32Array(x.memory.buffer, report, 2);
        return { distance: distance!, force: force!, reached: distance! <= REACHED };
      }),
    });
    try {
      yield state(0);
      let stillFrames = 0, reason: "still" | "frames" = "frames", lastPause = performance.now();
      for (let frame = 1; frame < frameCount; frame++) {
        warn = (message, count) => warnings.add(message, count, frame);
        const moved = x.sim_step(sim, ...gravity, 1 / fps);
        const now = state(frame) as Extract<SimulationEvent, { type: "state" }>;
        if (!now.positions.every(Number.isFinite)) {
          throw new Error(`The simulation became unstable at frame ${frame}`);
        }
        yield* warnings.take();
        yield now;
        stillFrames = moved * fps < stillSpeed ? stillFrames + 1 : 0;
        if (stillFrames >= STILL_SECONDS * fps) {
          reason = "still";
          break;
        }
        if (performance.now() - lastPause > PIECE_MS) {
          await new Promise((resolve) => setTimeout(resolve));
          lastPause = performance.now();
        }
        signal?.throwIfAborted();
      }
      yield* warnings.finish();
      yield { type: "end", reason };
    } finally {
      x.sim_free(sim);
      x.free(report);
    }
  }
  return { name: "WebAssembly", capabilities, run };
}

// Reports each warning in full the first time, then once more at the end with totals,
// so that a warning that comes back every frame doesn't flood the user.
class Warnings {
  #ready: string[] = [];
  #seen = new Map<string, { frames: number; total: number; first: number; last: number }>();

  add(message: string, count: number, frame: number) {
    const seen = this.#seen.get(message);
    if (seen) {
      seen.frames++;
      seen.total += count;
      seen.last = frame;
      return;
    }
    this.#seen.set(message, { frames: 1, total: count, first: frame, last: frame });
    this.#ready.push(`frame ${frame}: ${message.replaceAll("%u", String(count))}`);
  }

  *take(): Generator<SimulationEvent> {
    for (const message of this.#ready.splice(0)) yield { type: "warning", message };
  }

  *finish(): Generator<SimulationEvent> {
    for (const [message, { frames, total, first, last }] of this.#seen) {
      if (frames < 2) continue;
      yield { type: "warning", message: `${frames} frames from ${first} to ${last}, ${total} in all: ` +
        message.replaceAll("%u", String(total)) };
    }
  }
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
