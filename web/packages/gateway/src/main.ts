// Starts the server: PORT (8000 by default) and HOST (this machine only by default). HOSTS lists
// other names by which browsers may reach it, separated by commas.
import { fileURLToPath } from "node:url";
import { cudaBackend } from "@xrtailor/backend-cuda";
import { createGateway } from "./index.ts";

// The only place that chooses what computes on the server.
const backend = cudaBackend();
backend.then(({ name }) => console.log(`The server computes with ${name}`),
  (error) => console.warn(`The server can't compute, only the browser can. ${error.message}`));

const port = Number(process.env.PORT ?? 8000), host = process.env.HOST ?? "127.0.0.1";
const files = fileURLToPath(new URL("../../ui/dist", import.meta.url));
const hosts = process.env.HOSTS?.split(",") ?? [];
createGateway(backend, { files, hosts }).listen(port, host, () => {
  console.log(`XRTailor is on http://127.0.0.1:${port}/`);
});
