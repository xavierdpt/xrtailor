#pragma once
#include "sim.h"

/* The patch of cloth that a hand grabs. share gives the weights of the triangle's three
 * vertices at the grabbed point. Fills weights with one number per vertex: 0 outside the
 * patch, and 1 in total. Returns 0 if out of memory. */
int patch_weights(const Mesh *rest, uint32_t triangle, const float share[3], float radius,
                  float *weights);
