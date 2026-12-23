# Steps of the solver

The steps that both solvers share: predicting positions, applying corrections, self-collision between
vertices, simple shapes, and computing velocities. Also places the meshes in the scene and lists the
faces around vertices and edges.

- **Fixed:** several obstacles were misplaced (`UpdateX`); rounding errors grew with the number of
  substeps, and a high damping reversed the motion (`Finalize_Kernel`); simple shapes threw out cloth that
  started inside them (`CollideSDF_Kernel`).
- **Left:** two defects in `CollideParticles_Kernel`: friction with light vertices, and pushes that are not
  equal. `MAX_SPEED` is never applied. Simple shapes ignore the path of fast vertices.
- **Unused:** `UpdatePredicted`, `SetupNodes`, `FinalizeNodes`, the first `BuildVFAdjacency`.
- **Web version:** the CUDA backend calls these functions. WebAssembly has its own versions, which don't
  have the limits above.

How to read the entries: see [README.md](README.md).

## Functions

### `src/physics/ClothSolverHelper.cu`

- `SetSimulationParams` (line 19)
  - comment: Copies the simulation parameters to the GPU and keeps a copy for the CPU code of this file.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: all the kernels read these parameters.
- `QueryNearestBarycentricClothToObstacle_Kernel` (line 25, kernel)
  - comment: Kernel: finds the body triangle nearest to each cloth vertex, and the barycentric coordinates of the nearest point.
  - probable_bug: Suspected, not tested: reads out of range if the query finds no triangle, as `hit_idx` is not checked. The local variables `buffer` and `hit` are not used.
  - role_in_stated_objective: Not needed for a static mesh: glTF only, prepares the bindings. The same search could tell what a hand grabs.
- `QueryNearestBarycentricClothToObstacle` (line 55)
  - comment: Runs `QueryNearestBarycentricClothToObstacle_Kernel` on all the cloth vertices.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: glTF only, prepares the bindings.
- `updateX_Kernel` (line 67, kernel)
  - comment: Kernel: applies a transform to the predicted position of the obstacle nodes.
  - probable_bug: Fixed: transformed all the nodes, see `UpdateX`.
  - role_in_stated_objective: Essential: places the static mesh in the scene.
- `UpdateX` (line 73)
  - comment: Runs `updateX_Kernel`.
  - probable_bug: Fixed: transformed all the obstacles each time one was added, so with several obstacles the first ones were misplaced. It now takes a range of nodes.
  - role_in_stated_objective: Essential: places the static mesh in the scene.
- `InitializePositions_Kernel` (line 79, kernel)
  - comment: Kernel: applies the transform of a cloth to the initial position of its nodes.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: places each cloth in the scene.
- `InitializePositions` (line 85)
  - comment: Runs `InitializePositions_Kernel` on the nodes of one cloth.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: places each cloth in the scene.
- `PredictPositions_Kernel` (line 93, kernel)
  - comment: Kernel: applies gravity to the velocity, then predicts the next position. Fixed vertices (inverse mass 0) get no gravity.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: first step of each substep, in both modes.
- `PredictPositions` (line 101)
  - comment: Runs `PredictPositions_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: first step of each substep, in both modes.
- `ApplyDeltas_Kernel` (line 107, kernel)
  - comment: Kernel: applies the average of the corrections accumulated for each vertex, then resets them.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: used by self-collision and edge collision in Swift mode.
- `ApplyDeltas` (line 119)
  - comment: Runs `ApplyDeltas_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: used by edge collision in Swift mode.
- `ComputeFriction` (line 125)
  - comment: Friction displacement for a contact, from the correction and the relative movement, limited by a friction coefficient.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: friction with simple shapes and between layers of cloth. Collision with the mesh does not use it, so it has no friction.
- `CollideParticles_Kernel` (line 140, kernel)
  - comment: Kernel: self-collision. Pushes apart the cloth vertices that are closer than the particle diameter, with friction.
  - probable_bug: The friction limit is computed before multiplying by the inverse mass, and the result is multiplied after. With light vertices, a small sliding is reversed instead of stopped, up to the limit. Also, two vertices do not move by equal amounts, as each averages its corrections by its own number of contacts. Both seen by reading. Correcting them did not bring restless cloth to rest, see the top of `languages.md`. Not fixed.
  - role_in_stated_objective: Essential: self-collision in Swift mode, matters when the cloth is folded by hands.
- `CollideParticles` (line 182)
  - comment: Runs `CollideParticles_Kernel`, then `ApplyDeltas_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: self-collision in Swift mode.
- `CollideSDF_Kernel` (line 191, kernel)
  - comment: Kernel: pushes the cloth out of each simple shape and applies friction.
  - probable_bug: Friction ignores the movement of the shape, see `SDFCollider::VelocityAt`. Only looks at where a vertex ends up, so a very fast one jumps over a small sphere. Confirmed by a test, not fixed. Fixed: a vertex that started inside a shape was thrown out at high speed, it now comes out at 1 m/s.
  - role_in_stated_objective: Essential: collision with the floor and simple shapes, in both modes.
- `CollideSDF` (line 208)
  - comment: Runs `CollideSDF_Kernel`, if there is at least one shape.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision with the floor and simple shapes, in both modes.
- `Finalize_Kernel` (line 217, kernel)
  - comment: Kernel: computes the velocity from the displacement, damps it, and accepts the predicted position.
  - probable_bug: Fixed: rounding errors grew with the number of substeps (a free fall of 1 s was 5.4 cm off with 100), and a high damping reversed the motion. The `MAX_SPEED` setting is never applied, here or elsewhere.
  - role_in_stated_objective: Essential: last step of each substep, in both modes.
- `Finalize` (line 226)
  - comment: Runs `Finalize_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: last step of each substep, in both modes.
- `UpdatePredicted_Kernel` (line 233, kernel)
  - comment: Kernel: copies the predicted positions to an array.
  - probable_bug: None found.
  - role_in_stated_objective: None: only called by `UpdatePredicted`, which is unused.
- `UpdatePredicted` (line 238)
  - comment: Runs `UpdatePredicted_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused.
- `UpdateVertexKernel` (line 243, kernel)
  - comment: Kernel: copies the current positions to an array.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: see `UpdateVertices`.
- `UpdateVertices` (line 249)
  - comment: Runs `UpdateVertexKernel`. Saves the initial positions of the cloth.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): the shape at rest is computed from these positions. Also runs with Swift, which does not use the result.
- `SetupNode_Kernel` (line 256, kernel)
  - comment: Kernel: fills nodes from arrays of positions and inverse masses.
  - probable_bug: None found.
  - role_in_stated_objective: None: only called by `SetupNodes`, which is unused.
- `SetupNodes` (line 278)
  - comment: Runs `SetupNode_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused.
- `FinalizeNodes_Kernel` (line 285, kernel)
  - comment: Kernel: copies the predicted positions of nodes to an array.
  - probable_bug: None found.
  - role_in_stated_objective: None: only called by `FinalizeNodes`, which is unused.
- `FinalizeNodes` (line 293)
  - comment: Runs `FinalizeNodes_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused.
- `BuildDeviceEFAdjacency` (line 299)
  - comment: Copies the list of faces around each edge to the GPU, as one flat array with offsets.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: registered on both meshes, used outside Swift collision. To confirm with `impact_zone` and `icm`.
- `BuildDeviceVFAdjacency` (line 322)
  - comment: Copies the list of faces around each vertex to the GPU, as one flat array with offsets.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: needed to build the representative triangles.
- `BuildVFAdjacency` (line 349)
  - comment: Older version of the next function, which also returns the adjacency to the CPU.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, and not declared in the header.
- `BuildVFAdjacency` (line 373)
  - comment: Finds the faces around each vertex of a mesh and copies them to the GPU.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: needed to build the representative triangles.
