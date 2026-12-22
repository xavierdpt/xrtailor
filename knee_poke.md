# Body poking through trousers

Goal: during the dance of the glTF example, the body stays under the trousers and the hems stay
above the floor.

Status: not started. The cause at the knees is not known yet. The cause at the floor is.

## Symptoms

Seen with `examples/gltf/simulation_conf_gltf_trousers.json` (swift mode, 288 exported frames at
24 fps):

- **Knees**: in deep bends, a small part of the knee shows through long trousers, for example
  around exported frame 40. Straight, flared and wide-leg cuts are all affected. Shorts are not,
  they end above the knee.
- **Hems against the floor**: long hems go below the floor (y = 0).
- **Tangled legs**: wide hems sometimes cling to each other or to the other leg, for example
  flared and wide-leg trousers around frame 165. This was seen with the first version of the
  generator, and has not been looked for since.

## Measurements

With the garments of `tools/garment_generator.py`, on about 30 frames spread over the dance (all
frames for the lowest point):

| Garment | Average stretch | Vertices inside the body, average / worst frame | Lowest point |
|---|---|---|---|
| Straight trousers | 3.4% | 0.09% / 0.22% | -6 cm |
| Flared trousers | 3.4% | 0.08% / 0.28% | -2 cm |
| Shorts | 1.6% | 0.02% / 0.13% | 39 cm |
| Skirt | 1.2% | 0.01% / 0.06% | 27 cm |

- The simulation is not deterministic: compare several runs before concluding that a small
  difference is an improvement.
- The share of vertices inside the body stays low even when a knee visibly shows. It only looks at
  cloth vertices, not at the body coming out between them, and counts the whole garment. Look at
  the frames too, or measure around the knees only.

## What has been ruled out

- **The shape of the garment**: the first generator made plain tubes, the current one drapes real
  pattern pieces. The knees show with both, and the average stretch is about the same.
- **The starting position**: no cloth vertex is inside the body when the simulation starts.

## Known causes

Found by reading the code, not yet tested by changing it.

### Nothing stops the cloth at the floor

`Scene::SpawnInfinitePlane` creates a collider for the floor, and
`ClothSolverBase::UpdateColliders` copies it to the GPU (`MemoryPool::sdf_colliders`) at every step,
but no kernel reads that list. `SDFCollider::ComputeSDF` is never called. `SDF_COLLISION_MARGIN` has
no effect on the cloth for the same reason.

### The BVH tolerance cannot be configured

The glTF examples and the documentation call the setting `BVH_TORLENCE`, but
`SimulationConfigParser.cpp` reads `BVH_TOLERANCE`, so the value in the config is ignored. This
changes nothing today, because the examples ask for 0.003, which is also the default (the
documentation says 0.001). It matters as soon as someone tries another value. To fix: rename it in
both examples and in `simulation_config_example.md`, and correct the default there.

## Possible causes at the knees

None of these has been tested.

1. **Cloth and body are kept only 1 mm apart.** The distance is written in
   `PBDCollision.cu` (`1e-3`, in `SolveVFDCD_Kernel` and `SolveEEDCD_Kernel`) and is not
   configurable. The cloth has edges of about 1.6 cm, so a flat triangle over a round knee can cut
   into it even when its three corners are outside.
2. **The nearest triangle may be the wrong one.** `SolveVFDCD_Kernel` pushes a vertex along the
   normal of the nearest triangle. The dancer is a mannequin made of separate parts that overlap at
   the joints, so there are surfaces inside the knee. A vertex that gets inside can be pushed
   towards one of those instead of out of the body.
3. **The search distance is short.** Only triangles whose box, extended by the 3 mm tolerance,
   contains the vertex are considered. A vertex deeper than that may find nothing and stay inside.
   The continuous test (`VFCCD`) is supposed to catch fast movements.
4. **The fabric is pulled tight.** When the knee bends, the trousers cannot slide up freely:
   the waist is bound to the body, and long range attachments limit the distance to the waist
   (`LONG_RANGE_STRETCHINESS` 1.1). The body then pushes through.

## Things to try

Roughly from cheapest to most expensive. Change one thing at a time.

1. Fix `BVH_TOLERANCE`, then try larger values, such as 0.01.
2. Make the cloth finer: `"edge": 1.0` in `examples/gltf/garments/JQR.json`.
3. Make the trousers roomier: a larger `knee`, such as 54.
4. More `NUM_COLLISION_PASSES`, `NUM_SUBSTEPS` or `NUM_ITERATIONS`, and a larger
   `LONG_RANGE_STRETCHINESS`.
5. A larger distance than 1 mm in `PBDCollision.cu`, configurable, such as 3 to 5 mm.
6. Quality mode: replace `MODE_SWIFT` by the `MODE_QUALITY` block of
   `examples/universal/simulation_conf_universal.json`. It handles collisions differently (repulsion,
   then impact zones, with an optional untangling step) and should also help with the tangled legs. It
   is slower, and has not been tried with a glTF character.
7. Collide with the outer surface of the dancer only, without the surfaces inside the joints.
   `tools/garment/body.py` already finds what is inside, by filling a grid from the outside.

For the floor: use the plane collider in the solver, after the body collisions, in both modes.
As a workaround, a shorter `inseam` keeps the hems off the floor.

## How to measure

1. Copy the trousers config to `output/poke.json`, set `EXPORT_FORMAT` to 1 (OBJ files) and
   `EXPORT_DIRECTORY` to `H:/OpenXRLab/Output/poke`, and create `output/poke/`. One run writes about 1.2 GB.
2. `scripts/docker_run.sh --headless output/poke.json`
3. Run this from the root of the repository (needs numpy and scipy):

```python
import glob
import numpy as np
from scipy.spatial import cKDTree

def read(path):
    v, f = [], []
    for line in open(path):
        if line.startswith("v "):
            v.append(line.split()[1:4])
        elif line.startswith("f "):
            f.append([c.split("/")[0] for c in line.split()[1:4]])
    f = np.array(f, int)
    return np.array(v, float), f - f.min()

rest, faces = read("Assets/Garment/JQR/Template/lower_trousers.obj")
edges = lambda x: np.linalg.norm(x[faces] - x[np.roll(faces, 1, 1)], axis=2)
cloth = sorted(glob.glob("output/poke/*cloth*/*.obj"))
body = sorted(glob.glob("output/poke/*obstacle*/*.obj"))
rows = []
for i in range(0, len(cloth), 12):
    x, (b, t) = read(cloth[i])[0], read(body[i])
    p, q, r = b[t[:, 0]], b[t[:, 1]], b[t[:, 2]]
    normal = np.cross(q - p, r - p)
    size = np.linalg.norm(normal, axis=1)
    ok = size > 1e-12
    center, normal = ((p + q + r) / 3)[ok], normal[ok] / size[ok][:, None]
    # Inside: more than 5 mm behind the nearest triangle, and less than 3 cm from it.
    distance, k = cKDTree(center).query(x)
    inside = (((x - center[k]) * normal[k]).sum(1) < -0.005) & (distance < 0.03)
    rows.append((i, (edges(x) / edges(rest)).mean(), 100 * inside.mean(), x[:, 1].min()))
    print("frame %3d  stretch %.3f  inside %.2f%%  lowest %.3f m" % rows[-1])
a = np.array(rows)
print("average stretch %.3f, inside %.2f%% (worst %.2f%%), lowest %.3f m"
      % (a[:, 1].mean(), a[:, 2].mean(), a[:, 2].max(), a[:, 3].min()))
```

Delete `output/poke/` afterwards.
