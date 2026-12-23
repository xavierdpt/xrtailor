# Languages

> **The information below is as of commit `30769556613629c016ab16b743212b75018a9d40`**
> (measured on 2026-12-22). Later changes to the code are not reflected.

## What goes here, and what goes in `reviewed/`

- **Here: everything that remains to be done.** The functions to review, and the [to-do list](#to-do): bugs that are not
  fixed, suspicions, and decisions to take, including for functions already reviewed.
- **In [`reviewed/`](reviewed/README.md): only what is done.** What the functions do, the bugs fixed, and the
  conclusions. Nothing there should wait for someone to act.

## What to watch for when looking for bugs

**Cloth must come to rest.** Real cloth loses energy, through damping and friction, so with nothing moving
around it, it must reach a final position. If it keeps moving, the solver adds energy, and that is a bug to
find, not something to hide with more damping. The solver moves vertices, then takes their speed from that
movement, so any correction that should not be there becomes speed. Look for:

- two constraints that disagree, and undo each other's work at each step;
- contacts that appear and disappear from one step to the next, or change direction;
- results that are kept too long, such as neighbors or contacts searched only every few steps;
- corrections that are too large, or counted several times for the same vertex;
- vertices pushed out of something in one step, and so thrown away;
- too few iterations: the error that is left moves the cloth;
- rounding errors, which grow when the steps are short.

To find the cause, simulate until the cloth should be at rest, measure the speed that is left, and remove one
constraint at a time. Compare many cloths: with CUDA, the same scene gave 41 and then 7 mm/s in two runs, so
a single case proves nothing.

**Other patterns that were real bugs here:**

- fixed thresholds compared with areas or squared lengths, which are only right for objects of about 1 m;
- a distance compared with a squared distance;
- divisions by zero in exact cases: a vertex on the surface, at the center, or a flat cloth;
- code that only handles the last cloth, a single obstacle, or a scale of 1;
- settings that are read but never used;
- memory that is not freed when the size of the cloth changes.

## To do

What was found in the code already reviewed, and is not done. Remove a point once it is done, and write the
conclusion in the document of `reviewed/`.

### Cloth that never comes to rest

With CUDA and the Swift solver, a skirt on a body with its hem lifted was still moving
after 20 s of simulation. The cause is unknown. To take up again with
`SpatialHashGPU.cu`. What was measured:

| Case | What was changed | Speed left |
|---|---|---|
| Hem lifted, 5 to 7 s, average of all vertices, one run each | Nothing | 1.0 mm/s |
| | Without self-collision | 0.2 mm/s |
| | Without friction on the body | 0.5 mm/s |
| | Without the body | 7.0 mm/s |
| | Without bending | 10.3 mm/s |
| | 20 iterations instead of 10 | 6.1 mm/s |
| 8 crumpled squares on the floor, 7 to 9 s, median of the 8 (and worst) | Nothing | 0.9 mm/s (74) |
| | Without friction between layers | 0.7 mm/s (4) |
| | Friction between layers corrected, and equal pushes (below) | 3.2 mm/s (6) |
| | Equal pushes, without that friction | 1.0 mm/s (15) |
| | WebAssembly instead of CUDA | 2.4 mm/s (18) |

Two real defects of self-collision were found on the way, but correcting them did not bring the cloth to rest, so
neither is the main cause, and the code was left as it is:

- the friction between layers is only right for vertices of 1 kg (`CollideParticles_Kernel`). Its limit is computed
  before multiplying by the inverse mass, and the result is multiplied after: with light vertices, a small sliding is
  reversed instead of stopped;
- each vertex averages its corrections by its own number of contacts, so two vertices that push each other do
  not move by equal and opposite amounts, and the cloth can push itself.

Not tested yet: the contacts with the body, which are searched every 5 iterations, those between edges, whose
direction comes from a single triangle, and neighbors that are ignored because they start close.

### Bugs to fix

- **`CollideSDF_Kernel`**: a very fast vertex jumps over a small sphere, as only its final position is checked.
  Confirmed by a test. The floor is not concerned.
- **`SolveGeodesicLRA_Kernel`**: with several attached vertices, two threads can move the same vertex at once, and one
  correction is lost until the next iteration. No visible effect in the examples.
- **`SolveEuclideanLRA`**: its call is commented out, so `GEODESIC_LRA: false` disables the attachments.
- **`QueryDeviceStackless`**: a search stops at 256 triangles without saying so.
- **`Merge`** (`BVH.cu`): rounds to single precision, even when the program is compiled in double precision.
- **`IsometricBendingSolver::AddCloth`**: copies the indices to the GPU one by one, which is slow for large meshes.

### Suspicions to test

- **`QueryNearestBarycentricClothToObstacle_Kernel`**: may read out of range when no triangle is found.
- **`InitAABBs_Kernel`** and `Bounds::Bounds`: a triangle reduced to a point may give NaN.
- **`SolveEEDCD_Kernel`**: only part of the correction is applied at each iteration, which may slow convergence.
- **`GetEdgeEdgeBarycentricCoordinates`**: fixed like its neighbor, but not tested. Unused.
- **`UnsignedVertexFaceDistance`**: its weights may have the wrong sign near the edges of the triangle. Unused.
- **`BuildDeviceEFAdjacency`**: confirm that it is needed, with `impact_zone` and `icm`.

### To decide

- **`MAX_SPEED`** is read but never applied: apply it, or remove it?
- **The distance of 1 mm** kept from the body (`SolveVFDCD_Kernel`, `SolveEEDCD_Kernel`) is a constant: make it a
  setting?
- **Moving shapes and bodies:** friction ignores their movement. `SDFCollider::VelocityAt` was meant for it, and is
  never called. Needed only if they move one day.
- **Unused functions** are marked "None: unused" in `reviewed/`: delete them, once the criteria are decided. Several
  have bugs, such as the CPU versions in `Collider`.
- **Unused variables and parameters** to clean up: `prev` and `sor` (`SolveStretch_Kernel`, `StretchSolver`), `buffer` and
  `hit` (`QueryNearestBarycentricClothToObstacle_Kernel`), `bvh_dev`, `object_rTris` and `dn` (`SolveEEDCD_Kernel`), `fn`
  (`SolveBinding_Kernel`), `velocity` (`Collider::FixedUpdate`).

## Stated objective

- **Main focus:** cloth simulation, and collision detection with a static mesh.
- **Also of interest:** interactive manipulation of the cloth, to simulate grabbing it and moving it
  around with multiple simulated hands, and so reposition it interactively. This does not have to be
  in real time, see [Manipulations](rearchitecture.md#manipulations).

## Review in progress

Every function is reviewed against this objective, to decide what is useful and what can be deleted.
The criteria for deletion are not decided yet.

**The list of functions below gets smaller as we go.** Once all the functions of a
source file are reviewed, its section moves from [Functions by file](#functions-by-file) to a document of
[`reviewed/`](reviewed/README.md), organized by topic, with a summary at the top.

Reviewing is not only reading. For each topic, we also:

- test what looks like a bug, and fix it in XRTailor when it is one. What needs a longer investigation goes in the
  [to-do list](#to-do), with the data collected;
- check if the WebAssembly solver has the same problem, or lacks something that the CUDA code does well;
- connect what the CUDA backend of the web version can use;
- decide together what the browser UI should offer of it, option by option;
- update [`rearchitecture.md`](rearchitecture.md).

## About this document

Which languages the project uses, in which files, with lines of code, and the functions that are not
reviewed yet. The figures below still cover the whole project, as of the commit above.

This document is edited by hand. `tools/code_stats.py` prints up-to-date figures to compare with it,
and never changes it.

XRTailor's own code is 22,858 lines and 1,339 functions in 258 files. By lines of code, it is
60% CUDA C++ and 33% C++; everything else is about 7%. The third-party code copied into the
repository is counted separately, because it is several times larger.

## Summary

| Language | Where | Files | Code | Comments | Blank | Total lines | Functions |
|---|---|--:|--:|--:|--:|--:|--:|
| CUDA C++ | `.cu`, `.cuh` in `xrtailor/` | 121 | 13,737 | 514 | 3,791 | 18,042 | 823 |
| C++ | `.cpp`, `.hpp`, `.h` in `xrtailor/` | 110 | 7,433 | 380 | 1,877 | 9,690 | 432 |
| Python | `tools/`, `docs/en/source/conf.py` | 9 | 864 | 93 | 150 | 1,107 | 51 |
| GLSL | `xrtailor/shaders/` | 9 | 400 | 53 | 87 | 540 | 28 |
| CMake | `CMakeLists.txt`, `scripts/cxx17.cmake` | 2 | 194 | 7 | 38 | 239 | 1 |
| Shell | `scripts/` | 4 | 175 | 39 | 35 | 249 | 4 |
| Dockerfile | `Dockerfile`, `docker/` | 2 | 28 | 8 | 8 | 44 | – |
| Batch | `docs/en/make.bat` | 1 | 27 | 0 | 8 | 35 | – |
| **Total, code** | | **258** | **22,858** | **1,094** | **5,994** | **29,946** | **1,339** |
| JSON | `examples/` | 7 | 311 | 0 | 0 | 311 | – |
| YAML | `.readthedocs.yaml` | 1 | 12 | 0 | 4 | 16 | – |
| Markdown | root, `docs/en/`, `.github/` | 20 | 1,901 | 0 | 821 | 2,722 | – |

- 208 of the CUDA C++ functions are kernels (`__global__`), which the CPU launches on the GPU.
- `LineRenderer.cpp` and `PointRenderer.cpp`, in `xrtailor/src/runtime/rendering/`, also contain
  small GLSL shaders as strings. They are counted as C++.
- `xrtailor/include/xrtailor/core/Version.hpp` is generated by CMake from `Version.hpp.in`.
  Both are counted.

## How it was counted

- Only files tracked by git, so not `build/`, `install/`, `output/` or `Assets/`. Not counted:
  licenses, images, 3D models (`.obj`, `.glb`), `requirements.txt`, `imgui.ini`, dotfiles other
  than `.readthedocs.yaml`, and this document.
- **Code** is the lines that are neither blank nor only a comment. Python docstrings are comments.
- **Functions** are definitions with a body, including methods, constructors and nested functions.
  Declarations, `= default`, lambdas and macros are not counted. For CMake, macros are counted.
- C++, CUDA C++, GLSL and Python were parsed with tree-sitter. For the project's C++, CUDA C++
  and GLSL, the function counts were checked with a second, independent counter, and the few
  differences were resolved by hand.

## Third-party code

### Copied into the repository

Function counts are approximate here: the parser does not fully understand some of the macros, and
the two counters differ by about 3% in total, mostly in `imgui_demo.cpp` and `json.hpp`.

| Library | Language | File | Code | Total lines | Functions |
|---|---|---|--:|--:|--:|
| cuda | CUDA C++ | `helper_math.h` | 1,263 | 1,453 | 281 |
| cuda | C++ | `helper_cuda.h` | 675 | 951 | 20 |
| cuda | C++ | `helper_string.h` | 388 | 683 | 8 |
| glad | C | `include/glad/glad.h` | 2,093 | 2,129 | 0 |
| glad | C | `src/glad.c` | 1,069 | 1,140 | 24 |
| glad | C | `include/KHR/khrplatform.h` | 117 | 311 | 0 |
| imgui | C++ | `imgui.cpp` | 9,779 | 13,444 | 580 |
| imgui | C++ | `imgui_demo.cpp` | 6,414 | 7,969 | 73 |
| imgui | C++ | `imgui_widgets.cpp` | 6,342 | 8,394 | 250 |
| imgui | C | `imstb_truetype.h` | 3,485 | 5,085 | 144 |
| imgui | C++ | `imgui_draw.cpp` | 3,321 | 4,162 | 145 |
| imgui | C++ | `imgui_tables.cpp` | 2,729 | 4,068 | 97 |
| imgui | C++ | `imgui_internal.h` | 2,292 | 2,975 | 284 |
| imgui | C++ | `imgui.h` | 1,994 | 3,065 | 149 |
| imgui | C | `imstb_textedit.h` | 818 | 1,447 | 30 |
| imgui | C++ | `imgui_impl_opengl3_loader.h` | 664 | 786 | 15 |
| imgui | C++ | `imgui_impl_opengl3.cpp` | 632 | 871 | 15 |
| imgui | C++ | `imgui_impl_glfw.cpp` | 507 | 662 | 28 |
| imgui | C | `imstb_rectpack.h` | 324 | 627 | 9 |
| imgui | C++ | `imgui_stdlib.cpp` | 55 | 72 | 4 |
| imgui | C++ | `imgui_impl_opengl3.h` | 22 | 55 | 0 |
| imgui | C++ | `imgui_impl_glfw.h` | 19 | 46 | 0 |
| imgui | C++ | `imgui_stdlib.h` | 8 | 18 | 0 |
| imgui | C++ | `imconfig.h` | 1 | 125 | 0 |
| tinygltf | C++ | `json.hpp` | 15,624 | 26,771 | 684 |
| tinygltf | C++ | `tiny_gltf.h` | 6,842 | 8,733 | 249 |
| tinygltf | C | `stb_image.h` | 5,853 | 8,007 | 233 |
| tinygltf | C | `stb_image_write.h` | 1,242 | 1,724 | 49 |
| **Total** | | 28 files | **74,572** | **105,773** | **3,371** |

### Git submodules

Separate repositories, not counted: alembic, cxxopts, glfw, glm, imath, jsoncpp, spdlog and vcglib,
all in `3rd_party/`. They are C++ libraries, except glfw, which is C.

## Files by language

### CUDA C++

Paths are relative to `xrtailor/`.

| File | Code | Total lines | Functions | Of which kernels |
|---|--:|--:|--:|--:|
| `include/xrtailor/core/Common.cuh` | 48 | 59 | 1 | 0 |
| `include/xrtailor/core/DeviceHelper.cuh` | 52 | 71 | 10 | 0 |
| `include/xrtailor/core/Scalar.cuh` | 10 | 12 | 0 | 0 |
| `include/xrtailor/math/BasicPrimitiveTests.cuh` | 40 | 74 | 0 | 0 |
| `include/xrtailor/math/MathFunctions.cuh` | 75 | 105 | 12 | 0 |
| `include/xrtailor/math/Quaternion.cuh` | 52 | 105 | 1 | 0 |
| `include/xrtailor/math/Transform3x3.cuh` | 25 | 42 | 8 | 0 |
| `include/xrtailor/memory/Edge.cuh` | 20 | 34 | 0 | 0 |
| `include/xrtailor/memory/Face.cuh` | 26 | 43 | 0 | 0 |
| `include/xrtailor/memory/MemoryPool.cuh` | 62 | 102 | 0 | 0 |
| `include/xrtailor/memory/Node.cuh` | 16 | 25 | 0 | 0 |
| `include/xrtailor/memory/Pair.cuh` | 33 | 47 | 5 | 0 |
| `include/xrtailor/memory/RenderableVertex.cuh` | 11 | 16 | 0 | 0 |
| `include/xrtailor/physics/ClothSolverHelper.cuh` | 38 | 60 | 0 | 0 |
| `include/xrtailor/physics/PhysicsMesh.cuh` | 96 | 161 | 0 | 0 |
| `include/xrtailor/physics/PhysicsMeshHelper.cuh` | 27 | 41 | 0 | 0 |
| `include/xrtailor/physics/broad_phase/Bounds.cuh` | 29 | 60 | 0 | 0 |
| `include/xrtailor/physics/broad_phase/Primitive.cuh` | 10 | 12 | 0 | 0 |
| `include/xrtailor/physics/broad_phase/lbvh/BVH.cuh` | 114 | 154 | 0 | 0 |
| `include/xrtailor/physics/broad_phase/lbvh/BVHHelper.cuh` | 17 | 30 | 0 | 0 |
| `include/xrtailor/physics/broad_phase/spatial_hash/SpatialHashGPU.cuh` | 30 | 39 | 0 | 0 |
| `include/xrtailor/physics/dynamics/BasicConstraint.cuh` | 22 | 27 | 0 | 0 |
| `include/xrtailor/physics/dynamics/BasicSolver.cuh` | 41 | 57 | 0 | 0 |
| `include/xrtailor/physics/dynamics/BasicSolverHelper.cuh` | 11 | 16 | 0 | 0 |
| `include/xrtailor/physics/dynamics/BindingConstraint.cuh` | 33 | 44 | 0 | 0 |
| `include/xrtailor/physics/dynamics/FEMConstraint.cuh` | 27 | 32 | 0 | 0 |
| `include/xrtailor/physics/dynamics/FEMHelper.cuh` | 18 | 25 | 0 | 0 |
| `include/xrtailor/physics/dynamics/FEMSolver.cuh` | 36 | 51 | 0 | 0 |
| `include/xrtailor/physics/dynamics/LongRangeAttachments.cuh` | 16 | 21 | 0 | 0 |
| `include/xrtailor/physics/graph_coloring/Base.cuh` | 40 | 52 | 2 | 0 |
| `include/xrtailor/physics/graph_coloring/Defs.cuh` | 6 | 9 | 0 | 0 |
| `include/xrtailor/physics/graph_coloring/GraphColoringHelper.cuh` | 18 | 24 | 0 | 0 |
| `include/xrtailor/physics/graph_coloring/impl/BendColoring.cuh` | 11 | 16 | 1 | 0 |
| `include/xrtailor/physics/graph_coloring/impl/FEMIsometricBending.cuh` | 11 | 16 | 1 | 0 |
| `include/xrtailor/physics/graph_coloring/impl/FEMStrainColoring.cuh` | 11 | 16 | 1 | 0 |
| `include/xrtailor/physics/graph_coloring/impl/MeshColoring.cuh` | 23 | 34 | 1 | 0 |
| `include/xrtailor/physics/graph_coloring/impl/StretchColoring.cuh` | 11 | 16 | 1 | 0 |
| `include/xrtailor/physics/icm/GlobalIntersectionAnalysis.cuh` | 29 | 40 | 0 | 0 |
| `include/xrtailor/physics/icm/GlobalIntersectionAnalysisHelper.cuh` | 18 | 24 | 0 | 0 |
| `include/xrtailor/physics/icm/IntersectionContourMinimization.cuh` | 33 | 48 | 0 | 0 |
| `include/xrtailor/physics/icm/IntersectionContourMinimizationHelper.cuh` | 28 | 35 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/Entry.cuh` | 12 | 16 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/Impact.cuh` | 26 | 31 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ImpactHelper.cuh` | 49 | 74 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ImpactZone.cuh` | 29 | 46 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ImpactZoneHelper.cuh` | 51 | 64 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ImpactZoneOptimizer.cuh` | 29 | 42 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/Optimizer.cuh` | 37 | 54 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ParallelImpactZoneOptimizer.cuh` | 35 | 47 | 0 | 0 |
| `include/xrtailor/physics/impact_zone/ParallelOptimizer.cuh` | 68 | 93 | 0 | 0 |
| `include/xrtailor/physics/pbd_collision/Constraint.cuh` | 48 | 73 | 3 | 0 |
| `include/xrtailor/physics/pbd_collision/Contact.cuh` | 20 | 26 | 0 | 0 |
| `include/xrtailor/physics/predictive_contact/Constraint.cuh` | 25 | 47 | 0 | 0 |
| `include/xrtailor/physics/predictive_contact/Solver.cuh` | 57 | 79 | 0 | 0 |
| `include/xrtailor/physics/representative_triangle/RTriangle.cuh` | 21 | 49 | 0 | 0 |
| `include/xrtailor/physics/repulsion/ImminentRepulsion.cuh` | 24 | 34 | 0 | 0 |
| `include/xrtailor/physics/repulsion/ImminentRepulsionHelper.cuh` | 9 | 16 | 0 | 0 |
| `include/xrtailor/physics/repulsion/Impulse.cuh` | 20 | 27 | 0 | 0 |
| `include/xrtailor/physics/repulsion/PBDRepulsion.cuh` | 28 | 42 | 0 | 0 |
| `include/xrtailor/physics/repulsion/Proximity.cuh` | 49 | 69 | 0 | 0 |
| `include/xrtailor/physics/repulsion/RepulsionSolver.cuh` | 21 | 32 | 0 | 0 |
| `include/xrtailor/physics/sdf/SDFCollider.cuh` | 84 | 99 | 4 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/GLTFHelper.cuh` | 18 | 24 | 0 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/GLTFLoader.cuh` | 94 | 131 | 0 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/GltfFunc.cuh` | 74 | 97 | 0 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/JointInfo.cuh` | 113 | 175 | 0 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/SkinInfo.cuh` | 32 | 48 | 0 | 0 |
| `src/core/DeviceHelper.cu` | 31 | 37 | 4 | 0 |
| `src/math/BasicPrimitiveTests.cu` | 388 | 493 | 13 | 0 |
| `src/math/MathFunctions.cu` | 129 | 153 | 15 | 0 |
| `src/math/Quaternion.cu` | 284 | 349 | 35 | 0 |
| `src/math/Transform3x3.cu` | 25 | 32 | 4 | 0 |
| `src/memory/Edge.cu` | 47 | 61 | 7 | 0 |
| `src/memory/Face.cu` | 64 | 78 | 11 | 0 |
| `src/memory/MemoryPool.cu` | 103 | 130 | 18 | 0 |
| `src/memory/Node.cu` | 16 | 22 | 4 | 0 |
| `src/memory/RenderableVertex.cu` | 4 | 7 | 1 | 0 |
| `src/physics/ClothSolverHelper.cu` | 319 | 400 | 30 | 12 |
| `src/physics/PhysicsMesh.cu` | 472 | 639 | 66 | 20 |
| `src/physics/PhysicsMeshHelper.cu` | 255 | 342 | 28 | 18 |
| `src/physics/broad_phase/Bounds.cu` | 174 | 215 | 20 | 0 |
| `src/physics/broad_phase/lbvh/BVH.cu` | 1,107 | 1,450 | 66 | 24 |
| `src/physics/broad_phase/lbvh/BVHHelper.cu` | 173 | 219 | 10 | 0 |
| `src/physics/broad_phase/spatial_hash/SpatialHashGPU.cu` | 161 | 200 | 12 | 4 |
| `src/physics/dynamics/BasicSolver.cu` | 117 | 137 | 10 | 0 |
| `src/physics/dynamics/BasicSolverHelper.cu` | 101 | 142 | 4 | 2 |
| `src/physics/dynamics/BindingConstraint.cu` | 73 | 102 | 7 | 2 |
| `src/physics/dynamics/FEMHelper.cu` | 307 | 397 | 12 | 4 |
| `src/physics/dynamics/FEMSolver.cu` | 87 | 105 | 10 | 0 |
| `src/physics/dynamics/LongRangeAttachments.cu` | 61 | 73 | 4 | 2 |
| `src/physics/graph_coloring/Base.cu` | 259 | 320 | 8 | 6 |
| `src/physics/graph_coloring/GraphColoringHelper.cu` | 34 | 40 | 2 | 1 |
| `src/physics/graph_coloring/impl/BendColoring.cu` | 43 | 53 | 1 | 0 |
| `src/physics/graph_coloring/impl/FEMIsometricBending.cu` | 30 | 38 | 1 | 0 |
| `src/physics/graph_coloring/impl/FEMStrainColoring.cu` | 51 | 62 | 2 | 1 |
| `src/physics/graph_coloring/impl/MeshColoring.cu` | 110 | 133 | 3 | 0 |
| `src/physics/graph_coloring/impl/StretchColoring.cu` | 49 | 59 | 2 | 1 |
| `src/physics/icm/GlobalIntersectionAnalysis.cu` | 221 | 293 | 13 | 4 |
| `src/physics/icm/IntersectionContourMinimization.cu` | 341 | 442 | 22 | 7 |
| `src/physics/impact_zone/Entry.cu` | 210 | 258 | 8 | 6 |
| `src/physics/impact_zone/Impact.cu` | 8 | 13 | 3 | 0 |
| `src/physics/impact_zone/ImpactHelper.cu` | 286 | 344 | 18 | 8 |
| `src/physics/impact_zone/ImpactZone.cu` | 67 | 88 | 13 | 1 |
| `src/physics/impact_zone/ImpactZoneHelper.cu` | 338 | 419 | 10 | 5 |
| `src/physics/impact_zone/ImpactZoneOptimizer.cu` | 165 | 219 | 15 | 9 |
| `src/physics/impact_zone/Optimizer.cu` | 209 | 296 | 18 | 9 |
| `src/physics/impact_zone/ParallelImpactZoneOptimizer.cu` | 433 | 531 | 24 | 14 |
| `src/physics/impact_zone/ParallelOptimizer.cu` | 727 | 899 | 34 | 18 |
| `src/physics/pbd_collision/PBDCollision.cu` | 244 | 318 | 18 | 6 |
| `src/physics/predictive_contact/Solver.cu` | 476 | 621 | 19 | 6 |
| `src/physics/representative_triangle/RTriangle.cu` | 82 | 102 | 9 | 1 |
| `src/physics/repulsion/ImminentRepulsion.cu` | 134 | 193 | 13 | 6 |
| `src/physics/repulsion/ImminentRepulsionHelper.cu` | 156 | 210 | 6 | 0 |
| `src/physics/repulsion/PBDRepulsion.cu` | 400 | 540 | 20 | 5 |
| `src/physics/repulsion/Proximity.cu` | 43 | 55 | 8 | 0 |
| `src/physics/repulsion/RepulsionSolver.cu` | 76 | 102 | 9 | 2 |
| `src/runtime/rag_doll/gltf/GLTFHelper.cu` | 134 | 169 | 6 | 3 |
| `src/runtime/rag_doll/gltf/GLTFLoader.cu` | 570 | 763 | 18 | 0 |
| `src/runtime/rag_doll/gltf/GltfFunc.cu` | 474 | 594 | 16 | 0 |
| `src/runtime/rag_doll/gltf/JointInfo.cu` | 461 | 578 | 35 | 1 |
| `src/runtime/rag_doll/gltf/SkinInfo.cu` | 61 | 77 | 7 | 0 |

### C++

Paths are relative to `xrtailor/`.

| File | Code | Total lines | Functions |
|---|--:|--:|--:|
| `include/xrtailor/config/Base.hpp` | 107 | 131 | 0 |
| `include/xrtailor/config/ClothConfigParser.hpp` | 18 | 24 | 0 |
| `include/xrtailor/config/EngineConfigParser.hpp` | 15 | 20 | 0 |
| `include/xrtailor/config/SimulationConfigParser.hpp` | 25 | 37 | 0 |
| `include/xrtailor/config/UniversalActorConfig.hpp` | 23 | 31 | 0 |
| `include/xrtailor/core/Common.hpp` | 139 | 199 | 5 |
| `include/xrtailor/core/ErrorDefs.hpp` | 21 | 29 | 0 |
| `include/xrtailor/core/Global.hpp` | 30 | 48 | 0 |
| `include/xrtailor/core/Precompiled.h` | 24 | 26 | 0 |
| `include/xrtailor/core/Scalar.hpp` | 45 | 49 | 0 |
| `include/xrtailor/core/Version.hpp` | 6 | 11 | 0 |
| `include/xrtailor/core/Version.hpp.in` | 7 | 11 | 0 |
| `include/xrtailor/physics/ClothSolverHelper.hpp` | 15 | 22 | 0 |
| `include/xrtailor/physics/DebugDrawingHelper.hpp` | 34 | 42 | 0 |
| `include/xrtailor/physics/impact_zone/Defs.hpp` | 2 | 8 | 0 |
| `include/xrtailor/physics/sdf/Collider.hpp` | 22 | 33 | 0 |
| `include/xrtailor/pipeline/base/ClothObjectBase.hpp` | 53 | 69 | 5 |
| `include/xrtailor/pipeline/base/ClothSolverBase.hpp` | 144 | 195 | 2 |
| `include/xrtailor/pipeline/base/ObstacleObjectBase.hpp` | 61 | 80 | 8 |
| `include/xrtailor/pipeline/impl/gltf/ActorConfig.hpp` | 23 | 30 | 0 |
| `include/xrtailor/pipeline/impl/gltf/ClothObject.hpp` | 45 | 61 | 3 |
| `include/xrtailor/pipeline/impl/gltf/ClothSolver.hpp` | 21 | 34 | 0 |
| `include/xrtailor/pipeline/impl/gltf/ObstacleObject.hpp` | 37 | 51 | 4 |
| `include/xrtailor/pipeline/impl/gltf/Scene.hpp` | 18 | 27 | 0 |
| `include/xrtailor/pipeline/impl/universal/ClothObject.hpp` | 45 | 59 | 3 |
| `include/xrtailor/pipeline/impl/universal/ClothSolver.hpp` | 17 | 28 | 0 |
| `include/xrtailor/pipeline/impl/universal/ObstacleObject.hpp` | 30 | 41 | 3 |
| `include/xrtailor/pipeline/impl/universal/Scene.hpp` | 21 | 34 | 0 |
| `include/xrtailor/runtime/engine/Engine.hpp` | 30 | 38 | 0 |
| `include/xrtailor/runtime/engine/GameInstance.hpp` | 62 | 79 | 1 |
| `include/xrtailor/runtime/export/AlembicExporter.hpp` | 18 | 25 | 1 |
| `include/xrtailor/runtime/export/ObjSequenceExporter.hpp` | 19 | 24 | 1 |
| `include/xrtailor/runtime/gui/GUI.hpp` | 42 | 63 | 0 |
| `include/xrtailor/runtime/input/Input.hpp` | 25 | 40 | 1 |
| `include/xrtailor/runtime/input/MouseGrabber.hpp` | 94 | 114 | 5 |
| `include/xrtailor/runtime/input/PlayerController.hpp` | 74 | 94 | 5 |
| `include/xrtailor/runtime/mesh/Mesh.hpp` | 225 | 291 | 22 |
| `include/xrtailor/runtime/mesh/MeshIO.hpp` | 36 | 48 | 3 |
| `include/xrtailor/runtime/mesh/Types.hpp` | 29 | 37 | 0 |
| `include/xrtailor/runtime/rag_doll/gltf/Defs.hpp` | 5 | 6 | 0 |
| `include/xrtailor/runtime/rendering/AABB.hpp` | 12 | 18 | 0 |
| `include/xrtailor/runtime/rendering/AABBRenderer.hpp` | 16 | 25 | 0 |
| `include/xrtailor/runtime/rendering/Arrow.hpp` | 14 | 19 | 0 |
| `include/xrtailor/runtime/rendering/ArrowRenderer.hpp` | 17 | 27 | 0 |
| `include/xrtailor/runtime/rendering/Light.hpp` | 40 | 47 | 3 |
| `include/xrtailor/runtime/rendering/LineRenderer.hpp` | 28 | 43 | 0 |
| `include/xrtailor/runtime/rendering/MeshRenderer.hpp` | 31 | 44 | 0 |
| `include/xrtailor/runtime/rendering/ParticleGeometryRenderer.hpp` | 50 | 62 | 5 |
| `include/xrtailor/runtime/rendering/PointRenderer.hpp` | 29 | 44 | 0 |
| `include/xrtailor/runtime/rendering/RenderPipeline.hpp` | 134 | 167 | 10 |
| `include/xrtailor/runtime/resources/Material.hpp` | 138 | 170 | 22 |
| `include/xrtailor/runtime/resources/MaterialProperty.hpp` | 8 | 12 | 0 |
| `include/xrtailor/runtime/resources/Resource.hpp` | 104 | 125 | 5 |
| `include/xrtailor/runtime/scene/Actor.hpp` | 50 | 67 | 2 |
| `include/xrtailor/runtime/scene/Camera.hpp` | 19 | 29 | 0 |
| `include/xrtailor/runtime/scene/Component.hpp` | 19 | 31 | 4 |
| `include/xrtailor/runtime/scene/Constants.hpp` | 31 | 38 | 0 |
| `include/xrtailor/runtime/scene/Scene.hpp` | 46 | 62 | 1 |
| `include/xrtailor/runtime/scene/Transform.hpp` | 19 | 27 | 0 |
| `include/xrtailor/runtime/scene/WatchDog.hpp` | 32 | 43 | 2 |
| `include/xrtailor/utils/Callback.hpp` | 18 | 23 | 4 |
| `include/xrtailor/utils/FileSystemUtils.hpp` | 18 | 27 | 0 |
| `include/xrtailor/utils/Geodesic.hpp` | 21 | 32 | 1 |
| `include/xrtailor/utils/Helper.hpp` | 15 | 23 | 1 |
| `include/xrtailor/utils/Logger.hpp` | 93 | 121 | 8 |
| `include/xrtailor/utils/ObjUtils.hpp` | 18 | 28 | 0 |
| `include/xrtailor/utils/SeedGenerator.hpp` | 15 | 22 | 0 |
| `include/xrtailor/utils/Timer.hpp` | 154 | 197 | 20 |
| `src/config/ClothConfigParser.cpp` | 63 | 76 | 1 |
| `src/config/EngineConfigParser.cpp` | 37 | 47 | 2 |
| `src/config/SimulationConfigParser.cpp` | 412 | 461 | 8 |
| `src/core/Precompiled.cpp` | 1 | 1 | 0 |
| `src/main.cpp` | 97 | 124 | 2 |
| `src/physics/ClothSolverHelper.cpp` | 101 | 126 | 3 |
| `src/physics/Collider.cpp` | 68 | 80 | 6 |
| `src/physics/DebugDrawingHelper.cpp` | 111 | 133 | 3 |
| `src/pipeline/base/ClothObjectBase.cpp` | 99 | 111 | 8 |
| `src/pipeline/base/ClothSolverBase.cpp` | 521 | 690 | 24 |
| `src/pipeline/impl/gltf/ActorConfig.cpp` | 15 | 20 | 1 |
| `src/pipeline/impl/gltf/ClothSolver.cpp` | 297 | 381 | 10 |
| `src/pipeline/impl/gltf/Scene.cpp` | 104 | 144 | 5 |
| `src/pipeline/impl/universal/ActorConfig.cpp` | 17 | 22 | 1 |
| `src/pipeline/impl/universal/ClothSolver.cpp` | 275 | 351 | 9 |
| `src/pipeline/impl/universal/Scene.cpp` | 109 | 147 | 8 |
| `src/runtime/engine/Engine.cpp` | 87 | 117 | 8 |
| `src/runtime/engine/GameInstance.cpp` | 142 | 189 | 15 |
| `src/runtime/export/AlembicExporter.cpp` | 99 | 167 | 3 |
| `src/runtime/export/ObjSequenceExporter.cpp` | 170 | 213 | 6 |
| `src/runtime/gui/GUI.cpp` | 366 | 455 | 21 |
| `src/runtime/input/Input.cpp` | 39 | 52 | 9 |
| `src/runtime/mesh/Mesh.cpp` | 242 | 300 | 15 |
| `src/runtime/mesh/MeshIO.cpp` | 54 | 71 | 2 |
| `src/runtime/rendering/AABB.cpp` | 7 | 9 | 1 |
| `src/runtime/rendering/AABBRenderer.cpp` | 51 | 94 | 6 |
| `src/runtime/rendering/Arrow.cpp` | 15 | 24 | 1 |
| `src/runtime/rendering/ArrowRenderer.cpp` | 52 | 70 | 7 |
| `src/runtime/rendering/LineRenderer.cpp` | 120 | 158 | 11 |
| `src/runtime/rendering/MeshRenderer.cpp` | 111 | 147 | 9 |
| `src/runtime/rendering/PointRenderer.cpp` | 126 | 165 | 12 |
| `src/runtime/scene/Actor.cpp` | 53 | 66 | 12 |
| `src/runtime/scene/Camera.cpp` | 35 | 46 | 7 |
| `src/runtime/scene/Component.cpp` | 10 | 14 | 1 |
| `src/runtime/scene/Scene.cpp` | 53 | 75 | 7 |
| `src/runtime/scene/Transform.cpp` | 22 | 29 | 4 |
| `src/utils/FileSystemUtils.cpp` | 84 | 100 | 8 |
| `src/utils/Geodesic.cpp` | 48 | 80 | 1 |
| `src/utils/Helper.cpp` | 32 | 42 | 4 |
| `src/utils/ObjUtils.cpp` | 176 | 210 | 9 |
| `src/utils/SeedGenerator.cpp` | 12 | 16 | 2 |
| `src/utils/Timer.cpp` | 4 | 5 | 0 |

### Python

| File | Code | Total lines | Functions |
|---|--:|--:|--:|
| `docs/en/source/conf.py` | 30 | 50 | 0 |
| `tools/garment/__init__.py` | 1 | 5 | 0 |
| `tools/garment/body.py` | 173 | 211 | 12 |
| `tools/garment/drape.py` | 105 | 126 | 5 |
| `tools/garment/pattern.py` | 206 | 280 | 19 |
| `tools/garment/sewing.py` | 130 | 152 | 6 |
| `tools/garment_generator.py` | 166 | 205 | 6 |
| `tools/pack_dependency.py` | 19 | 24 | 1 |
| `tools/rest_pose.py` | 34 | 54 | 2 |

### GLSL

| File | Code | Total lines | Functions |
|---|--:|--:|--:|
| `xrtailor/shaders/InfinitePlane.frag` | 122 | 165 | 10 |
| `xrtailor/shaders/InfinitePlane.vert` | 21 | 26 | 2 |
| `xrtailor/shaders/_Default.frag` | 79 | 110 | 4 |
| `xrtailor/shaders/_Default.vert` | 20 | 25 | 1 |
| `xrtailor/shaders/_InstancedParticle.frag` | 105 | 145 | 6 |
| `xrtailor/shaders/_InstancedParticle.geom` | 30 | 40 | 2 |
| `xrtailor/shaders/_InstancedParticle.vert` | 11 | 13 | 1 |
| `xrtailor/shaders/_ShadowDepth.frag` | 4 | 6 | 1 |
| `xrtailor/shaders/_ShadowDepth.vert` | 8 | 10 | 1 |

### CMake

| File | Code | Total lines | Functions |
|---|--:|--:|--:|
| `CMakeLists.txt` | 193 | 235 | 1 |
| `scripts/cxx17.cmake` | 1 | 4 | 0 |

### Shell

| File | Code | Total lines | Functions |
|---|--:|--:|--:|
| `scripts/build_dependencies.sh` | 89 | 119 | 2 |
| `scripts/docker_build.sh` | 18 | 29 | 0 |
| `scripts/docker_run.sh` | 63 | 94 | 2 |
| `scripts/run_clang_format.sh` | 5 | 7 | 0 |

### Dockerfile

| File | Code | Total lines |
|---|--:|--:|
| `Dockerfile` | 10 | 13 |
| `docker/build.Dockerfile` | 18 | 31 |

### Batch

| File | Code | Total lines |
|---|--:|--:|
| `docs/en/make.bat` | 27 | 35 |

### JSON

| File | Code | Total lines |
|---|--:|--:|
| `examples/engine_conf.json` | 6 | 6 |
| `examples/gltf/garments/JQR.json` | 23 | 23 |
| `examples/gltf/simulation_conf_gltf.json` | 53 | 53 |
| `examples/gltf/simulation_conf_gltf_trousers.json` | 53 | 53 |
| `examples/universal/simulation_conf_universal.json` | 67 | 67 |
| `examples/universal/simulation_conf_universal_jqr.json` | 54 | 54 |
| `examples/universal/simulation_conf_universal_jqr_quality.json` | 55 | 55 |

### YAML

| File | Code | Total lines |
|---|--:|--:|
| `.readthedocs.yaml` | 12 | 16 |

### Markdown

| File | Code | Total lines |
|---|--:|--:|
| `.github/CODE_OF_CONDUCT.md` | 59 | 79 |
| `.github/CONTRIBUTING.md` | 19 | 29 |
| `CLAUDE.md` | 64 | 85 |
| `README.md` | 100 | 166 |
| `docs/en/source/cloth_mechanics/basic_xpbd.md` | 2 | 3 |
| `docs/en/source/cloth_mechanics/fem.md` | 2 | 3 |
| `docs/en/source/common/garment_generator.md` | 92 | 120 |
| `docs/en/source/common/mass_spring_system.md` | 402 | 545 |
| `docs/en/source/common/preparing_your_own_asset.md` | 240 | 345 |
| `docs/en/source/getting_started/build_from_source.md` | 93 | 135 |
| `docs/en/source/getting_started/engine_config_example.md` | 21 | 28 |
| `docs/en/source/getting_started/quick_start.md` | 92 | 136 |
| `docs/en/source/getting_started/simulation_config_example.md` | 112 | 139 |
| `docs/en/source/getting_started/technical_brief.md` | 63 | 120 |
| `docs/en/source/index.md` | 83 | 119 |
| `docs/en/source/quality_mode/impact_zone_optimization.md` | 171 | 277 |
| `docs/en/source/swift_mode/obstacle_cloth_collision.md` | 128 | 187 |
| `google_drive.md` | 53 | 69 |
| `knee_poke.md` | 53 | 71 |
| `uv.md` | 52 | 66 |

## Functions by file

The functions of the project's own code that are not reviewed yet, with the line where each one is
defined. Files without functions are left out, and so is the third-party code. Methods are shown with their class, and a
name that appears several times in a file is usually an overload.

Each function has three fields to fill in: `comment`, `probable_bug` and `role_in_stated_objective`. They
are explained in [`reviewed/README.md`](reviewed/README.md), where the reviewed functions go. A file
whose functions only serve the Quality solver says so under its name, even before it is reviewed.

### Functions in CUDA C++

Paths are relative to `xrtailor/`.

#### `include/xrtailor/core/Common.cuh`

- `ComputeGridSize` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/core/DeviceHelper.cuh`

- `IsNull::operator()` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsNull::operator()` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsNull::operator()` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsNull::operator()` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsNull::operator()` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `pointer` (line 47)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `pointer` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `pointer` (line 57)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `pointer` (line 62)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemcpyHostToHost` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/math/MathFunctions.cuh`

- `min` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `min` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `min` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `max` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `max` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `max` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `sqr` (line 54)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `abs` (line 59)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mixed` (line 63)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MySwap` (line 68)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Clamp` (line 75)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Sign` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/math/Quaternion.cuh`

- `operator*` (line 101)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/math/Transform3x3.cuh`

- `Transform3x3::Rows` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::Cols` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::rotation` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::rotation` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::translation` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::translation` (line 28)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::scale` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::scale` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/memory/Pair.cuh`

- `Pair::Pair` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pair::operator==` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pair::operator!=` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pair::operator<` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pair::operator+` (line 35)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/Base.cuh`

- `GraphColoring::GraphColoring` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GraphColoring::~GraphColoring` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/impl/BendColoring.cuh`

- `BendColoring::BendColoring` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/impl/FEMIsometricBending.cuh`

**Quality solver only.**

- `FEMIsometricBendingColoring::FEMIsometricBendingColoring` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/impl/FEMStrainColoring.cuh`

**Quality solver only.**

- `FEMStrainColoring::FEMStrainColoring` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/impl/MeshColoring.cuh`

- `MeshColoring::MeshColoring` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/physics/graph_coloring/impl/StretchColoring.cuh`

- `StretchColoring::StretchColoring` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/core/DeviceHelper.cu`

- `AtomicAddX` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AtomicAdd` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AtomicAdd` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `cudaCheckLast` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/math/MathFunctions.cu`

- `CotTheta` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FaceNormal` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `TriangleArea` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `TriangleArea` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CopySign` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Length2` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RotateX` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Determinant3x3` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ScalarTripleProduct` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SameSign` (line 57)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineTriangleIntersects` (line 61)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `XVPos` (line 87)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `NewtonsMethod` (line 91)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolveQuadratic` (line 111)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolveCubic` (line 128)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/math/Quaternion.cu`

- `Quaternion::Quaternion` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 28)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator=` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator+=` (line 54)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator-=` (line 62)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator-` (line 70)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator-` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator+` (line 78)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator*` (line 82)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator*` (line 94)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator/` (line 98)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator==` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::operator!=` (line 108)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `int` (line 114)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Norm` (line 118)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::NormSquared` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Normalize` (line 129)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Inverse` (line 145)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::ToEulerAngle` (line 149)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Angle` (line 168)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Angle` (line 172)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Dot` (line 179)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Identity` (line 183)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::FromEulerAngles` (line 187)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Conjugate` (line 205)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Rotate` (line 210)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::ToMatrix3x3` (line 221)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::ToMatrix4x4` (line 231)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 264)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::Quaternion` (line 298)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Quaternion::ToRotationAxis` (line 332)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/math/Transform3x3.cu`

- `Transform3x3::Transform3x3` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::Transform3x3` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::Transform3x3` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform3x3::operator*` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/memory/Edge.cu`

- `Edge::Edge` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::Edge` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::ReplaceNode` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::IsFree` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::Length` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::ComputeBounds` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge::ComputeNormal` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/memory/Face.cu`

- `Face::Face` (line 4)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::Face` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::SetEdge` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::SetEdges` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::IsFree` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::Contain` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::Contain` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::Adjacent` (line 41)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::Update` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::ComputeBounds` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Face::OppositeNode` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/memory/MemoryPool.cu`

- `MemoryPool::MemoryPool` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::~MemoryPool` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::CreateNodes` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::CreateEdges` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::CreateFaces` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::NodeOffset` (line 53)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::EdgeOffset` (line 57)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::FaceOffset` (line 61)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupInitialPositions` (line 65)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupTmpPositions` (line 70)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupDeltas` (line 75)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::AddEuclidean` (line 81)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::AddGeodesic` (line 87)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::UpdateColliders` (line 93)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::NumGeodesics` (line 112)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupObstacleMaskedIndex` (line 116)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupObstacleMaskedIndex` (line 121)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MemoryPool::SetupSkinnedObstacle` (line 126)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/memory/Node.cu`

- `Node::Node` (line 4)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Node::Node` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Node::ComputeBounds` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Node::Position` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/memory/RenderableVertex.cu`

- `RenderableVertex::RenderableVertex` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/PhysicsMesh.cu`

- `RegisteredBuffer<T>::RegisteredBuffer` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::~RegisteredBuffer` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::Data` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::operator T*` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::operator[]` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::Size` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::Destroy` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisteredBuffer<T>::RegisterBuffer` (line 58)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `updateRenderingData_Kernel` (line 85, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::PhysicsMesh` (line 94)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::Destroy` (line 101)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::~PhysicsMesh` (line 106)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FinalizeBuffer_Kernel` (line 110, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::RegisterNewBuffer` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::RegisterNewMesh` (line 139)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::UpdateIndices` (line 245)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::Sync` (line 250)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::GetOffsets` (line 265)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::NumSubmeshVertices` (line 269)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SubmeshVertexOffsets` (line 273)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SubmeshIndices` (line 277)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::UpdateNodeGeometries` (line 281)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::UpdateNormals` (line 285)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::UpdateMidstepNormals` (line 289)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapPositions_Kernel` (line 293, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapPredicted_Kernel` (line 299, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapNormals_Kernel` (line 305, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::HostPositions` (line 311)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::HostPredicted` (line 325)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::DevicePositions` (line 339)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::HostNormals` (line 350)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapIndices_Kernel` (line 364, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::HostIndices` (line 374)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `mapColors_Kernel` (line 388, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::HostColors` (line 394)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::DeviceIndices` (line 409)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetInvMass_Kernel` (line 419, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetInvMass_Kernel` (line 425, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetX0_Kernel` (line 431, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetX0_Kernel` (line 437, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SetX0` (line 443)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::GetX0` (line 449)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::GetInvMass` (line 464)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SetInvMass` (line 480)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `setFree_Kernel` (line 486, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SetFree` (line 492)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetVelocity_Kernel` (line 498, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetVelocity_Kernel` (line 504, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SetVelocity` (line 510)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::GetVelocity` (line 516)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ResetVelocity_Kernel` (line 531, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::ResetVelocities` (line 536)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `resetX_Kernel` (line 543, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::ResetX` (line 548)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `predictedToPosition_Kernel` (line 555, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::PredictedToPositions` (line 561)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Interpolate_Kernel` (line 567, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::Interpolate` (line 573)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::SetPtrOffset` (line 579)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::NumNodes` (line 585)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::NumEdges` (line 594)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::NumFaces` (line 598)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisterRTri_Kernel` (line 602, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::RegisterRTris` (line 608)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RegisterEFAdjacency_Kernel` (line 616, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PhysicsMesh::RegisterEFAdjacency` (line 630)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/PhysicsMeshHelper.cu`

- `InitializeNodes_Kernel` (line 10, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodes` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeFaces_Kernel` (line 28, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeFaces` (line 59)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `initializeEdges_Kernel` (line 69, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeEdges` (line 84)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `updateNodeIndices_Kernel` (line 91, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeIndices` (line 98)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `updateFaceGeometries_Kernel` (line 118, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateFaceGeometries` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodeGeometriesLocal_Kernel` (line 131, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodeGeometriesGlobal_Kernel` (line 142, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodeNormals_Kernel` (line 151, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodeMidstepNormals_Kernel` (line 158, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeGeometriesLocal_Kernel` (line 165, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeGeometriesGlobal_Kernel` (line 181, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `updateNodeNormals_Kernel` (line 196, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeMidstepNormals_Kernel` (line 212, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FinalizeNodeGeometriesLocal_Kernel` (line 227, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FinalizeNodeGeometriesGlobal_Kernel` (line 234, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FinalizeNodeNormals_Kernel` (line 240, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FinalizeNodeMidstepNormals_Kernel` (line 246, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeGeometriesLocal` (line 252)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeGeometriesGlobal` (line 268)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeNormals` (line 282)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateNodeMidstepNormals` (line 297)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateFaceTypeAndIndex_Kernel` (line 312, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateFaceTypeAndIndices` (line 327)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/broad_phase/spatial_hash/SpatialHashGPU.cu`

- `ComputeIntCoord` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `HashCoords` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `HashPosition` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FindCellStart_Kernel` (line 27, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CacheNeighbors_Kernel` (line 56, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Sort` (line 102)
  - comment: Sorts the vertices by cell, with the sort of the CUB library. Keeps its temporary memory between calls.
  - probable_bug: Fixed: did not free the temporary memory when the number of vertices changed (30 MB lost after 300 runs).
  - role_in_stated_objective: Essential: search of neighbors for self-collision in Swift mode.
- `ComputeParticleHash_Kernel` (line 121, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `HashObjects` (line 128)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SpatialHashGPU::SpatialHashGPU` (line 162)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetInitialPositions_Kernel` (line 179, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SpatialHashGPU::SetInitialPositions` (line 185)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SpatialHashGPU::Hash` (line 192)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/Base.cu`

- `Initialization_Kernel` (line 12, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupRandState_Kernel` (line 30, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `TentativeColoring_Kernel` (line 36, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ConflictResolution_Kernel` (line 71, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FeedTheHungry_Kernel` (line 119, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ValidateColored_Kernel` (line 141, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GraphColoring::ColorUsed` (line 148)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GraphColoring::Paint` (line 163)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/GraphColoringHelper.cu`

- `BuildBendAdjacencyTable_Kernel` (line 6, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `BuildBendAdjacencyTable` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/impl/BendColoring.cu`

- `BendColoring::BuildAdjacencyTable` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/impl/FEMIsometricBending.cu`

**Quality solver only.**

- `FEMIsometricBendingColoring::BuildAdjacencyTable` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/impl/FEMStrainColoring.cu`

**Quality solver only.**

- `BuildFEMStrainAdjacencyTable_Kernel` (line 6, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FEMStrainColoring::BuildAdjacencyTable` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/impl/MeshColoring.cu`

- `MeshColoring::BuildAdjacencyTable` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshColoring::BuildAdjacencyTableDummy` (line 60)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshColoring::AssignColors` (line 119)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/graph_coloring/impl/StretchColoring.cu`

- `BuildStretchAdjacencyTable_Kernel` (line 6, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `StretchColoring::BuildAdjacencyTable` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/icm/GlobalIntersectionAnalysis.cu`

**Quality solver only.**

- `GlobalIntersectionAnalysis::GlobalIntersectionAnalysis` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::~GlobalIntersectionAnalysis` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FloodFillColoring_Kernel` (line 15, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateState_Kernel` (line 56, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WriteBackColor_Kernel` (line 70, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::FloodFillIntersectionIslands` (line 94)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsEFIntersection` (line 190)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateIntersection_Kernel` (line 229, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::FindIntersections` (line 256)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::HostIntersections` (line 276)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::HostIntersectionStates` (line 280)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::EdgeStates` (line 284)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GlobalIntersectionAnalysis::FaceStates` (line 288)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/icm/IntersectionContourMinimization.cu`

**Quality solver only.**

- `EFIntersectionIsNull::operator()` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IntersectionWithGradientIsNull::operator()` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::ICM` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::ICM` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::~ICM` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::UpdatePairs` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvalGradient` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `checkEFPair` (line 61)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateGradient_Kernel` (line 129, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::UpdateGradient` (line 168)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckEFPairGIA` (line 180)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateGradientGIA_Kernel` (line 241, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AccumulateGradientGIA_Kernel` (line 261, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WriteBackGradient_Kernel` (line 277, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::UpdateGradientGIA` (line 301)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::HostIntersections` (line 333)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyImpulse_Kernel` (line 338, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::ApplyImpulse` (line 360)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AccumulateGradient_Kernel` (line 367, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyGradient_Kernel` (line 394, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ICM::ApplyGradient` (line 411)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `DetangleStep` (line 424)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/Entry.cu`

**Quality solver only.**

- `independentImpacts` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClearColors_Kernel` (line 72, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClearObstacleColors_Kernel` (line 78, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupColor_Kernel` (line 84, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupNode_Kernel` (line 114, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupObstacleNode_Kernel` (line 120, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FillNodeColor_Kernel` (line 129, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionStep` (line 140)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/Impact.cu`

**Quality solver only.**

- `Impact::Impact` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Impact::operator<` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactDebug::ImpactDebug` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ImpactHelper.cu`

**Quality solver only.**

- `FaceBounds` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckImpact` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckVertexFaceImpact` (line 89)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckEdgeEdgeImpact` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckImpacts_Kernel` (line 116, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckImpacts` (line 173)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClearColors_Kernel` (line 179, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClearObstacleColors_Kernel` (line 185, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupColor_Kernel` (line 192, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FindImpacts` (line 216)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeImpactNode_Kernel` (line 245, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeImpactNodes` (line 259)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollectRelativeImpacts_Kernel` (line 265, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollectRelativeImpacts` (line 293)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetImpactMinIndices_Kernel` (line 300, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetImpactMinIndices` (line 306)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckIndependentImpacts_Kernel` (line 312, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckIndependentImpacts` (line 337)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ImpactZone.cu`

**Quality solver only.**

- `ImpactZone::ImpactZone` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::~ImpactZone` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FlattenNode_Kernel` (line 13, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::FlattenNodes` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::SortNodes` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::Enabled` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::Enable` (line 40)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::Disable` (line 43)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::IsActive` (line 47)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::SetActive` (line 51)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::SetPassive` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::Merge` (line 59)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZone::Intersects` (line 76)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ImpactZoneHelper.cu`

**Quality solver only.**

- `ZoneAttribute::ZoneAttribute` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitializeNodeColor_Kernel` (line 22, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FloodFillColoring_Kernel` (line 38, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WriteBackNodeColor_Kernel` (line 97, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EncodeImpactNode_Kernel` (line 118, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsolateImpactZones` (line 131)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsolateImpacts` (line 227)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FlattenImpactZone_Kernel` (line 336, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AddImpacts` (line 344)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FlattenImpactZones` (line 386)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ImpactZoneOptimizer.cu`

**Quality solver only.**

- `CollectCollisionNodes_Kernel` (line 12, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetDiff_Kernel` (line 30, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetIndices_Kernel` (line 36, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionInv_Kernel` (line 43, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionObjective_Kernel` (line 52, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionObjectiveGradient_Kernel` (line 72, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionConstraint_Kernel` (line 82, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollectCollisionConstraintGradient_Kernel` (line 100, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AddConstraintGradient_Kernel` (line 111, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::ImpactZoneOptimizer` (line 118)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::~ImpactZoneOptimizer` (line 164)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::Objective` (line 166)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::ObjectiveGradient` (line 177)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::Constraint` (line 184)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImpactZoneOptimizer::ConstraintGradient` (line 193)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/Optimizer.cu`

**Quality solver only.**

- `ClampViolation` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Initialize_Kernel` (line 17, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Finalize_Kernel` (line 23, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeCoefficient_Kernel` (line 29, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeSquare_Kernel` (line 36, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeLambda2_Kernel` (line 42, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateMultiplier_Kernel` (line 48, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeNorm2_Kernel` (line 55, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeNextX_Kernel` (line 70, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ChebyshevAccelerate_Kernel` (line 77, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::Optimizer` (line 84)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::~Optimizer` (line 86)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::Initialize` (line 88)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::Finalize` (line 93)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::Value` (line 98)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::ValueAndGradient` (line 124)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::UpdateMultiplier` (line 155)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Optimizer::Solve` (line 165)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ParallelImpactZoneOptimizer.cu`

**Quality solver only.**

- `CollectCollisionNodes_Kernel` (line 14, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetDiff_Kernel` (line 36, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetIndices_Kernel` (line 42, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionInv_Kernel` (line 49, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionObjective_Kernel` (line 58, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionObjectiveGradient_Kernel` (line 71, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollisionConstraint_Kernel` (line 81, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CollectCollisionConstraintGradient_Kernel` (line 99, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AddConstraintGradient_Kernel` (line 110, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PaintNodeWithImpact_Kernel` (line 117, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `NodeComp::operator()` (line 129)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SetupZoneAttribute_Kernel` (line 144, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::ParallelImpactZoneOptimizer` (line 167)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::~ParallelImpactZoneOptimizer` (line 284)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::Objective` (line 286)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::ObjectiveGradient` (line 293)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::Constraint` (line 300)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::ConstraintGradient` (line 309)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `BacktrackingLineSearchTrivial_Kernel` (line 336, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WarpReduce` (line 399)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `BacktrackingLineSearchAdvanced_Kernel` (line 415, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::LineSearchStep` (line 499)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateConvergency_Kernel` (line 509, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelImpactZoneOptimizer::UpdateConvergency` (line 524)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/impact_zone/ParallelOptimizer.cu`

**Quality solver only.**

- `PrintVector3` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PrintScalar` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClampViolation` (line 40)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Initialize_Kernel` (line 45, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Finalize_Kernel` (line 51, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeCoefficient_Kernel` (line 57, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeSquare_Kernel` (line 64, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateMultiplier_Kernel` (line 70, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeNextX_Kernel` (line 77, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `NextX_Kernel` (line 84, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ChebyshevAccelerate_Kernel` (line 102, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::ParallelOptimizer` (line 121)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::~ParallelOptimizer` (line 123)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::Initialize` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::Finalize` (line 130)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::TotalGradient` (line 135)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::UpdateMultiplier` (line 148)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ResetWolfeCondition_Kernel` (line 158, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `InitStepLength_Kernel` (line 165, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PreconditionStepLength_Kernel` (line 172, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AdjustStepLength_Kernel` (line 180, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetNumBlocks` (line 188)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WarpReduce` (line 194)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WarpReduceLocal_Kernel` (line 210, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WarpReduceGlobal_Kernel` (line 279, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ReduceBaselineLocal_Kernel` (line 335, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ReduceBaselineGlobal_Kernel` (line 389, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::ReduceLocal` (line 430)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeNorm2_Kernel` (line 462, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeNorm2Debug_Kernel` (line 469, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::Reduce` (line 478)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WolfeConditionSatisfiedComp::operator()` (line 504)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ZoneConvergeComp::operator()` (line 510)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParallelOptimizer::Solve` (line 513)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/predictive_contact/Solver.cu`

- `SetSelfCollisionParams` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VVConstraint::VVConstraint` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VVConstraint::~VVConstraint` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GenerateVV_Kernel` (line 32, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VVConstraint::GenerateStackless` (line 101)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolveVV_Kernel` (line 132, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VVConstraint::Solve` (line 173)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFConstraint::VFConstraint` (line 187)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFConstraint::~VFConstraint` (line 193)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GenerateVF_Kernel` (line 195, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFConstraint::GenerateStackless` (line 283)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolveVF_Kernel` (line 314, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFConstraint::Solve` (line 395)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EEConstraint::EEConstraint` (line 410)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EEConstraint::~EEConstraint` (line 416)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GenerateEE_Kernel` (line 418, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EEConstraint::GenerateStackless` (line 511)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolveEE_Kernel` (line 544, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EEConstraint::Solve` (line 610)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/repulsion/ImminentRepulsion.cu`

**Quality solver only.**

- `ImminentRepulsion::ImminentRepulsion` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImminentRepulsion::InitializeDeltas` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImminentRepulsion::UpdateProximity` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateVFQuadrature_Kernel` (line 30, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateEEQuadrature_Kernel` (line 49, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImminentRepulsion::Generate` (line 72)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeImminentImpulse_Kernel` (line 104, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyImminentImpulse_Kernel` (line 122, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyImminentImpulse` (line 138)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateVelocity_Kernel` (line 147, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImminentRepulsion::Solve` (line 153)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapQuadIndex_Kernel` (line 171, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImminentRepulsion::HostQuadIndices` (line 180)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/repulsion/ImminentRepulsionHelper.cu`

**Quality solver only.**

- `QuadIsNull::operator()` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckImminentVFQuadrature` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckImminentEEQuadrature` (line 45)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateImminentImpulse` (line 77)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `evaluateImminentRepulsiveImpulse` (line 148)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AccumulateImpulses` (line 195)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/repulsion/PBDRepulsion.cu`

**Quality solver only.**

- `PBDRepulsionSolver::PBDRepulsionSolver` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::PBDRepulsionSolver` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::~PBDRepulsionSolver` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::UpdatePairs` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckVFProximity` (line 35)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckEEProximity` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateProximity_Kernel` (line 58, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::UpdateProximities` (line 115)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckEEImpulse` (line 151)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CheckVFImpulse` (line 195)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AccumulateRepulsions` (line 264)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluatePBDRepulsion_Kernel` (line 279, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyPBDImpulse_Kernel` (line 299, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::Solve` (line 315)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateVFProximity` (line 329)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateEEProximity` (line 411)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EvaluateRep_Kernel` (line 470, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::SolveNoProximity` (line 503)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapQuad_Kernel` (line 518, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PBDRepulsionSolver::HostQuadIndices` (line 527)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/repulsion/Proximity.cu`

**Quality solver only.**

- `Proximity::Proximity` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Proximity::Proximity` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Proximity::Proximity` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ProximityIsNull::operator()` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFProximity::VFProximity` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `VFProximity::operator<` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EEProximity::EEProximity` (line 51)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RTProximity::RTProximity` (line 53)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/repulsion/RepulsionSolver.cu`

**Quality solver only.**

- `RepulsionSolver::RepulsionSolver` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RepulsionSolver::~RepulsionSolver` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RepulsionSolver::CheckProximity` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GenerateVFProximity` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GenerateProximity_Kernel` (line 32, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `is_duplicate_vf_proximity::operator()` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RepulsionSolver::GenerateRepulsiveConstraints` (line 57)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `solveVFProximity_Kernel` (line 78, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RepulsionSolver::Solve` (line 95)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rag_doll/gltf/GLTFHelper.cu`

- `JointAnimation_Kernel` (line 5, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimation` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointsAnimation` (line 29, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Skin_Kernel` (line 84, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinAnimation` (line 136)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinAnimation` (line 149)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rag_doll/gltf/GLTFLoader.cu`

- `LogDeviceMat4` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LogDeviceInt` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LogDeviceVector3` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LogDeviceVector4` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::GLTFLoader` (line 65)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::~GLTFLoader` (line 71)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LoadImageData` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::InsertMidstepAnimation` (line 79)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::LoadGltf` (line 183)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::UpdateTransformState` (line 467)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::BuildInverseBindMatrices` (line 478)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::GetVertexLocationWithJointTransform` (line 528)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::UpdateAnimationMatrix` (line 548)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::UpdateJointWorldMatrix` (line 625)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::TestLBS` (line 647)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::UpdateAnimation` (line 659)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::UpdateAnimation` (line 690)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GLTFLoader::InitializeData` (line 718)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rag_doll/gltf/GltfFunc.cu`

- `GetBoundingBoxByName` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetVec3ByAttributeName` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetVec4ByAttributeName` (line 61)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetTriangles` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetScalarByIndex` (line 141)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetVec3ByIndex` (line 167)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetQuatByIndex` (line 182)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetVertexBindJoint` (line 199)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetNodesAndHierarchy` (line 258)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `TraverseNode` (line 276)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetJointsTransformData` (line 292)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetJointDirByJointIndex` (line 359)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `BuildInverseBindMatrices` (line 375)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateJointMeshCameraDir` (line 428)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetMeshMatrix` (line 457)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ImportAnimation` (line 507)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rag_doll/gltf/JointInfo.cu`

- `Pose::Pose` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pose::Pose` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pose::~Pose` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pose::Size` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Pose::Resize` (line 28)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::JointInfo` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `UpdateLocalMatrix` (line 36, kernel)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::UpdateWorldMatrixByTransform` (line 53)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::SetJointName` (line 82)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::SetJoint` (line 86)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::IsEmpty` (line 104)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::UpdateJointInfo` (line 112)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::~JointInfo` (line 157)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointInfo::JointInfo` (line 175)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::JointAnimationInfo` (line 187)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::SetAnimationData` (line 189)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::UpdateJointsTransform` (line 298)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::UpdateTransform` (line 312)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetJointsTranslation` (line 400)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetJointsRotation` (line 405)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetJointsScale` (line 410)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetTotalTime` (line 415)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::FindMaxSmallerIndex` (line 419)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::NLerp` (line 446)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::SLerp` (line 468)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetJointDir` (line 509)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::SetLoop` (line 521)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetPose` (line 525)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetCurrentAnimationTime` (line 539)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetBlendInTime` (line 543)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetBlendOutTime` (line 547)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::GetPlayRate` (line 551)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::Normalize` (line 555)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::Lerp` (line 560)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `JointAnimationInfo::~JointAnimationInfo` (line 564)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rag_doll/gltf/SkinInfo.cu`

- `SkinInfo::SkinInfo` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::~SkinInfo` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::PushBackData` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::ClearSkinInfo` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::Size` (line 65)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::SetInitialPosition` (line 69)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SkinInfo::SetInitialNormal` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

### Functions in C++

Paths are relative to `xrtailor/`.

#### `include/xrtailor/core/Common.hpp`

- `SimParams::OnDebuggerGUI` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimParams::OnAnimationGUI` (line 134)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimParams::OnShared` (line 143)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimParams::OnSwift` (line 157)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimParams::OnQuality` (line 163)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/base/ClothObjectBase.hpp`

- `ClothObjectBase::ClothObjectBase` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::ClothObjectBase` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::particle_diameter` (line 41)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::Start` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::FixedUpdate` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/base/ClothSolverBase.hpp`

- `ClothSolverBase::UpdateObstacleAnimationFrame` (line 71)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SaveCache` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/base/ObstacleObjectBase.hpp`

- `ObstacleObjectBase::ObstacleObjectBase` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::ObstacleObjectBase` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::Start` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::FixedUpdate` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::CheckStatus` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::ExportAlembic` (line 47)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::ExportObjSequence` (line 57)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectBase::ApplyTransform` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/impl/gltf/ClothObject.hpp`

- `ClothObjectGLTF::ClothObjectGLTF` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectGLTF::Start` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectGLTF::FixedUpdate` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/impl/gltf/ObstacleObject.hpp`

- `ObstacleObjectGLTF::ObstacleObjectGLTF` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectGLTF::Start` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectGLTF::FixedUpdate` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectGLTF::SetGltfLoader` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/impl/universal/ClothObject.hpp`

- `ClothObjectUniversal::ClothObjectUniversal` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectUniversal::Start` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectUniversal::FixedUpdate` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/pipeline/impl/universal/ObstacleObject.hpp`

- `ObstacleObjectUniversal::ObstacleObjectUniversal` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectUniversal::Start` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObstacleObjectUniversal::FixedUpdate` (line 35)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/engine/GameInstance.hpp`

- `GameInstance::FindComponents` (line 36)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/export/AlembicExporter.hpp`

- `AlembicExporter::AlembicExporter` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/export/ObjSequenceExporter.hpp`

- `ObjSequenceExporter::ObjSequenceExporter` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/input/Input.hpp`

- `Input::GetMousePos` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/input/MouseGrabber.hpp`

- `MouseGrabber::Initialize` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MouseGrabber::HandleMouseInteraction` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MouseGrabber::UpdateGrappedVertex` (line 54)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MouseGrabber::FindClosestVertexToRay` (line 75)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MouseGrabber::GetMouseRay` (line 94)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/input/PlayerController.hpp`

- `PlayerController::PlayerController` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PlayerController::Start` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PlayerController::on_god_update` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PlayerController::on_mouse_scroll` (line 62)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PlayerController::on_mouse_move` (line 71)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/mesh/Mesh.hpp`

- `Mesh::Mesh` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Mesh` (line 82)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::~Mesh` (line 90)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Index` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::VAO` (line 104)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::UseIndices` (line 111)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::DrawCount` (line 113)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Positions` (line 121)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Normals` (line 123)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Indices` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::AttachedIndices` (line 127)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::BindDistances` (line 129)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::BindStiffnesses` (line 131)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::BindedIndices` (line 133)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::FixedIndices` (line 135)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GeodesicDistances` (line 137)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::TMesh` (line 139)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::VBO` (line 141)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::ComputeNormals` (line 143)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::BindingComp::operator()` (line 166)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::VertexNormals` (line 221)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::Initialize` (line 247)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/mesh/MeshIO.hpp`

- `Index::Index` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Index::Index` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Index::operator<` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/rendering/Light.hpp`

- `Light::Light` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Light::~Light` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Light::position` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/rendering/ParticleGeometryRenderer.hpp`

- `ParticleGeometryRenderer::ParticleGeometryRenderer` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParticleGeometryRenderer::Start` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParticleGeometryRenderer::CustomMesh` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParticleGeometryRenderer::DrawCall` (line 45)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParticleGeometryRenderer::SetParticleDiameter` (line 56)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/rendering/RenderPipeline.hpp`

- `RenderPipeline::RenderPipeline` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::~RenderPipeline` (line 40)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::Render` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::ComputeLightMatrix` (line 72)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderShadow` (line 97)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderLines` (line 120)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderAABBs` (line 128)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderPoints` (line 136)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderArrows` (line 144)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RenderPipeline::RenderObjects` (line 152)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/resources/Material.hpp`

- `Material::Material` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::Material` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::~Material` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::CompileShader` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::shaderID` (line 62)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::Use` (line 64)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::GetLocation` (line 66)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetTexture` (line 72)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetBool` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetInt` (line 79)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetUInt` (line 84)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetFloat` (line 89)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec2` (line 99)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec2` (line 103)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec3` (line 108)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec3` (line 112)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec4` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetVec4` (line 121)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetMat2` (line 126)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetMat3` (line 131)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::SetMat4` (line 136)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Material::CheckCompileErrors` (line 150)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/resources/Resource.hpp`

- `Resource::LoadMeshDataAndBuildStructure` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Resource::LoadGLBAndBuildStructure` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Resource::LoadMaterial` (line 51)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Resource::LoadText` (line 99)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Resource::ClearCache` (line 116)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/scene/Actor.hpp`

- `Actor::GetComponent` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::GetComponents` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/scene/Component.hpp`

- `Component::Start` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Component::Update` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Component::FixedUpdate` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Component::OnDestroy` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/scene/Scene.hpp`

- `Scene::ModifyParameter` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/runtime/scene/WatchDog.hpp`

- `WatchDog::WatchDog` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `WatchDog::FixedUpdate` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/utils/Callback.hpp`

- `Callback::Register` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Callback::Invoke` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Callback::Clear` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Callback::Empty` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/utils/Geodesic.hpp`

- `Geodesic::Geodesic` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/utils/Helper.hpp`

- `Lerp` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/utils/Logger.hpp`

- `ToDateInt` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ToTimeInt` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `NowDateTimeToInt` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Logger::GetInstance` (line 43)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Logger::GetLogger` (line 48)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Logger::SwitchLogLevel` (line 50)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Logger::Logger` (line 58)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Logger::~Logger` (line 99)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `include/xrtailor/utils/Timer.hpp`

- `Timer::Timer` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::~Timer` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::StartTimer` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::EndTimer` (line 36)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::GetTimer` (line 56)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::CurrentTime` (line 64)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::StartTimerGPU` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::EndTimerGPU` (line 84)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::GetTimerGPU` (line 91)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::UpdateDeltaTime` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::NextFrame` (line 123)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::NextFixedFrame` (line 129)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::PeriodicUpdate` (line 140)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::FrameCount` (line 154)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::PhysicsFrameCount` (line 156)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::ElapsedTime` (line 158)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::DeltaTime` (line 160)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Timer::FixedDeltaTime` (line 162)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ScopedTimerGPU::ScopedTimerGPU` (line 185)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ScopedTimerGPU::~ScopedTimerGPU` (line 190)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/config/ClothConfigParser.cpp`

- `ClothConfigParser::LoadFromJson` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/config/EngineConfigParser.cpp`

- `EngineConfigParser::LoadFromJson` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `EngineConfigParser::Apply` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/config/SimulationConfigParser.cpp`

- `ParsePipelineType` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ParseSolverModeType` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::ParsePipelineGLTF` (line 31)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::ParsePipelineUniversal` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::ParseSwift` (line 119)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::ParseQuality` (line 219)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::LoadFromJson` (line 318)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SimulationConfigParser::Apply` (line 388)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/main.cpp`

- `PrintUsage` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 41)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/physics/DebugDrawingHelper.cpp`

- `DrawEEProximities` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `DrawICMIntersections` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `DrawGIAContours` (line 78)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/base/ClothObjectBase.cpp`

- `ClothObjectBase::CheckStatus` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::ExportAlembic` (line 28)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::ExportObjSequence` (line 43)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::ExportLastFrame` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::ApplyTransform` (line 64)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::GenerateLongRangeConstraints` (line 70)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::GenerateGeodesicLongRangeConstraints` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothObjectBase::GenerateEuclideanLongRangeConstraints` (line 96)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/base/ClothSolverBase.cpp`

- `ClothSolverBase::ClothSolverBase` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::Start` (line 130)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::Update` (line 141)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::FixedUpdate` (line 147)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::OnDestroy` (line 164)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SimulateSwift` (line 171)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SimulateQuality` (line 268)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GIADetangleStep` (line 372)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::ClearAnimationCache` (line 413)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::PrintPreSimulationProgress` (line 433)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::PrintSimulationProgress` (line 444)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SetupBinding` (line 456)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SetupInternalDynamics` (line 461)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SetupRTriangle` (line 497)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::AddEuclidean` (line 535)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::AddGeodesic` (line 543)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::UpdateColliders` (line 548)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SolveLongRangeAttachments` (line 552)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::GetIdentifier` (line 578)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::SetIdentifier` (line 582)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::DrawObstacleAABBs` (line 587)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::DrawInternalNodes` (line 605)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::DrawExternalNodes` (line 624)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverBase::DrawPairFFs` (line 643)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/gltf/ActorConfig.cpp`

- `GLTFActorConfig::GLTFActorConfig` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/gltf/ClothSolver.cpp`

- `ClothSolverGLTF::ClothSolverGLTF` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::Start` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::Update` (line 118)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::FixedUpdate` (line 122)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::OnDestroy` (line 126)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::SaveCache` (line 130)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::UpdateObstacleAnimationFrame` (line 173)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::AddObstacle` (line 226)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::AddCloth` (line 274)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverGLTF::SetGltfLoader` (line 378)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/gltf/Scene.cpp`

- `SceneGLTF::SceneGLTF` (line 8)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneGLTF::PopulateActors` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneGLTF::SpawnObjectsFromSimulationConfig` (line 36)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneGLTF::SpawnCloth` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneGLTF::SpawnObstacle` (line 113)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/universal/ActorConfig.cpp`

- `UniversalActorConfig::UniversalActorConfig` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/universal/ClothSolver.cpp`

- `ClothSolverUniversal::ClothSolverUniversal` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::Start` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::Update` (line 95)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::FixedUpdate` (line 99)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::OnDestroy` (line 103)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::SaveCache` (line 107)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::UpdateObstacleAnimationFrame` (line 146)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::AddObstacle` (line 189)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ClothSolverUniversal::AddCloth` (line 247)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/pipeline/impl/universal/Scene.cpp`

- `SceneUniversal::SceneUniversal` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::PopulateActors` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::SpawnObjectsFromSimulationConfig` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::SpawnCloth` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::SpawnObstacle` (line 93)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::SpawnObjects` (line 122)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::AddActor` (line 139)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SceneUniversal::AddActors` (line 143)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/engine/Engine.cpp`

- `PrintGlfwError` (line 13)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::Engine` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::~Engine` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::SetScenes` (line 78)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::Run` (line 82)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::Reset` (line 104)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::SwitchScene` (line 108)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Engine::WindowSize` (line 113)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/engine/GameInstance.cpp`

- `GameInstance::GameInstance` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::AddActor` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::CreateActor` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::FindActor` (line 42)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::GetActors` (line 51)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::Run` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::DepthFrameBuffer` (line 72)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `XRTailor::GameInstance::WindowSize` (line 76)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `XRTailor::GameInstance::WindowMinimized` (line 82)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::ProcessMouse` (line 87)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::ProcessScroll` (line 91)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::ProcessKeyboard` (line 95)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::Initialize` (line 111)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::MainLoop` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GameInstance::Finalize` (line 183)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/export/AlembicExporter.cpp`

- `AlembicExporter::ExportAlembic` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyAlembicConvention` (line 91)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AlembicExporter::ExportAlembic` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/export/ObjSequenceExporter.cpp`

- `SaveObj` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SaveObj` (line 53)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FormatInt` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObjSequenceExporter::ExportFrame` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObjSequenceExporter::ExportObjSequence` (line 121)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ObjSequenceExporter::ExportObjSequence` (line 169)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/gui/GUI.cpp`

- `ToStringWithPrecision` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `HelpMarker` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolverTiming::DisplayKernelTiming` (line 53)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolverTiming::Update` (line 86)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SolverTiming::OnGUI` (line 111)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PerformanceStat::Update` (line 155)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PerformanceStat::OnGUI` (line 186)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::RegisterDebug` (line 228)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::RegisterDebugOnce` (line 232)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::RegisterDebugOnce` (line 236)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::GUI` (line 240)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::OnUpdate` (line 272)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::Render` (line 288)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ClearCallback` (line 293)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShutDown` (line 298)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::CustomizeStyle` (line 304)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShowSceneWindow` (line 328)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShowOptionWindow` (line 346)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShowSequenceWindow` (line 387)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShowAnimationWindow` (line 418)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GUI::ShowStatWindow` (line 429)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/input/Input.cpp`

- `Input::Input` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::OnUpdate` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetKey` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetKeyDown` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::ToggleOnKeyDown` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetKeyUp` (line 34)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetMouse` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetMouseDown` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Input::GetMouseUp` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/mesh/Mesh.cpp`

- `Mesh::ParseBoundaries` (line 8)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GetIndex` (line 40)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GetIndex` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GetIndex` (line 48)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GetEdgeIndex` (line 52)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::GetNeighbors` (line 63)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `IsManifold` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `FindNonManifoldEdgeVerticesByVertex` (line 71)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::AddVertices` (line 138)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::AddBindedVertices` (line 192)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::ApplyBindings` (line 254)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::AddFixedVertices` (line 262)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::AddAttachedVertices` (line 266)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::BuildGeodesic` (line 272)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Mesh::FaceEdgeIndices` (line 289)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/mesh/MeshIO.cpp`

- `ParseFaceIndex` (line 9)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshIO::Read` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/AABB.cpp`

- `AABB::AABB` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/AABBRenderer.cpp`

- `AABBRenderer::AABBRenderer` (line 4)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AABBRenderer::SetDefaultAABBConfig` (line 8)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AABBRenderer::SetCustomedAABBConfig` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AABBRenderer::ShowDebugInfo` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AABBRenderer::AddAABB` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `AABBRenderer::SetAABBs` (line 85)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/Arrow.cpp`

- `Arrow::Arrow` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/ArrowRenderer.cpp`

- `ArrowRenderer::ArrowRenderer` (line 4)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::SetDefaultArrowConfig` (line 8)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::SetCustomedArrowConfig` (line 16)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::ShowDebugInfo` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::AddArrow` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::AddArrow` (line 50)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ArrowRenderer::SetArrows` (line 61)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/LineRenderer.cpp`

- `LineRenderer::LineRenderer` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::RebindBuffer` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::AddVertex` (line 95)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::AddVertices` (line 101)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::SetVertices` (line 107)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::SetColor` (line 115)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::SetLineWidth` (line 120)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::Render` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::DrawCall` (line 133)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::Reset` (line 147)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `LineRenderer::~LineRenderer` (line 152)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/MeshRenderer.cpp`

- `MeshRenderer::MeshRenderer` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::SetMaterialProperty` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::SetupLighting` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::Render` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::RenderShadow` (line 98)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::DrawCall` (line 110)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::material` (line 136)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::mesh` (line 140)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MeshRenderer::Start` (line 144)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/rendering/PointRenderer.cpp`

- `PointRenderer::PointRenderer` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::RebindBuffer` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::AddVertex` (line 96)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::AddVertices` (line 102)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::SetVertices` (line 108)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::SetDefaultConfig` (line 116)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::SetColor` (line 123)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::SetPointSize` (line 128)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::Render` (line 133)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::DrawCall` (line 141)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::Reset` (line 154)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `PointRenderer::~PointRenderer` (line 159)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/scene/Actor.cpp`

- `Actor::Actor` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Initialize` (line 8)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Translate` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Rotate` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Scale` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Start` (line 26)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::AddComponent` (line 32)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::AddComponents` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::OnDestroy` (line 43)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::Update` (line 49)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::FixedUpdate` (line 55)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Actor::GetName` (line 63)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/scene/Camera.cpp`

- `Camera::Camera` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::Start` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::Position` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::Front` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::Up` (line 28)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::View` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Camera::Projection` (line 40)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/scene/Component.cpp`

- `Component::transform` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/scene/Scene.cpp`

- `Scene::ClearCallbacks` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnCameraAndLight` (line 12)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnDebugger` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnWatchDogActor` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnLight` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnCamera` (line 46)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Scene::SpawnInfinitePlane` (line 54)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/runtime/scene/Transform.cpp`

- `Transform::Transform` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform::matrix` (line 11)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform::GetActor` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Transform::Reset` (line 23)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/utils/FileSystemUtils.cpp`

- `GetClothTemplateDirectoryGLTF` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetClothConfigDirectoryGLTF` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetShaderDirectory` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetFileNameFromPath` (line 37)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MakeRandomStr` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetFormattedTime` (line 60)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `DeleteFolderContents` (line 68)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `DeleteFilesOnly` (line 83)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/utils/Geodesic.cpp`

- `Geodesic::ComputeGeodesicDistance` (line 6)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/utils/Helper.cpp`

- `RotateWithDegree` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RotateWithDegree` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Random` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `RandomUnitVector` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/utils/ObjUtils.cpp`

- `SaveGarmentAsObj` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SaveGarmentAsObj` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SaveMeshAsObj` (line 50)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SaveGarmentAsObj` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SaveMeshDataAsObj` (line 96)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `MapValue` (line 118)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Hsv2rgb` (line 132)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GetBasename` (line 191)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `NumToStr` (line 204)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `src/utils/SeedGenerator.cpp`

- `SeedGenerator::SeedGenerator` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SeedGenerator::Get` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

### Functions in Python

#### `tools/garment/body.py`

- `load` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `load.read` (line 22)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `load.matrix` (line 33)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `closest_distance` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body.__init__` (line 96)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body._slice` (line 103)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body.center` (line 116)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body.aspect` (line 120)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body.leg_center` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body._build_field` (line 136)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body._build_field.spread` (line 171)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Body.distance` (line 191)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/garment/drape.py`

- `colored` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `rest_lengths` (line 29)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `close_pairs` (line 54)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `drape` (line 76)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `drape.collide` (line 88)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/garment/pattern.py`

- `Edge.__init__` (line 19)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge.length` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Edge.sample` (line 27)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Piece.__init__` (line 35)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Piece.mirrored` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `bezier` (line 45)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `smooth` (line 51)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `sector` (line 68)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `sector.flat` (line 80)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `sector.unflat` (line 87)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_skirt` (line 103)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_skirt.place` (line 122)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers` (line 142)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers.leg_piece` (line 161)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers.leg_piece.inner` (line 186)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers.length` (line 194)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers.make` (line 211)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `draft_trousers.make.place` (line 221)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `write_svg` (line 262)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/garment/sewing.py`

- `inside` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `delaunay` (line 20)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `delaunay.add` (line 30)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `cut` (line 65)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SewnMesh.__init__` (line 101)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `SewnMesh.__init__.root` (line 128)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/garment_generator.py`

- `Character.__init__` (line 67)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `Character.body` (line 78)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `complete` (line 84)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `write_obj` (line 105)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `make` (line 117)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 165)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/pack_dependency.py`

- `setup_parser` (line 5)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `tools/rest_pose.py`

- `weld` (line 25)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 35)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

### Functions in GLSL

#### `xrtailor/shaders/InfinitePlane.frag`

- `ShadowCalculation` (line 39)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CalcSpotLight` (line 74)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeFragDepth` (line 99)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `filterwidth` (line 104)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `bump` (line 110)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `checker` (line 115)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeDiffuseColor` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ApplyFog` (line 131)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GammaCorrection` (line 137)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 142)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/InfinitePlane.vert`

- `UnprojectPoint` (line 14)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 21)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_Default.frag`

- `ShadowCalculation` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CalcSpotLight` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GammaCorrection` (line 98)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 103)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_Default.vert`

- `main` (line 18)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_InstancedParticle.frag`

- `ShadowCalculation` (line 44)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `CalcSpotLight` (line 79)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `GammaCorrection` (line 104)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeDepth` (line 109)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `ComputeLighting` (line 116)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 125)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_InstancedParticle.geom`

- `build_quad` (line 15)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `main` (line 38)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_InstancedParticle.vert`

- `main` (line 10)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_ShadowDepth.frag`

- `main` (line 3)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `xrtailor/shaders/_ShadowDepth.vert`

- `main` (line 7)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

### Functions in CMake

#### `CMakeLists.txt`

- `GroupSources` (line 220)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

### Functions in Shell

#### `scripts/build_dependencies.sh`

- `build_dependency` (line 24)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `clean_builds` (line 73)
  - comment:
  - probable_bug:
  - role_in_stated_objective:

#### `scripts/docker_run.sh`

- `die` (line 17)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
- `localize` (line 58)
  - comment:
  - probable_bug:
  - role_in_stated_objective:
