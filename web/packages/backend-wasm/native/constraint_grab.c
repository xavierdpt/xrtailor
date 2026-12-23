/* A hand: pulls a patch of cloth towards a target with a limited force, and holds it once
 * there. The force applies to the weighted average of the patch, so the cloth can turn and
 * drape freely around it, as if held between two fingertips. New: XRTailor's MouseGrabber
 * fixes a vertex in place instead, which stretches the cloth without limit. */
#include "alloc.h"
#include "patch.h"
#include "vec3.h"

#include <float.h>

enum { TRIANGLE, U, V, RADIUS, X, Y, Z, FORCE, SPEED, PARAM_COUNT };

static const Param params[PARAM_COUNT] = {
    [TRIANGLE] = {"triangle", 0, 0, 1}, /* the grabbed point is in this triangle, */
    [U] = {"u", 0, 0, 0},               /* with these weights for its second */
    [V] = {"v", 0, 0, 0},               /* and third vertices */
    [RADIUS] = {"radius", 0, 0, 0},     /* metres along the cloth; 0 grabs the point alone */
    [X] = {"x", 0, -FLT_MAX, 0},        /* the target */
    [Y] = {"y", 0, -FLT_MAX, 0},
    [Z] = {"z", 0, -FLT_MAX, 0},
    [FORCE] = {"force", 5, 0, 0},       /* newtons, at most */
    [SPEED] = {"speed", 0.5f, 0, 0},    /* metres per second towards the target */
};

typedef struct {
    uint32_t count;
    uint32_t *vertices;
    float *weights; /* their sum is 1 */
    Vec3 target, pull; /* pull moves from the patch to the target */
    float force, speed;
    float response; /* how far the average moves for one unit of lambda */
    Vec3 lambda;    /* correction so far in this substep */
    float total;    /* sum of the forces of this frame's substeps */
    float used;     /* average force of the last frame */
} Grab;

static void destroy(void *data) {
    Grab *self = data;
    wasm_free(self->vertices);
    wasm_free(self->weights);
    wasm_free(self);
}

static Vec3 center(const Grab *self, const Vec3 *x) {
    Vec3 sum = {0, 0, 0};
    for (uint32_t i = 0; i < self->count; i++)
        sum = vec3_add(sum, vec3_scale(x[self->vertices[i]], self->weights[i]));
    return sum;
}

static void *create(const World *world, const float *values) {
    uint32_t triangle = (uint32_t)values[TRIANGLE], n = world->cloth.count;
    if (triangle >= world->rest.triangle_count) return NULL;
    float share[3] = {1 - values[U] - values[V], values[U], values[V]};

    Grab *self = wasm_alloc(sizeof *self);
    float *weights = wasm_alloc(n * sizeof *weights);
    if (self) {
        *self = (Grab){
            .target = {values[X], values[Y], values[Z]},
            .force = values[FORCE],
            .speed = values[SPEED],
        };
    }
    if (!self || !weights ||
        !patch_weights(&world->rest, triangle, share, values[RADIUS], weights)) goto fail;

    uint32_t found = 0;
    for (uint32_t i = 0; i < n; i++) found += weights[i] > 0;
    self->vertices = wasm_alloc(found * sizeof *self->vertices);
    self->weights = wasm_alloc(found * sizeof *self->weights);
    if (!self->vertices || !self->weights) goto fail;
    for (uint32_t i = 0; i < n; i++) {
        if (!(weights[i] > 0)) continue;
        self->vertices[self->count] = i;
        self->weights[self->count++] = weights[i];
        self->response += weights[i] * weights[i] * world->cloth.inv_mass[i];
    }
    self->pull = center(self, world->cloth.x0);
    wasm_free(weights);
    return self;

fail:
    wasm_free(weights);
    if (self) destroy(self);
    return NULL;
}

static void begin(void *data, World *world, const Step *step) {
    Grab *self = data;
    (void)world;
    if (step->substep == 0) self->total = 0;
    self->lambda = (Vec3){0, 0, 0};
    /* A sudden pull would shake the cloth. A speed of 0 means at once. */
    Vec3 left = vec3_sub(self->target, self->pull);
    float distance = vec3_length(left), move = self->speed * step->dt;
    self->pull = self->speed > 0 && distance > move
                     ? vec3_add(self->pull, vec3_scale(left, move / distance))
                     : self->target;
}

static void solve(void *data, World *world, const Step *step) {
    Grab *self = data;
    if (self->response <= 0) return; /* everything grabbed is pinned */
    Vec3 *x = world->cloth.x;
    Vec3 left = vec3_sub(self->pull, center(self, x));
    Vec3 lambda = vec3_add(self->lambda, vec3_scale(left, 1 / self->response));
    float size = vec3_length(lambda), limit = self->force * step->dt * step->dt;
    if (size > limit) lambda = vec3_scale(lambda, limit / size);
    Vec3 delta = vec3_sub(lambda, self->lambda);
    self->lambda = lambda;
    for (uint32_t i = 0; i < self->count; i++) {
        uint32_t v = self->vertices[i];
        x[v] = vec3_add(x[v], vec3_scale(delta, self->weights[i] * world->cloth.inv_mass[v]));
    }
}

static void end(void *data, World *world, const Step *step) {
    Grab *self = data;
    (void)world;
    self->total += vec3_length(self->lambda) / (step->dt * step->dt);
    if (step->substep + 1 == step->substeps) self->used = self->total / (float)step->substeps;
}

static void report(const void *data, const World *world, float *values) {
    const Grab *self = data;
    values[0] = vec3_length(vec3_sub(self->target, center(self, world->cloth.x0)));
    values[1] = self->used;
}

const ConstraintType grab_constraint = {
    .name = "grab",
    .params = params,
    .param_count = PARAM_COUNT,
    .create = create,
    .destroy = destroy,
    .begin = begin,
    .solve = solve,
    .end = end,
    .report = report,
};
