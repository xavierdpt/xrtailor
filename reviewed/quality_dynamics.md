# Stretch and bending (Quality)

The same role as in the Swift solver, with an elastic energy per triangle and a bending energy per pair of
triangles.

- **Fixed:** meshes with small triangles did not resist stretching (`ComputeStrainMeta`,
  `ComputeStrainCorrection`); a bending stiffness of 0 gave NaN.
- **Left:** cloth whose shape at rest is folded is bent back towards flat.
- **Unused:** `ComputeHessian`.
- **Web version:** in WebAssembly only, as `stretch-fem` and `bend-isometric`. Not used by the UI.

How to read the entries: see [README.md](README.md).

## Functions

### `src/physics/dynamics/FEMHelper.cu`

**Quality solver only.**

- `ComputeStrainMeta` (line 10)
  - comment: Computes the area of a triangle at rest and the inverse of its 2D shape matrix.
  - probable_bug: Fixed: rejected triangles with edges of about 1 mm or less as degenerate, and left the matrix uninitialized.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `InitStrain_Kernel` (line 42, kernel)
  - comment: Kernel: creates the strain constraint of each face from its shape at rest and the material settings.
  - probable_bug: Fixed with `ComputeStrainMeta`, whose result it ignores.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `InitStrain` (line 84)
  - comment: Runs `InitStrain_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `ComputeStrainCorrection` (line 94)
  - comment: Correction of the 3 vertices of a triangle that reduces its elastic energy, for a material with different stiffnesses along two axes.
  - probable_bug: Fixed: did nothing below an absolute limit, so meshes with edges of 5 mm or less could stretch by 10% without any resistance.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `SolveStrain_Kernel` (line 175, kernel)
  - comment: Kernel: applies `ComputeStrainCorrection` to the faces of one color.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `SolveStrain` (line 214)
  - comment: Runs `SolveStrain_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `ComputeHessianEnergy` (line 221)
  - comment: Matrix of the isometric bending energy of two adjacent triangles.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `ComputeHessian` (line 247)
  - comment: Other version of the same matrix, with other vertex order and factor.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused.
- `InitIsometricBending_Kernel` (line 277, kernel)
  - comment: Kernel: creates the bending constraint of each pair of adjacent triangles.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `InitIsometricBending` (line 307)
  - comment: Runs `InitIsometricBending_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `SolveIsometricBending_Kernel` (line 317, kernel)
  - comment: Kernel: moves the 4 vertices of two adjacent triangles to reduce their bending energy (XPBD). The shape at rest is always flat.
  - probable_bug: Fixed: gave NaN with a stiffness of 0.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `SolveIsometricBending` (line 390)
  - comment: Runs `SolveIsometricBending_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.

### `src/physics/dynamics/FEMSolver.cu`

**Quality solver only.**

- `StrainSolver::StrainSolver` (line 9)
  - comment: Constructor: groups the faces by color, so that those of a color share no vertex.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `StrainSolver::Init` (line 28)
  - comment: Creates the strain constraints.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `StrainSolver::Solve` (line 36)
  - comment: Solves the strain constraints of one color.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `StrainSolver::Coloring` (line 40)
  - comment: Returns the coloring.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): stretch in Quality mode.
- `IsometricBendingSolver::IsometricBendingSolver` (line 44)
  - comment: Empty constructor.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `IsometricBendingSolver::SetupGraphColoring` (line 46)
  - comment: Groups the bending constraints by color, so that those of a color share no vertex.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `IsometricBendingSolver::Init` (line 74)
  - comment: Creates the bending constraints.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `IsometricBendingSolver::Coloring` (line 79)
  - comment: Returns the coloring.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `IsometricBendingSolver::Solve` (line 83)
  - comment: Solves the bending constraints of one color.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
- `IsometricBendingSolver::AddCloth` (line 88)
  - comment: Adds the pairs of adjacent triangles of a cloth. The angles are ignored.
  - probable_bug: Not a bug, but adds the indices to GPU memory one by one, which is slow for large meshes.
  - role_in_stated_objective: Alternative (Quality solver only): bending in Quality mode.
