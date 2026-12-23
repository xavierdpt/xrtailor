// Prepares a mesh for the solver. The work is done by the C code of the WebAssembly solver.
#pragma once

#include <cstdint>
#include <vector>

#include "session.hpp"

struct Prepared {
  std::vector<int> edge_a, edge_b;
  std::vector<float> edge_length;
  std::vector<uint32_t> triangle_edges;  // 3 per triangle
  std::vector<uint32_t> hinges;          // 4 vertices for each pair of triangles: the shared edge first
  std::vector<float> hinge_angles;       // at rest, 0 when flat
  std::vector<float> inverse_mass;
  float average_edge;
  struct Patch {
    std::vector<uint32_t> vertices;
    std::vector<float> weights;
  };
  std::vector<Patch> patches;  // one per hand
};

Prepared Prepare(const SceneSpec& scene);
