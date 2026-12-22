# Removing the dependency on Google Drive

Goal: build and run XRTailor without the asset pack hosted on the original authors'
Google Drive.

Status: the shaders are now in the repository, the rest is not started.

## Situation

- The pack is `Assets.zip` (8 MB, 28 MB unpacked), linked from
  `docs/en/source/getting_started/quick_start.md`:
  https://drive.google.com/file/d/1uIDpHj3IwgDJpAmNw_X30KlaJTOfRu4r/view
- `scripts/docker_run.sh` downloads it when `Assets/` does not exist, and checks its
  SHA-256 checksum. If the file is replaced, the script stops with an error.
- `Assets/` is ignored by git, so changes made there are not versioned.
- If the link disappears, a fresh clone can be built but not run.
- The license of the pack has not been checked, except for the shaders (see below). The
  repository is Apache 2.0, but that may not cover a separate download.

## What the pack contains

| Content | Needed by |
|---|---|
| `Shader/` | Nothing any more, see below |
| `Helper/cylinder.obj` | Everything: marker showing where the light is |
| `Helper/sphere.obj` | To check: only `SpawnSphere` loads it |
| `DroidSans.ttf` | Interface font. To check: what happens without it |
| `Garment/JQR/` | glTF example (skirt) |
| `Garment/SMPLH/`, `Garment/SMPLX/` | SMPL pipeline |
| `Body/Template/` | SMPL pipeline (meshes and masks) |

### Shaders

OpenGL needs shaders to draw anything, even solid colors, and the program does not start
without them, even with `--headless`. The five in use are now in `xrtailor/shaders/`, and
are read from there at run time: editing one does not require a rebuild.

They come from [Velvet](https://github.com/vitalight/Velvet), which is under the MIT
license, see `docs/licenses/velvet.txt`. The unused texture code was removed from our
copies.

| Shader | Used for |
|---|---|
| `_Default` | Cloth and body |
| `_ShadowDepth` | Shadows |
| `InfinitePlane` | Checkered floor |
| `UnlitWhite` | Light marker |
| `_InstancedParticle` | Particle view (K key) |
| `_InstancedDefault`, `_InstancedShadowDepth`, `_ShadowDebug` | Not used, not copied |

## Proposed plan

1. **Shaders**: done, included in the repository.
2. **Light marker**: remove it, or generate the cylinder in code.
3. **Font**: use the one built into ImGui.
4. **`docker_run.sh`**: download the pack only for the examples that need it.
5. **Check**: run the universal example without `Assets/`, and compare screenshots of the
   window before and after.

After this, the universal example needs no download. The glTF example still needs its
skirt, and the SMPL pipeline its garments and body meshes.

## Open

- **glTF example**: keep downloading the skirt, or replace it with a garment of our own?
- **SMPL pipeline**: is it going to be used? It also needs body models that are not in the
  pack and have their own non-commercial license.
- **Headless without graphics**: simulating without OpenGL would remove the need for
  shaders and for a screen in that mode. This is a larger change, because the simulation
  shares its mesh data with OpenGL buffers.
