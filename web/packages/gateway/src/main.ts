// Starts the server: PORT (8000 by default) and HOST (this machine only by default).
import { fileURLToPath } from "node:url";
import { nodeWasmBackend } from "@xrtailor/backend-wasm/node";
import { createGateway } from "./index.ts";

// The only place that chooses what computes on the server. CUDA goes here.
const backend = await nodeWasmBackend();

const port = Number(process.env.PORT ?? 8000), host = process.env.HOST ?? "127.0.0.1";
const files = fileURLToPath(new URL("../../ui/dist", import.meta.url));
createGateway(backend, { files }).listen(port, host, () => {
  console.log(`${backend.name} on http://127.0.0.1:${port}/`);
});
