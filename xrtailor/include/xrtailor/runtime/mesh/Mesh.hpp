#pragma once

#include <thrust/host_vector.h>
#include <vcg/complex/complex.h>
#include <vcg/complex/algorithms/create/platonic.h>

#include <xrtailor/core/Common.hpp>
#include <xrtailor/memory/RenderableVertex.cuh>
#include <xrtailor/runtime/mesh/Types.hpp>
#include <xrtailor/runtime/mesh/MeshIO.hpp>
#include <xrtailor/utils/Geodesic.hpp>
#include <xrtailor/utils/Logger.hpp>

namespace XRTailor {

class Mesh {
 public:
  Mesh(const MeshData& data, uint id) {
    LOG_TRACE("Construct mesh");
    std::vector<uint> indices;

    auto num_vertices = data.positions.size();
    auto num_faces = data.indices.size();

    LOG_DEBUG(
        "Walk through each of the mesh's faces and retrieve the corresponding vertex indices.");
    for (uint i = 0; i < num_faces; i++) {
      std::vector<XRTailor::Index> face = data.indices[i];
      for (uint j = 0; j < 3; j++) {
        // retrieve all indices of the face and store them in the indices vector
        indices.push_back(face[j].position);
      }
    }
    Initialize(data.positions, VertexNormals(data), indices);

    // makes the mesh build format compatible with vcg
    std::vector<vcg::Point3f> coordVec;
    std::vector<vcg::Point3i> indexVec;

    for (size_t i = 0; i < num_vertices; i++) {
      Vector3 pos = positions_[i];
      coordVec.push_back(vcg::Point3f(static_cast<float>(pos.x), static_cast<float>(pos.y),
                                      static_cast<float>(pos.z)));
    }

    for (size_t i = 0; i < num_faces; i++) {
      uint idx1 = indices_[i * 3];
      uint idx2 = indices_[i * 3 + 1];
      uint idx3 = indices_[i * 3 + 2];
      indexVec.push_back(vcg::Point3i(idx1, idx2, idx3));
    }

    vcg::tri::BuildMeshFromCoordVectorIndexVector(tmesh_, coordVec, indexVec);

    for (size_t i = 0; i < num_faces; i++) {
      auto f = &tmesh_.face[i];
      for (int j = 0; j < 3; ++j) {
        Vector3 normal = normals_[indices_[i * 3 + j]];
        f->V(j)->N() =
            TailorFace::NormalType(static_cast<float>(normal.x), static_cast<float>(normal.y),
                                   static_cast<float>(normal.z));
      }
    }

    // some cleaning to get rid of bad file formats like stl that duplicate vertexes..
    int dup = vcg::tri::Clean<TailorMesh>::RemoveDuplicateVertex(tmesh_);
    int unref = vcg::tri::Clean<TailorMesh>::RemoveUnreferencedVertex(tmesh_);
    LOG_INFO("Removed {} duplicate and {} unreferenced vertices", dup, unref);

    vcg::tri::UpdateTopology<TailorMesh>::FaceFace(tmesh_);
    vcg::tri::UpdateTopology<TailorMesh>::AllocateEdge(tmesh_);
    vcg::tri::UpdateTopology<TailorMesh>::VertexFace(tmesh_);
    vcg::tri::UpdateTopology<TailorMesh>::VertexEdge(tmesh_);
    vcg::tri::UpdateTopology<TailorMesh>::EdgeEdge(tmesh_);

    ParseBoundaries();
    LOG_INFO("Imported mesh: #VERTS: {}, #FACES: {}, #EDGES: {}", tmesh_.VN(), tmesh_.FN(),
             tmesh_.EN());
    id_ = id;
  }

  Mesh(const std::vector<Vector3>& vertices,
       const std::vector<Vector3>& normals = std::vector<Vector3>(),
       const std::vector<uint>& indices = std::vector<uint>()) {
    Initialize(vertices, normals, indices);
  }

  Mesh(const Mesh&) = delete;

  ~Mesh() {
    if (ebo_ > 0) {
      glDeleteBuffers(1, &ebo_);
    }
    if (vbo_ > 0) {
      glDeleteBuffers(1, &vbo_);
    }
    if (vao_ > 0) {
      glDeleteVertexArrays(1, &vao_);
    }
  }

  uint Index() { return id_; }

  uint VAO() const {
    if (vao_ == 0) {
      LOG_ERROR("Access VAO of 0. Possibly uninitialized.");
    }
    return vao_;
  }

  bool UseIndices() const { return indices_.size() > 0; }

  uint DrawCount() const {
    if (UseIndices()) {
      return (uint)indices_.size();
    } else {
      return (uint)tmesh_.vert.size();
    }
  }

  const std::vector<Vector3>& Positions() const { return positions_; }

  const std::vector<Vector3>& Normals() const { return normals_; }

  const std::vector<uint>& Indices() const { return indices_; }

  const std::vector<uint>& AttachedIndices() const { return attached_indices_; }

  const std::vector<Scalar>& BindDistances() const { return bind_distances_; }

  const std::vector<Scalar>& BindStiffnesses() const { return bind_stiffnesses_; }

  const std::vector<uint>& BindedIndices() const { return binded_indices_; }

  const std::vector<uint>& FixedIndices() const { return fixed_indices_; }

  Scalar VertexMass() const { return vertex_mass_; }

  void SetVertexMass(Scalar mass) { vertex_mass_ = mass; }

  const std::vector<std::vector<Scalar>>& GeodesicDistances() const { return geodesic_distances_; }

  TailorMesh& TMesh() { return tmesh_; }

  const GLuint VBO() const { return vbo_; }

  std::vector<Vector3> ComputeNormals(const std::vector<Vector3> positions) {
    std::vector<Vector3> normals(positions.size());
    for (int i = 0; i < indices_.size(); i += 3) {
      auto idx1 = indices_[i];
      auto idx2 = indices_[i + 1];
      auto idx3 = indices_[i + 2];

      auto p1 = positions[idx1];
      auto p2 = positions[idx2];
      auto p3 = positions[idx3];

      auto normal = glm::cross(p2 - p1, p3 - p1);
      normals[idx1] += normal;
      normals[idx2] += normal;
      normals[idx3] += normal;
    }
    for (int i = 0; i < normals.size(); i++) {
      normals[i] = glm::normalize(normals[i]);
    }
    return normals;
  }

  struct BindingComp {
    bool operator()(const BindingParam& A, const BindingParam& B) const { return A.idx < B.idx; }
  };

  void ParseBoundaries();

  static int GetIndex(TailorVertex* v, TailorMesh& m);

  static int GetIndex(TailorEdge* e, TailorMesh& m);

  static int GetIndex(TailorFace* f, TailorMesh& m);

  static int GetEdgeIndex(TailorFace* f, TailorEdge* e);

  static void GetNeighbors(TailorVertex* v, std::vector<TailorVertex*>& neighbors);

  void AddAttachedVertices(std::vector<uint>& indices);

  void AddVertices(const int& EXTEND_MODE, std::vector<uint>& markers, std::vector<uint>& target);

  void AddBindedVertices(const int& EXTEND_MODE, std::vector<BindingParam>& binding_params);

  void ApplyBindings();

  void AddFixedVertices(const std::vector<uint>& indices);

  void BuildGeodesic();

  thrust::host_vector<uint> FaceEdgeIndices();

 private:
  std::vector<Vector3> positions_;
  std::vector<Vector3> normals_;
  std::vector<uint> indices_;

  TailorMesh tmesh_;
  std::vector<std::vector<TailorVertex*>> boundaries_;

  // attachments
  std::vector<uint> attached_indices_;
  std::vector<uint> fixed_indices_;
  Scalar vertex_mass_ = static_cast<Scalar>(1.0);
  std::set<BindingParam, BindingComp> extended_bindings_;
  std::vector<uint> binded_indices_;
  std::vector<Scalar> bind_stiffnesses_;
  std::vector<Scalar> bind_distances_;

  std::vector<uint> geodesic_previous_;
  std::vector<std::vector<Scalar>> geodesic_distances_;

  uint id_;
  GLuint vao_ = 0;  // Vertex Attribute Object
  GLuint ebo_ = 0;  // Element Buffer Object
  GLuint vbo_;      // Vertex Buffer Object

  // One normal per vertex, whatever the file provides: normals are indexed separately
  // from positions, so there can be more or fewer of them, or none at all.
  static std::vector<Vector3> VertexNormals(const MeshData& data) {
    std::vector<Vector3> from_file(data.positions.size(), Vector3(0));
    std::vector<Vector3> from_faces(data.positions.size(), Vector3(0));
    for (const auto& face : data.indices) {
      const Vector3& p0 = data.positions[face[0].position];
      Vector3 face_normal = glm::cross(data.positions[face[1].position] - p0,
                                       data.positions[face[2].position] - p0);
      for (uint j = 0; j < 3; j++) {
        int n = face[j].normal;
        if (n >= 0 && n < static_cast<int>(data.normals.size())) {
          from_file[face[j].position] += data.normals[n];
        }
        from_faces[face[j].position] += face_normal;
      }
    }
    for (size_t i = 0; i < from_file.size(); i++) {
      Vector3& n = from_file[i];
      if (glm::length(n) < static_cast<Scalar>(1e-6)) {
        n = from_faces[i];
      }
      Scalar length = glm::length(n);
      n = length > 0 ? n / length : Vector3(0, 1, 0);
    }
    return from_file;
  }

  void Initialize(const std::vector<Vector3>& vertices, const std::vector<Vector3>& normals,
                  const std::vector<uint>& indices) {
    positions_ = vertices;
    normals_ = normals;
    indices_ = indices;

    LOG_INFO("Construct render proxy");
    size_t n_normals = normals.size();
    std::vector<RenderableVertex> renderable_vertices(positions_.size());
    for (size_t i = 0; i < positions_.size(); i++) {
      RenderableVertex& rv = renderable_vertices[i];
      rv.x = positions_[i];
      if (i < n_normals)
        rv.n = normals_[i];
    }
    LOG_INFO("Bind Vertex Attribute Object");
    glGenVertexArrays(1, &vao_);
    glBindVertexArray(vao_);

    LOG_INFO("Copy vertices array in a buffer for OpenGL to use");
    glGenBuffers(1, &vbo_);
    glBindBuffer(GL_ARRAY_BUFFER, vbo_);
    glBufferData(GL_ARRAY_BUFFER, renderable_vertices.size() * sizeof(RenderableVertex),
                 renderable_vertices.data(), GL_STATIC_DRAW);

    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0, 3, GL_FLOAT, GL_FALSE, sizeof(RenderableVertex),
                          reinterpret_cast<void*>(offsetof(RenderableVertex, x)));
    glEnableVertexAttribArray(1);
    glVertexAttribPointer(1, 3, GL_FLOAT, GL_FALSE, sizeof(RenderableVertex),
                          reinterpret_cast<void*>(offsetof(RenderableVertex, n)));

    glBindBuffer(GL_ARRAY_BUFFER, 0);
    LOG_INFO("Copy index array in a element buffer for OpenGL to use");
    if (UseIndices()) {
      glGenBuffers(1, &ebo_);
      glBindBuffer(GL_ELEMENT_ARRAY_BUFFER, ebo_);
      glBufferData(GL_ELEMENT_ARRAY_BUFFER, indices.size() * sizeof(uint), indices.data(),
                   GL_STATIC_DRAW);
    }
    glBindVertexArray(0);
    LOG_INFO("Mesh initialized");
  }
};
}  // namespace XRTailor