#include <xrtailor/runtime/scene/Scene.hpp>

#include <xrtailor/runtime/scene/WatchDog.hpp>

namespace XRTailor {

void Scene::ClearCallbacks() {
  on_enter.Clear();
  on_exit.Clear();
}

void Scene::SpawnCameraAndLight(GameInstance* game) {
  // camera
  auto camera = SpawnCamera(game);
  camera->Initialize(glm::vec3(0.35, 3.3, 7.2), glm::vec3(1), glm::vec3(-21, 2.25, 0));

  // light
  auto light = SpawnLight(game);
  light->Initialize(glm::vec3(2.5f, 5.0f, 2.5f), glm::vec3(0.2f), glm::vec3(20, 30, 0));
  auto light_comp = light->GetComponent<Light>();
  LOG_DEBUG("Spawn light done");
}

std::shared_ptr<Actor> Scene::SpawnDebugger(GameInstance* game) {
  auto debugger = game->CreateActor("Debugger");

  return debugger;
}

std::shared_ptr<Actor> Scene::SpawnWatchDogActor(GameInstance* game) {
  auto actor = game->CreateActor("WatchDog");

  std::shared_ptr<WatchDog> watch_dog = std::make_shared<WatchDog>();
  actor->AddComponents({watch_dog});

  return actor;
}

std::shared_ptr<Actor> Scene::SpawnLight(GameInstance* game) {
  auto actor = game->CreateActor("Prefab Light");
  actor->AddComponents({std::make_shared<Light>()});

  return actor;
}

std::shared_ptr<Actor> Scene::SpawnCamera(GameInstance* game) {
  auto actor = game->CreateActor("Prefab Camera");
  auto camera = std::make_shared<Camera>();
  auto controller = std::make_shared<PlayerController>();
  actor->AddComponents({camera, controller});
  return actor;
}

std::shared_ptr<Actor> Scene::SpawnInfinitePlane(GameInstance* game) {
  auto inf_plane = game->CreateActor("Infinite Plane");
  auto mat = Resource::LoadMaterial("InfinitePlane");
  mat->no_wireframe = true;
  // Plane: ax + by + cz + d = 0
  mat->SetVec4("_Plane", glm::vec4(0, 1, 0, 0));

  const std::vector<Vector3> vertices = {Vector3(1, 1, 0), Vector3(-1, -1, 0), Vector3(-1, 1, 0),
                                         Vector3(1, -1, 0)};
  const std::vector<unsigned int> indices = {2, 1, 0, 3, 0, 1};

  auto mesh =
      std::make_shared<Mesh>(vertices, std::vector<Vector3>(), indices);
  auto renderer = std::make_shared<MeshRenderer>(mesh, mat);
  auto collider = std::make_shared<Collider>(1);
  //auto collider = std::make_shared<Collider>(ColliderType::Plane);
  inf_plane->AddComponents({renderer, collider});

  return inf_plane;
}

}  // namespace XRTailor