# The common interface

A backend is anything that can simulate a scene. The UI and the tests only know the `Backend`
interface (`packages/protocol/src/backend.ts`), not where or how it runs:

```ts
interface Backend {
  name: string;
  capabilities: Capabilities;              // the techniques it supports, with their settings
  run(scene: Scene, options?: { signal?: AbortSignal }): AsyncIterable<SimulationEvent>;
}
```

```
ui, tests ──> Backend ─┬─ backend-wasm                       WebAssembly in Node.js
                       ├─ workerBackend ──> backend-wasm      the same in a Web Worker, for the page
                       └─ backend-remote ── HTTP ── gateway ──> any Backend: backend-wasm, later CUDA
```

## A run

`run()` gives events as soon as they are known:

| Event | Content |
|---|---|
| `state` | Its number, the simulated time, the positions, and for each hand the distance left, the force used and whether it reached its target. State 0 is the start. None is skipped |
| `warning` | Something the user should know, such as a repair |
| `end` | Always last. `still`: the cloth stopped moving. `frames`: the time limit was reached |

- To cancel, abort the signal or leave the loop. The server stops computing too.
- An invalid scene throws a `TypeError` before the first event.
- `simulate(backend, scene)` collects a whole run into a recording.

## A scene

`packages/protocol/src/scene.ts` describes every field. It is only data. What matters for
manipulations:

- `cloth.positions` is the shape at rest, `cloth.start` where the cloth is now. To continue from a
  state, pass its positions as `start`, with the same hands.
- `cloth.density` is in kilograms per square metre. Forces are only in newtons with it: without it,
  every vertex weighs 1 kg.
- `hands`: each has a grabbed point, a radius along the cloth, a target, and a maximum force in newtons.

## Over the network

| Request | Answer |
|---|---|
| `GET api/capabilities` | `{ name, capabilities }` in JSON |
| `POST api/run`, with a scene | A stream of events, or an error status with `{ type: "error" }` |

Scenes and events are messages of `packages/protocol/src/codec.ts`: a little JSON, then the arrays as
they are in memory, aligned to 16 bytes. Nothing is converted, and the format is simple enough
for C++. A closed connection cancels the run.

There is no login. The server only listens on this machine unless `HOST` says otherwise, and refuses
requests that other sites could make a browser send.

## Adding a CUDA backend

1. Implement `Backend` in a new module, for example by starting a C++ program that reads a scene
   message on its input and writes event messages on its output.
2. Choose it in `packages/gateway/src/main.ts`.
3. Add it to `packages/conformance/backend.ts`: the same tests then run on it. They compare
   measurements, such as stretch and forces, never positions vertex by vertex.
