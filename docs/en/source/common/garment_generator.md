# Generating Skirts and Trousers

`tools/garment_generator.py` makes skirts and trousers from tailoring measurements, without
modeling software. It works like a tailor:

1. **Draft** flat pattern pieces from the sizes (`tools/garment/pattern.py`).
2. **Cut** each piece into triangles, with matching points along the seams, and **sew** the
   pieces together (`tools/garment/sewing.py`).
3. **Drape** the result on the character with a cloth simulation, which uses the flat pieces as the
   rest shape of the fabric (`tools/garment/drape.py`). The character is read from its `.glb` file
   in its rest pose (`tools/garment/body.py`).

It needs Python 3.8 or later and numpy, and takes about 15 seconds per garment.

## From a character file

[`examples/gltf/garments/JQR.json`](https://github.com/openxrlab/xrtailor/tree/main/examples/gltf/garments/JQR.json)
holds the garments of the glTF example. To change them, edit the sizes and run the example
again: `scripts/docker_run.sh` makes them again when this file, the character or the generator has
changed. To only make the garments:

```shell
tools/garment_generator.py file examples/gltf/garments/JQR.json
```

For each garment, this writes three files in `Assets/Garment/JQR/`, replacing existing files with
the same names:

| File | Content |
|---|---|
| `Template/lower_skirt.obj` | The draped garment, see [Preparing Your Own Asset](preparing_your_own_asset.md) |
| `Config/lower_skirt.json` | Its configuration |
| `Pattern/lower_skirt.svg` | The flat pattern pieces at full scale, only for information |

A character file contains:

| Key | Description |
|---|---|
| `character` | Name to use in `CHARACTER_NAME` |
| `model` | The `.glb` file, relative to the character file. It must stand on the floor, facing +Z |
| `waist_height` | Height of the waist of the garments, in centimeters |
| `garments` | The `type` (`skirt` or `trousers`) and sizes of each garment. The keys are the names to use in `CLOTH_STYLES` |

## From the command line

```shell
tools/garment_generator.py skirt --length 60 --hem 180 --style lower_a-line
tools/garment_generator.py trousers --inseam 22 --thigh 62 --hem 62 --style lower_shorts
```

`--character FILE` selects another character file and `--output` another asset directory.
`--help` lists everything.

## With the universal pipeline

The universal pipeline reads characters from `.obj` files, and they do not move. This writes the
whole character in its rest pose, the pose the garments are draped on:

```shell
tools/rest_pose.py examples/gltf/jqr_dance.glb Assets/Character/JQR.obj
```

`examples/universal/simulation_conf_universal_jqr.json` puts the skirt on it.
`scripts/docker_run.sh examples/universal/simulation_conf_universal_jqr.json` makes both files
and runs it.
`simulation_conf_universal_jqr_quality.json` is the same scene in quality mode, which is much
slower. It gives finer folds, but the skirt never comes completely to rest.

This pipeline does not read the garment configuration, so nothing holds the waist unless its
vertices are listed in `ATTACHED_INDICES`: without them the skirt falls to the floor. Both
examples list the 52 vertices of the waist. These numbers change with the sizes of the skirt, so
update them when you change `lower_skirt`.

## Sizes

All sizes are in centimeters, and are those of the finished garment, not of the body: add a few
centimeters to body measurements. Circumferences are measured all the way round. A garment that is
too tight for the character is refused.

| Skirt | Default | Description |
|---|---|---|
| `waist` | 84 | Waist circumference |
| `hip` | none | Hip circumference. Adds a yoke from waist to hip |
| `hem` | 210 | Circumference of the lower edge. A wide hem falls into folds |
| `length` | 50 | Length from waist to hem, along the fabric |
| `hip_depth` | 20 | Height of the yoke |

| Trousers | Default | Description |
|---|---|---|
| `waist` | 84 | Waist circumference |
| `hip` | 96 | Hip circumference |
| `thigh` | 58 | Thigh circumference, 8 cm below the crotch |
| `knee` | 47 | Knee circumference |
| `hem` | 44 | Circumference of the lower edge of a leg |
| `rise` | 23 | Height from crotch to waist |
| `inseam` | 71 | Height from hem to crotch. Use a small value for shorts |
| `hip_depth` | 10 | Height from hip to waist |

| Both | Default | Description |
|---|---|---|
| `waist_height` | from the character file | Height of the garment's waist above the floor |
| `edge` | 1.6 | Average edge length of the mesh. Smaller is finer and slower |
| `mass` | 1.0 | `MASS` in the garment configuration |
| `waist_stiffness` | 0.2 | How strongly the waist follows the body, from 0 to 1 |

## Pattern pieces

- **Skirt**: a front and a back panel, joined at the sides. Each is a part of a ring, like a cone
  cut flat. With a hip size, the yoke is made of two more panels.
- **Trousers**: a front and a back piece for each leg. The back is wider than the front, with a
  longer crotch curve and a raised waist, to make room for the seat.

The patterns are kept simple on purpose: no pockets, darts, fly or waistband.

XRTailor uses the draped mesh as the rest shape of the fabric. The generator therefore drapes with
little stretch, so that the garment keeps the dimensions of its pattern. It prints how much is left.

To add a garment type, write a function that returns a list of `Piece` in `pattern.py`, and register
it in `TYPES` in `garment_generator.py`. Edges with the same name are sewn together, and edges whose
name starts with `waist` hold the garment on the body.
