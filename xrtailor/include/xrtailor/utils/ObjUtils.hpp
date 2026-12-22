#pragma once

#include <glm/glm.hpp>


#include <iostream>
#include <fstream>
#include <iomanip>
#include <xrtailor/runtime/mesh/MeshIO.hpp>
#include <xrtailor/physics/PhysicsMesh.cuh>

class Mesh;

namespace XRTailor {
void SaveGarmentAsObj(const std::string& path, std::shared_ptr<PhysicsMesh> physics_mesh);

void SaveGarmentAsObj(const std::string& path, Vector3* positions, uint* indices,
                      const uint num_vertices, const uint num_triangles);

void SaveGarmentAsObj(const std::string& path, Vector3* positions, Vector3* colors, uint* indices,
                      const uint num_vertices, const uint num_triangles);

void SaveMeshAsObj(const std::string& path, const std::vector<Vector3>& positions,
                   const std::vector<uint>& indices);

void SaveMeshDataAsObj(const std::string& path, const MeshData& mesh_data);

}  // namespace XRTailor
