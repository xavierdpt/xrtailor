import { wasmBackend } from "@xrtailor/backend-wasm";
import solver from "@xrtailor/backend-wasm/solver.wasm?url";
import { hostInWorker } from "@xrtailor/backend-wasm/worker";
import type { Port } from "@xrtailor/backend-wasm/worker";

hostInWorker(self as unknown as Port, fetch(solver).then(wasmBackend));
