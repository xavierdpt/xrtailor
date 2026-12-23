/* A horizontal floor, solid all the way down. */
#include <float.h>
#include "alloc.h"
#include "vec3.h"

static const Param params[] = {{"height", 0, -FLT_MAX, 0}};

typedef struct { float height; } Floor;

static void *create(const Mesh *mesh, const float *values) {
    (void)mesh;
    Floor *self = wasm_alloc(sizeof *self);
    if (self) self->height = values[0];
    return self;
}

static int nearest(const void *data, Vec3 point, float radius, Hit *hit) {
    const Floor *self = data;
    float distance = point.y - self->height;
    if (distance > radius || distance < -radius) return 0;
    *hit = (Hit){
        .point = {point.x, self->height, point.z},
        .normal = {0, 1, 0},
        .distance = distance,
    };
    return 1;
}

static int sweep(const void *data, Vec3 from, Vec3 to, Hit *hit) {
    const Floor *self = data;
    if (from.y < self->height || to.y >= self->height) return 0;
    Vec3 path = vec3_sub(to, from);
    float t = (from.y - self->height) / (from.y - to.y);
    *hit = (Hit){
        .point = {from.x + path.x * t, self->height, from.z + path.z * t},
        .normal = {0, 1, 0},
        .distance = vec3_length(path) * t,
    };
    return 1;
}

const ColliderType floor_collider = {
    .name = "floor",
    .params = params,
    .param_count = 1,
    .create = create,
    .destroy = wasm_free,
    .nearest = nearest,
    .sweep = sweep,
};
