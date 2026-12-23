# Binding to the character

Holds chosen vertices of a garment near points of the animated body, such as a waistband. Only the glTF
pipeline of the desktop program creates bindings.

- **Fixed:** a vertex exactly on the body became NaN (`SolveBinding_Kernel`).
- **Web version:** not used. Hands are not based on it, as it has no notion of force.

How to read the entries: see [README.md](README.md).

## Functions

### `src/physics/dynamics/BindingConstraint.cu`

- `BindingConstraint::BindingConstraint` (line 6)
  - comment: Empty constructor.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings.
- `BindingConstraint::~BindingConstraint` (line 8)
  - comment: Empty destructor.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings.
- `BindingConstraint::Add` (line 10)
  - comment: Adds the vertices of a cloth to bind to the body, with their stiffness and distance.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings.
- `GenerateBinding_Kernel` (line 20, kernel)
  - comment: Kernel: creates the binding of each vertex to a point of the body surface. A distance of 0 means the current distance.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings.
- `BindingConstraint::Generate` (line 47)
  - comment: Runs `GenerateBinding_Kernel`.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings.
- `SolveBinding_Kernel` (line 56, kernel)
  - comment: Kernel: pulls each bound vertex back when it is further from its point of the body than its binding allows.
  - probable_bug: Fixed: gave NaN for a vertex exactly on the body. The face normal `fn` is computed but not used.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings. Good model for grabbing: bind vertices to points of a moving hand.
- `BindingConstraint::Solve` (line 94)
  - comment: Runs `SolveBinding_Kernel`, if there are bindings.
  - probable_bug: None found.
  - role_in_stated_objective: Not needed for a static mesh: only the glTF pipeline creates bindings. Good model for grabbing.
