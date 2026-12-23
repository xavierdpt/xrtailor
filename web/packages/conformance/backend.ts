// The backend under test, chosen by BACKEND. Every backend must pass all the tests of this
// folder: add new ones here.
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { remoteBackend } from "@xrtailor/backend-remote";
import { nodeWasmBackend } from "@xrtailor/backend-wasm/node";
import { createGateway } from "@xrtailor/gateway";
import { simulate } from "@xrtailor/protocol";
import type { Backend, Scene, SimulateOptions } from "@xrtailor/protocol";

const choices: Record<string, () => Promise<Backend>> = {
  wasm: nodeWasmBackend,
  // The whole path through a server, with the WebAssembly solver at the end of it.
  async remote() {
    const server = createGateway(await nodeWasmBackend()).listen(0, "127.0.0.1");
    await once(server, "listening");
    server.unref();
    return remoteBackend(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`);
  },
};
export const name = process.env.BACKEND ?? "wasm";
const open = choices[name];
if (!open) throw new Error(`BACKEND must be one of ${Object.keys(choices).join(", ")}`);
export const live = await open();

export const backend = {
  describe: () => live.capabilities,
  simulate: (scene: Scene, options?: SimulateOptions) => simulate(live, scene, options),
};
