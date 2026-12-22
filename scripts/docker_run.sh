#!/bin/bash
# Run XRTailor on the GPU inside the Docker image made by docker_build.sh.
#
# Usage: scripts/docker_run.sh [--headless] [--frames N] [simulation config]
#   The default config is examples/universal/simulation_conf_universal.json.
#
# The H:/OpenXRLab/... paths of the example configs are mapped to this repository:
# garments are read from Assets/ (the example ones are generated there), results go to output/.
#
# The host needs the NVIDIA driver and an X server (headless mode still creates a
# hidden OpenGL window), but neither CUDA nor nvidia-container-toolkit.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE=xrtailor-build

die() { echo "Error: $*" >&2; exit 1; }

HEADLESS=false
FRAMES=
CONFIG="${ROOT}/examples/universal/simulation_conf_universal.json"
while [ $# -gt 0 ]; do
    case "$1" in
        --headless) HEADLESS=true ;;
        --frames) [[ "${2:-}" =~ ^[0-9]+$ ]] || die "--frames needs a number"; FRAMES="$2"; shift ;;
        -*) die "unknown option $1" ;;
        *) CONFIG="$1" ;;
    esac
    shift
done

[ -f "${CONFIG}" ] || die "no such config: ${CONFIG}"
[ -x "${ROOT}/build/bin/XRTailor" ] || die "not built yet, run scripts/docker_build.sh"
[ -n "${DISPLAY:-}" ] || die "DISPLAY is not set, an X server is required"
[ -e /dev/nvidia-uvm ] || die "/dev/nvidia-uvm not found, is the NVIDIA driver loaded?"

# The glTF examples and the universal one with a character wear garments generated from the
# sizes in examples/gltf/garments/.
if grep -qE '"PIPELINE_GLTF"|OpenXRLab/Assets/' "${CONFIG}"; then
    python3 -c "import numpy" 2> /dev/null || die "python3 with numpy is required to generate the garments"
    for file in "${ROOT}"/examples/gltf/garments/*.json; do
        python3 "${ROOT}/tools/garment_generator.py" file "${file}" --if-changed --output "${ROOT}/Assets"
    done
fi

# The universal pipeline reads characters from .obj files.
if grep -q 'OpenXRLab/Assets/Character/JQR.obj' "${CONFIG}"; then
    python3 "${ROOT}/tools/rest_pose.py" "${ROOT}/examples/gltf/jqr_dance.glb" "${ROOT}/Assets/Character/JQR.obj"
fi

# Uses the cache when the image exists, recreates it when it was removed.
docker build -q -t "${IMAGE}" - < "${ROOT}/docker/build.Dockerfile" > /dev/null

# Write configs with local paths.
mkdir -p "${ROOT}/output/log" "${ROOT}/output/.cuda-cache"
SIM="${ROOT}/output/simulation_conf.json"
ENGINE="${ROOT}/output/engine_conf.json"
localize() {
    sed -e "s#H:/OpenXRLab/xrtailor#${ROOT}#g" -e "s#H:/OpenXRLab/Assets#${ROOT}/Assets#g" \
        -e "s#H:/OpenXRLab/Output#${ROOT}/output#g" -e "s#H:/OpenXRLab/Log#${ROOT}/output/log#g" "$1"
}
localize "${CONFIG}" > "${SIM}"
[ -z "${FRAMES}" ] || sed -i -E "s/(\"NUM_FRAMES\": *)[0-9]+/\1${FRAMES}/" "${SIM}"
localize "${ROOT}/examples/engine_conf.json" \
    | sed -E "s/(\"HEADLESS_SIMULATION\": *)(true|false)/\1${HEADLESS}/" > "${ENGINE}"

# Hand the GPU to the container: device nodes plus the host's driver libraries,
# which must match the kernel module and so cannot be part of the image.
ARGS=()
for dev in /dev/nvidia0 /dev/nvidiactl /dev/nvidia-modeset /dev/nvidia-uvm /dev/nvidia-uvm-tools; do
    [ ! -e "${dev}" ] || ARGS+=(--device "${dev}")
done
DRIVER="$(cat /sys/module/nvidia/version)"
while read -r name path; do
    real="$(readlink -f "${path}")"
    [[ "${real}" != *".so.${DRIVER}" ]] || ARGS+=(-v "${real}:/opt/nvidia/${name}:ro")
done < <(ldconfig -p | awk '/x86-64/ && $1 ~ /^lib(cuda|GLX_nvidia|nvidia-(ptxjitcompiler|glcore|gpucomp|glsi|tls))\.so\./ {print $1, $NF}')

AUTH="${XAUTHORITY:-${HOME}/.Xauthority}"
[ ! -f "${AUTH}" ] || ARGS+=(-v "${AUTH}:/tmp/.Xauthority:ro" -e XAUTHORITY=/tmp/.Xauthority)
[ ! -t 0 ] || ARGS+=(-it)

# The hostname must match the host's for the X cookie to be accepted. The two
# NVIDIA variables select the discrete GPU on hybrid laptops. The cache keeps the
# kernels the driver compiles for this GPU, which makes later runs start faster.
docker run --rm --init --network none --hostname "$(hostname)" \
    --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e DISPLAY="${DISPLAY}" -v /tmp/.X11-unix:/tmp/.X11-unix:ro \
    -e __NV_PRIME_RENDER_OFFLOAD=1 -e __GLX_VENDOR_LIBRARY_NAME=nvidia \
    -e LD_LIBRARY_PATH=/opt/nvidia -v /etc/localtime:/etc/localtime:ro \
    -e CUDA_CACHE_PATH="${ROOT}/output/.cuda-cache" \
    -v "${ROOT}:${ROOT}" -w "${ROOT}/output" \
    "${ARGS[@]}" \
    "${IMAGE}" "${ROOT}/build/bin/XRTailor" --engine_config "${ENGINE}" --simulation_config "${SIM}"
