# Collision with a body made of triangles (Swift)

Keeps the cloth outside the body, in three ways: nearest triangle of each vertex, nearest edge of each
edge, and first triangle crossed by a fast vertex. Uses the [search tree](collision_search.md) and the
[triangle tests](triangle_tests.md).

- **Fixed:** contacts between edges were placed at the wrong point, and very small triangles were never
  crossed, because of the [triangle tests](triangle_tests.md).
- **Added:** friction with a still body, a depth at which sunk vertices are still found, and a limit to
  the speed at which they come out. They are optional: the desktop program doesn't use them, and behaves as
  before.
- **Each edge and vertex of a mesh belongs to one triangle** (`RTriangle`), so that contacts are not counted
  several times. Tested on an open mesh, a closed one, and an edge shared by three triangles.
- **Left:** the distance of 1 mm is a constant. Contacts between edges have no friction, so they must be
  solved after those of the vertices, or the cloth slides off. Friction ignores the movement of the body.
- **Web version:** the CUDA backend uses it as `mesh-bvh`, for a still body, whose tree is built once.
  WebAssembly has its own `mesh-bvh` and `body-contact`, which also keep sharp edges out of coarse cloth.
  Both pass the tests of `web/packages/conformance/body.test.mjs`. The UI offers a skirt on a body.

How to read the entries: see [README.md](README.md).

## Functions

### `src/physics/pbd_collision/PBDCollision.cu`

- `VFConstraint::VFConstraint` (line 10)
  - comment: Constructor: one contact per cloth vertex.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `VFConstraint::~VFConstraint` (line 15)
  - comment: Empty destructor.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `GenerateVF_DCD_Kernel` (line 17, kernel)
  - comment: Kernel: finds the point of the mesh nearest to each cloth vertex, among the nearby triangles.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `VFConstraint::Generate` (line 48)
  - comment: Runs `GenerateVF_DCD_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `SolveVFDCD_Kernel` (line 57, kernel)
  - comment: Kernel: pushes each vertex to at least 1 mm in front of the triangle found.
  - probable_bug: The 1 mm distance is a constant, not a setting. Had no friction with the mesh: it is now optional.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `VFConstraint::Solve` (line 86)
  - comment: Runs `SolveVFDCD_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, vertex against face.
- `EEConstraint::EEConstraint` (line 96)
  - comment: Constructor: one contact per cloth edge.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `EEConstraint::~EEConstraint` (line 102)
  - comment: Empty destructor.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `GenerateEE_DCD_Kernel` (line 104, kernel)
  - comment: Kernel: finds the edge of the mesh nearest to each cloth edge. Representative triangles avoid testing shared edges twice.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `EEConstraint::Generate` (line 157)
  - comment: Runs `GenerateEE_DCD_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `SolveEEDCD_Kernel` (line 167, kernel)
  - comment: Kernel: accumulates corrections that push each cloth edge to at least 1 mm in front of the face of the edge found.
  - probable_bug: The 1 mm distance is a constant, not a setting. Only part of the correction is applied at each iteration, which slows convergence. `bvh_dev`, `object_rTris` and `dn` are not used.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `EEConstraint::Solve` (line 218)
  - comment: Runs `SolveEEDCD_Kernel`. The caller then runs `ApplyDeltas`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, edge against edge.
- `RTConstraint::RTConstraint` (line 233)
  - comment: Constructor: one contact per cloth vertex.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.
- `RTConstraint::~RTConstraint` (line 238)
  - comment: Empty destructor.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.
- `GenerateVFCCD_Kernel` (line 240, kernel)
  - comment: Kernel: finds the first triangle crossed by each vertex between its previous and predicted positions.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.
- `RTConstraint::Generate` (line 273)
  - comment: Runs `GenerateVFCCD_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.
- `SolveVFCCD_Kernel` (line 283, kernel)
  - comment: Kernel: brings each vertex that crossed a triangle back to its surface.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.
- `RTConstraint::Solve` (line 304)
  - comment: Runs `SolveVFCCD_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: collision of the cloth with the mesh in Swift mode, for fast vertices.

### `include/xrtailor/physics/pbd_collision/Constraint.cuh`

- `VFConstraint::VFConstraint` (line 17)
  - comment: Empty default constructor, leaves `n_verts` uninitialized.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, the solvers call the constructor with a size.
- `EEConstraint::EEConstraint` (line 34)
  - comment: Empty default constructor, leaves `n_edges` uninitialized.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, the solvers call the constructor with a size.
- `RTConstraint::RTConstraint` (line 56)
  - comment: Empty default constructor, leaves `n_verts` uninitialized.
  - probable_bug: None found.
  - role_in_stated_objective: None: unused, the solvers call the constructor with a size.

### `src/physics/representative_triangle/RTriangle.cu`

- `SetRTriVertex` (line 6)
  - comment: Marks a vertex as belonging to a triangle.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `SetRTriEdge` (line 9)
  - comment: Marks an edge as belonging to a triangle.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriVertex` (line 12)
  - comment: Whether a vertex belongs to a triangle.
  - probable_bug: None found.
  - role_in_stated_objective: Alternative (Quality solver only): avoids handling a vertex once per triangle around it. Also called by predictive contact, not reviewed yet.
- `RTriEdge` (line 15)
  - comment: Whether an edge belongs to a triangle.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriBuild_Kernel` (line 19, kernel)
  - comment: Kernel: gives each vertex and each edge to one of the triangles around it, so that contacts are not counted several times.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriangle::param` (line 76)
  - comment: Pointer and size to pass to the kernel.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriangle::RTriangle` (line 84)
  - comment: Empty constructor.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriangle::~RTriangle` (line 85)
  - comment: Empty destructor.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
- `RTriangle::Init` (line 87)
  - comment: Runs `RTriBuild_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Essential: contacts between edges in the Swift solver, and all the contacts in the Quality solver.
