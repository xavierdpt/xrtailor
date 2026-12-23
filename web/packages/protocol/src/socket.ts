// A channel over a WebSocket, for the browser, Node.js and the ws library alike.
import type { Port } from "./channel.ts";
import { decode, encode } from "./codec.ts";

const HIGH = 16 * 1024 * 1024; // bytes waiting to be sent before we slow down

interface Socket {
  binaryType: string;
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: Uint8Array<ArrayBuffer>): void;
  addEventListener(type: "message", listener: (event: { data: any }) => void): void;
  addEventListener(type: "close", listener: () => void): void;
}

/** The socket must be open already. */
export function socketPort<Sent, Received>(socket: Socket): Port<Sent, Received> {
  socket.binaryType = "arraybuffer";
  const isOpen = () => socket.readyState === 1;
  return {
    async send(message) {
      if (isOpen()) socket.send(encode(message));
      while (isOpen() && socket.bufferedAmount > HIGH) await new Promise((resolve) => setTimeout(resolve, 10));
    },
    onMessage: (listener) => socket.addEventListener("message", ({ data }) =>
      listener(decode(new Uint8Array(data as ArrayBuffer)) as Received)),
    onClose: (listener) => socket.addEventListener("close", listener),
  };
}
