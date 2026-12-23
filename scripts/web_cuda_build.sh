#!/bin/bash
# Compile the CUDA backend of the web version: web/packages/backend-cuda/dist/xrtailor_cuda.node.
#
# It uses the same image as scripts/docker_build.sh, which must have been run once for the
# headers in install/, and Node.js's headers, from "scripts/web.sh npm install".
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE=xrtailor-build
MODULE="${ROOT}/web/packages/backend-cuda"

[ -d "${ROOT}/install/spdlog/include" ] || { echo "Error: run scripts/docker_build.sh first" >&2; exit 1; }
[ -d "${ROOT}/web/node_modules/node-api-headers" ] || { echo "Error: run scripts/web.sh npm install first" >&2; exit 1; }

docker build -q -t "${IMAGE}" - < "${ROOT}/docker/build.Dockerfile" > /dev/null
docker run --rm --init --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "${ROOT}:${ROOT}" -w "${MODULE}" "${IMAGE}" \
    bash -euo pipefail -c 'cmake -S native -B build -G Ninja > /dev/null; cmake --build build --parallel "$1"' bash "${JOBS:-8}"
