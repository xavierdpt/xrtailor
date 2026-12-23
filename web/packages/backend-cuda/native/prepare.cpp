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

uint64_t Key(uint32_t a, uint32_t b) { return uint64_t(std::min(a, b)) << 32 | std::max(a, b); }

MeshEdges Number(const Edge* edges, uint32_t count, const std::vector<uint32_t>& triangles) {
  MeshEdges result;
  std::unordered_map<uint64_t, uint32_t> index;
  for (uint32_t i = 0; i < count; i++) {
    index[Key(edges[i].a, edges[i].b)] = i;
    result.ends.push_back(edges[i].a);
    result.ends.push_back(edges[i].b);
  }
  for (uint32_t i = 0; i < triangles.size(); i++) {
    const auto found = index.find(Key(triangles[i], triangles[i % 3 == 2 ? i - 2 : i + 1]));
    result.triangle_edges.push_back(found == index.end() ? 0 : found->second);  // missing if a vertex is repeated
  }
  return result;
}

}  // namespace

MeshEdges FindEdges(const std::vector<float>& positions, const std::vector<uint32_t>& triangles) {
  const Mesh mesh = {uint32_t(positions.size() / 3), uint32_t(triangles.size() / 3),
                     reinterpret_cast<const Vec3*>(positions.data()), triangles.data()};
  uint32_t count;
  Edge* edges = mesh_edges(&mesh, &count);
  if (!edges) throw std::bad_alloc();
  const MeshEdges result = Number(edges, count, triangles);
  wasm_free(edges);
  return result;
}

Prepared Prepare(const SceneSpec& scene) {
  const Vec3* x = reinterpret_cast<const Vec3*>(scene.rest.data());
  const uint32_t vertex_count = scene.rest.size() / 3, triangle_count = scene.triangles.size() / 3;
  const Mesh mesh = {vertex_count, triangle_count, x, scene.triangles.data()};
  Prepared result;

  uint32_t edge_count;
  Edge* edges = mesh_edges(&mesh, &edge_count);
  if (!edges) throw std::bad_alloc();
  float total = 0;
  for (uint32_t i = 0; i < edge_count; i++) {
    const Edge e = edges[i];
    const Vec3 side = Subtract(x[e.b], x[e.a]);
    const float length = std::sqrt(Dot(side, side));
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
  result.edges = Number(edges, edge_count, scene.triangles);
  wasm_free(edges);
  result.average_edge = edge_count ? total / edge_count : 0;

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
