#pragma once
#include "sim.h"

/* Gives each vertex a third of the weight of the triangles around it. density is in
 * kilograms per square metre. A 0 in inv_mass means pinned, and stays. */
void mesh_weigh(const Mesh *mesh, float density, float *inv_mass);
