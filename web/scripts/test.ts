// Runs every test at the same time: the conformance tests once for each backend.
import { spawn } from "node:child_process";
import { globSync } from "node:fs";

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
const codes = await Promise.all([
  run("wasm", ["packages/{protocol,backend-*,gateway}/test/*.test.*", "packages/conformance/*.test.*"]),
  run("remote", ["packages/conformance/*.test.*"]),
]);
process.exit(Math.max(...codes));
