# Body poking through trousers

Goal: during the dance of the glTF example, the body stays under the trousers and the hems stay
above the floor.

Status: fixed in swift mode, for the garments of the examples and for flared and wide-leg trousers.
The two legs of wide trousers still cross for a moment in a few frames.

## Results

Leg area visible through the straight trousers, averaged over 12 views and one frame out of 4:

| Settings | Average | Worst frame | Views all clean (< 0.5 cm2) |
|---|---|---|---|
| Before: 3 mm, 4 substeps, 10 passes (4 runs) | 5.4 to 6.9 cm2 | 23 to 29 cm2 | 1 to 8% of frames |
| `BVH_TOLERANCE` 0 | 53 cm2 | 98 cm2 | 0% |
| 5 mm | 1.9 cm2 | 19 cm2 | 36% |
| 10 mm | 0.15 to 0.20 cm2 | 4 cm2 | 81% |
| 3 mm, 40 passes | 2.6 cm2 | 17 cm2 | 6% |
| 3 mm, 10 substeps, 20 passes | 0.6 cm2 | 5 cm2 | 43% |
| 5 mm, 8 substeps, 20 passes | 0.11 cm2 | 2 cm2 | 81% |
| **8 mm, 8 substeps, 20 passes** (now in the examples) | **0.02 cm2** | **0.5 to 0.8 cm2** | **95%** |

The simulation is not deterministic: small differences mean nothing. More substeps also lower the
average stretch, from 3% to 1%, but double the simulation time.

Wide cuts, before and after (one run each, one frame out of 4). A crossing is an edge of one leg that
goes through the fabric of the other:

| Garment | Leg visible, average | Worst frame | Frames with crossings | Most crossings |
|---|---|---|---|---|
| Flared (`knee` 50, `hem` 60) | 8.1 -> 0.02 cm2 | 33 -> 0.4 cm2 | 11 -> 2% | 92 -> 60 |
| Wide-leg (`thigh` 64, `knee` 64, `hem` 70) | 6.9 -> 0.02 cm2 | 28 -> 1.1 cm2 | 5 -> 5% | 155 -> 60 |

## Causes

- **Knees**: the body was not thick enough for its speed. `BVH_TOLERANCE` is not a search margin: it
  moves each triangle of the body outwards, so it is both the distance to the cloth (plus 1 mm) and
  the depth at which a vertex is still caught. Past it, the vertex stays inside or is pushed towards
  a surface inside the joint. The setting was also misspelled `BVH_TORLENCE` in the examples, and so
  ignored.
- **Floor**: no kernel used the floor collider. `CollideSDF` now does, in both modes. With hems that
  are too long (`inseam` 78), the lowest point went from -9.6 cm to +1 cm.

Also fixed on the way:

- The body had no thickness during the pre-simulation.
- `NUM_COLLISION_PASSES` larger than the number of iterations crashed, and a value that does not
  divide it moved the body past its pose.
- The list of colliders on the GPU grew at every step.

## What does not help

- Searching deeper inside the body (tried with 2 cm, then removed): 27 cm2. The dancer is made of
  overlapping parts, and vertices get pushed towards the inner surfaces.
- `LONG_RANGE_STRETCHINESS` 1.3, or no self-collision: no improvement.

## Left

- Wide trousers: the legs cross around frames 100 to 144, when they touch, and come apart again. No
  tangle was seen around frame 165 any more. Self-collision only keeps vertices apart, so an edge can
  still go through a triangle.
- Quality mode with a glTF character: it runs, but at about 0.4 frames per second, and was stopped
  before the end. The result has not been looked at.

## How to measure

Counting the cloth vertices inside the body misses most of the problem. Instead, export OBJ files
(`EXPORT_FORMAT` 1, about 1.2 GB), and draw the body and the cloth from several directions with a
depth buffer. Count the pixels where a thigh or a shin is in front, with cloth that faces the camera
less than 6 cm behind it.
