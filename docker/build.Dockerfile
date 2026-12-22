# Build environment for XRTailor on Linux (see scripts/docker_build.sh).
#
# Versions follow docs/en/source/getting_started/build_from_source.md.
# Only the CUDA packages the project needs are installed (nvcc, runtime,
# Thrust/CUB headers), which avoids the multi-GB full toolkit.
FROM ubuntu:20.04

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
        build-essential ca-certificates curl git ninja-build \
        libx11-dev libxcursor-dev libxi-dev libxinerama-dev libxrandr-dev \
    && curl -fsSL -o /usr/share/keyrings/cuda-archive-keyring.asc \
        https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2004/x86_64/3bf863cc.pub \
    && echo "deb [signed-by=/usr/share/keyrings/cuda-archive-keyring.asc] https://developer.download.nvidia.com/compute/cuda/repos/ubuntu2004/x86_64/ /" \
        > /etc/apt/sources.list.d/cuda.list \
    && apt-get update && apt-get install -y --no-install-recommends cuda-nvcc-11-7 \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://github.com/Kitware/CMake/releases/download/v3.26.6/cmake-3.26.6-linux-x86_64.tar.gz \
    | tar xz -C /usr/local --strip-components=1 --exclude='*/doc' --exclude='*/man' --exclude='*/bin/cmake-gui'

# libgl-dev: cuda_gl_interop.h includes GL/gl.h.
# curand/cusparse: only the headers are used (nothing links against them), so
# the libraries, several hundred MB, are dropped in the same layer.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl-dev libcurand-dev-11-7 libcusparse-dev-11-7 \
    && rm -f /usr/local/cuda-11.7/lib64/libcurand* /usr/local/cuda-11.7/lib64/libcusparse* \
    && rm -rf /var/lib/apt/lists/*

ENV PATH=/usr/local/cuda-11.7/bin:$PATH
