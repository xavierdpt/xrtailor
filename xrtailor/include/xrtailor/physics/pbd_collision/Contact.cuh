#pragma once

#include <xrtailor/memory/Face.cuh>

namespace XRTailor {

// How vertices react to the body. By default, as the desktop program: no friction, and vertices come
// out of the body at once. Both assume that the body does not move.
struct ContactResponse {
  Scalar friction = 0;
  // How far a vertex that starts a substep inside may come out of the body during it. Without a
  // limit, it is thrown away.
  Scalar recovery = SCALAR_MAX_HOST;
};

struct VFContact {
  int index;
  Vector3 qs;
};

struct EEContact {
  Scalar dist;
  Vector3 p2;
  Vector3 q2;
  Scalar s;
  Scalar t;
  Vector3 fn;
};

struct RTContact {
  int index;
  Vector3 qc;
};

}  // namespace XRTailor