# Rearchitecture

How the code will be changed, duplicated or ported to reach the [target](#target). This document
grows with the review of the functions: [`languages.md`](languages.md) lists those that are left, and
[`reviewed/`](reviewed/README.md) those that are done. Each time, what becomes of them is decided here.

Status (2026-12-23): draft. It covers the 229 functions reviewed so far, cloth dynamics, Swift
collision, out of 1,339. A first web version exists in [`web/`](web/README.md): hands that pull a
square cloth, in WebAssembly in the page, or with CUDA on a server. Everything marked *proposed* can still change,
see [Open questions](#open-questions).

## Target

Decided:

- The UI is also available as a web UI: HTML, CSS, TypeScript, React, three.js, with a Node.js
  backend.
- It comes in two editions, made from the same code:
  - **Static:** no server at all, everything runs in the browser with WebAssembly. It can be
    deployed on GitHub Pages.
  - **Client and server:** the 3D algorithms run with CUDA on more capable hardware.
- Every 3D algorithm therefore exists in both WebAssembly and CUDA. None is written in TypeScript:
  three.js only draws. This includes the small ones, such as computing normals or finding the
  vertex under the mouse.
- The WebAssembly is partially handwritten, for the parts that must be very optimized.
- The project is split into microservices, with optimized serialization at each boundary: frontend
  to WebAssembly, frontend to backend, and backend to CUDA.
- The web UI is for manipulating cloth with several hands, on a static body. The animated character
  is not needed there. Interactive does not mean real time: the user prepares a manipulation, a
  solver computes it, and the UI plays the states as they arrive, see
  [Manipulations](#manipulations).
- The command line survives the desktop UI, and can be improved.
- There is one user: no accounts and no user management.
- Both solvers are kept, Swift and Quality.
- The desktop UI is kept but deprecated. Its files are to be moved to a folder that can simply be
  deleted later, see [Desktop UI](#desktop-ui).
- The garment generator counts as a 3D algorithm, and is to be ported and improved too. Cloth
  simulation comes first: the current garments are placeholders.
- Desktop browsers only.
- WebAssembly and CUDA are behind one common interface, and the server is optional: see
  [`web/docs/interface.md`](web/docs/interface.md).
- The UI reuses general widgets (menus, dialogs, toolbars, panels). What goes in it is decided tool by
  tool and option by option, while XRTailor's own UI is reviewed: nothing is copied by default.
- The WebAssembly solver starts from the cloth-wasm project, an earlier experiment.
- Node.js always runs in a Docker container, never with the version installed on the host.

## Services (proposed)

```
Browser                                       Server
+----------------------------------+          +-----------------+         +-------------------+
| UI thread          Worker        |          | gateway         |         | sim-cuda          |
| React, three.js <-> WebAssembly  | <------> | Node.js         | <-----> | C++ and CUDA      |
|                 B1  solver       |    B2    | sessions, files |   B3    |         B4 -> GPU |
+----------------------------------+          +-----------------+         +-------------------+
```

| Service | Language | Does | Does not |
|---|---|---|---|
| `web` | React, three.js | UI, drawing, preparing manipulations, playing states | Compute geometry |
| `solver-wasm` | C, and handwritten WAT if measurements justify it | Simulates in a Web Worker | Touch the page |
| `gateway` | Node.js | Serves `web`, runs simulations, passes states on | Look inside the geometry |
| `sim-cuda` | C++ and CUDA | Simulates on the GPU, without a window or OpenGL. **Decided:** a Node.js module inside the gateway, not a separate process | Know about HTTP or browsers |

`web` talks to `solver-wasm` and `sim-cuda` through one interface, with the same messages, so that
the user can switch between them and tests can compare them.

The static edition is `web` and `solver-wasm` alone. The gateway serves its own copy of the same
files and offers both. As there is no login, the gateway only accepts connections from the same
machine unless configured otherwise.

The command line is another client of the simulation: it runs the same manipulations, described in a
JSON file, and exports to Alembic or OBJ. This also gives tests that do not need a browser.

### What GitHub Pages imposes

- **No custom headers.** Browsers only allow `SharedArrayBuffer`, and so WebAssembly threads, on
  pages sent with the COOP and COEP headers, which GitHub Pages cannot send. A service worker can
  add them in the browser, at the cost of a reload on the first visit. The first version must
  therefore work with one thread and without shared memory. Threads come later, as an option.
- **Only static files.** Garments and the body are files prepared in advance. `Assets/` is ignored by
  git, so publishing has to generate them. Settings and results stay in the browser.
- **Served from a subfolder,** `/xrtailor/`, so all addresses must be relative.

## Manipulations

Decided:

1. The user grabs the cloth at some points, and gives each a target 3D position and a force.
2. The simulation runs in WebAssembly or with CUDA, and regularly sends the new state.
3. The UI plays the known states from the start, then loops. New states extend the loop as they
   arrive. The camera can be moved at any time.
4. A target may not be reached, because of the limits of the cloth: the force tells how much to pull.
   Points that reach their target react to the rest of the cloth too.
5. Hands never let go by themselves. At the end of a manipulation, those that reached their target
   keep holding, the others keep pulling, and this continues in the next manipulation.
6. Forces are in newtons, and the weight of the fabric per square meter is a setting.
7. A hand grabs a patch of cloth, as described in [Grabbing](#grabbing): a loose grip first, then a
   firm one that can turn.

The rest of this section is proposed.

### Grabbing

The hand is not an object in the simulation. A ball or fingers would push the cloth away while
closing on it, and could get stuck between the cloth and the body. Instead:

- **A grab is a patch of cloth:** the point clicked, and the vertices within a radius around it.
  The point is stored as a triangle and a position in it, so it does not depend on the mesh. With a
  radius of 0, the grab is that point alone.
- **The radius is measured along the cloth,** not through the air, so that the other side of a skirt
  or the next fold is not grabbed too.
- **The force pulls the average position of the patch,** weighted towards its center. The cloth can
  turn and drape freely around it, as if held between two fingertips.
- **The ball is only a handle,** drawn at the grab and at the target, to be dragged with the mouse.
  It touches nothing, so its placement cannot interfere. It may be drawn beside the cloth, joined to
  it by a line.
- **A target inside the body** is allowed, but the cloth stops at the surface. The UI warns about it.

Turning can be added later without changing this: a *firm* grip, where each vertex of the patch
keeps its place relative to the hand. Rotating the hand then rotates these places, and the cloth
follows, with the same limit on the force. In the UI, this is a rotation gizmo on the target.

Both grips were tested on the prototype cloth described below, grabbed at two inner points:

| Grip | Radius | Pull | Largest stretch | Tilt of the patch |
|---|--:|---|--:|--:|
| Loose, one point | 0 | 5 N, reachable | 0.7% | – |
| Loose, average of 9 vertices | 7.5 cm | 5 N, reachable | 0.3% | 72°, follows the cloth |
| Firm, 9 vertices | 7.5 cm | 5 N, reachable | 0.2% | 0°, imposed by the hand |
| Loose, one point | 0 | 20 N, too far | 1.9% | – |
| Loose, average of 9 vertices | 7.5 cm | 20 N, too far | 2.2% | 34° |
| Firm, 9 vertices | 7.5 cm | 20 N, too far | 2.2% | 33° |

A larger patch does not stretch the cloth less when the pull is strong. Its benefits are the control
of the orientation, and a grab that does not depend on the size of the triangles.

### Pulling with a limited force

Each grab is one constraint towards its target, solved with the others (XPBD), whose total impulse in
a substep is limited to `force * dt`. It uses only the force it needs:
a point that reached its target is held there, and gives way if the cloth pulls harder. The target
moves from the current position of the grab to its final position at a limited speed, in a straight line, because
a sudden pull would shake the cloth.

Tested with a prototype outside the repository: a 60 cm square of 300 g, held by its top edge and
pulled by two corners, 10 iterations unless noted.

| Pull | Target | Distance left | Force used | Largest stretch |
|---|---|--:|--:|--:|
| Up to 5 N | Reachable | 0.0 cm | 1.2 N | 0.7% |
| Up to 5 N | Too far | 47.7 cm | 5 N | 1.9% |
| Up to 20 N | Too far | 46.8 cm | 20 N | 4.7% |
| Up to 20 N, 40 iterations | Too far | 47.7 cm | 20 N | 1.5% |
| Up to 100 N | Too far | 44.3 cm | 100 N | 12.5% |
| Position imposed, as `MouseGrabber` does | Too far | 0 cm | – | 297% |

So the current method cannot be kept, and a strong pull needs more iterations.

A force only means something if masses do. Every vertex weighs 1 kg by default, whatever the size of
the mesh, so the skirt weighs 4.6 tonnes. The mass of a vertex must come from the weight of the
fabric per square meter and the area around the vertex.

### Life of a manipulation

- **Request:** the start state, the point, radius, target and force of each hand, the solver and its
  settings. Hands already holding are included with their target and force, until the user changes
  or releases them.
- **States:** numbered, each with its simulated time, 30 per simulated second. The UI interpolates
  between them.
- **End:** when the cloth is almost still, even if some targets are not reached, after a maximum
  simulated time, or when the user cancels. The solver reports for each hand whether the target was
  reached, the distance left and the force used.
- **Then,** the user adjusts the request and runs it again from the same start, or starts the next
  one from the last state. Any state can be a start, with the cloth at rest and the hands of that
  time. The list of manipulations is also the undo history, and can be saved.

Playing follows the simulated time, not the speed of the solver.

## Boundaries (proposed)

The rule is one binary layout everywhere, so that crossing a boundary is at most a copy of bytes
and never a conversion.

| | Boundary | Transport | Copies per state |
|---|---|---|---|
| B1 | UI thread to WebAssembly | Positions copied to a buffer that is transferred to the UI thread | One |
| B2 | Browser to gateway | **Decided:** a WebSocket, with binary messages | Network |
| B3 | Gateway to `sim-cuda` | **Decided:** a Node.js binding, so a function call in the same process | One |
| B4 | `sim-cuda` to the GPU | One transfer of positions to pinned memory, only for the states sent | One |

- **Vertex layout:** 3 little-endian 32-bit floats, `x, y, z`. An earlier version of this document
  added the inverse mass, to fill a SIMD register. It never changes during a run, so there is no reason
  to send it. Each solver is free to use another layout inside.
- **Topology is sent once,** when a cloth is loaded: triangles, constraints, colors. States only
  contain positions.
- **Normals are not sent,** they are computed on the client in WebAssembly, for both editions. So is
  finding the point of the cloth under the mouse.
- **Requests** (manipulations, settings, cancel) are rare and small, so JSON is enough.
- **No state is dropped,** as they are all played. If the connection is lost, the run is lost too:
  keeping it on the server can be added if that happens in practice.
- **The Worker pauses between steps** to receive a cancellation.

For the skirt of the glTF example (4,628 vertices), a state is 56 kB. A manipulation of 5 simulated
seconds is 150 states, so 8 MB, which the browser can keep in memory.

## What the audited code tells us

### The problems to solve first

1. **Data is reached through pointers.** Every kernel takes `Node**`, a list of pointers to 96-byte
   nodes in GPU memory. Pointers cannot be sent to another process, and the 16 useful bytes are
   mixed with others. Nodes must become separate arrays with the vertex layout above, for `x0`, `x`
   and `v`. All the kernels are affected. The CUDA backend copies to and from
   the current layout, so the conversion is now only a matter of speed.
2. **One simulation per process.** `d_params` and `h_params` are global variables, and so are
   `Global::sim_params` and `Global::sim_config`. With one user this is acceptable for `sim-cuda`.
   The code shared with WebAssembly should still receive the parameters as an argument.
3. **Memory is reserved for a million elements of each kind,** in `MemoryPool`: 224 MB per process,
   whatever the size of the cloth. Acceptable on the GPU, but far too much for a browser tab.
4. **The desktop simulation needs a window.** `PhysicsMesh` writes its result to an OpenGL buffer, so even
   headless runs need an X server. The CUDA backend of the web version doesn't: it uses the same
   classes, but reads the positions back instead.
5. **The preparation depends on vcglib,** through `Mesh`: `GenerateBendingElements`,
   `PrepareBasicStretchData` and `BuildEFAdjacency`.

Points 3 to 5 involve code that has been read but not audited yet.

### Measured performance

Skirt example on the RTX A1000 laptop GPU, Swift solver, 8 substeps of 10 iterations:

- 20 to 29 frames per second, so 34 to 49 ms per frame. A frame is 1/60 s of simulated time, so 5
  simulated seconds take 10 to 15 s.
- 13,632 stretch constraints in 7 colors, and 13,380 bend constraints in 13 colors.
- This makes about 2,300 kernel launches per frame, 20 of the 29 in each iteration being for colors.
- For each color, `SolveStretch_Kernel` and `SolveBend_Kernel` go through *all* the constraints and
  skip those of the other colors. Sorting the constraints by color once would avoid it, and
  WebAssembly needs that order anyway.

WebAssembly, measured with the first web version, on one thread: a square of 1,681 vertices with
bending, stretch, self-collision and contact takes about 85 ms for 1/30 s of simulated time, with
20 substeps of 10 iterations. A manipulation of 3 to 4 simulated seconds takes 5 to 10 s.

On the same scenes, CUDA takes about 18 ms on the RTX A1000 laptop GPU, 4 to 5 times less.

With 5 iterations, stretch alone took about 13 ms out of 60 to 85. It was to be the first part written by hand, but even an
instant version would save less than a quarter of the time. Self-collision, contact and bending are to
be profiled first.

### What a static body simplifies

- The BVH of the body can be built once. `SimulateSwift` currently interpolates the body and refits
  its BVH 20 times per frame, because the body may move.
- The bindings to the character are not needed.
- Friction matters more: collision with the mesh had none in the Swift solver, so cloth that was put
  down on the body slid off. It is added, for a body that does not move.

### What differs in WebAssembly

- **Colors stay useful.** One thread could solve the constraints in any order, but constraints of the
  same color share no vertex, so SIMD can solve 4 at once and several threads can share a color.
- **No atomic addition of floats.** Colored constraints do not need it. `SolveEEDCD_Kernel`, which
  accumulates corrections, needs one buffer per thread.
- **No `acos`.** `SolveBend_Kernel` needs an approximation written for SIMD.
- **Neighbors are stored for the GPU:** `CollideParticles_Kernel` reads the neighbors of a vertex
  `num_particles` apart. A CPU wants them side by side.
- **Results will not be identical.** The CUDA version already varies between runs, so tests must
  compare with a tolerance: distances, stretch, depth of penetration.

## Fate of the audited functions (proposed)

Everything that is ported ends up in both CUDA and WebAssembly.

- **Swift**: needed for the first version, with the Swift solver.
- **Quality**: same, for the Quality solver, ported after Swift.
- **Prepare**: runs once per cloth, for both solvers. Both versions produce the same topology format.
- **Later**: not needed for the first versions.
- **Not ported**: stays where it is. This does not decide its deletion.

In the last column, *handwritten* marks the candidates for handwritten WebAssembly. The rest is C++
compiled to WebAssembly. Each candidate is first compiled from C++, and only rewritten by hand if
measurements show that it is worth it.

| Functions | Fate | Notes | WebAssembly |
|---|---|---|---|
| `SolveStretch`, `StretchSolver` | Swift | Sort by color. Drop `prev` and `sor`, which are not used | Handwritten |
| `SolveBend`, `BendSolver` | Swift | Sort by color. `acos` to approximate | Handwritten |
| `PredictPositions`, `Finalize`, `ApplyDeltas` | Swift | The first two also used by Quality. Independent vertices, the easiest to start with. `MAX_SPEED` is to be applied or removed | Handwritten |
| `CollideParticles`, `ComputeFriction` | Swift | Needs the spatial hash, not audited | Handwritten |
| `CollideSDF`, `SDFCollider` (`ComputeSDF`, `sgn`, `VelocityAt`) | Swift | Also used by Quality. Already compiles for CPU and GPU. `VelocityAt` can wait, as nothing moves | C++ |
| `VFConstraint` (`GenerateVF_DCD`, `SolveVFDCD`) | Swift | Used by the CUDA backend, with friction. The 1 mm distance should be a setting | C++, then measure |
| `EEConstraint` (`GenerateEE_DCD`, `SolveEEDCD`) | Swift | Same. Probably the most expensive search | C++, then measure |
| `RTConstraint` (`GenerateVFCCD`, `SolveVFCCD`) | Swift | Same | C++, then measure |
| `SolveGeodesicLRA` | Swift | Also used by Quality. Group by attached vertex, which also removes its race | C++ |
| `SetSimulationParams` | Swift | Replaced by a block of parameters per session | C++ |
| `updateX`, `UpdateX`, `InitializePositions` | Prepare | Applies a transform once | C++ |
| `GenerateBendingElements`, `PrepareBasicStretchData`, `BuildEFAdjacency` | Prepare | On the CPU with vcglib today, so both versions are to be written, with a small edge table | C++ |
| `SetupGraphColoring` (stretch and bend), `BuildVFAdjacency`, `BuildDeviceVFAdjacency`, `BuildDeviceEFAdjacency` | Prepare | The CUDA versions mostly exist. Only depends on the topology | C++ |
| New: pull with a limited force | Swift | Also for Quality. See [Manipulations](#manipulations) | C++ |
| `BindingConstraint` | Later | Only for the character. Has no notion of force, so not suited to grabbing | C++ |
| `BVH`, `Bounds` | Swift | Exist in both, with different trees. A static body only needs `Construct` and one `RefitMidstep` | C++ |
| Triangle tests | Swift | Exist in both. Fixed thresholds removed from the CUDA ones | C++ |
| `QueryDevice`, `QueryNearestBarycentricClothToObstacle` | Later | Prepares the bindings to the character. Only for the character | C++ |
| `Collider` (`Start`, `FixedUpdate`) | Later | Shapes do not move for now | None |
| `SolveStrain`, `ComputeStrainCorrection`, `StrainSolver::Solve` | Quality | Per triangle, with 2D matrices. Sort by color | Handwritten |
| `SolveIsometricBending`, `IsometricBendingSolver::Solve` | Quality | Uses a 4 by 4 matrix per constraint and no `acos`, so suits SIMD better than `SolveBend`. Sort by color | Handwritten |
| `InitStrain`, `ComputeStrainMeta`, `InitIsometricBending`, `ComputeHessianEnergy`, `UpdateVertices`, coloring and other functions of `FEMSolver.cu` | Prepare | Only for Quality | C++ |
| `UpdatePredicted`, `SetupNodes`, `FinalizeNodes`, `SolveEuclideanLRA`, `ComputeHessian`, first `BuildVFAdjacency`, CPU versions in `Collider`, empty constructors of `Constraint.cuh` | Not ported | Unused | None |

### Sharing the code

The bodies of the kernels are plain C++ with glm. *Proposed:* move the mathematics of each kernel
to headers marked `__host__ __device__`, as `SDFCollider` already is. nvcc and Clang compile the
same source, the loops around it stay specific to each platform, and a bug such as the one fixed in
`SolveBend_Kernel` is only fixed once. Handwritten WebAssembly is tested against that source.

### Quality solver

Of this solver, only the internal forces of the cloth are audited. Its collision code (`impact_zone`,
`icm`, `repulsion`) is not, and a quick look shows that it is the harder part to port:

- It relies on Thrust for sorting, sums and filtering lists of variable size: 43 lines of
  `impact_zone` call it. WebAssembly needs its own versions.
- It searches intersections of the cloth with itself, so the BVH is needed for the cloth too.

## Desktop UI

The desktop UI is deprecated: it keeps working, but gets no new features. The aim is one folder,
*proposed:* `deprecated/desktop-ui/`, that can be deleted together with one block of
`CMakeLists.txt`.

Moving the files is not enough today, as the simulation depends on the UI:

- 18 files outside the UI folders include its headers. Through `core/Common.hpp`, almost everything
  includes OpenGL, GLFW and ImGui.
- `SimParams`, in the same file, draws its own sliders with ImGui.
- `ClothSolverBase` and `Collider` are `Component`s of the UI scene, and the solver contains a
  `MouseGrabber`.
- `PhysicsMesh` and `Mesh` own OpenGL buffers.

Steps, the program being built and run after each:

1. Move the ImGui functions of `SimParams` to the GUI, and remove the OpenGL, GLFW and ImGui includes
   from `Common.hpp`.
2. Let the simulation write its results to plain memory. The UI copies them to OpenGL.
3. Take the solvers and `Collider` out of the scene: the UI calls them through a small interface, the
   same one that `sim-cuda` will use.
4. Move `runtime/gui`, `rendering`, `input`, `engine`, `scene`, `resources`, `shaders/`, the scenes of
   `pipeline/`, and the libraries ImGui, glad and GLFW to the folder.
5. Check that the simulation builds with the folder deleted.

Loading files (`runtime/mesh`), the glTF character (`runtime/rag_doll`) and exporting
(`runtime/export`) are not UI and stay. `languages.md` refers to paths of its reference commit, so it
will need a note about the move.

## Development tools

- **Node.js:** the official image `node:24-slim`. Its Node.js 24 accepts WebAssembly SIMD and shared
  memory, so the solver can be tested there without a browser.
- **WebAssembly:** the `xrtailor-web` image, with Node.js, Clang and WABT. Emscripten is not needed.
  `scripts/web.sh` runs everything in it.
- **CUDA:** the existing `xrtailor-build` image.

## Order of work (proposed)

Done: a hanging square pulled by several hands, with the states played while they arrive, in the page
or with CUDA on the server.

1. Continue the review with what both solvers need: `SpatialHashGPU`, graph coloring, then
   `PhysicsMesh` and `MemoryPool`.
2. Load other garments and bodies in the web UI, which only offers one skirt on one body.
3. Publish the static edition on GitHub Pages.
4. Separate the simulation from the desktop UI, and move the latter to its folder.
5. Replace `Node**` by separate arrays in CUDA, and sort the constraints by color.
6. Find why some cloth never comes to rest on the body with CUDA, such as a skirt with its hem lifted.
7. Make WebAssembly faster on the body: a state of the skirt takes about 0.65 s, against 0.06 s with CUDA.
8. Compare the Quality techniques, which exist in WebAssembly (FEM strain, isometric bending, impact
   zones, untangling), with the CUDA ones once those are audited.
9. The firm grip, which can turn.
10. The garment generator.

The desktop program keeps working throughout.

Known gaps of the web version: merging the vertices of a mesh and checking a scene are small geometry
computations still written in TypeScript (`protocol/src/mesh.ts`), and there are no threads.

## Open questions

None at the moment.
