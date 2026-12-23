// A backend at the other end of a two-way channel: a Web Worker, or a WebSocket.
import type { Backend, Capabilities, RunOptions, SimulationEvent } from "./backend.ts";
import type { Scene } from "./scene.ts";

interface Failure { name: string; message: string }
export type Request = { id: number; scene: Scene } | { id: number; cancel: true };
export type Reply =
  | { ready: { name: string; capabilities: Capabilities } }
  | { failed: Failure }
  | { id: number; event: SimulationEvent }
  | { id: number; error: Failure };

/** One end of a channel. */
export interface Port<Sent, Received> {
  /** The promise, if any, ends when there is room to send more. */
  send(message: Sent): void | Promise<void>;
  onMessage(listener: (message: Received) => void): void;
  /** Called once, when the other end is gone. */
  onClose(listener: () => void): void;
}

const toFailure = (error: unknown): Failure => {
  const { name, message } = error instanceof Error ? error : new Error(String(error));
  return { name, message };
};
const toError = ({ name, message }: Failure) => name === "TypeError" ? new TypeError(message) : new Error(message);

/** Offers a backend on a channel. If it can't open, the other end learns why. */
export function hostBackend(port: Port<Reply, Request>, opening: Promise<Backend>) {
  const running = new Map<number, AbortController>();
  opening.then(({ name, capabilities }) => port.send({ ready: { name, capabilities } }),
    (error) => port.send({ failed: toFailure(error) }));
  port.onClose(() => running.forEach((run) => run.abort()));
  port.onMessage(async (request) => {
    const { id } = request;
    if ("cancel" in request) return running.get(id)?.abort();
    const cancel = new AbortController();
    running.set(id, cancel);
    try {
      for await (const event of (await opening).run(request.scene, { signal: cancel.signal })) {
        await port.send({ id, event });
      }
    } catch (error) {
      if (!cancel.signal.aborted) await port.send({ id, error: toFailure(error) });
    } finally {
      running.delete(id);
    }
  });
}

/** The backend that the other end of the channel offers. */
export async function channelBackend(port: Port<Request, Reply>): Promise<Backend> {
  const listeners = new Map<number, (reply: Reply) => void>();
  const lost = { name: "Error", message: "The connection was lost" };
  let closed = false, lastId = 0;
  const { name, capabilities } = await new Promise<{ name: string; capabilities: Capabilities }>((resolve, reject) => {
    port.onClose(() => {
      closed = true;
      reject(toError(lost));
      listeners.forEach((listener) => listener({ id: 0, error: lost }));
    });
    port.onMessage((reply) => {
      if ("ready" in reply) resolve(reply.ready);
      else if ("failed" in reply) reject(toError(reply.failed));
      else listeners.get(reply.id)?.(reply);
    });
  });

  async function* run(scene: Scene, { signal }: RunOptions = {}): AsyncGenerator<SimulationEvent> {
    signal?.throwIfAborted();
    if (closed) throw toError(lost);
    const id = ++lastId, replies: Reply[] = [];
    let wake = () => {}, finished = false;
    const wakeUp = () => wake();
    listeners.set(id, (reply) => { replies.push(reply); wake(); });
    signal?.addEventListener("abort", wakeUp);
    try {
      await port.send({ id, scene });
      for (;;) {
        while (!replies.length && !signal?.aborted) await new Promise<void>((resolve) => { wake = resolve; });
        signal?.throwIfAborted();
        const reply = replies.shift()!;
        if ("error" in reply) {
          finished = true;
          throw toError(reply.error);
        }
        if (!("event" in reply)) continue;
        finished = reply.event.type === "end";
        yield reply.event;
        if (finished) return;
      }
    } finally {
      signal?.removeEventListener("abort", wakeUp);
      listeners.delete(id);
      if (!finished && !closed) await port.send({ id, cancel: true });
    }
  }
  return { name, capabilities, run };
}
