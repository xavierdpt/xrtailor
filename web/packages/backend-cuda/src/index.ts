// XRTailor's CUDA solver, for a server with an NVIDIA graphics card. See native/session.hpp.
import { createRequire } from "node:module";
import { resolveScene, runSimulator } from "@xrtailor/protocol";
import type { Backend, Capabilities, Frame, ResolvedScene, Setting, Simulator } from "@xrtailor/protocol";

type Session = object;
/** What native/binding.cpp offers. */
interface Native {
  deviceName(): string;
  open(scene: object): Promise<Session>;
  step(session: Session): Promise<Frame>;
  close(session: Session): Promise<void>;
}

const setting = (initial: number, min = 0, whole = false): Setting => ({ default: initial, min, whole });
const anywhere = setting(0, -3.4e38);

// The settings reach native/session.cu in this order, and constraints in that of Technique. The
// names and defaults are those of backend-wasm.
const capabilities: Capabilities = {
  solvers: [{ type: "xpbd", settings: {
    substeps: setting(50, 1, true), iterations: setting(2, 1, true), damping: setting(0.98),
  } }],
  colliders: [
    { type: "sphere", mesh: false, settings: { x: anywhere, y: anywhere, z: anywhere, radius: setting(0.5) } },
    { type: "floor", mesh: false, settings: { height: anywhere } },
    { type: "mesh-bvh", mesh: true, settings: {} },
  ],
  constraints: [
    { type: "bend-xpbd", settings: { compliance: setting(0.3) } },
    { type: "stretch-xpbd", settings: { compliance: setting(0) } },
    { type: "self-collision", settings: { thickness: setting(0) } },
    // This friction also applies between layers of cloth.
    { type: "body-contact", settings: { gap: setting(0.004), friction: setting(0.3) } },
  ],
};

/** Fails, with the reason, when the module isn't compiled or there is no graphics card. */
export async function cudaBackend(): Promise<Backend> {
  let native: Native, device: string;
  try {
    native = createRequire(import.meta.url)("../dist/xrtailor_cuda.node");
    device = native.deviceName();
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    throw new Error(code === "MODULE_NOT_FOUND"
      ? "The CUDA solver isn't compiled: run scripts/web_cuda_build.sh" : `CUDA isn't available: ${message}`);
  }

  async function open({ cloth, hands, solver, colliders, constraints, fps, gravity }: ResolvedScene): Promise<Simulator> {
    const [substeps, iterations, damping] = solver.settings;
    const inverseMass = new Float32Array(cloth.positions.length / 3).fill(1);
    for (const i of cloth.pinned) inverseMass[i] = 0;
    const locate = (technique: { type: string; settings: number[] }, known: { type: string }[]) => ({
      type: known.findIndex((t) => t.type === technique.type), settings: Float32Array.from(technique.settings),
    });
    const session = await native.open({
      rest: cloth.positions, start: cloth.start, triangles: cloth.triangles, inverseMass, density: cloth.density,
      gravity: Float32Array.from(gravity), frameTime: 1 / fps, substeps, iterations, damping, hands,
      constraints: constraints.map((c) => locate(c, capabilities.constraints)),
      colliders: colliders.map((c) => ({
        ...locate(c, capabilities.colliders),
        ...(c.mesh && { positions: c.mesh.frames, triangles: c.mesh.triangles }),
      })),
    });
    return {
      step: () => native.step(session),
      free() { native.close(session).catch(console.error); },
    };
  }

  return {
    name: `CUDA on ${device}`, capabilities,
    async *run(scene, options) {
      const resolved = resolveScene(scene, capabilities);
      const types = resolved.constraints.map((c) => c.type);
      const twice = types.find((type, i) => types.indexOf(type) !== i);
      if (twice) throw new TypeError(`Invalid scene: the CUDA solver supports only one "${twice}" constraint`);
      yield* runSimulator(resolved, () => open(resolved), options);
    },
  };
}
