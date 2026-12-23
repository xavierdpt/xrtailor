# XRTailor web

Manipulate cloth with several hands, in a browser. The simulation runs in WebAssembly in the page,
or with CUDA on an optional server: a checkbox switches between them.

```shell
scripts/web.sh npm install                  # first time, from the root of the repository
scripts/web.sh npm run build
scripts/web_cuda_build.sh                   # optional: the CUDA solver, for an NVIDIA graphics card
PORT=8000 scripts/web.sh npm run serve      # then open http://127.0.0.1:8000/
scripts/web.sh                              # build, check types, run every test (about a minute)
```

The skirt and the body of the UI are in `packages/ui/public/models`. `scripts/web.sh npm run models` makes them
again from `Assets/`, after a change to the garment.

Everything runs in Docker: Node.js, Clang and WABT in `docker/web.Dockerfile`, and the CUDA compiler in
`docker/build.Dockerfile`, which `scripts/docker_build.sh` must have used once.

`packages/ui/dist` is the static edition: it can be copied to any web server, such as GitHub Pages,
and then runs without ours.

## Modules

Each folder of `packages/` is a module. They only depend on each other as listed.

| Module | What it is | Depends on |
|---|---|---|
| `protocol` | The common interface: scenes, states, `Backend`, and what backends share | – |
| `backend-wasm` | The solver, in C compiled to WebAssembly. Also the geometry that the UI needs | `protocol` |
| `backend-cuda` | XRTailor's CUDA solver, as a Node.js module | `protocol`, C files of `backend-wasm` |
| `backend-remote` | A backend that runs on a server | `protocol` |
| `gateway` | The server: offers a backend over a WebSocket, and serves the UI | `protocol`, `backend-cuda` |
| `ui` | The React and three.js interface | `protocol` and the backends |
| `conformance` | Tests that every backend must pass | all but `ui` |

See [docs/interface.md](docs/interface.md) for the interface, and
[docs/techniques.md](docs/techniques.md) for the solver.

The solver comes from the cloth-wasm project, itself partly ported from XRTailor's CUDA code.
