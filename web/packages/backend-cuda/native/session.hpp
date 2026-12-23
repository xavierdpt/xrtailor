// A simulation with XRTailor's CUDA solver, without its window or global settings.
// Plain C++, so that the binding doesn't need the CUDA compiler.
#pragma once

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

struct HandSpec {
  uint32_t triangle;
  float u, v, radius;
  float target[3];
  float force, speed;
};

enum class Technique { BEND, STRETCH, SELF_COLLISION, BODY_CONTACT };

struct ConstraintSpec {
  Technique type;
  std::vector<float> settings;  // in the order of capabilities, in src/index.ts
};

struct ColliderSpec {
  int type;  // as SDFCollider: 0 is a sphere, 1 a floor
  float x, y, z, radius;
};

// A still body made of triangles. Vertices at the same place must be merged.
struct BodySpec {
  std::vector<float> positions;
  std::vector<uint32_t> triangles;
};

struct SceneSpec {
  std::vector<float> rest, start;  // x, y, z of each vertex
  std::vector<uint32_t> triangles;
  std::vector<float> inverse_mass;  // 0 means pinned
  float density;                    // 0 keeps inverse_mass
  float gravity[3];
  float frame_time;  // seconds
  int substeps, iterations;
  float damping;
  std::vector<HandSpec> hands;
  std::vector<ConstraintSpec> constraints;
  std::vector<ColliderSpec> colliders;
  std::vector<BodySpec> bodies;
};

struct FrameResult {
  std::vector<float> positions;
  float moved;               // the longest distance of a vertex, in metres
  std::vector<float> hands;  // for each: metres left, newtons used
};

// Everything here may throw std::exception. XRTailor keeps its settings in one place on the
// graphics card, so only one call may run at a time: the binding makes sure of that.
class Session {
 public:
  explicit Session(const SceneSpec& scene);
  ~Session();
  FrameResult Step();

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

// The name of the graphics card. Throws if there is none that works.
std::string DeviceName();
