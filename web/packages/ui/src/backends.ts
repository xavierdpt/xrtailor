// Where the simulation can run. The rest of the UI only knows the Backend interface.
import { remoteBackend } from "@xrtailor/backend-remote";
import { workerBackend } from "@xrtailor/backend-wasm/worker";

export const browserBackend = () =>
  workerBackend(new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" }));

/** The server that sent this page. Fails when there is none, as on GitHub Pages, or when it has no
 * graphics card to compute with. */
export const serverBackend = () => remoteBackend(new URL("api", location.href));
