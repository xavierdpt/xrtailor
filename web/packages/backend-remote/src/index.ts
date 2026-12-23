// A backend that runs on a server: see packages/gateway. Optional: nothing else needs it.
import { decode, decodeStream, encode } from "@xrtailor/protocol";
import type { Backend, Capabilities, RunOptions, Scene, SimulationEvent } from "@xrtailor/protocol";

/** What a failed run sends instead of an End. */
export interface Failure { type: "error"; name: string; message: string }

const toError = ({ name, message }: Failure) => name === "TypeError" ? new TypeError(message) : new Error(message);

/** `url` is where the gateway answers, such as new URL("api/", location.href). */
export async function remoteBackend(url: string | URL): Promise<Backend> {
  const address = (name: string) => new URL(name, url);
  const response = await fetch(address("capabilities"));
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const { name, capabilities } = await response.json() as { name: string; capabilities: Capabilities };

  async function* run(scene: Scene, { signal }: RunOptions = {}): AsyncGenerator<SimulationEvent> {
    signal?.throwIfAborted();
    // Closing the connection is how the server learns that nobody waits any more.
    const closed = new AbortController();
    const either = signal ? AbortSignal.any([signal, closed.signal]) : closed.signal;
    try {
      const response = await fetch(address("run"), {
        method: "POST", body: encode(scene), signal: either,
        headers: { "content-type": "application/octet-stream" },
      });
      if (!response.ok) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (response.headers.get("content-type") !== "application/octet-stream") {
          throw new Error(`The server answered ${response.status}`);
        }
        throw toError(decode(bytes) as Failure);
      }
      let ended = false;
      for await (const event of decodeStream(chunksOf(response.body!)) as AsyncIterable<SimulationEvent | Failure>) {
        if (event.type === "error") throw toError(event);
        ended = event.type === "end";
        yield event;
        signal?.throwIfAborted();
      }
      if (!ended) throw new Error("The connection was cut before the end");
    } finally {
      closed.abort();
    }
  }
  return { name, capabilities, run };
}

// Not every browser can loop over a ReadableStream directly.
async function* chunksOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}
