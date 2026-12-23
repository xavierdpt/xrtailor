// Where the simulation can run. The rest of the UI only knows the Backend interface.
import { remoteBackend } from "@xrtailor/backend-remote";
import { workerBackend } from "@xrtailor/backend-wasm/worker";
import type { Backend } from "@xrtailor/protocol";

export interface Place { id: string; label: string; backend: Backend }

export async function browserPlace(): Promise<Place> {
  const worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
  return { id: "browser", label: "This browser", backend: await workerBackend(worker) };
}

/** The server that sent this page, or null when there is none, as on GitHub Pages. */
export async function serverPlace(): Promise<Place | null> {
  try {
    const backend = await remoteBackend(new URL("api/", location.href));
    return { id: "server", label: `Server (${backend.name})`, backend };
  } catch {
    return null;
  }
}
