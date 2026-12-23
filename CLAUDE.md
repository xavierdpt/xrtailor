# XRTailor

## Platform

Linux only. Windows support does not need to be maintained. If anything
Windows-related (`.bat` files, `_WIN32`/`MSVC` sections, Windows paths) ever causes
an issue, delete it instead of fixing it. Until then, leave it alone: do not remove
it preemptively.

## Bugs

Whenever you notice something that looks like a bug, even outside the current task,
first run tests that show whether it really is one. If it is, fix it, then run the
tests again to confirm the fix.

## Target architecture

The UI will also be available as a web UI: HTML, CSS, TypeScript, React and three.js, for desktop
browsers. The plan is in `rearchitecture.md`.

- There are two editions: a static one without any server, for GitHub Pages, and a client/server one
  with a Node.js backend and CUDA. One user, no accounts.
- So every 3D algorithm must exist in both WebAssembly and CUDA, never in TypeScript, the garment
  generator included (later: the current garments are placeholders). WebAssembly is partially
  handwritten, for the parts that must be very optimized.
- The web UI is for manipulating cloth with several hands on a static body. Interactive does not mean
  real time: the user chooses points, targets and forces, a solver computes the result, and the UI
  loops over the states while they arrive. Targets may not be reached. Hands keep holding or pulling
  until the user releases them. Forces are in newtons.
- Both solvers are kept, Swift and Quality. So is the command line, which can be improved.
- The desktop UI is deprecated: keep it working, but add no features. Its files are to be moved to a
  folder that can simply be deleted, so do not add dependencies on it.
- The project is to be split into microservices, with optimized serialization at the boundaries:
  frontend to WebAssembly, frontend to backend, backend to CUDA.
- WebAssembly and CUDA are behind one common interface, `web/docs/interface.md`, and the server is
  optional. Every backend must pass the tests of `web/packages/conformance`.
- The web UI reuses general widgets, but what goes in it is decided with the user, tool by tool and
  option by option. Do not copy options of the desktop UI on your own.
- Run Node.js and npm in a Docker container, never with the host's version: `scripts/web.sh npm ...`
  runs in `web/`. Without arguments, it builds, checks types and runs every web test (about a minute).
- After changing `web/packages/backend-cuda/native` or the CUDA code that it uses in `xrtailor/`, run
  `scripts/web_cuda_build.sh`. Such changes also affect the desktop program: build and run both.

## Function review (in progress)

We are reviewing every function of the project, against the stated objective at the top of
`languages.md`, to decide what is useful and what can be deleted. The criteria for deletion are not
decided yet: do not delete functions as part of the review.

- `languages.md` has everything that remains to be done: the functions to review, and a to-do list. `reviewed/*.md`
  only has what is done, by topic: what the functions do, bugs fixed, and conclusions. Never leave a to-do, a
  suspicion or an open question in `reviewed/`: put it in the to-do list, and only point to it.
- Work in batches: one folder or a few related files at a time, starting with `physics/`. Read the code
  and check who calls each function before writing about it.
- Fill in the three fields of each function: `comment`, `probable_bug` and `role_in_stated_objective`. The
  words to start the role with are defined in `reviewed/README.md`. Write "None found." when there is no
  bug: an empty field means not reviewed yet.
- Label what only serves the Quality solver: "Alternative (Quality solver only):" in the role. That solver
  is kept.
- Once all the functions of a source file are reviewed, move its section from `languages.md` to
  a document of `reviewed/`, named after the topic. Start that document with a summary: what the code does,
  bugs fixed, conclusions, what is unused, what the web version has of it. Add it to `reviewed/README.md`.
- Handle bugs as described above, and start the field with "Fixed:" once the fix is confirmed. Suspicions that
  were not tested, and bugs that need a long investigation, go in the to-do list with the data collected. Kernels can be tested alone, with a small program outside the repository
  linked to the objects in `build/`.
- A batch also covers the web version: check whether the WebAssembly solver has the same bug or lacks
  something, connect what the CUDA backend can use, and run the web tests. Propose what the browser UI could
  offer, and only add it once the user agrees.
- With each batch, also update `rearchitecture.md`: how the functions will be modified, duplicated or
  ported to the target architecture, and what they imply for the services and their boundaries. Mark what is
  not decided by the user as proposed, and add questions to its list.
- The line numbers refer to the reference commit at the top of `languages.md`, do not update them.
- These documents are edited by hand, also by the user: check for unsaved or new changes before writing, and
  never regenerate them. `languages.md` is large, read it in parts.
- What is left: `grep -c '^  - comment:$' languages.md`.

## Appearance

Solid colors only: there are no UV coordinates and no image textures, see `uv.md`.

## Garment generator

`tools/garment_generator.py` drafts flat pattern pieces, sews them and drapes them on the
character with a simulation. New garments must be made the same way, not modeled directly
in 3D. Keep the patterns simple: no pockets or similar details.

## Building

Build in Docker; the CUDA toolkit is not needed on the host:

```shell
git submodule update --init --recursive   # first time only
scripts/docker_build.sh                   # extra arguments go to cmake configure
```

- The script builds the `xrtailor-build` image from `docker/build.Dockerfile`
  (Ubuntu 20.04, GCC 9, CUDA 11.7), then compiles in a container with the
  repository mounted. The result is `build/bin/XRTailor`.
- `JOBS=N` sets the number of parallel jobs (default 8). `DEPS=1` rebuilds the
  third-party libraries, which are otherwise built once into `install/`.
- The root `Dockerfile` is upstream's (Ubuntu 16.04, CUDA 11.3) and is not used.
- Configuring regenerates the tracked file
  `xrtailor/include/xrtailor/core/Version.hpp`.

## Running

Run in Docker too, with the same image:

```shell
scripts/docker_run.sh                                              # universal example, in a window
scripts/docker_run.sh --headless --frames 10                       # quick check, no visible window
scripts/docker_run.sh --headless examples/gltf/simulation_conf_gltf.json
```

- `--frames` only affects configs with `NUM_FRAMES` (the universal pipeline).
- The glTF examples (skirt, and `simulation_conf_gltf_trousers.json`) wear garments that
  the script generates into `Assets/` when needed (about 30 s), from the sizes in
  `examples/gltf/garments/JQR.json`. Edit the sizes there, not the generated files. See
  `docs/en/source/common/garment_generator.md`. This needs Python 3 with numpy on the
  host. Alembic results, logs and the generated configs go to `output/`. Both
  folders are ignored by git.
- The script maps the `H:/OpenXRLab/...` paths of the example configs to this
  repository, so do not edit the examples to run them.
- The host needs the NVIDIA driver and an X server, even with `--headless` (a
  hidden OpenGL window is still created). `nvidia-container-toolkit` is not needed:
  the script passes the device nodes and the host's driver libraries itself.
- The first run takes about 30 s longer while the driver compiles the kernels for
  the GPU. They are cached in `output/.cuda-cache`.

## Disk space

The `xrtailor-build` image (about 1 GB) is used for both building and running, and is
kept so that both start fast. If disk space becomes tight, the image and any container made from it can be removed
without asking: they hold no project data, and either script recreates the image in
a few minutes.

```shell
docker ps -aq --filter ancestor=xrtailor-build | xargs -r docker rm -f
docker rmi xrtailor-build
```

The same goes for the `xrtailor-web` image (about 1 GB), which `scripts/web.sh` recreates.

Containers use `--rm`, so normally only the images remain. Do not use
`docker system prune` or similar for this: it also affects other projects.

Exports in `output/` can be large (about 390 MB for one glTF example run). They are
the user's results, so ask before deleting them.
