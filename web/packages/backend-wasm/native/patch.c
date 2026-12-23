#include "patch.h"
#include "alloc.h"
#include "edges.h"
#include "vec3.h"

#include <float.h>

/* Distances are along the edges: the other side of a skirt or the next fold is close
 * through the air, but far along the cloth. */
int patch_weights(const Mesh *rest, uint32_t triangle, const float share[3], float radius,
                  float *weights) {
    const Vec3 *x = rest->positions;
    const uint32_t *corners = &rest->triangles[3 * triangle];
    uint32_t n = rest->vertex_count, edge_count;
    Edge *edges = mesh_edges(rest, &edge_count);
    float *distance = wasm_alloc(n * sizeof *distance);
    if (!edges || !distance) {
        wasm_free(edges);
        wasm_free(distance);
        return 0;
    }
    for (uint32_t i = 0; i < n; i++) distance[i] = FLT_MAX;
    Vec3 point = {0, 0, 0};
    for (int k = 0; k < 3; k++) point = vec3_add(point, vec3_scale(x[corners[k]], share[k]));
    for (int k = 0; k < 3; k++) distance[corners[k]] = vec3_length(vec3_sub(x[corners[k]], point));
    for (int changed = 1; changed;) { /* about once per ring of vertices */
        changed = 0;
        for (uint32_t i = 0; i < edge_count; i++) {
            uint32_t a = edges[i].a, b = edges[i].b;
            if (distance[a] > distance[b]) a = edges[i].b, b = edges[i].a;
            if (distance[a] >= radius) continue;
            float d = distance[a] + vec3_length(vec3_sub(x[a], x[b]));
            if (d < radius && d < distance[b]) distance[b] = d, changed = 1;
        }
    }

    uint32_t found = 0;
    float sum = 0;
    for (uint32_t i = 0; i < n; i++) {
        weights[i] = distance[i] < radius ? 1 - distance[i] / radius : 0;
        found += weights[i] > 0;
        sum += weights[i];
    }
    if (found < 3) { /* smaller than the triangles: the point alone */
        __builtin_memset(weights, 0, n * sizeof *weights);
        for (int k = 0; k < 3; k++) weights[corners[k]] += share[k];
        sum = share[0] + share[1] + share[2];
    }
    for (uint32_t i = 0; i < n; i++) weights[i] /= sum;
    wasm_free(edges);
    wasm_free(distance);
    return 1;
}
