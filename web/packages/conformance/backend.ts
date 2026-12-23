// The backend under test, chosen by BACKEND: add new ones here. Every backend must pass all the
// tests of this folder, except those about techniques that it doesn't list.
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { remoteBackend } from "@xrtailor/backend-remote";
import { cudaBackend } from "@xrtailor/backend-cuda";
import { nodeWasmBackend } from "@xrtailor/backend-wasm/node";
import { createGateway } from "@xrtailor/gateway";
import { simulate } from "@xrtailor/protocol";
import type { Backend, Recording, Scene, SimulateOptions } from "@xrtailor/protocol";

const choices: Record<string, () => Promise<Backend>> = {
  wasm: nodeWasmBackend,
  cuda: cudaBackend,
  // The whole path through a server, with the WebAssembly solver at the end of it.
  async remote() {
    const server = createGateway(nodeWasmBackend()).listen(0, "127.0.0.1");
    await once(server, "listening");
    server.unref();
    return remoteBackend(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api`);
  },
};
export const name = process.env.BACKEND ?? "wasm";
const open = choices[name];
if (!open) throw new Error(`BACKEND must be one of ${Object.keys(choices).join(", ")}`);
export const live = await open();

/** Whether the backend has all of these constraints. A part of a test that needs others is skipped,
 * and says so. */
export function supports(...types: string[]): boolean {
  const missing = types.filter((type) => !live.capabilities.constraints.some((c) => c.type === type));
  if (missing.length) console.log(`skipped: ${live.name} has no ${missing.join(", ")}`);
  return !missing.length;
}

/** Checks that two runs of the same scene agree: exactly, or nearly on a graphics card, where the
 * order of the additions changes. */
export function assertSame(a: Recording, b: Recording, message?: string) {
  if (name !== "cuda") return assert.deepEqual(a, b, message);
  assert.equal(a.frameCount, b.frameCount, message);
  const p = a.meshes[0]!.frames, q = b.meshes[0]!.frames;
  const worst = p.reduce((most, x, i) => Math.max(most, Math.abs(x - q[i]!)), 0);
  assert(worst < 0.002, `${message ?? "two runs"} differ by ${worst} m`);
}

export const backend = {
  describe: () => live.capabilities,
  simulate: (scene: Scene, options?: SimulateOptions) => simulate(live, scene, options),
};
