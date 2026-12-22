# Quick Start

- [Generate Assets](md-generate-assets)
- [Download Binary](md-download-binary)
- [Windows](md-windows)


This tutorial introduces how to run the *XRTailor* program.

(md-generate-assets)=

## Generate Assets

<!-- ### Structure -->

Assets is an directory that contains necessary files for running *XRTailor*, e.g., garment templates and garment configurations. The assets directory should follow the hierarchy below:

```shell
- Assets
    - Garment
        - JQR                                                 # character name, see CHARACTER_NAME
            - Template                                        # draped garment meshes in rest pose
                - lower_skirt.obj
                - ...
            - Config                                          # garment attributes, e.g., attached vertex indices
                - lower_skirt.json
                - ...
```

The garments of the glTF example are generated from sizes, see [Generating Skirts and Trousers](../common/garment_generator.md):

```shell
tools/garment_generator.py file examples/gltf/garments/JQR.json --output ${PATH_TO_ASSET_DIRECTORY}
```

(md-download-binary)=

## Download Binary

Download binary distribution from [release page](https://github.com/openxrlab/xrtailor/releases).

(md-windows)=

## Windows

We tested our engine on Windows10 with CUDA 11.3. To execute the binary, make sure that you have CUDA 11.3-12.0 installed.

The binary distribution contains the following files:

```text
- XRTailor_X.X.X_binary_WIN64
    - XRTailor.exe                      // program entry
    - engine_conf.json                  // engine config example
    - Alembic.dll Imath-3_1.dll ...     // runtime libraries for XRTailor, leave as it is
```

To run the simulation, you need to configure both engine config and simulation config. In *engine_conf.json*, replace the following paths:

```shell
{
    "LOG_PATH": ${PATH_TO_YOUR_LOG_DIRECTORY},
    ...
    "ASSET_DIRECTORY": ${PATH_TO_ASSET_DIRECTORY},
    ...
}
```

The simulation config differs when you run different pipelines and solver modes. We provide some simulation config examples, see [gltf pipeline example](https://github.com/openxrlab/xrtailor/tree/main/examples/gltf/) and [universal pipeline example](https://github.com/openxrlab/xrtailor/tree/main/examples/universal/) for more details.

There are plenty of tunable parameters in engine config and simulation config, see [engine config example](./engine_config_example.md) and [simulation config example](./simulation_config_example.md) for more details.

Once the engine config and simulation config are properly configured, start the engine utilizing the following command:

```powershell
.\XRTailor.exe --simulation_config=".\simulation_conf.json" --engine_config=".\engine_conf.json"
```

For more example usages:

```powershell
.\XRTailor.exe --help
```

## Linux

We tested our engine on Ubuntu 16.04/18.04 with Nvidia driver 515.65.01, CUDA 11.3. To execute the binary, make sure that you have Nvidia driver 515.65+ and CUDA 11.3-12.0 installed.

The binary distribution contains the following files:

```text
- XRTailor_X.X.X_binary_LINUX64
    - XRTailor                                     // program entry
    - engine_conf.json                           // engine config example
    - libAlembic.so.1.8 librt.so.1 ...           // runtime libraries for XRTailor, leave as it is
```

To run the simulation, you need to configure both engine config and simulation config. In *engine_conf.json*, replace the following paths:

```shell
{
    "LOG_PATH": ${PATH_TO_YOUR_LOG_DIRECTORY},
    ...
    "ASSET_DIRECTORY": ${PATH_TO_ASSET_DIRECTORY},
    ...
}
```

The simulation config differs when you run different pipelines and solver modes. We provide some simulation config examples, see [gltf pipeline example](https://github.com/openxrlab/xrtailor/tree/main/examples/gltf/) and [universal pipeline example](https://github.com/openxrlab/xrtailor/tree/main/examples/universal/) for more details.

There are plenty of tunable parameters in engine config and simulation config, see [engine config example](./engine_config_example.md) and [simulation config example](./simulation_config_example.md) for more details.

Once the engine config and simulation config are properly configured, start the engine utilizing the following command:

### Simulation with Display

Once the engine config and simulation config are properly configured, you can execute the simulation utilizing the following command:

```shell
./XRTailor --simulation_config="./simulation_conf.json" --engine_config="./engine_conf.json"
```

For more example usages:

```
./XRTailor --help
```

### Simulation without Display

Sometimes we need to run simulation on a remote server that has no display. Unfortunately, OpenGL need a window to create graphical context. Therefore, you need to setup remote OpenGL following the instructions in [Remote OpenGL Setup without X](https://gist.github.com/shehzan10/8d36c908af216573a1f0) to create a virtual display.

Once you have remote OpenGL properly configured, execute the simulation using:

```bash
env DISPLAY=:0 ./XRTailor --simulation_config="./simulation_conf.json" --engine_config="./engine_conf.json"
```
