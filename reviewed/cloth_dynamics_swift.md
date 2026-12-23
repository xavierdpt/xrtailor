# Stretch, bending and attachments (Swift)

What holds the cloth together in the Swift solver: edges keep their length, folds return to their
angle, and vertices stay within reach of attached ones.

- **Fixed:** bending measured angles wrongly and stretched flat cloth (`SolveBend_Kernel`); only the last
  cloth had bending (`BendSolver::AddCloth`); a scaled cloth shrank back (`PrepareBasicStretchData`).
- **Left:** two attached vertices can move the same vertex at once (`SolveGeodesicLRA_Kernel`). `sor` has
  no effect.
- **Unused:** the Euclidean attachments.
- **Web version:** the CUDA backend calls `StretchSolver` and `BendSolver`. WebAssembly has
  `stretch-xpbd`, `bend-xpbd` and `long-range`.

How to read the entries: see [README.md](README.md).

## Functions

### `src/physics/dynamics/BasicSolver.cu`

- `BendSolver::BendSolver` (line 7)
  - comment: Empty constructor.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: bending in Swift mode.
- `BendSolver::SetupGraphColoring` (line 9)
  - comment: Groups the bend constraints by color, so that those of a color share no vertex and can be solved in parallel.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: bending in Swift mode.
- `BendSolver::AddCloth` (line 37)
  - comment: Adds the bend constraints of a cloth.
  - probable_bug: Fixed: replaced the constraints of the previous clothes, so only the last cloth had bending.
  - role_in_stated_objective: Useful: bending in Swift mode.
- `BendSolver::Solve` (line 68)
  - comment: Solves the bend constraints of one color.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: bending in Swift mode.
- `BendSolver::Coloring` (line 73)
  - comment: Returns the coloring.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: gives the solver the number of colors.
- `StretchSolver::StretchSolver` (line 77)
  - comment: Constructor, with an over-relaxation factor that is no longer applied.
  - probable_bug: `sor` has no effect.
  - role_in_stated_objective: Essential: stretch in Swift mode.
- `StretchSolver::SetupGraphColoring` (line 79)
  - comment: Groups the stretch constraints by color, so that those of a color share no vertex and can be solved in parallel.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: stretch in Swift mode.
- `StretchSolver::AddCloth` (line 108)
  - comment: Adds the stretch constraints of a cloth, one per edge.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: stretch in Swift mode.
- `StretchSolver::Coloring` (line 127)
  - comment: Returns the coloring.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: gives the solver the number of colors.
- `StretchSolver::Solve` (line 131)
  - comment: Solves the stretch constraints of one color.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: stretch in Swift mode.

### `src/physics/dynamics/BasicSolverHelper.cu`

- `SolveBend_Kernel` (line 8, kernel)
  - comment: Kernel: moves the 4 vertices of two adjacent triangles towards their fold angle at rest (XPBD).
  - probable_bug: Fixed: measured a flat cloth as 180 degrees when its angle at rest is recorded as 0, limited the angle to 90 degrees and corrected in the wrong direction. A flat cloth was stretched, and a fold at rest was not kept. Also ignored part of the compliance, so stiffness depended on the number of iterations. A cloth that is flat but should be folded still does not move, as the direction is undefined.
  - role_in_stated_objective: Useful: bending in Swift mode, gives the cloth its stiffness when it is folded or moved.
- `SolveBend` (line 74)
  - comment: Runs `SolveBend_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: bending in Swift mode.
- `SolveStretch_Kernel` (line 80, kernel)
  - comment: Kernel: moves the 2 vertices of an edge towards its length at rest (XPBD).
  - probable_bug: `prev` and `sor` are not used, the code that needed them is commented out.
  - role_in_stated_objective: Essential: main constraint of the cloth in Swift mode.
- `SolveStretch` (line 135)
  - comment: Runs `SolveStretch_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: stretch in Swift mode.

### `src/physics/dynamics/LongRangeAttachments.cu`

- `SolveGeodesicLRA_Kernel` (line 5, kernel)
  - comment: Kernel: keeps each vertex within its distance along the cloth to each attached vertex.
  - probable_bug: With several attached vertices, two threads can move the same vertex at once and one correction is lost until the next iteration. Seen by reading, no visible effect in the examples.
  - role_in_stated_objective: Useful: keeps a hanging cloth from stretching. Only acts when some vertices are attached. A grabbed vertex could play the same role.
- `SolveGeodesicLRA` (line 28)
  - comment: Runs `SolveGeodesicLRA_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: keeps a hanging cloth from stretching. Only acts when some vertices are attached.
- `SolveEuclideanLRA_Kernel` (line 36, kernel)
  - comment: Kernel: same, with straight distances.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, the call is commented out.
- `SolveEuclideanLRA` (line 62)
  - comment: Runs `SolveEuclideanLRA_Kernel`.
  - probable_bug: The call is commented out in `ClothSolverBase::SolveLongRangeAttachments`, so `GEODESIC_LRA: false` disables the attachments instead of using straight distances.
  - role_in_stated_objective: None: unused.

### `src/physics/ClothSolverHelper.cpp`

- `GenerateBendingElements` (line 4)
  - comment: Finds each pair of adjacent triangles and its fold angle at rest.
  - probable_bug: The test of the vertex order compares text, so vertex 5,1 also matches 5,12. Seen by reading: it can only swap the two vertices of the shared edge, which does not change the results.
  - role_in_stated_objective: Useful: bending, in both modes.
- `PrepareBasicStretchData` (line 90)
  - comment: Computes the length at rest of each edge.
  - probable_bug: Fixed: ignored the scale of the cloth, so a cloth with `SCALE` 2 shrank back to its original size. The distances of the attachments and the particle diameter had the same bug.
  - role_in_stated_objective: Essential: stretch in Swift mode.
- `BuildEFAdjacency` (line 111)
  - comment: Lists the faces around each edge.
  - probable_bug: None found.
  - role_in_stated_objective: Useful: see `BuildDeviceEFAdjacency`.
