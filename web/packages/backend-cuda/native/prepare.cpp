#include "prepare.hpp"

#include <algorithm>
#include <cmath>
#include <new>
#include <unordered_map>

extern "C" {
#include "alloc.h"
#include "edges.h"
#include "mass.h"
#include "patch.h"
}

namespace {

Vec3 Subtract(Vec3 a, Vec3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
Vec3 Cross(Vec3 a, Vec3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
float Dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

}  // namespace

Prepared Prepare(const SceneSpec& scene) {
  const Vec3* x = reinterpret_cast<const Vec3*>(scene.rest.data());
  const uint32_t vertex_count = scene.rest.size() / 3, triangle_count = scene.triangles.size() / 3;
  const Mesh mesh = {vertex_count, triangle_count, x, scene.triangles.data()};
  Prepared result;

  uint32_t edge_count;
  Edge* edges = mesh_edges(&mesh, &edge_count);
  if (!edges) throw std::bad_alloc();
  std::unordered_map<uint64_t, uint32_t> index;
  auto key = [](uint32_t a, uint32_t b) { return uint64_t(std::min(a, b)) << 32 | std::max(a, b); };
  float total = 0;
  for (uint32_t i = 0; i < edge_count; i++) {
    const Edge e = edges[i];
    const Vec3 side = Subtract(x[e.b], x[e.a]);
    const float length = std::sqrt(Dot(side, side));
    index[key(e.a, e.b)] = i;
    result.edge_a.push_back(e.a);
    result.edge_b.push_back(e.b);
    result.edge_length.push_back(length);
    total += length;
    if (e.c == NO_VERTEX || e.d == NO_VERTEX) continue;
    // As in GenerateBendingElements: 0 when flat, without a side.
    const Vec3 n1 = Cross(side, Subtract(x[e.c], x[e.a])), n2 = Cross(Subtract(x[e.d], x[e.a]), side);
    const float size = std::sqrt(Dot(n1, n1) * Dot(n2, n2));
    if (size <= 0) continue;
    result.hinges.insert(result.hinges.end(), {e.a, e.b, e.c, e.d});
    result.hinge_angles.push_back(std::acos(std::max(-1.f, std::min(1.f, Dot(n1, n2) / size))));
  }
  wasm_free(edges);
  result.average_edge = edge_count ? total / edge_count : 0;

  for (uint32_t i = 0; i < scene.triangles.size(); i++) {
    const uint32_t a = scene.triangles[i], b = scene.triangles[i % 3 == 2 ? i - 2 : i + 1];
    const auto found = index.find(key(a, b));  // missing if a triangle repeats a vertex
    result.triangle_edges.push_back(found == index.end() ? 0 : found->second);
  }

  result.inverse_mass = scene.inverse_mass;
  if (scene.density > 0) mesh_weigh(&mesh, scene.density, result.inverse_mass.data());

  std::vector<float> weights(vertex_count);
  for (const HandSpec& hand : scene.hands) {
    const float share[3] = {1 - hand.u - hand.v, hand.u, hand.v};
    if (!patch_weights(&mesh, hand.triangle, share, hand.radius, weights.data())) throw std::bad_alloc();
    Prepared::Patch patch;
    for (uint32_t i = 0; i < vertex_count; i++) {
      if (!(weights[i] > 0)) continue;
      patch.vertices.push_back(i);
      patch.weights.push_back(weights[i]);
    }
    result.patches.push_back(patch);
  }
  return result;
}
