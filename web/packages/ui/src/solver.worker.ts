import { wasmBackend } from "@xrtailor/backend-wasm";
import solver from "@xrtailor/backend-wasm/solver.wasm?url";
import { hostInWorker } from "@xrtailor/backend-wasm/worker";
import type { DedicatedWorkerScope } from "@xrtailor/backend-wasm/worker";

hostInWorker(self as unknown as DedicatedWorkerScope, fetch(solver).then(wasmBackend));
