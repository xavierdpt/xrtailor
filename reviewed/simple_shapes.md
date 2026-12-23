# Simple shapes: floor, sphere, cube

Shapes that the cloth can rest on without a mesh. `SDFCollider` is the part on the GPU, `Collider` the
component of the desktop scene.

- **Fixed:** a vertex exactly at the center of a sphere became NaN (`ComputeSDF`).
- **Left:** friction ignores the movement of the shape, as `VelocityAt` is never called.
- **Unused:** the CPU versions in `Collider`.
- **Web version:** `floor` and `sphere` in both backends. The CUDA one uses `SDFCollider`. No cube.

How to read the entries: see [README.md](README.md).

## Functions

### `include/xrtailor/physics/sdf/SDFCollider.cuh`

- `SDFCollider::SDFCollider` (line 18)
  - comment: Default collider: a unit sphere at the origin.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: the floor and other simple shapes. Spheres are also a candidate for simple simulated hands.
- `SDFCollider::sgn` (line 29)
  - comment: Sign of a number: -1, 0 or 1.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: used for the corners of cubes in `ComputeSDF`.
- `SDFCollider::ComputeSDF` (line 36)
  - comment: Displacement that pushes a point out of a sphere (type 0), a horizontal plane (1) or a cube (2), with a margin.
  - probable_bug: Fixed: gave NaN for a vertex exactly at the center of a sphere.
  - role_in_stated_objective: Essential: collision with the floor and simple static shapes, and with hands if they are made of simple shapes.
- `SDFCollider::VelocityAt` (line 91)
  - comment: Velocity of the collider at a point, from its transforms at the last two steps.
  - probable_bug: Never called, so the friction in `CollideSDF_Kernel` ignores the movement of the collider.
  - role_in_stated_objective: Unused now, but useful for hands: needed for a moving shape to drag the cloth by friction.

### `src/physics/Collider.cpp`

- `Collider::Collider` (line 12)
  - comment: Constructor of the scene component for a simple shape: sphere (0), plane (1) or cube (2).
  - probable_bug: None found.
  - role_in_stated_objective: Essential: the floor uses it. Can also represent simple hands.
- `Collider::Start` (line 18)
  - comment: Saves the initial position and transform.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: the floor uses it.
- `Collider::FixedUpdate` (line 40)
  - comment: Updates the current and last transforms, and the velocity.
  - probable_bug: `velocity` is computed but never read.
  - role_in_stated_objective: Useful: needed for moving shapes, such as hands.
- `Collider::ComputeSDF` (line 49)
  - comment: CPU version of the collision with a shape.
  - probable_bug: Returns nothing for a cube, which is undefined behavior. No effect, as it is unused.
  - role_in_stated_objective: None: unused, the GPU version is `SDFCollider::ComputeSDF`.
- `Collider::ComputePlaneSDF` (line 60)
  - comment: CPU version for a plane.
  - probable_bug: Ignores the height of the plane. No effect, as it is unused.
  - role_in_stated_objective: None: unused, the GPU version is `SDFCollider::ComputeSDF`.
- `Collider::ComputeSphereSDF` (line 67)
  - comment: CPU version for a sphere.
  - probable_bug: Divides by zero at the center. No effect, as it is unused.
  - role_in_stated_objective: None: unused, the GPU version is `SDFCollider::ComputeSDF`.
