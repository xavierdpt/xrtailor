#!/bin/bash
# Build XRTailor inside a Docker container, without installing CUDA on the host.
#
# Usage: scripts/docker_build.sh [extra cmake configure arguments]
#   JOBS=N   parallel compile jobs (default 8; nvcc is memory hungry)
#   DEPS=1   force a rebuild of the third-party libraries
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE=xrtailor-build

# The Dockerfile copies nothing from the project, so feed it on stdin (no context).
docker build -t "${IMAGE}" - < "${ROOT}/docker/build.Dockerfile"

# Same path and user as on the host, so compile_commands.json and file ownership
# stay valid outside the container.
docker run --rm --init \
    --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e JOBS="${JOBS:-8}" -e DEPS="${DEPS:-0}" \
    -v "${ROOT}:${ROOT}" -w "${ROOT}" \
    "${IMAGE}" bash -euo pipefail -c '
        if [ "${DEPS}" = 1 ] || [ ! -e install/.complete ]; then
            rm -f install/.complete
            CMAKE_BUILD_PARALLEL_LEVEL="${JOBS}" bash scripts/build_dependencies.sh
            touch install/.complete
        fi
        cmake -S . -B build -G Ninja "$@"
        cmake --build build --parallel "${JOBS}"
    ' bash "$@"
