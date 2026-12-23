#include "session.hpp"
#include "prepare.hpp"

#include <chrono>
#include <cmath>
#include <stdexcept>

#include <xrtailor/core/Common.hpp>
#include <xrtailor/core/DeviceHelper.cuh>
#include <xrtailor/memory/MemoryPool.cuh>
#include <xrtailor/physics/ClothSolverHelper.cuh>
#include <xrtailor/physics/PhysicsMesh.cuh>
#include <xrtailor/physics/broad_phase/lbvh/BVH.cuh>
#include <xrtailor/physics/broad_phase/spatial_hash/SpatialHashGPU.cuh>
#include <xrtailor/physics/dynamics/BasicSolver.cuh>
#include <xrtailor/physics/pbd_collision/Constraint.cuh>
#include <xrtailor/physics/representative_triangle/RTriangle.cuh>
#include <xrtailor/utils/Timer.hpp>

using namespace XRTailor;

// XRTailor's timers ask GLFW for the time. There is no window here, and so no GLFW.
extern "C" double glfwGetTime() {
  using namespace std::chrono;
  return duration<double>(steady_clock::now().time_since_epoch()).count();
}

namespace {

const int MAX_NEIGHBORS = 64;
const int HASH_INTERVAL = 3;           // substeps between two searches of neighbours, as in the examples
const Scalar HASH_CELL_SIZE = 1.5f;    // as a multiple of the thickness, same
const Scalar RELAXATION = 0.9f;        // same

const int CONTACT_INTERVAL = 5;        // iterations between two searches of contacts with the body
const Scalar BODY_DISTANCE = 1e-3f;    // that XRTailor keeps from the surface it is given
const Scalar BODY_DEPTH = 0.03f;       // how deep in the body a vertex is still found, in metres
const Scalar RECOVERY_SPEED = 1.0f;    // at which it then comes out, in metres per second

// A hand: see constraint_grab.c in backend-wasm, which does the same.
struct Grab {
  uint start, count;  // its patch, in the arrays of all patches
  Vector3 target, pull;
  Scalar force, speed;
  Scalar response;  // how far the average moves for one unit of lambda
  Vector3 lambda;   // correction so far in this substep
  Scalar total;     // sum of the forces of this frame's substeps
};

struct SetupItem {
  Vector3 start;
  Scalar inverse_mass;
};

__global__ void SetupNodes_Kernel(Node** nodes, const SetupItem* items, uint count) {
  GET_CUDA_ID(i, count);
  nodes[i]->x0 = nodes[i]->x1 = nodes[i]->x = items[i].start;
  nodes[i]->inv_mass = items[i].inverse_mass;
  nodes[i]->is_free = items[i].inverse_mass > 0;
}

__device__ Vector3 Center(const Grab& grab, const uint* vertices, const Scalar* weights, Node** nodes,
                          bool predicted) {
  Vector3 sum(0);
  for (uint k = grab.start; k < grab.start + grab.count; k++) {
    const Node* node = nodes[vertices[k]];
    sum += weights[k] * (predicted ? node->x : node->x0);
  }
  return sum;
}

__global__ void SetupGrabs_Kernel(Grab* grabs, const uint* vertices, const Scalar* weights, Node** nodes,
                                  uint count) {
  GET_CUDA_ID(i, count);
  Grab& grab = grabs[i];
  grab.pull = Center(grab, vertices, weights, nodes, false);
  grab.response = 0;
  for (uint k = grab.start; k < grab.start + grab.count; k++)
    grab.response += weights[k] * weights[k] * nodes[vertices[k]]->inv_mass;
}

__global__ void BeginGrabs_Kernel(Grab* grabs, Scalar dt, bool new_frame, uint count) {
  GET_CUDA_ID(i, count);
  Grab& grab = grabs[i];
  if (new_frame) grab.total = 0;
  grab.lambda = Vector3(0);
  // A sudden pull would shake the cloth
  const Vector3 left = grab.target - grab.pull;
  const Scalar distance = glm::length(left), move = grab.speed * dt;
  grab.pull = distance > move ? grab.pull + left * (move / distance) : grab.target;
}

// Pulls the weighted average of each patch, so that the cloth can turn around it
__global__ void SolveGrabs_Kernel(Grab* grabs, const uint* vertices, const Scalar* weights, Node** nodes,
                                  Scalar dt, uint count) {
  GET_CUDA_ID(i, count);
  Grab& grab = grabs[i];
  if (grab.response <= 0)  // everything grabbed is pinned
    return;
  const Vector3 left = grab.pull - Center(grab, vertices, weights, nodes, true);
  Vector3 lambda = grab.lambda + left / grab.response;
  const Scalar size = glm::length(lambda), limit = grab.force * dt * dt;
  if (size > limit) lambda *= limit / size;
  const Vector3 delta = lambda - grab.lambda;
  grab.lambda = lambda;
  for (uint k = grab.start; k < grab.start + grab.count; k++) {
    Node* node = nodes[vertices[k]];
    const Vector3 move = delta * (weights[k] * node->inv_mass);
    for (int j = 0; j < 3; j++) atomicAdd(&node->x[j], move[j]);  // two hands may share a vertex
  }
}

__global__ void EndGrabs_Kernel(Grab* grabs, Scalar dt, uint count) {
  GET_CUDA_ID(i, count);
  grabs[i].total += glm::length(grabs[i].lambda) / (dt * dt);
}

__global__ void ReportGrabs_Kernel(const Grab* grabs, const uint* vertices, const Scalar* weights,
                                   Node** nodes, Scalar* values, int substeps, uint count) {
  GET_CUDA_ID(i, count);
  values[2 * i] = glm::length(grabs[i].target - Center(grabs[i], vertices, weights, nodes, false));
  values[2 * i + 1] = grabs[i].total / substeps;
}

void Check(cudaError_t error, const char* what) {
  if (error != cudaSuccess) throw std::runtime_error(std::string(what) + ": " + cudaGetErrorString(error));
}

}  // namespace

std::string DeviceName() {
  int count = 0;
  Check(cudaGetDeviceCount(&count), "CUDA can't start");
  if (count == 0) throw std::runtime_error("there is no NVIDIA graphics card");
  cudaDeviceProp properties;
  Check(cudaGetDeviceProperties(&properties, 0), "CUDA can't read the graphics card");
  return properties.name;
}

struct Session::Impl {
  SimParams params;
  SceneSpec scene;
  std::shared_ptr<MemoryPool> pool;
  std::shared_ptr<PhysicsMesh> cloth;
  BasicConstraint::StretchSolver stretch;
  BasicConstraint::BendSolver bend;
  std::shared_ptr<SpatialHashGPU> hash;
  thrust::device_vector<SDFCollider> colliders;
  thrust::device_vector<Grab> grabs;
  thrust::device_vector<uint> patch_vertices;
  thrust::device_vector<Scalar> patch_weights;
  thrust::device_vector<Scalar> reports;
  std::vector<float> previous;

  // The body, if any. It doesn't move, so its tree is built once.
  std::shared_ptr<PhysicsMesh> body;
  std::shared_ptr<BVH> tree;
  std::shared_ptr<PBDCollision::DCD::VFConstraint> nearest;
  std::shared_ptr<PBDCollision::DCD::EEConstraint> edges;
  std::shared_ptr<PBDCollision::CCD::RTConstraint> crossed;

  explicit Impl(const SceneSpec& spec) : scene(spec) {
    // Must outlive every session: XRTailor's timers are found through a global pointer
    static Timer timer;
    const int n_vertices = scene.rest.size() / 3, n_triangles = scene.triangles.size() / 3;
    const Prepared mesh = Prepare(scene);
    const int n_edges = mesh.edge_a.size();
    // MemoryPool would end the whole process
    if (n_vertices > NODE_POOL_SIZE || n_triangles > FACE_POOL_SIZE || n_edges > EDGE_POOL_SIZE)
      throw std::length_error("the cloth has too many triangles for the CUDA solver");

    params.num_particles = params.num_overall_particles = n_vertices;
    params.num_edges = n_edges;
    params.num_faces = n_triangles;
    params.num_substeps = scene.substeps;
    params.num_iterations = scene.iterations;
    params.gravity = Vector3(scene.gravity[0], scene.gravity[1], scene.gravity[2]);
    params.damping = scene.damping;
    params.delta_time = scene.frame_time;
    params.max_num_neighbors = MAX_NEIGHBORS;
    params.relaxation_factor = RELAXATION;

    pool = std::make_shared<MemoryPool>();
    cloth = std::make_shared<PhysicsMesh>(pool);
    Register(*cloth, scene.rest, scene.triangles, mesh.edges, true);
    pool->SetupTmpPositions(n_vertices);
    pool->SetupDeltas(n_vertices);

    const uint seed = 1;  // the same colors, and so nearly the same result, at each run
    for (const ConstraintSpec& constraint : scene.constraints) {
      const std::vector<float>& s = constraint.settings;
      switch (constraint.type) {
        case Technique::BEND:
          if (mesh.hinge_angles.empty()) break;
          bend.AddCloth(mesh.hinges, mesh.hinge_angles, s[0]);
          bend.SetupGraphColoring(seed);
          break;
        case Technique::STRETCH:
          if (n_edges == 0) break;
          stretch.AddCloth(mesh.edge_a, mesh.edge_b, mesh.edge_length, s[0]);
          // Replaces the size of the constraints by the same one
          stretch.SetupGraphColoring(pointer(cloth->edges), n_edges, seed);
          break;
        case Technique::SELF_COLLISION:
          params.particle_diameter = s[0] > 0 ? s[0] : mesh.average_edge;
          hash = std::make_shared<SpatialHashGPU>(params.particle_diameter, n_vertices, HASH_CELL_SIZE,
                                                  MAX_NEIGHBORS);
          hash->SetInitialPositions(pointer(cloth->nodes), n_vertices);  // still at rest
          break;
        case Technique::BODY_CONTACT:
          params.collision_margin = s[0];
          params.sdf_friction = s[1];
          break;
      }
    }

    thrust::host_vector<SDFCollider> h_colliders;
    for (const ColliderSpec& c : scene.colliders) {
      SDFCollider collider;
      collider.type = c.type;
      collider.position = Vector3(c.x, c.y, c.z);
      collider.scale = Vector3(c.radius);
      h_colliders.push_back(collider);
    }
    colliders = h_colliders;

    thrust::host_vector<SetupItem> h_items(n_vertices);
    for (int i = 0; i < n_vertices; i++) {
      h_items[i].start = Vector3(scene.start[3 * i], scene.start[3 * i + 1], scene.start[3 * i + 2]);
      h_items[i].inverse_mass = mesh.inverse_mass[i];
    }
    thrust::device_vector<SetupItem> items = h_items;
    CUDA_CALL(SetupNodes_Kernel, n_vertices)(pointer(cloth->nodes), pointer(items), n_vertices);

    if (!scene.hands.empty()) {
      thrust::host_vector<Grab> h_grabs;
      thrust::host_vector<uint> h_vertices;
      thrust::host_vector<Scalar> h_weights;
      for (size_t i = 0; i < scene.hands.size(); i++) {
        const HandSpec& hand = scene.hands[i];
        const Prepared::Patch& patch = mesh.patches[i];
        Grab grab = {};
        grab.start = h_vertices.size();
        grab.count = patch.vertices.size();
        grab.target = Vector3(hand.target[0], hand.target[1], hand.target[2]);
        grab.force = hand.force;
        grab.speed = hand.speed;
        h_grabs.push_back(grab);
        h_vertices.insert(h_vertices.end(), patch.vertices.begin(), patch.vertices.end());
        h_weights.insert(h_weights.end(), patch.weights.begin(), patch.weights.end());
      }
      grabs = h_grabs;
      patch_vertices = h_vertices;
      patch_weights = h_weights;
      reports.resize(2 * grabs.size());
      const uint n_grabs = grabs.size();
      CUDA_CALL(SetupGrabs_Kernel, n_grabs)
      (pointer(grabs), pointer(patch_vertices), pointer(patch_weights), pointer(cloth->nodes), n_grabs);
    }
    if (!scene.bodies.empty()) AddBody(n_vertices, n_edges, n_triangles);
    previous = scene.start;
    Check(cudaDeviceSynchronize(), "CUDA could not prepare the cloth");
  }

  static void Register(PhysicsMesh& mesh, const std::vector<float>& positions,
                       const std::vector<uint32_t>& triangles, const MeshEdges& edges, bool is_cloth) {
    std::vector<Vector3> x;
    for (size_t i = 0; i < positions.size(); i += 3)
      x.push_back(Vector3(positions[i], positions[i + 1], positions[i + 2]));
    mesh.RegisterNewMesh(x, triangles,
                         thrust::host_vector<uint>(edges.ends.begin(), edges.ends.end()),
                         thrust::host_vector<uint>(edges.triangle_edges.begin(), edges.triangle_edges.end()), 0,
                         is_cloth);
  }

  // As ClothSolverUniversal::Start, for a body that stays still.
  void AddBody(int cloth_vertices, int cloth_edges, int cloth_triangles) {
    BodySpec all;  // XRTailor collides with one mesh, which may have several parts
    for (const BodySpec& part : scene.bodies) {
      const uint32_t first = all.positions.size() / 3;
      all.positions.insert(all.positions.end(), part.positions.begin(), part.positions.end());
      for (uint32_t v : part.triangles) all.triangles.push_back(first + v);
    }
    const MeshEdges body_edges = FindEdges(all.positions, all.triangles);
    if (cloth_vertices + all.positions.size() / 3 > NODE_POOL_SIZE ||
        cloth_triangles + all.triangles.size() / 3 > FACE_POOL_SIZE ||
        cloth_edges + body_edges.ends.size() / 2 > EDGE_POOL_SIZE)
      throw std::length_error("the body has too many triangles for the CUDA solver");

    body = std::make_shared<PhysicsMesh>(pool);
    body->SetPtrOffset(cloth_vertices, cloth_edges, cloth_triangles);
    Register(*body, all.positions, all.triangles, body_edges, false);
    body->UpdateNormals();
    body->Interpolate(0, 1);  // the position and normals used by the tree
    body->UpdateMidstepNormals();
    tree = std::make_shared<BVH>();
    tree->UpdateData(pointer(body->faces), 0, false, body->NumFaces());
    tree->Construct();
    const Scalar surface = std::max(params.collision_margin - BODY_DISTANCE, static_cast<Scalar>(0));
    tree->RefitMidstep(pointer(body->faces), surface, BODY_DEPTH);

    thrust::device_vector<uint> around, starts;
    BuildVFAdjacency(body, around, starts);
    auto owners = std::make_shared<RTriangle>();
    owners->Init(body->DeviceIndices(), around, starts);
    nearest = std::make_shared<PBDCollision::DCD::VFConstraint>(cloth_vertices);
    crossed = std::make_shared<PBDCollision::CCD::RTConstraint>(cloth_vertices);
    if (cloth_edges) edges = std::make_shared<PBDCollision::DCD::EEConstraint>(cloth_edges, owners);
  }

  void CollideBody(Scalar dt, int iteration) {
    Node** nodes = pointer(cloth->nodes);
    if (iteration % CONTACT_INTERVAL == 0) {
      nearest->Generate(nodes, tree);
      crossed->Generate(nodes, tree);
      if (edges) edges->Generate(nodes, pointer(cloth->edges), tree);
    }
    ContactResponse response;
    response.friction = params.sdf_friction;
    response.recovery = RECOVERY_SPEED * dt;
    // Vertices first: contacts between edges have no friction, and would leave it nothing to act on
    crossed->Solve(nodes, tree, response);
    nearest->Solve(nodes, tree, response);
    if (edges) {
      edges->Solve(pointer(cloth->edges), pointer(pool->deltas), pointer(pool->delta_counts), tree);
      ApplyDeltas(nodes, pointer(pool->deltas), pointer(pool->delta_counts));
    }
  }

  void Solve(const ConstraintSpec& constraint, Scalar dt, int iteration) {
    Node** nodes = pointer(cloth->nodes);
    switch (constraint.type) {
      case Technique::BEND:
        if (!bend.Coloring()) break;
        for (uint c = 0; c < bend.Coloring()->n_colors; c++) bend.Solve(nodes, c, dt, iteration);
        break;
      case Technique::STRETCH:
        if (!stretch.Coloring()) break;
        for (uint c = 0; c < stretch.Coloring()->n_colors; c++)
          stretch.Solve(nodes, pointer(pool->tmp_positions), c, dt, iteration);
        break;
      case Technique::SELF_COLLISION:
        CollideParticles(pointer(pool->deltas), pointer(pool->delta_counts), nodes, pointer(hash->neighbors));
        break;
      case Technique::BODY_CONTACT:
        if (body) CollideBody(dt, iteration);
        CollideSDF(nodes, pointer(colliders), colliders.size());
        break;
    }
  }

  // As ClothSolverBase::SimulateSwift, with hands, and with the constraints in the order of the scene.
  FrameResult Step() {
    Timer::NextFrame();  // otherwise the timers keep every measurement
    SetSimulationParams(&params);
    Node** nodes = pointer(cloth->nodes);
    const int n_vertices = params.num_particles;
    const uint n_grabs = grabs.size();
    const Scalar dt = scene.frame_time / scene.substeps;
    for (int substep = 0; substep < scene.substeps; substep++) {
      PredictPositions(nodes, dt, n_vertices);
      if (hash && substep % HASH_INTERVAL == 0) hash->Hash(nodes, n_vertices);
      if (n_grabs) {
        CUDA_CALL(BeginGrabs_Kernel, n_grabs)(pointer(grabs), dt, substep == 0, n_grabs);
      }
      for (int iteration = 0; iteration < scene.iterations; iteration++) {
        if (n_grabs) {
          CUDA_CALL(SolveGrabs_Kernel, n_grabs)
          (pointer(grabs), pointer(patch_vertices), pointer(patch_weights), nodes, dt, n_grabs);
        }
        for (const ConstraintSpec& constraint : scene.constraints) Solve(constraint, dt, iteration);
      }
      if (n_grabs) {
        CUDA_CALL(EndGrabs_Kernel, n_grabs)(pointer(grabs), dt, n_grabs);
      }
      Finalize(nodes, dt);
    }

    FrameResult result;
    if (n_grabs) {
      CUDA_CALL(ReportGrabs_Kernel, n_grabs)
      (pointer(grabs), pointer(patch_vertices), pointer(patch_weights), nodes, pointer(reports), scene.substeps,
       n_grabs);
      const thrust::host_vector<Scalar> h_reports = reports;
      result.hands.assign(h_reports.begin(), h_reports.end());
    }
    const thrust::host_vector<Vector3> positions = cloth->HostPositions();
    Check(cudaDeviceSynchronize(), "CUDA failed during the simulation");
    result.positions.reserve(3 * n_vertices);
    float longest = 0;
    for (int i = 0; i < n_vertices; i++) {
      const Vector3 x = positions[i];
      const Vector3 move = x - Vector3(previous[3 * i], previous[3 * i + 1], previous[3 * i + 2]);
      longest = std::max(longest, glm::length(move));
      result.positions.insert(result.positions.end(), {x.x, x.y, x.z});
    }
    result.moved = longest;
    previous = result.positions;
    return result;
  }
};

Session::Session(const SceneSpec& scene) : impl_(new Impl(scene)) {}
Session::~Session() = default;
FrameResult Session::Step() { return impl_->Step(); }
