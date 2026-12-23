// Lets Node.js use Session. Only Node-API, whose binary interface is stable: the module doesn't
// have to be compiled again for another version of Node.js.
//
//   deviceName()          throws if CUDA can't be used
//   open(scene)           a promise for a session. See OpenScene below and src/index.ts
//   step(session)         a promise for { positions, moved, hands }
//   close(session)        a promise. Frees the graphics memory
//
// The work happens in another thread, one call at a time, so that the server stays responsive.
#include <node_api.h>

#include <functional>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>

#include "session.hpp"

namespace {

std::mutex cuda;  // see Session

struct Failed {};  // a JavaScript exception is already waiting

void Try(napi_env env, napi_status status) {
  if (status == napi_ok) return;
  bool waiting = false;
  napi_is_exception_pending(env, &waiting);
  if (!waiting) napi_throw_error(env, nullptr, "The CUDA module was given a value that it can't read");
  throw Failed();
}

/* ---- Reading values ---- */

napi_value Get(napi_env env, napi_value object, const char* name) {
  napi_value value;
  Try(env, napi_get_named_property(env, object, name, &value));
  return value;
}
double Number(napi_env env, napi_value value) {
  double number;
  Try(env, napi_get_value_double(env, value, &number));
  return number;
}
double Number(napi_env env, napi_value object, const char* name) { return Number(env, Get(env, object, name)); }

template <typename T>
std::vector<T> Array(napi_env env, napi_value value, napi_typedarray_type expected) {
  napi_typedarray_type type;
  size_t length;
  void* data;
  Try(env, napi_get_typedarray_info(env, value, &type, &length, &data, nullptr, nullptr));
  if (type != expected) Try(env, napi_invalid_arg);
  const T* first = static_cast<const T*>(data);
  return std::vector<T>(first, first + length);
}
std::vector<float> Floats(napi_env env, napi_value object, const char* name) {
  return Array<float>(env, Get(env, object, name), napi_float32_array);
}
std::vector<uint32_t> Integers(napi_env env, napi_value object, const char* name) {
  return Array<uint32_t>(env, Get(env, object, name), napi_uint32_array);
}
template <typename F>
void ForEach(napi_env env, napi_value object, const char* name, F handle) {
  napi_value list = Get(env, object, name), item;
  uint32_t length;
  Try(env, napi_get_array_length(env, list, &length));
  for (uint32_t i = 0; i < length; i++) {
    Try(env, napi_get_element(env, list, i, &item));
    handle(item);
  }
}

// The scene is already checked in JavaScript, except for what would read out of range here.
SceneSpec ReadScene(napi_env env, napi_value value) {
  SceneSpec scene;
  scene.rest = Floats(env, value, "rest");
  scene.start = Floats(env, value, "start");
  scene.triangles = Integers(env, value, "triangles");
  scene.inverse_mass = Floats(env, value, "inverseMass");
  scene.density = Number(env, value, "density");
  const std::vector<float> gravity = Floats(env, value, "gravity");
  scene.frame_time = Number(env, value, "frameTime");
  scene.substeps = Number(env, value, "substeps");
  scene.iterations = Number(env, value, "iterations");
  scene.damping = Number(env, value, "damping");

  const size_t vertices = scene.rest.size() / 3, triangles = scene.triangles.size() / 3;
  bool valid = vertices > 0 && scene.start.size() == 3 * vertices && scene.rest.size() == 3 * vertices &&
               scene.inverse_mass.size() == vertices && scene.triangles.size() == 3 * triangles &&
               gravity.size() == 3 && scene.substeps > 0 && scene.iterations > 0;
  for (uint32_t i : scene.triangles) valid = valid && i < vertices;
  if (valid) std::copy(gravity.begin(), gravity.end(), scene.gravity);

  ForEach(env, value, "hands", [&](napi_value item) {
    HandSpec hand;
    hand.triangle = Number(env, item, "triangle");
    hand.u = Number(env, item, "u");
    hand.v = Number(env, item, "v");
    hand.radius = Number(env, item, "radius");
    int axis = 0;
    ForEach(env, item, "target", [&](napi_value x) { if (axis < 3) hand.target[axis++] = Number(env, x); });
    hand.force = Number(env, item, "force");
    hand.speed = Number(env, item, "speed");
    valid = valid && axis == 3 && hand.triangle < triangles;
    scene.hands.push_back(hand);
  });
  ForEach(env, value, "constraints", [&](napi_value item) {
    ConstraintSpec constraint;
    const int type = Number(env, item, "type");
    constraint.type = static_cast<Technique>(type);
    constraint.settings = Floats(env, item, "settings");
    valid = valid && type >= 0 && type <= 3 && constraint.settings.size() >= (type == 3 ? 2 : 1);
    scene.constraints.push_back(constraint);
  });
  ForEach(env, value, "colliders", [&](napi_value item) {
    const std::vector<float> s = Floats(env, item, "settings");
    const int type = Number(env, item, "type");
    if (type == 2) {
      BodySpec body{Floats(env, item, "positions"), Integers(env, item, "triangles")};
      valid = valid && !body.triangles.empty() && body.triangles.size() % 3 == 0 && body.positions.size() % 3 == 0;
      for (uint32_t i : body.triangles) valid = valid && i < body.positions.size() / 3;
      scene.bodies.push_back(std::move(body));
      return;
    }
    valid = valid && (type == 0 ? s.size() == 4 : type == 1 && s.size() == 1);
    if (!valid) return;
    scene.colliders.push_back(type == 0 ? ColliderSpec{0, s[0], s[1], s[2], s[3]} : ColliderSpec{1, 0, s[0], 0, 1});
  });
  if (!valid) Try(env, napi_invalid_arg);
  return scene;
}

/* ---- Work in another thread ---- */

struct Job {
  std::function<void()> work;                 // in the other thread
  std::function<napi_value(napi_env)> finish;  // back in JavaScript's thread
  std::string error;
  bool failed = false;
  napi_async_work handle = nullptr;
  napi_deferred promise = nullptr;
};

void Execute(napi_env, void* data) {
  Job* job = static_cast<Job*>(data);
  try {
    std::lock_guard<std::mutex> lock(cuda);
    job->work();
  } catch (const std::exception& e) {
    job->failed = true;
    job->error = e.what();
  }
}

void Complete(napi_env env, napi_status, void* data) {
  std::unique_ptr<Job> job(static_cast<Job*>(data));
  napi_delete_async_work(env, job->handle);
  napi_value result = nullptr;
  if (!job->failed) {
    try {
      result = job->finish(env);
    } catch (const Failed&) {
      napi_value ignored;
      napi_get_and_clear_last_exception(env, &ignored);
      job->failed = true;
      job->error = "The CUDA module could not return its result";
    }
  }
  if (!job->failed) {
    napi_resolve_deferred(env, job->promise, result);
    return;
  }
  napi_value message, error;
  napi_create_string_utf8(env, job->error.c_str(), job->error.size(), &message);
  napi_create_error(env, nullptr, message, &error);
  napi_reject_deferred(env, job->promise, error);
}

napi_value Start(napi_env env, std::function<void()> work, std::function<napi_value(napi_env)> finish) {
  std::unique_ptr<Job> job(new Job);
  job->work = std::move(work);
  job->finish = std::move(finish);
  napi_value promise, name;
  Try(env, napi_create_string_utf8(env, "xrtailor-cuda", NAPI_AUTO_LENGTH, &name));
  Try(env, napi_create_async_work(env, nullptr, name, Execute, Complete, job.get(), &job->handle));
  Try(env, napi_create_promise(env, &job->promise, &promise));
  Try(env, napi_queue_async_work(env, job->handle));
  job.release();  // Complete takes it back
  return promise;
}

/* ---- The functions ---- */

// Shared with the jobs, so that a session can't disappear while one of them uses it.
using Shared = std::shared_ptr<std::unique_ptr<Session>>;

Shared Argument(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value value;
  void* data = nullptr;
  Try(env, napi_get_cb_info(env, info, &count, &value, nullptr, nullptr));
  Try(env, napi_get_value_external(env, value, &data));
  return *static_cast<Shared*>(data);
}

napi_value FloatArray(napi_env env, const std::vector<float>& values) {
  napi_value buffer, array;
  void* data;
  Try(env, napi_create_arraybuffer(env, values.size() * sizeof(float), &data, &buffer));
  std::copy(values.begin(), values.end(), static_cast<float*>(data));
  Try(env, napi_create_typedarray(env, napi_float32_array, values.size(), buffer, 0, &array));
  return array;
}

napi_value DeviceNameCall(napi_env env, napi_callback_info) {
  std::string name;
  try {
    std::lock_guard<std::mutex> lock(cuda);
    name = DeviceName();
  } catch (const std::exception& e) {
    napi_throw_error(env, nullptr, e.what());
    throw Failed();
  }
  napi_value result;
  Try(env, napi_create_string_utf8(env, name.c_str(), name.size(), &result));
  return result;
}

napi_value Open(napi_env env, napi_callback_info info) {
  size_t count = 1;
  napi_value value;
  Try(env, napi_get_cb_info(env, info, &count, &value, nullptr, nullptr));
  auto scene = std::make_shared<SceneSpec>(ReadScene(env, value));
  auto session = std::make_shared<std::unique_ptr<Session>>();
  return Start(env, [=] { session->reset(new Session(*scene)); }, [=](napi_env env) {
    napi_value result;
    Shared* held = new Shared(session);
    const napi_status status = napi_create_external(
        env, held, [](napi_env, void* data, void*) { delete static_cast<Shared*>(data); }, nullptr, &result);
    if (status != napi_ok) delete held;
    Try(env, status);
    return result;
  });
}

napi_value Step(napi_env env, napi_callback_info info) {
  const Shared session = Argument(env, info);
  auto frame = std::make_shared<FrameResult>();
  return Start(env, [=] {
    if (!*session) throw std::logic_error("This simulation is closed");
    *frame = (*session)->Step();
  }, [=](napi_env env) {
    napi_value result, moved;
    Try(env, napi_create_object(env, &result));
    Try(env, napi_create_double(env, frame->moved, &moved));
    Try(env, napi_set_named_property(env, result, "positions", FloatArray(env, frame->positions)));
    Try(env, napi_set_named_property(env, result, "moved", moved));
    Try(env, napi_set_named_property(env, result, "hands", FloatArray(env, frame->hands)));
    return result;
  });
}

napi_value Close(napi_env env, napi_callback_info info) {
  const Shared session = Argument(env, info);
  return Start(env, [=] { session->reset(); }, [](napi_env env) {
    napi_value result;
    Try(env, napi_get_undefined(env, &result));
    return result;
  });
}

template <napi_value (*function)(napi_env, napi_callback_info)>
napi_value Guard(napi_env env, napi_callback_info info) {
  try {
    return function(env, info);
  } catch (const Failed&) {
    return nullptr;
  } catch (const std::exception& e) {
    napi_throw_error(env, nullptr, e.what());
    return nullptr;
  }
}

}  // namespace

NAPI_MODULE_INIT() {
  const napi_property_descriptor functions[] = {
      {"deviceName", nullptr, Guard<DeviceNameCall>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"open", nullptr, Guard<Open>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"step", nullptr, Guard<Step>, nullptr, nullptr, nullptr, napi_default, nullptr},
      {"close", nullptr, Guard<Close>, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, sizeof functions / sizeof *functions, functions);
  return exports;
}
