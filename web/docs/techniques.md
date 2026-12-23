# The WebAssembly solver

How `packages/backend-wasm/native` is organized, and the techniques it offers. The common interface
of all backends is in [interface.md](interface.md).

`sim.h` defines three kinds of techniques, which never call each other by name. A contact
constraint asks "what is the nearest surface point?" and works with any collider that answers.

| Kind | Answers |
|---|---|
| Solver | How does one frame advance? |
| Constraint | How should the cloth's vertices move? |
| Collider | Where is the body's surface? |

This only concerns this backend. A GPU would not implement `sim.h`, which calls functions for each
vertex, but it can offer the same techniques under the same names.

## Techniques

With their defaults:

| Type | Settings |
|---|---|
| `xpbd` | `substeps` 50, `iterations` 2, `damping` 0.98 (speed lost per second) |
| `stretch-xpbd` | `compliance` 0 (metres per newton) |
| `stretch-fem` | `compliance` 0 (metres per newton, for each triangle's shape), `area` 0.43 (how much more a change of area resists than a change of shape; 0.43 is a Poisson's ratio of 0.3). Use instead of `stretch-xpbd` |
| `long-range` | `stretch` 1.1 (how far a vertex may get from a pin, as a multiple of the shortest path between them along the cloth; at least 1). Does nothing without pins |
| `bend-xpbd` | `compliance` 0.3 (radians per newton metre; lower is stiffer), `damping` 0.1 (how long a fold takes to open, in seconds) |
| `bend-isometric` | `compliance` 1 (about the same folds as `bend-xpbd`'s 0.3 on a square grid), `damping` 0.1. Use instead of `bend-xpbd`. Bends cloth back towards flat, so not for cloth whose rest shape is curved, such as a garment placed around a body |
| `impact-zones` | `gap` 0.001 (metres between the two sides after an impact, at most). Keeps the cloth from passing through itself within a substep |
| `self-collision` | `thickness` 0 (distance to keep between vertices; 0 means the average edge length), `friction` 0.1, `untangle` 1 (0 turns untangling off; see below) |
| `body-contact` | `gap` 0.004, `friction` 0.3, `depth` 0.05 (how deep a vertex can be and still get out), `edges` 1 (also keeps sharp edges and corners of mesh bodies out of the cloth; 0 turns that off, see `mesh_obstacles.md`) |
| `sphere` | `x`, `y`, `z` 0, `radius` 0.5 |
| `floor` | `height` 0 |
| `mesh-bvh` | no settings; takes `vertexCount`, `triangles` and `frames` |

Hands are part of the scene, so they are not in this list, but they are a constraint like the others:
`constraint_grab.c`. They come first, so that the cloth has the last word.

**Settings to be careful with:**

- `iterations`: with `stretch-xpbd`, the default of 2 is not enough for a hanging cloth to come to rest.
  The UI uses 20 substeps of 10 iterations: with 5, cloth held by two corners still flutters.
- `compliance` of bending: the defaults suit vertices of 1 kg. With a real `density`, it must be thousands
  of times higher.

## Untangling

`self-collision` keeps the cloth from passing through itself, but can't undo it once it
has happened. Untangling does: once per frame, it finds every edge that passes through
a triangle and moves the vertices around them apart.  It is ported from Quality Mode.

It is **on by default but new and little tested.** Whenever it acts, it warns:

```
frame 12: self-collision found 25 places where the cloth passes through
itself, and moved it to untangle them. Untangling is new and little tested: if the
cloth jumps or jitters, turn it off with { type: "self-collision", untangle: 0 } in the
scene's constraints.
```

If it couldn't undo every crossing by the end of the frame, a second warning says how
many are left. To turn it off:

```js
constraints: [ ..., { type: "self-collision", untangle: 0 }, ... ]
```

When the cloth isn't tangled, it changes nothing in the result and costs one search per
frame, 5 to 10% more time in the measured scenes. When it acts, it can make each frame several times slower.

## What the `xpbd` solver does

```
for each substep:
    seek every collider
    predict x from x0, v and gravity
    begin every constraint
    for each iteration:
        solve every constraint, in order
    end every constraint
    add the constraints' corrections to v, apply damping, copy x to x0
```

## Adding a technique

Write one file in `native/` and add one line to `registry.c`. This is a complete constraint:

```c
#include <float.h>
#include "sim.h"
#include "alloc.h"

/* Keeps the cloth above a height. */
typedef struct { float height; } Floor;

static void *floor_create(const World *world, const float *params) {
    (void)world;
    Floor *self = wasm_alloc(sizeof *self);
    if (self) self->height = params[0];
    return self;
}

static void floor_solve(void *data, World *world, const Step *step) {
    const Floor *self = data;
    Particles *p = &world->cloth;
    (void)step;
    for (uint32_t i = 0; i < p->count; i++)
        if (p->inv_mass[i] > 0 && p->x[i].y < self->height) p->x[i].y = self->height;
}

static const Param floor_params[] = {{"height", 0, -FLT_MAX, 0}};

const ConstraintType floor_constraint = {
    .name = "floor",
    .params = floor_params,
    .param_count = 1,
    .create = floor_create,
    .destroy = wasm_free,
    .solve = floor_solve,
};
```

## Rules for plug-ins

1. **Pinned vertices don't move.** Only the solver or the caller may move them.
2. **Constraints change `x` only,** not `v` or `x0`. The solver works out velocities afterwards.
   The one exception is untangling, which moves `x0` along with `x` so that its repairs
   add no speed.
3. **No hidden inputs.** No clock and no unseeded randomness: the same input on
   the same backend must give the same recording.
4. **Allocate in `create`, free in `destroy`.** If `create` fails, it frees what it
   allocated and returns NULL.
5. **Units are metres, seconds and kilograms,** with Y up. Without `cloth.density`, every
   free vertex weighs 1 kg, and a compliance above 0 gives different results on a finer mesh.

## Limits

- **Implicit solvers don't fit as they are.** They need forces and their
  derivatives, not position corrections. They would need a new kind of constraint
  as well as a new solver.
- **Cloth that changes topology** (tearing, remeshing) isn't supported, because
  the vertex count is fixed.
- **Order matters.** Constraints run one after another, so later ones win. Use bending,
  stretch, long-range, impact zones, self-collision, then body contact. Bending after stretch can make stiff cloth
  unstable. Impact zones must come before self-collision: both act at the end of the
  substep, and untangling would otherwise see, and move, crossings that impact zones are
  about to prevent, which lets the cloth through.
- **No separate plug-in for neighbour search yet.** It stays inside self-collision
  until a second technique needs it.
