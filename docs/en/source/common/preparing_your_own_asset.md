# Preparing Your Own Asset

- [Overview](md-overview)
- [Software Requirements](md-software-requirements)
- [Garment Generation](md-garment-generation)
- [Setup Annotations](md-setup-annotation)
- [Test The Pipeline](md-test-the-pipeline)

This guide demonstrates how to create custom garment assets from scratch and integrate them into the simulation pipeline. It applies to the glTF pipeline. The screenshots were made with another body model, but the steps are the same.

For simple skirts and trousers, the [garment generator](garment_generator.md) does all of this from a few sizes.

(md-overview)=

## Overview

Creating a custom garment asset involves several key steps:
1. Setting up the required software tools
2. Generating the garment mesh
3. Setting up annotations for simulation constraints
4. Testing the asset in the simulation pipeline

(md-software-requirements)=

## Software Requirements

The following software tools are required for the garment asset creation workflow:

| Software | Purpose | Version |
|----------|---------|---------|
| [Marvelous Designer](https://www.marvelousdesigner.com/) | Sewing pattern design and draping | 10 |
| [MeshLab](https://www.meshlab.net/) | Post-processing, required for annotating constraint marker points and ensuring proper geometry info | 2022.02 |

(md-garment-generation)=

## Garment Generation

This section covers the process of creating a garment mesh from scratch using Marvelous Designer.

### Setup Mannequin

In XRTailor, a garment is modeled once, on the character in its rest pose. This mesh is the garment template.

To generate a garment template, a mannequin should be imported into Marvelous Designer first. Use your character in its rest pose, exported as an `.obj` file.

#### Import Settings

Once your mannequin is ready, import it into Marvelous Designer with the following settings:
- **Scale**: `m` (meters)
- **Axis Conversion**: `(X, Y(Up), Z)`

The import dialog should look like:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/add_avatar.png" style="width: 60%; max-width: 100%;">
  <p><em>Avatar import settings</em></p>
</div>

The imported mannequin should appear as shown below:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/imported_avatar.png" style="width: 60%; max-width: 100%;">
  <p><em>Imported mannequin</em></p>
</div>

#### Disable Ground Collision

Notice that there exists penetration between the avatar and the ground plane. To prevent simulation issues, disable ground collision by navigating to:
`Preferences → Simulation Properties → Ground → Collision`

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/ground_collision.png" style="width: 100%; max-width: 100%;">
  <p><em>Ground collision settings</em></p>
</div>

Garment templates must be created separately for each character.

### Sewing Pattern Design & Draping

This section covers creating garment patterns and simulating cloth draping on the mannequin.

#### Create Sewing Patterns

Design garment sewing patterns that are suitable for the target body. Use Marvelous Designer's pattern tools to create pieces that will form your garment:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/sewing_pattern.png" style="width: 60%; max-width: 100%;">
  <p><em>Example sewing patterns</em></p>
</div>

#### Position Cloth Pieces

In the 3D view, move the cloth pieces to appropriate positions so they are roughly aligned with the avatar. This initial positioning helps ensure proper draping during simulation:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/sewing_pattern_positioning.png" style="width: 60%; max-width: 100%;">
  <p><em>Positioning cloth pieces</em></p>
</div>

#### Stitch Sewing Lines

Connect the cloth pieces by stitching the sewing lines. This creates the garment structure and enables realistic draping simulation:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/draping.png" style="width: 60%; max-width: 100%;">
  <p><em>Stitched garment with draping simulation</em></p>
</div>

### Export

Once the garment is properly dressed onto the avatar, export it as an OBJ file for further processing:

1. Select all sewing patterns in the 2D view
2. Export the garment using `File → Export → OBJ(Selected)`:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/md_obj_export.png" style="width: 60%; max-width: 100%;">
  <p><em>Export menu</em></p>
</div>

In the `Export OBJ` dialog, enable `Select All Patterns`, `Weld`, and `Thin`, set the `Scale` to `meters (m)`, configure `Axis Conversion` to `(X, Y(Up), Z)`:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/md_obj_export_option.png" style="width: 60%; max-width: 100%;">
  <p><em>Export OBJ settings</em></p>
</div>

Click **OK** to export the garment as an `.obj` file.

(md-setup-annotation)=

## Setup Annotations

XRTailor requires specific metadata to make garment assets functional in the simulation pipeline. The metadata requires the following key components:

- **STYLE**: Defines the garment type under a certain naming convention
- **BINDING**: Specifies constraint points for simulation stability
- **ATTACHED_INDICES**: Sets reference point for long-range attachment (LRA)

### Style

The `STYLE` field must follow the `{PART}_{TYPE}` naming convention:

| COMPONENT | DESCRIPTION | EXAMPLES |
|-----------|-------------|----------|
| **PART** | Body region covered by the garment | `upper`, `lower`, `full` |
| **TYPE** | Specific garment name | `hoody`, `shirt`, `mid-skirt`, `long-straight` |

Here are some style examples:

| PART | DESCRIPTION | EXAMPLE TYPE | EXAMPLE STYLE |
|:-----:|-------------|--------------|---------------|
| `upper` | Upper body garment | hoody, shirt | `upper_hoody`, `upper_shirt` |
| `lower` | Lower body garment | mid-skirt, long-straight | `lower_mid-skirt`, `lower_long-straight` |
| `full` | Full-body outfit | shift, drop-waist | `full_shift`, `full_drop-waist` |

### Binding

The `BINDING` constraint is used to limit cloth vertex positions so that they are guaranteed to be close to the avatar during the simulation, which addresses several challenges:

1. **Tethering Effects**: Simulate tethering effects like belts or elastic waistband
2. **Collision Recovery**: Prevent cloth vertices from slipping off the body when collision response algorithm fails:
    - **High-Speed Movement**: Body parts like arms may move at high speed, which may lead to penetration in swift mode
    - **Body Shape Variations**: Mannequins with distinctive body shapes may suffer from severe interpenetration

#### Binding Modes

We provide three binding modes to facilitate annotation. Sparse marker points can be extended to larger dense areas based on the selected mode:

| MODE | DESCRIPTION | USE CASE |
|------|-------------|----------|
| **NEIGHBOR** | Extends to 1-ring neighbor vertices | Local constraint areas |
| **BOUNDARY** | Extends to mesh boundary vertices | Border regions (cuffs, waistline) |
| **NONMANIFOLD_EDGES** | Extends to vertices with non-manifold edges | Complex seam regions |

#### Visual Examples

The following diagram illustrates each binding mode:

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/topology_annotation.png" style="width: 100%; max-width: 100%;">
  <p><em>Binding mode examples: (a) removed, no longer supported, (b) NEIGHBOR, (c) BOUNDARY, (d) NONMANIFOLD_EDGES</em></p>
</div>

**Detailed Explanations:**

- **NEIGHBOR (b)**: The red marker point extends to its 1-ring neighbor vertices (shown in green)
- **BOUNDARY (c)**: Three orange marker points extend to boundary vertices (shown in green, blue, and red)
- **NONMANIFOLD_EDGES (d)**: Three blue marker points extend to vertices with non-manifold edges (an edge that is connected to more than two faces), shown in green, purple, and red

### Attached Indices

The `ATTACHED_INDICES` field specifies reference points for Long-Range Attachment constraints. The algorithm will apply global strain limit between the reference point and all cloth vertices. The marker point should be selected as a cloth vertex that is close to the body during simulation. In practice, we choose one of the marker points defined in the `BINDING` section as the reference point.

### Interactive Annotation

We use MeshLab to select marker points interactively. Follow these steps:

#### Import and Select Marker Points

1. Import the garment mesh using `File → Import Mesh...`
2. Enter **pick mode** by pressing the `Get Info` button
3. Click on the garment mesh to select marker points

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/meshlab_annotation.png" style="width: 100%; max-width: 100%;">
  <p><em>Selecting marker points</em></p>
</div>

#### Record Vertex Indices

**Important**: Record the vertex indices of all selected marker points. You will need these indices when creating the configuration file.

#### Export the Mesh

Export the mesh as an `.obj` file with the following settings:
   - **Vert**: Check `Normal`
   - **Wedge**: `TexCoord` is not needed, XRTailor only uses solid colors and ignores UV coordinates

<div style="text-align: center;">
  <img src="../_static/common/preparing_your_own_asset/meshlab_export.png" style="width: 60%; max-width: 100%;">
  <p><em>Mesh export settings</em></p>
</div>



The exported mesh file should be named as `{PART}_{TYPE}.obj` and placed in the appropriate assets folder:

```
Assets/Garment/${CHARACTER_NAME}/Template/{PART}_{TYPE}.obj
```

**Example**: For a garment with style `upper_tshirt` and character `JQR`:
```
Assets/Garment/JQR/Template/upper_tshirt.obj
```

#### Configuration File Creation

Create a corresponding JSON configuration file:

```
Assets/Garment/${CHARACTER_NAME}/Config/{PART}_{TYPE}.json
```

**Example**: For the same garment:
```
Assets/Garment/JQR/Config/upper_tshirt.json
```

### Configuration File Structure

The configuration file contains all the metadata required for simulation. Here's a complete example:

```json
{
    "STYLE": "upper_tshirt",
    "MASS": 1.0,
    "ATTACHED_INDICES": [2443],
    "BINDING": {
        "NEIGHBOR": {
            "INDICES": [
                1177, 1178, 1179, 1180, 1181, 1182,
                1143, 1142, 1141, 1140, 1139, 1138
            ],
            "STIFFNESS": [
                1.0, 1.0, 1.0, 1.0, 1.0, 1.0,
                1.0, 1.0, 1.0, 1.0, 1.0, 1.0
            ],
            "DISTANCE": [
                0.1, 0.1, 0.1, 0.1, 0.1, 0.1,
                0.1, 0.1, 0.1, 0.1, 0.1, 0.1
            ]
        },
        "BOUNDARY": {
            "INDICES": [],
            "STIFFNESS": [],
            "DISTANCE": []
        },
        "NONMANIFOLD_EDGES": {
            "INDICES": [],
            "STIFFNESS": [],
            "DISTANCE": []
        }
    }
}
```

#### Detailed Parameters

| PARAMETER | TYPE | DESCRIPTION | RANGE |
|-----------|------|-------------|-------|
| `STYLE` | String | Garment style following naming convention | `{PART}_{TYPE}` |
| `MASS` | Float | Vertex mass for simulation | > 0 |
| `ATTACHED_INDICES` | Array | LRA reference point indices | Vertex indices |
| `INDICES` | Array | Marker point vertex indices | Vertex indices |
| `STIFFNESS` | Array | Constraint strength | [0.0, 1.0] |
| `DISTANCE` | Array | Maximum movement distance | > 0 |

#### Example Configuration Breakdown

- **NEIGHBOR**: Marks underarm vertices (distinctive body shape areas) with medium stiffness
- **BOUNDARY/NONMANIFOLD_EDGES**: Empty arrays (not used in this example)

### Final Verification

Before testing, double-check that both files are properly placed:

1. **Mesh file**: `Assets/Garment/${CHARACTER_NAME}/Template/{PART}_{TYPE}.obj`
2. **Configuration file**: `Assets/Garment/${CHARACTER_NAME}/Config/{PART}_{TYPE}.json`

(md-test-the-pipeline)=

## Test The Pipeline

Once your garment asset is properly configured, you can test it in the simulation pipeline.

### Update Simulation Configuration

To use the newly created garment asset, update the `CLOTH_STYLES` field in your simulation configuration:

```json
{
    "PIPELINE_GLTF": {
        "CLOTH_STYLES": ["{PART}_{TYPE}"]
    }
}
```

**Example**: For a t-shirt:
```json
{
    "PIPELINE_GLTF": {
        "CLOTH_STYLES": ["upper_tshirt"]
    }
}
```

### Run the Simulation

Execute the simulation with your configuration files:

```bash
./XRTailor --simulation_config="./simulation_conf.json" --engine_config="./engine_conf.json"
```