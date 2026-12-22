#include <xrtailor/runtime/export/AlembicExporter.hpp>

#include <vector>
#include <glm/glm.hpp>

#include <xrtailor/runtime/mesh/Mesh.hpp>
#include <xrtailor/utils/Logger.hpp>

namespace XRTailor {
namespace Abc = Alembic::Abc;

void AlembicExporter::ExportAlembic(const std::string& name,
                                    std::shared_ptr<Mesh> _mesh) {

  std::vector<Abc::float32_t> verts;
  std::vector<Abc::int32_t> indices;
  std::vector<Abc::float32_t> normals;

  const std::vector<Vector3>& raw_verts = _mesh->Positions();
  const std::vector<uint>& raw_indices = _mesh->Indices();
  const std::vector<Vector3>& raw_normals = _mesh->Normals();

  size_t num_verts = raw_verts.size();
  size_t num_indices = raw_indices.size();
  size_t num_faces = num_indices / 3;

  size_t num_normals = raw_normals.size();

  size_t num_counts = num_faces;
  // "Face Counts" - number of vertices in each face.
  std::vector<Abc::int32_t> counts(num_counts, 3);

  for (auto v = raw_verts.begin(); v != raw_verts.end(); v++) {
    verts.emplace_back(static_cast<Abc::float32_t>(v->x));
    verts.emplace_back(static_cast<Abc::float32_t>(v->y));
    verts.emplace_back(static_cast<Abc::float32_t>(v->z));
  }

  for (auto idx = raw_indices.begin(); idx != raw_indices.end(); idx++) {
    indices.emplace_back(static_cast<Abc::int32_t>(*idx));
  }

  for (auto n = raw_normals.begin(); n != raw_normals.end(); n++) {
    normals.emplace_back(static_cast<Abc::float32_t>(n->x));
    normals.emplace_back(static_cast<Abc::float32_t>(n->y));
    normals.emplace_back(static_cast<Abc::float32_t>(n->z));
  }

  // Create an OArchive.
  // Like std::iostreams, we have a completely separate-but-parallel class
  // hierarchy for output and for input (OArchive, IArchive, and so on). This
  // maintains the important abstraction that Alembic is for storage,
  // representation, and archival. (as opposed to being a dynamic scene
  // manipulation framework).
  OArchive archive(

      // The hard link to the implementation.
      Alembic::AbcCoreOgawa::WriteArchive(),

      // The file name.
      // Because we're an OArchive, this is creating (or clobbering)
      // the archive with this filename.
      name);

  // Create a PolyMesh class.
  OPolyMesh meshy_obj(OObject(archive, kTop), "meshy");
  OPolyMeshSchema& mesh = meshy_obj.getSchema();

  ON3fGeomParam::Sample nsamp(
      N3fArraySample(reinterpret_cast<const N3f*>(normals.data()), num_normals), kFacevaryingScope);

  // Set a mesh sample.
  // We're creating the sample inline here,
  // but we could create a static sample and leave it around,
  // only modifying the parts that have changed.
  OPolyMeshSchema::Sample mesh_samp(
      V3fArraySample(reinterpret_cast<const V3f*>(verts.data()), num_verts),
      Int32ArraySample(indices.data(), num_indices), Int32ArraySample(counts.data(), num_counts),
      OV2fGeomParam::Sample(), nsamp);

  mesh.set(mesh_samp);

  // Alembic objects close themselves automatically when they go out
  // of scope. So - we don't have to do anything to finish
  // them off!
  LOG_INFO("Writing: {}", archive.getName());
}

// Alembic uses clockwise polygon winding, whereas OpenGL uses counter-clockwise, see
// https://github.com/alembic/alembic/wiki/Alembic-Conventions-and-Schema-Types
std::vector<Abc::int32_t> ApplyAlembicConvention(const std::vector<uint>& indices) {
  std::vector<Abc::int32_t> flipped;
  flipped.reserve(indices.size());
  for (size_t i = 0; i + 2 < indices.size(); i += 3) {
    flipped.push_back(indices[i]);
    flipped.push_back(indices[i + 2]);
    flipped.push_back(indices[i + 1]);
  }
  return flipped;
}

void AlembicExporter::ExportAlembic(const std::string& name, std::shared_ptr<Mesh> _mesh,
                                    std::shared_ptr<std::vector<Vector3*>> raw_verts_cache,
                                    std::shared_ptr<std::vector<Vector3*>> raw_normals_cache,
                                    uint index_offset, uint frame_rate) {
  size_t num_verts = _mesh->Positions().size();
  size_t num_frames = raw_verts_cache->size();

  std::vector<Abc::int32_t> indices = ApplyAlembicConvention(_mesh->Indices());
  size_t num_indices = indices.size();
  size_t num_faces = num_indices / 3;
  size_t num_counts = num_faces;
  // "Face Counts" - number of vertices in each face.
  std::vector<Abc::int32_t> counts(num_counts, 3);

  // Create an OArchive.
  // Like std::iostreams, we have a completely separate-but-parallel class
  // hierarchy for output and for input (OArchive, IArchive, and so on). This
  // maintains the important abstraction that Alembic is for storage,
  // representation, and archival. (as opposed to being a dynamic scene
  // manipulation framework).
  OArchive archive(
      // The hard link to the implementation.
      Alembic::AbcCoreOgawa::WriteArchive(),
      // The file name.
      // Because we're an OArchive, this is creating (or clobbering)
      // the archive with this filename.
      name);

  TimeSamplingPtr ts(new TimeSampling(1.0f / float(frame_rate), 0.0f));

  // Create a PolyMesh class.
  OPolyMesh meshy_obj(OObject(archive, kTop), "mesh", ts);
  OPolyMeshSchema& mesh_schema = meshy_obj.getSchema();

  for (size_t frame = 0; frame < num_frames; frame++) {
    std::vector<Abc::float32_t> verts;
    std::vector<Abc::float32_t> normals;
    Vector3* raw_verts = (*raw_verts_cache)[frame];
    Vector3* raw_normals = (*raw_normals_cache)[frame];
    for (size_t i = index_offset; i < index_offset + num_verts; i++) {
      verts.emplace_back(static_cast<Abc::float32_t>(raw_verts[i].x));
      verts.emplace_back(static_cast<Abc::float32_t>(raw_verts[i].y));
      verts.emplace_back(static_cast<Abc::float32_t>(raw_verts[i].z));

      normals.emplace_back(static_cast<Abc::float32_t>(raw_normals[i].x));
      normals.emplace_back(static_cast<Abc::float32_t>(raw_normals[i].y));
      normals.emplace_back(static_cast<Abc::float32_t>(raw_normals[i].z));
    }

    // Normals are per vertex and point outwards. The topology is written with the
    // first sample and shared by the others.
    ON3fGeomParam::Sample normals_sample(
        N3fArraySample(reinterpret_cast<const N3f*>(normals.data()), num_verts), kVertexScope);
    OPolyMeshSchema::Sample mesh_samp(
        V3fArraySample(reinterpret_cast<const V3f*>(verts.data()), num_verts),
        Int32ArraySample(indices.data(), num_indices),
        Int32ArraySample(counts.data(), num_counts), OV2fGeomParam::Sample(), normals_sample);
    mesh_schema.set(mesh_samp);
  }

  // Alembic objects close themselves automatically when they go out
  // of scope. So - we don't have to do anything to finish
  // them off!
  LOG_INFO("Writing alembic: {}", archive.getName());
}
}  // namespace XRTailor