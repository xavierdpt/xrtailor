#!/bin/bash
# Run a command for the web version, in Docker, from the web/ folder.
#
# Usage: scripts/web.sh [command]
#   scripts/web.sh                  compile, check types and run the tests
#   scripts/web.sh npm run build    only compile the solver
#   scripts/web.sh npm install ...
#   PORT=8000 scripts/web.sh npm run serve
#
# Node.js, npm and the compiler all come from the image, never from the host.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE=xrtailor-web

docker build -q -t "${IMAGE}" - < "${ROOT}/docker/web.Dockerfile" > /dev/null

[ $# -gt 0 ] || set -- sh -c "npm run -s build && npm run -s typecheck && npm test -s"
ARGS=()
[ ! -t 0 ] || ARGS+=(-it)
[ -z "${PORT:-}" ] || ARGS+=(-e PORT -e HOST=0.0.0.0 -p "127.0.0.1:${PORT}:${PORT}")

# Read by "npm run models".
[ ! -d "${ROOT}/Assets" ] || ARGS+=(-v "${ROOT}/Assets:${ROOT}/Assets:ro")

# With an NVIDIA graphics card, the CUDA backend can run. Everything else works without.
if [ -e /dev/nvidia-uvm ] && [ -e /sys/module/nvidia/version ]; then
    . "${ROOT}/scripts/nvidia_docker_args.sh"
    ARGS+=(-v "${ROOT}/output/.cuda-cache:${ROOT}/output/.cuda-cache")
fi

docker run --rm --init --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "${ROOT}/web:${ROOT}/web" -w "${ROOT}/web" "${ARGS[@]}" "${IMAGE}" "$@"
