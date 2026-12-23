# The CUDA backend: XRTailor's solver as a Node.js module. Build with scripts/web_cuda_build.sh.
cmake_minimum_required(VERSION 3.16)
project(xrtailor_cuda LANGUAGES C CXX CUDA)

if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release)
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CUDA_STANDARD 17)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)
set(CMAKE_CXX_VISIBILITY_PRESET hidden)

get_filename_component(ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../../.." ABSOLUTE)
set(XRTAILOR "${ROOT}/xrtailor")
set(SHARED "${ROOT}/web/packages/backend-wasm/native")

# The parts of XRTailor that the Swift solver needs, without its window, files and character.
file(GLOB_RECURSE XRTAILOR_SOURCES
    "${XRTAILOR}/src/math/*.cu"
    "${XRTAILOR}/src/memory/*.cu"
    "${XRTAILOR}/src/physics/broad_phase/*.cu"
    "${XRTAILOR}/src/physics/graph_coloring/*.cu"
)
list(APPEND XRTAILOR_SOURCES
    "${XRTAILOR}/src/core/DeviceHelper.cu"
    "${XRTAILOR}/src/physics/ClothSolverHelper.cu"
    "${XRTAILOR}/src/physics/PhysicsMesh.cu"
    "${XRTAILOR}/src/physics/PhysicsMeshHelper.cu"
    "${XRTAILOR}/src/physics/dynamics/BasicSolver.cu"
    "${XRTAILOR}/src/physics/dynamics/BasicSolverHelper.cu"
    "${XRTAILOR}/src/physics/pbd_collision/PBDCollision.cu"
    "${XRTAILOR}/src/physics/representative_triangle/RTriangle.cu"
    "${XRTAILOR}/src/utils/Timer.cpp"
)

add_library(xrtailor_cuda MODULE
    alloc_host.c binding.cpp prepare.cpp session.cu
    "${SHARED}/edges.c" "${SHARED}/mass.c" "${SHARED}/patch.c"
    ${XRTAILOR_SOURCES}
)
target_precompile_headers(xrtailor_cuda PRIVATE
    "$<$<COMPILE_LANGUAGE:CXX>:${XRTAILOR}/include/xrtailor/core/Precompiled.h>"
    "$<$<COMPILE_LANGUAGE:CUDA>:${XRTAILOR}/include/xrtailor/core/Precompiled.h>"
)
target_include_directories(xrtailor_cuda PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}" "${SHARED}"
    "${ROOT}/web/node_modules/node-api-headers/include"
    "${XRTAILOR}/include"
    "${CMAKE_CUDA_TOOLKIT_INCLUDE_DIRECTORIES}"
    # Only their headers: some of XRTailor's include those of its window.
    "${ROOT}/install/glfw/include" "${ROOT}/install/jsoncpp/include" "${ROOT}/install/spdlog/include"
    "${ROOT}/3rd_party/glm" "${ROOT}/3rd_party/glad/include" "${ROOT}/3rd_party/vcglib"
    "${ROOT}/3rd_party/vcglib/eigenlib" "${ROOT}/3rd_party/cuda" "${ROOT}/3rd_party/imgui"
)
# The same options as the desktop program.
target_compile_options(xrtailor_cuda PRIVATE
    $<$<COMPILE_LANGUAGE:CXX>:-w>
    "$<$<COMPILE_LANGUAGE:CUDA>:-w;--expt-extended-lambda;--expt-relaxed-constexpr;--use_fast_math>"
)
# Only the driver is needed to run: CUDA's runtime and the C++ library are inside the module.
target_link_options(xrtailor_cuda PRIVATE
    -static-libgcc -static-libstdc++ -Wl,--no-undefined-version -Wl,--exclude-libs,ALL)
set_target_properties(xrtailor_cuda PROPERTIES
    PREFIX "" SUFFIX ".node"
    CUDA_ARCHITECTURES 75
    CUDA_RUNTIME_LIBRARY Static
    CUDA_SEPARABLE_COMPILATION ON
    CUDA_RESOLVE_DEVICE_SYMBOLS ON
    LIBRARY_OUTPUT_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/../dist"
)
