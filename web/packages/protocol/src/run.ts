// The loop that every solver running in this process shares: see backend-wasm and backend-cuda.
import type { HandReport, RunOptions, SimulationEvent } from "./backend.ts";
import type { ResolvedScene } from "./scene.ts";

const PIECE_MS = 50; // how long to simulate before letting the page or server respond
const STILL_SECONDS = 0.5;
const REACHED = 0.005; // metres

export interface Frame {
  positions: Float32Array;
  /** The longest distance that a vertex moved during the frame, in metres. */
  moved: number;
  /** For each hand: metres left to its target, then the force used in newtons. */
  hands: ArrayLike<number>;
}

/** A simulation in progress. */
export interface Simulator {
  /** Advances by one frame. */
  step(): Frame | Promise<Frame>;
  /** Warnings since the last call: a message where %u stands for a count, and the count. */
  warnings?(): [message: string, count: number][];
  free(): void;
}

export async function* runSimulator(scene: ResolvedScene, open: () => Simulator | Promise<Simulator>,
  { signal }: RunOptions = {}): AsyncGenerator<SimulationEvent> {
  const { fps, frameCount, stillSpeed, cloth, hands } = scene;
  const state = (index: number, { positions, hands: values }: Omit<Frame, "moved">): SimulationEvent => ({
    type: "state", index, time: index / fps, positions,
    hands: hands.map((_, i): HandReport => {
      const distance = values[2 * i]!, force = values[2 * i + 1]!;
      return { distance, force, reached: distance <= REACHED };
    }),
  });
  signal?.throwIfAborted();
  const simulator = await open();
  const warnings = new Warnings();
  try {
    yield state(0, { positions: cloth.start.slice(), hands: hands.flatMap((hand) => [startDistance(scene, hand), 0]) });
    let stillFrames = 0, reason: "still" | "frames" = "frames", lastPause = performance.now();
    for (let index = 1; index < frameCount; index++) {
      signal?.throwIfAborted();
      const frame = await simulator.step();
      if (!frame.positions.every(Number.isFinite)) {
        throw new Error(`The simulation became unstable at frame ${index}`);
      }
      for (const [message, count] of simulator.warnings?.() ?? []) warnings.add(message, count, index);
      yield* warnings.take();
      yield state(index, frame);
      stillFrames = frame.moved * fps < stillSpeed ? stillFrames + 1 : 0;
      if (stillFrames >= STILL_SECONDS * fps) {
        reason = "still";
        break;
      }
      if (performance.now() - lastPause > PIECE_MS) {
        await new Promise((resolve) => setTimeout(resolve));
        lastPause = performance.now();
      }
    }
    signal?.throwIfAborted();
    yield* warnings.finish();
    yield { type: "end", reason };
  } finally {
    simulator.free();
  }
}

// Before the first frame, the distance is that of the point grabbed.
function startDistance({ cloth: { start, triangles } }: ResolvedScene, hand: ResolvedScene["hands"][number]) {
  const shares = [1 - hand.u - hand.v, hand.u, hand.v];
  return Math.hypot(...hand.target.map((t, axis) =>
    t - shares.reduce((sum, share, k) => sum + share * start[3 * triangles[3 * hand.triangle + k]! + axis]!, 0)));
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
