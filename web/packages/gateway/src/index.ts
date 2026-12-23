// Offers a backend over a WebSocket, and serves the web UI. It works with any Backend, and never
// looks inside the geometry. See docs/interface.md.
//
//   GET api          a WebSocket: scenes one way, events the other
//   GET anything else  the files of the web UI
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { hostBackend, socketPort } from "@xrtailor/protocol";
import type { Backend, Reply, Request } from "@xrtailor/protocol";
import { WebSocketServer } from "ws";

const MAX_SCENE = 256 * 1024 * 1024; // bytes
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".wasm": "application/wasm", ".svg": "image/svg+xml", ".glb": "model/gltf-binary",
};

export interface GatewayOptions {
  /** The folder of the web UI. */
  files?: string;
  /** Names by which this server may be reached, besides this machine's own. */
  hosts?: string[];
}

/** If the backend can't open, the UI still works, and clients of the API learn why. */
export function createGateway(backend: Promise<Backend>, { files, hosts = [] }: GatewayOptions = {}): Server {
  backend.catch(() => {}); // reported to each client
  const known = new Set(["localhost", "127.0.0.1", "[::1]", ...hosts]);
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    if (files && (request.method === "GET" || request.method === "HEAD")) return sendFile(files, pathname, response);
    response.writeHead(404).end();
  });
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_SCENE });
  server.on("upgrade", (request, socket, head) => {
    if (new URL(request.url ?? "/", "http://localhost").pathname !== "/api" || !isOurs(request, known)) {
      return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    }
    sockets.handleUpgrade(request, socket, head, (client) => {
      client.on("error", () => client.terminate()); // a damaged or huge message
      hostBackend(socketPort<Reply, Request>(client as unknown as Parameters<typeof socketPort>[0]), backend);
    });
  });
  return server;
}

// There is no login, and browsers let any site open a WebSocket to this machine. So the page
// must come from here, under a name that we know.
function isOurs({ headers: { host, origin } }: IncomingMessage, known: Set<string>) {
  if (!host || !known.has(host.replace(/:\d+$/, ""))) return false;
  if (origin === undefined) return true; // not a browser
  return URL.canParse(origin) && new URL(origin).host === host;
}

async function sendFile(files: string, pathname: string, response: ServerResponse) {
  let path: string;
  try {
    path = join(files, normalize(decodeURIComponent(pathname)));
    if (pathname.endsWith("/")) path = join(path, "index.html");
    if (path.includes("\0") || !path.startsWith(join(files, sep))) throw new Error();
    const info = await stat(path);
    if (!info.isFile()) throw new Error();
    response.writeHead(200, {
      "content-type": TYPES[extname(path)] ?? "application/octet-stream", "content-length": info.size,
      "cache-control": "no-cache",
    });
  } catch {
    return void response.writeHead(404).end();
  }
  createReadStream(path).on("error", () => response.destroy()).pipe(response);
}
