# XRTailor web

Manipulate cloth with several hands, in a browser. The simulation runs in WebAssembly in the page,
or on an optional server.

```shell
scripts/web.sh npm install                  # first time, from the root of the repository
scripts/web.sh npm run build
PORT=8000 scripts/web.sh npm run serve      # then open http://127.0.0.1:8000/
scripts/web.sh                              # build, check types, run every test (about a minute)
```

Everything runs in Docker (`docker/web.Dockerfile`): Node.js, Clang and WABT.

`packages/ui/dist` is the static edition: it can be copied to any web server, such as GitHub Pages,
and then runs without ours.

## Modules

Each folder of `packages/` is a module. They only depend on each other as listed.

| Module | What it is | Depends on |
|---|---|---|
| `protocol` | The common interface: scenes, states, `Backend`, and their form in bytes | – |
| `backend-wasm` | The solver, in C compiled to WebAssembly. Also the geometry that the UI needs | `protocol` |
| `backend-remote` | A backend that runs on a server | `protocol` |
| `gateway` | The server: offers any backend over HTTP, and serves the UI | `protocol`, and the backend it is given |
| `ui` | The React and three.js interface | `protocol` and the backends |
| `conformance` | Tests that every backend must pass | all but `ui` |

See [docs/interface.md](docs/interface.md) for the interface, and
[docs/techniques.md](docs/techniques.md) for the solver.

The solver comes from the cloth-wasm project, itself partly ported from XRTailor's CUDA code.
