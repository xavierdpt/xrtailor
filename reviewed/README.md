# Reviewed code

The functions of XRTailor that have been reviewed, by topic. Those that are left are in
[`languages.md`](../languages.md), which also gives the objective and how the review works.

These documents only contain what is done: what the functions do, the bugs fixed, and conclusions. **What
remains to be done is in the [to-do list](../languages.md#to-do) of `languages.md`, never here.** A function that
it concerns only says so.

| Topic | Source files | Functions |
|---|---|--:|
| [Steps of the solver](solver_steps.md) | `ClothSolverHelper.cu` | 30 |
| [Stretch, bending and attachments (Swift)](cloth_dynamics_swift.md) | `BasicSolver.cu`, `BasicSolverHelper.cu`, `LongRangeAttachments.cu`, `ClothSolverHelper.cpp` | 21 |
| [Collision with a body made of triangles (Swift)](body_collision_swift.md) | `PBDCollision.cu`, `Constraint.cuh`, `RTriangle.cu` | 30 |
| [Simple shapes: floor, sphere, cube](simple_shapes.md) | `SDFCollider.cuh`, `Collider.cpp` | 10 |
| [Stretch and bending (Quality)](quality_dynamics.md) | `FEMHelper.cu`, `FEMSolver.cu` | 22 |
| [Binding to the character](character_binding.md) | `BindingConstraint.cu` | 7 |
| [Collision search: boxes and tree](collision_search.md) | `BVH.cu`, `BVHHelper.cu`, `Bounds.cu` | 96 |
| [Triangle tests](triangle_tests.md) | `BasicPrimitiveTests.cu` | 13 |

## How to read the entries

Each document starts with a summary: what the code does, the bugs fixed, conclusions, what is unused, and
what the web version has of it. Then come the functions of each source file. Paths are relative to
`xrtailor/`, and line numbers are those of the reference commit of `languages.md`.

- `comment`: what the function is for.
- `probable_bug`: bugs that were found in it. "Fixed" means that the bug was confirmed by a test
  and corrected after the reference commit.
- `role_in_stated_objective`: how it serves the objective, if it does. It starts with one of these words:
  - **Essential**: needed for the main focus, with the Swift solver.
  - **Useful**: improves the result, or would help with simulated hands.
  - **Alternative (Quality solver only)**: only for the Quality solver, which does the same job in another
    way. That solver is kept.
  - **Not needed**: used, but only for something else, such as the animated glTF character.
  - **None** or **Unused**: never called.
