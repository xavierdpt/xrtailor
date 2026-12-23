#include "mass.h"
#include "alloc.h"
#include "vec3.h"

void mesh_weigh(const Mesh *mesh, float density, float *inv_mass) {
    float *mass = wasm_alloc(mesh->vertex_count * sizeof *mass);
    if (!mass) return;
    __builtin_memset(mass, 0, mesh->vertex_count * sizeof *mass);
    for (uint32_t t = 0; t < mesh->triangle_count; t++) {
        const uint32_t *v = &mesh->triangles[3 * t];
        Vec3 a = mesh->positions[v[0]];
        Vec3 n = vec3_cross(vec3_sub(mesh->positions[v[1]], a), vec3_sub(mesh->positions[v[2]], a));
        for (int k = 0; k < 3; k++) mass[v[k]] += density * vec3_length(n) / 6;
    }
    for (uint32_t i = 0; i < mesh->vertex_count; i++)
        if (inv_mass[i] > 0 && mass[i] > 0) inv_mass[i] = 1 / mass[i];
    wasm_free(mass);
}
