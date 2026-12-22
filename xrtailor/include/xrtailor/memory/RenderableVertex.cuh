#pragma once

#include <cuda_runtime.h>

#include <xrtailor/core/Scalar.cuh>

namespace XRTailor {

class RenderableVertex {
 public:
  glm::vec3 x, n;
  __host__ __device__ RenderableVertex();
  ~RenderableVertex() = default;
};

}  // namespace XRTailor
