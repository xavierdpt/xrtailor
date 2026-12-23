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
page ─┬─ workerBackend ── Web Worker ──> backend-wasm           the solver in the page
      └─ backend-remote ── WebSocket ──> gateway ──> backend-cuda   the solver on the server
                                                        │ Node.js binding
                                                        └─ XRTailor's CUDA code
```

The solvers that run in the same process share their loop, `runSimulator` in `run.ts`: they only
provide `step()`. The two that are elsewhere share `channel.ts`: the same messages go through a Web
Worker and a WebSocket.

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

`backend-remote` opens a WebSocket at `api` for each run, and closes it at the end.

| From | Message |
|---|---|
| Server | `{ ready: { name, capabilities } }` when it connects, or `{ failed: { name, message } }` |
| Client | `{ id, scene }` to start a run, `{ id, cancel: true }` to stop it |
| Server | `{ id, event }` for each event, or `{ id, error: { name, message } }` |

Messages are encoded by `packages/protocol/src/codec.ts`: a little JSON, then the arrays as they are in
memory, aligned to 16 bytes. Nothing is converted. A closed connection cancels the run.

There is no login. The server only listens on this machine unless `HOST` says otherwise. As any site can
make a browser open a WebSocket to this machine, the server refuses pages that it didn't send, and
names that it doesn't know: list others in `HOSTS`.

## The CUDA backend

`packages/backend-cuda` compiles XRTailor's Swift solver into a Node.js module, without its window:

| File in `native/` | What it is |
|---|---|
| `session.cu` | The loop of `ClothSolverBase::SimulateSwift`, calling XRTailor's own classes. Its only new kernels are those of the hands |
| `prepare.cpp` | Edges, hand patches and masses, by calling the C code of `backend-wasm` |
| `binding.cpp` | What Node.js sees: `open`, `step`, `close`. They work in another thread, one at a time |

It needs an NVIDIA driver, but neither CUDA nor a display. If it can't start, the page says why.

What differs from the WebAssembly solver:

- It only has the techniques `bend-xpbd`, `stretch-xpbd`, `self-collision` and `body-contact`, and the
  colliders `floor`, `sphere` and `mesh-bvh`, for bodies made of triangles.
- With `mesh-bvh`, sharp edges and corners can poke through a coarse cloth. WebAssembly prevents it.
- One friction applies to bodies and between layers of cloth.
- It only looks at where vertices end up: a very fast one can jump over a small ball. The floor is safe.
- Two runs of the same scene are nearly the same, not exactly.

## Adding a backend

Implement `Backend`, and add it to `packages/conformance/backend.ts`: the same tests then run on it,
except the parts about techniques that it doesn't list. They compare measurements, such as stretch and
forces, never two backends vertex by vertex.
