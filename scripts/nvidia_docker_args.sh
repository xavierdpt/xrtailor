# Sourced by the scripts that need the graphics card: adds to ARGS what "docker run" needs to hand
# the GPU to a container: device nodes plus the host's driver libraries, which must match the
# kernel module and so cannot be part of an image. nvidia-container-toolkit is not needed.
for dev in /dev/nvidia0 /dev/nvidiactl /dev/nvidia-modeset /dev/nvidia-uvm /dev/nvidia-uvm-tools; do
    [ ! -e "${dev}" ] || ARGS+=(--device "${dev}")
done
DRIVER="$(cat /sys/module/nvidia/version)"
while read -r name path; do
    real="$(readlink -f "${path}")"
    [[ "${real}" != *".so.${DRIVER}" ]] || ARGS+=(-v "${real}:/opt/nvidia/${name}:ro")
done < <(ldconfig -p | awk '/x86-64/ && $1 ~ /^lib(cuda|GLX_nvidia|nvidia-(ptxjitcompiler|glcore|gpucomp|glsi|tls))\.so\./ {print $1, $NF}')
# The cache keeps the kernels that the driver compiles for this GPU, so that later runs start faster.
mkdir -p "${ROOT}/output/.cuda-cache"
ARGS+=(-e LD_LIBRARY_PATH=/opt/nvidia -e CUDA_CACHE_PATH="${ROOT}/output/.cuda-cache")
