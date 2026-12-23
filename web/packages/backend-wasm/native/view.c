/* What the UI needs to show cloth and let the user grab it: blending states, normals,
 * finding the point under the mouse and previewing a patch. Called by src/view.ts. */
#include "alloc.h"
#include "patch.h"
#include "vec3.h"
#include "wasm.h"

/* Blends two states (0 gives a, 1 gives b) and computes the normals of the result.
 * Larger triangles count more in the normals of their vertices. */
EXPORT(view_blend) void view_blend(uint32_t vertex_count, const Vec3 *a, const Vec3 *b, float blend,
                                   uint32_t triangle_count, const uint32_t *triangles,
                                   Vec3 *positions, Vec3 *normals) {
    for (uint32_t i = 0; i < vertex_count; i++) {
        positions[i] = vec3_add(vec3_scale(a[i], 1 - blend), vec3_scale(b[i], blend));
        normals[i] = (Vec3){0, 0, 0};
    }
    for (uint32_t t = 0; t < triangle_count; t++) {
        const uint32_t *v = &triangles[3 * t];
        Vec3 p = positions[v[0]];
        Vec3 n = vec3_cross(vec3_sub(positions[v[1]], p), vec3_sub(positions[v[2]], p));
        for (int k = 0; k < 3; k++) normals[v[k]] = vec3_add(normals[v[k]], n);
    }
    for (uint32_t i = 0; i < vertex_count; i++) {
        float length = vec3_length(normals[i]);
        if (length > 0) normals[i] = vec3_scale(normals[i], 1 / length);
    }
}

/* Finds the first triangle on a ray, from either side. Returns its number, or -1. Writes
 * the weights of its second and third vertices, then the distance in lengths of direction. */
EXPORT(view_pick) int32_t view_pick(const Vec3 *positions, uint32_t triangle_count,
                                    const uint32_t *triangles, float ox, float oy, float oz,
                                    float dx, float dy, float dz, float *result) {
    Vec3 origin = {ox, oy, oz}, direction = {dx, dy, dz};
    int32_t found = -1;
    for (uint32_t t = 0; t < triangle_count; t++) { /* Möller and Trumbore's test */
        const uint32_t *v = &triangles[3 * t];
        Vec3 p = positions[v[0]];
        Vec3 e1 = vec3_sub(positions[v[1]], p), e2 = vec3_sub(positions[v[2]], p);
        Vec3 h = vec3_cross(direction, e2);
        float det = vec3_dot(e1, h);
        if (det == 0) continue;
        Vec3 s = vec3_sub(origin, p), q = vec3_cross(s, e1);
        float u = vec3_dot(s, h) / det, w = vec3_dot(direction, q) / det;
        float distance = vec3_dot(e2, q) / det;
        if (!(u >= 0 && w >= 0 && u + w <= 1 && distance > 0)) continue;
        if (found >= 0 && distance >= result[2]) continue;
        found = (int32_t)t;
        result[0] = u, result[1] = w, result[2] = distance;
    }
    return found;
}

EXPORT(view_patch) int view_patch(uint32_t vertex_count, const Vec3 *rest, uint32_t triangle_count,
                                  const uint32_t *triangles, uint32_t triangle, float u, float v,
                                  float radius, float *weights) {
    Mesh mesh = {vertex_count, triangle_count, rest, triangles};
    float share[3] = {1 - u - v, u, v};
    return triangle < triangle_count && patch_weights(&mesh, triangle, share, radius, weights);
}
