// Runs a backend inside a Web Worker, so that the page stays responsive.
import type { Backend, Capabilities, RunOptions, Scene, SimulationEvent } from "@xrtailor/protocol";

type Request = { id: number; scene: Scene } | { id: number; cancel: true };
type Reply =
  | { ready: { name: string; capabilities: Capabilities } }
  | { failed: Error }
  | { id: number; event: SimulationEvent }
  | { id: number; error: Error };

/** The part of a Worker, or of what a worker sees of the page, that is used here. */
export interface Port {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  addEventListener(type: "message", listener: (event: MessageEvent) => void): void;
}

/** Call this inside the worker. */
export function hostInWorker(port: Port, opening: Promise<Backend>) {
  const running = new Map<number, AbortController>();
  const send = (reply: Reply, transfer: Transferable[] = []) => port.postMessage(reply, transfer);
  opening.then(({ name, capabilities }) => send({ ready: { name, capabilities } }), (failed) => send({ failed }));
  port.addEventListener("message", async ({ data }: MessageEvent<Request>) => {
    const { id } = data;
    if ("cancel" in data) return running.get(id)?.abort();
    const cancel = new AbortController();
    running.set(id, cancel);
    try {
      for await (const event of (await opening).run(data.scene, { signal: cancel.signal })) {
        send({ id, event }, event.type === "state" ? [event.positions.buffer as ArrayBuffer] : []);
      }
    } catch (error) {
      if (!cancel.signal.aborted) send({ id, error: error as Error });
    }
    running.delete(id);
  });
}

/** Call this in the page: the backend that the worker hosts. */
export async function workerBackend(worker: Worker): Promise<Backend> {
  const listeners = new Map<number, (reply: Reply & { id: number }) => void>();
  const { name, capabilities } = await new Promise<{ name: string; capabilities: Capabilities }>((resolve, reject) => {
    worker.addEventListener("error", (e) => reject(new Error(e.message || "The solver could not start")));
    worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
      if ("ready" in data) resolve(data.ready);
      else if ("failed" in data) reject(data.failed);
      else listeners.get(data.id)?.(data);
    });
  });
  let lastId = 0;

  async function* run(scene: Scene, { signal }: RunOptions = {}): AsyncGenerator<SimulationEvent> {
    signal?.throwIfAborted();
    const id = ++lastId, replies: Reply[] = [];
    let wake = () => {};
    const wakeUp = () => wake();
    listeners.set(id, (reply) => { replies.push(reply); wake(); });
    signal?.addEventListener("abort", wakeUp);
    worker.postMessage({ id, scene });
    try {
      for (;;) {
        while (!replies.length && !signal?.aborted) await new Promise<void>((resolve) => { wake = resolve; });
        signal?.throwIfAborted();
        const reply = replies.shift()!;
        if ("error" in reply) throw reply.error;
        if (!("event" in reply)) continue;
        yield reply.event;
        if (reply.event.type === "end") return;
      }
    } finally {
      signal?.removeEventListener("abort", wakeUp);
      listeners.delete(id);
      worker.postMessage({ id, cancel: true });
    }
  }
  return { name, capabilities, run };
}
