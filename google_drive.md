# Removing the dependency on Google Drive

Goal: build and run XRTailor without the asset pack hosted on the original authors'
Google Drive.

Status: done. Nothing is downloaded from Google Drive any more.

## Situation

- The pack was `Assets.zip` (8 MB, 28 MB unpacked):
  https://drive.google.com/file/d/1uIDpHj3IwgDJpAmNw_X30KlaJTOfRu4r/view
- `Assets/` is ignored by git. It now holds the generated garments. An `Assets/` folder that
  was downloaded earlier still works, but nothing uses its content.
- The license of the pack has not been checked, except for the shaders (see below). The
  repository is Apache 2.0, but that may not cover a separate download.

## What the pack contains

| Content | Needed by |
|---|---|
| `Shader/` | Nothing any more, see below |
| `Helper/` | Nothing any more, it was a marker showing where the light is |
| `DroidSans.ttf` | Nothing any more, the font built into ImGui is used |
| `Garment/JQR/` | Nothing any more, the garments are generated |
| `Garment/SMPLH/`, `Garment/SMPLX/`, `Body/` | Nothing any more, the SMPL pipeline was removed |

### Shaders

OpenGL needs shaders to draw anything, even solid colors, and the program does not start
without them, even with `--headless`. The four in use are now in `xrtailor/shaders/`, and
are read from there at run time: editing one does not require a rebuild.

They come from [Velvet](https://github.com/vitalight/Velvet), which is under the MIT
license, see `docs/licenses/velvet.txt`. The unused texture code was removed from our
copies.

| Shader | Used for |
|---|---|
| `_Default` | Cloth and body |
| `_ShadowDepth` | Shadows |
| `InfinitePlane` | Checkered floor |
| `_InstancedParticle` | Particle view (K key) |
| `UnlitWhite`, `_InstancedDefault`, `_InstancedShadowDepth`, `_ShadowDebug` | Not used, not copied |

## Done

1. **Shaders**: included in the repository.
2. **Font**: the one built into ImGui is used.
3. **Light marker**: removed, the lighting is unchanged.
4. **`docker_run.sh`**: no longer downloads anything from Google Drive.
5. **SMPL pipeline**: removed, with its garments and body meshes.
6. **Skirt**: replaced by a generated one, and trousers added. `tools/garment_generator.py`
   drafts, sews and drapes pattern pieces from the sizes in `examples/gltf/garments/JQR.json`, see
   `docs/en/source/common/garment_generator.md`.

Tested by running the universal example and both glTF examples without the pack. Over the
dance, compared with the original skirt:

| Garment | Average stretch | Vertices inside the body, worst frame |
|---|---|---|
| Original skirt | 1.6% | 0.04% |
| Generated skirt | 1.2% | 0.06% |
| Generated trousers | 3.4% | 0.22% |

## Open

- **Headless without graphics**: simulating without OpenGL would remove the need for
  shaders and for a screen in that mode. This is a larger change, because the simulation
  shares its mesh data with OpenGL buffers.
