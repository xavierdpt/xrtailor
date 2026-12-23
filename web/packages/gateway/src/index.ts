// Offers a backend over HTTP, and serves the web UI. It works with any Backend, and never
// looks inside the geometry. See docs/interface.md.
//
//   GET  api/capabilities   { name, capabilities }, in JSON
//   POST api/run            a scene, answered by a stream of events (see codec.ts)
//   GET  anything else      the files of the web UI
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { once } from "node:events";
import { extname, join, normalize, sep } from "node:path";
import { decode, encode } from "@xrtailor/protocol";
import type { Backend, Scene } from "@xrtailor/protocol";

const BINARY = "application/octet-stream";
const MAX_SCENE = 256 * 1024 * 1024; // bytes
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".wasm": "application/wasm", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".bin": BINARY,
};

export function createGateway(backend: Backend, { files }: { files?: string } = {}): Server {
  return createServer((request, response) => {
    handle(request, response).catch((error) => {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const route = `${request.method} ${pathname}`;
    if (route === "GET /api/capabilities") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ name: backend.name, capabilities: backend.capabilities }));
    } else if (route === "POST /api/run") {
      await run(request, response);
    } else if (files && (request.method === "GET" || request.method === "HEAD")) {
      await sendFile(files, pathname, response);
    } else {
      response.writeHead(404).end();
    }
  }

  async function run(request: IncomingMessage, response: ServerResponse) {
    // There is no login. Browsers don't let other sites send this type without asking the
    // server first, and it never agrees.
    if (request.headers["content-type"] !== BINARY) return void response.writeHead(415).end();
    const pieces: Buffer[] = [];
    let size = 0;
    for await (const piece of request) {
      pieces.push(piece);
      size += piece.length;
      if (size > MAX_SCENE) return void response.writeHead(413, { connection: "close" }).end();
    }
    const cancel = new AbortController();
    response.on("close", () => cancel.abort());
    const send = async (message: unknown) => {
      if (!response.write(encode(message))) await once(response, "drain", { signal: cancel.signal });
    };
    try {
      const scene = decode(Buffer.concat(pieces)) as Scene;
      for await (const event of backend.run(scene, { signal: cancel.signal })) {
        // Only now, so that an invalid scene gets an error status instead.
        if (!response.headersSent) response.writeHead(200, { "content-type": BINARY });
        await send(event);
      }
    } catch (error) {
      if (cancel.signal.aborted) return; // nobody is listening
      const { name, message } = error instanceof Error ? error : new Error(String(error));
      if (!response.headersSent) {
        response.writeHead(name === "TypeError" ? 400 : 500, { "content-type": BINARY });
      }
      await send({ type: "error", name, message });
    }
    response.end();
  }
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
      "content-type": TYPES[extname(path)] ?? BINARY, "content-length": info.size, "cache-control": "no-cache",
    });
  } catch {
    return void response.writeHead(404).end();
  }
  createReadStream(path).on("error", () => response.destroy()).pipe(response);
}
