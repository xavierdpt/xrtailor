// Runs a backend inside a Web Worker, so that the page stays responsive.
import { channelBackend, hostBackend } from "@xrtailor/protocol";
import type { Backend, Reply } from "@xrtailor/protocol";

/** Call this inside the worker. */
export function hostInWorker(self: DedicatedWorkerScope, opening: Promise<Backend>) {
  hostBackend({
    send: (reply: Reply) => self.postMessage(reply, "event" in reply && reply.event.type === "state"
      ? [reply.event.positions.buffer as ArrayBuffer] : []),
    onMessage: (listener) => self.addEventListener("message", (e) => listener(e.data)),
    onClose() {}, // the page ends the worker, and everything with it
  }, opening);
}

/** The part of what a worker sees of itself that is used here. */
export interface DedicatedWorkerScope {
  postMessage(message: unknown, transfer: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** Call this in the page: the backend that the worker hosts. */
export const workerBackend = (worker: Worker): Promise<Backend> => channelBackend({
  send: (request) => worker.postMessage(request),
  onMessage: (listener) => worker.addEventListener("message", (e) => listener(e.data)),
  onClose: (listener) => worker.addEventListener("error", listener),
});
