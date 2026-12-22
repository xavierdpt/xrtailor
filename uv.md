# Removing UVs and textures

Goal: support solid colors only, and drop everything that exists for UV coordinates
or image textures.

Status: code and docs done. Two decisions are open, see the end.

## Removed

- **Mesh loading**: UVs are no longer read from OBJ or glTF files, nor stored in
  `MeshData`, `Mesh` and `Index`. Files that contain UVs still load, their UVs are
  ignored. Files without UVs now work (they used to crash on export).
- **GPU vertex data**: `RenderableVertex` holds a position and a normal, 24 bytes
  instead of 32.
- **Export**: Alembic and OBJ files no longer contain UVs.
- **Textures**: `Resource::LoadTexture`, the `useTexture` material flag and
  `3rd_party/stb_image`.
- **SMPL**: loading of `uv.txt`.
- **`UV_ISLAND` binding mode**: it attached whole garment panels to the body by
  following UV seams. Configs that use it still load, with a warning.
- **Shadow map debug view** (X key): it drew a textured quad.
- **Docs**: the UV layout chapter and its screenshots.

## Kept on purpose

- The shadow map. It is a depth texture made by the renderer, and solid colors need it
  for shadows. `Material::SetTexture` only serves this.
- The checkered floor, which is computed from positions, not from an image.
- The font texture inside ImGui, and the image headers bundled with tinygltf (unused).

## Effect on the simulation

The physics never used UVs: the rest shape of the fabric comes from 3D positions. The
simulation is not deterministic, so old and new builds were compared with the variation
between runs of the old build (mean distance between vertices):

| Scene | Old vs old | Old vs new |
|---|---|---|
| Universal, bottom cloth | 1.1 mm | 1.0 mm |
| glTF, skirt | 56 to 77 mm | 48 to 61 mm |
| glTF, body | not measured | 0 |

The exception is `UV_ISLAND`, used by 8 garments of the asset pack, all for the SMPL
pipeline: the 6 hoodies, and the male and neutral SMPL-X `lower_long-straight`.
On a synthetic body (not a real SMPL model), one run each with the SMPL-H female hoody:

| Sleeves | With `UV_ISLAND` | Without |
|---|---|---|
| Mean gap to the body | 1.4 cm | 1.8 cm |
| Vertices inside the body | 0.2 % | 0.7 % |

## Bugs found and fixed on the way

Each was reproduced before the fix and checked after it.

| Bug | Fix |
|---|---|
| OBJ without normals crashed; fewer normals than vertices read out of bounds | One normal per vertex is built when loading, computed from the faces if missing |
| Alembic files had frame 0 twice, so animations were one frame late | One sample per frame |
| Alembic normals had the wrong scope and count, and were flipped in the first sample | Written per vertex, pointing outwards |
| OBJ export of several objects wrote to the same folder, overwriting each other | One folder per object, named like the Alembic files |
| `mocap_framerate` of SMPL motions was ignored, 120 FPS was always assumed | Values are read one by one, see `sequence.cpp` |
| SMPL `dmpls` were filled from the poses (found by reading, not used anywhere yet) | Read from the right array |

## Open

- **Shaders**: they are part of the downloaded asset pack, not of this repository, and
  still declare unused UV inputs and a `useTexture` switch that is always off. Harmless.
  Cleaning them means keeping our own copy of the shaders in the repository.
- **Sleeve binding**: if the hoodies matter, `UV_ISLAND` can be replaced by an explicit
  list of vertices in the garment config, which needs no UVs. Only relevant if the SMPL
  pipeline is going to be used.
