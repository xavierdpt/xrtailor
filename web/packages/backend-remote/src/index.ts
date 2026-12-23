// A backend that runs on a server: see packages/gateway. Optional: nothing else needs it.
import { channelBackend, socketPort } from "@xrtailor/protocol";
import type { Backend, Reply, Request } from "@xrtailor/protocol";

/** `url` is where the gateway answers, such as new URL("api", location.href). Each run has its
 * own connection, so nothing stays open between them. */
export async function remoteBackend(url: string | URL): Promise<Backend> {
  const address = new URL(url);
  address.protocol = address.protocol.replace("http", "ws");
  function connect() {
    const socket = new WebSocket(address);
    // Listens at once: the server's first message may come as soon as it opens.
    const backend = channelBackend(socketPort<Request, Reply>(socket));
    return { backend, close: () => socket.close() };
  }
  const first = connect();
  try {
    const { name, capabilities } = await first.backend;
    return {
      name, capabilities,
      async *run(scene, options) {
        const { backend, close } = connect();
        try {
          yield* (await backend).run(scene, options);
        } finally {
          close();
        }
      },
    };
  } finally {
    first.close();
  }
}
