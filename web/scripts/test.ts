// Runs every test at the same time: the conformance tests once for each backend.
import { spawn } from "node:child_process";
import { existsSync, globSync } from "node:fs";

const run = (backend: string, patterns: string[]) => new Promise<number>((resolve) => {
  const child = spawn("node", ["--test", "--test-reporter=spec", ...patterns.flatMap((p) => globSync(p))],
    { env: { ...process.env, BACKEND: backend }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => { output += data; });
  child.on("close", (code) => {
    console.log(`\n===== ${backend} =====\n${output}`);
    resolve(code ?? 1);
  });
});
const conformance = ["packages/conformance/*.test.*"];
// CUDA needs its module and a graphics card. Never skipped silently.
const missing = !existsSync("packages/backend-cuda/dist/xrtailor_cuda.node") ? "its module isn't compiled"
  : !existsSync("/dev/nvidia0") ? "there is no NVIDIA graphics card" : null;
const codes = await Promise.all([
  run("wasm", ["packages/{protocol,backend-*,gateway}/test/*.test.*", ...conformance]),
  run("remote", conformance),
  ...(missing ? [] : [run("cuda", conformance)]),
]);
if (missing) console.log(`\nCUDA was not tested: ${missing}.`);
process.exit(Math.max(...codes));
