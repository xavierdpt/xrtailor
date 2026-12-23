// Loads the compiled solver from disk, for Node.js.
import { readFile } from "node:fs/promises";
import { wasmBackend } from "./index.ts";

export const solverBytes = () => readFile(new URL("../dist/solver.wasm", import.meta.url));
export const nodeWasmBackend = async () => wasmBackend(await solverBytes());
