// What every backend offers, wherever it runs: WebAssembly in the browser, or a server
// with CUDA. The UI and the tests only use this. See docs/interface.md.
import type { Scene } from "./scene.ts";
import type { Recording } from "./recording.ts";

export interface Setting { default: number; min: number; whole: boolean }
export interface Technique { type: string; settings: Record<string, Setting>; mesh?: boolean }

/** The techniques a backend supports. Asking for another one is an error. */
export interface Capabilities {
  solvers: Technique[];
  colliders: Technique[];
  constraints: Technique[];
}

/** What a hand is doing in a state. */
export interface HandReport {
  /** Metres left between the grabbed cloth and the target. */
  distance: number;
  /** Newtons, averaged over the frame. Never more than the hand's force. */
  force: number;
  /** Close enough to the target to be holding rather than pulling. */
  reached: boolean;
}

/** The cloth at one moment. */
export interface State {
  type: "state";
  /** 0 is the start. No number is skipped. */
  index: number;
  /** Simulated seconds since the start. */
  time: number;
  /** x, y, z of each vertex, in metres. The receiver owns this array. */
  positions: Float32Array;
  hands: HandReport[];
}
export interface Warning { type: "warning"; message: string }
export interface End {
  type: "end";
  /** "still": the cloth stopped moving. "frames": every frame asked for was simulated. */
  reason: "still" | "frames";
}
export type SimulationEvent = State | Warning | End;

export interface RunOptions {
  /** Cancels: run() then throws the signal's reason. */
  signal?: AbortSignal;
}

export interface Backend {
  /** For people, such as "WebAssembly". */
  readonly name: string;
  readonly capabilities: Capabilities;
  /** Simulates a scene, and gives each state as soon as it is known. The last event is an
   * End. Leaving the loop early cancels. Throws a TypeError if the scene is invalid. */
  run(scene: Scene, options?: RunOptions): AsyncIterable<SimulationEvent>;
}

export interface SimulateOptions extends RunOptions {
  onProgress?: (done: number, total: number) => void;
  onWarning?: (message: string) => void;
}

/** Runs a whole scene and returns all of its states together. */
export async function simulate(backend: Backend, scene: Scene,
  { onProgress, onWarning = console.warn, signal }: SimulateOptions = {}): Promise<Recording> {
  const states: Float32Array[] = [];
  for await (const event of backend.run(scene, { signal })) {
    if (event.type === "warning") onWarning(event.message);
    if (event.type !== "state") continue;
    states.push(event.positions);
    onProgress?.(states.length, scene.frameCount);
  }
  const size = states[0]!.length, frames = new Float32Array(size * states.length);
  states.forEach((state, i) => frames.set(state, i * size));
  return {
    version: 1, fps: scene.fps, frameCount: states.length,
    meshes: [{ name: "cloth", vertexCount: size / 3, triangles: Uint32Array.from(scene.cloth.triangles), frames }],
  };
}
