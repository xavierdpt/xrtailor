// What to simulate. A scene is only data, so it can be sent to a Web Worker or a server,
// or saved to repeat a run.
import type { Capabilities, Technique } from "./backend.ts";
import { hasArea } from "./mesh.ts";

type Numbers = ArrayLike<number> & Iterable<number>;
export type Vector = [number, number, number];

export interface Cloth {
  /** The shape at rest: x, y, z of each vertex, in metres, with Y up. */
  positions: Numbers;
  triangles: Numbers;
  /** Vertices that never move. */
  pinned?: Numbers;
  /** Kilograms per square metre. Without it, every vertex weighs 1 kg. */
  density?: number;
  /** Where the vertices are at the start, such as a state of a previous run. The shape at
   * rest by default. The cloth starts without speed. */
  start?: Numbers;
}

/** Pulls a patch of cloth towards a target, with a limited force. Once there, it holds. */
export interface Hand {
  /** The grabbed point: a triangle, and the weights of its second and third vertices. */
  triangle: number;
  u: number;
  v: number;
  /** Size of the patch in metres, measured along the cloth. 0 grabs the point alone. */
  radius?: number;
  target: Vector;
  /** Newtons, at most. */
  force: number;
  /** Metres per second at which the hand moves to its target. */
  speed?: number;
}

/** A technique by name, and its settings. */
export interface TechniqueChoice { type: string; [setting: string]: unknown }

export interface Scene {
  version: 1;
  /** States per simulated second. */
  fps: number;
  /** States at most, the start included. */
  frameCount: number;
  /** Stops before frameCount once no vertex has moved faster than this, in metres per
   * second, for half a second. */
  stillSpeed?: number;
  gravity?: Vector;
  cloth: Cloth;
  hands?: Hand[];
  solver: TechniqueChoice;
  colliders?: TechniqueChoice[];
  constraints?: TechniqueChoice[];
}

export interface ResolvedTechnique {
  type: string;
  settings: number[];
  mesh?: { vertexCount: number; triangles: Uint32Array; frames: Float32Array };
}
export interface ResolvedScene {
  fps: number;
  frameCount: number;
  stillSpeed: number;
  gravity: Vector;
  cloth: { positions: Float32Array; start: Float32Array; triangles: Uint32Array; pinned: number[]; density: number };
  hands: Required<Hand>[];
  solver: ResolvedTechnique;
  colliders: ResolvedTechnique[];
  constraints: ResolvedTechnique[];
}

const isObject = (v: unknown) => v !== null && typeof v === "object" && !Array.isArray(v);

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new TypeError(`Invalid scene: ${message}`);
}

function checkKeys(object: object, allowed: string[], where: string) {
  check(isObject(object), `${where} must be an object`);
  for (const key of Object.keys(object)) {
    check(allowed.includes(key), `unknown setting "${key}" in ${where}`);
  }
}

const isVector = (v: unknown): v is Vector =>
  (Array.isArray(v) || v instanceof Float32Array) && v.length === 3 && Array.from(v).every(Number.isFinite);

const MESH_KEYS = ["vertexCount", "triangles", "frames"]; // as in a recording's meshes

// Check the body of a mesh collider.
function resolveMesh(mesh: TechniqueChoice, where: string) {
  const vertexCount = mesh.vertexCount as number;
  const triangles = Array.from((mesh.triangles ?? []) as Numbers);
  const frames = Float32Array.from((mesh.frames ?? []) as Numbers);
  check(Number.isInteger(vertexCount) && vertexCount > 0,
    `"vertexCount" in ${where} must be a positive whole number`);
  check(triangles.length > 0 && triangles.length % 3 === 0,
    `"triangles" in ${where} needs 3 vertices for each triangle`);
  check(triangles.every((i) => Number.isInteger(i) && i >= 0 && i < vertexCount),
    `"triangles" in ${where} refers to a missing vertex`);
  check(frames.length === 3 * vertexCount, `"frames" in ${where} needs x, y, z for each vertex, ` +
    "for a single frame: moving bodies aren't supported yet");
  check(frames.every(Number.isFinite), `"frames" in ${where} must contain only numbers`);

  const seen = new Set();
  for (let i = 0; i < frames.length; i += 3) seen.add(frames.subarray(i, i + 3).join());
  check(seen.size === vertexCount,
    `${where} has several vertices at the same position. Merge them with mergeVertices()`);
  for (let t = 0; t < triangles.length; t += 3) {
    check(hasArea(frames, triangles.slice(t, t + 3)), `triangle ${t / 3} in ${where} has no area`);
  }
  return { vertexCount, triangles: Uint32Array.from(triangles), frames };
}

// Check one technique and fill in its defaults. Settings are in the declared order.
function resolveTechnique(technique: TechniqueChoice, supported: Technique[], where: string): ResolvedTechnique {
  check(isObject(technique), `${where} must be an object`);
  const { type } = technique;
  const found = supported.find((t) => t.type === type);
  check(found, `${where} has type "${type}", which this backend doesn't support ` +
    `(supported: ${supported.map((t) => t.type).join(", ") || "none"})`);
  checkKeys(technique, ["type", ...Object.keys(found.settings), ...(found.mesh ? MESH_KEYS : [])],
    `${where} (${type})`);

  const settings = Object.entries(found.settings).map(([name, { default: initial, min, whole }]) => {
    const value = (technique[name] ?? initial) as number;
    const label = `"${name}" in ${where} (${type})`;
    check(Number.isFinite(value), `${label} must be a number`);
    check(value >= min, `${label} must be at least ${min}`);
    check(!whole || Number.isInteger(value), `${label} must be a whole number`);
    return value;
  });
  return found.mesh ? { type, settings, mesh: resolveMesh(technique, `${where} (${type})`) } : { type, settings };
}

function resolveCloth(cloth: Cloth): ResolvedScene["cloth"] {
  checkKeys(cloth, ["positions", "triangles", "pinned", "density", "start"], "cloth");
  const positions = Float32Array.from(cloth.positions ?? []);
  const triangles = Array.from(cloth.triangles ?? []);
  const pinned = Array.from(cloth.pinned ?? []);
  const start = cloth.start ? Float32Array.from(cloth.start) : positions;
  const density = cloth.density ?? 0;
  const vertexCount = positions.length / 3;
  const isVertex = (i: number) => Number.isInteger(i) && i >= 0 && i < vertexCount;

  check(vertexCount > 0 && Number.isInteger(vertexCount), "cloth.positions needs x, y, z for each vertex");
  check(positions.every(Number.isFinite), "cloth.positions must contain only numbers");
  check(triangles.length % 3 === 0, "cloth.triangles needs 3 vertices for each triangle");
  check(triangles.every(isVertex), "cloth.triangles refers to a missing vertex");
  check(pinned.every(isVertex), "cloth.pinned refers to a missing vertex");
  check(cloth.density === undefined || Number.isFinite(density) && density > 0,
    "cloth.density must be a positive number");
  check(start.length === positions.length && start.every(Number.isFinite),
    "cloth.start needs x, y, z for each vertex");
  return { positions, start, triangles: Uint32Array.from(triangles), pinned, density };
}

const HAND_KEYS = ["triangle", "u", "v", "radius", "target", "force", "speed"];

function resolveHand(hand: Hand, triangleCount: number, where: string): Required<Hand> {
  checkKeys(hand, HAND_KEYS, where);
  const { triangle, u, v, radius = 0, target, force, speed = 0.5 } = hand;
  check(Number.isInteger(triangle) && triangle >= 0 && triangle < triangleCount,
    `"triangle" in ${where} refers to a missing triangle`);
  check(u >= 0 && v >= 0 && u + v <= 1 + 1e-6, `"u" and "v" in ${where} must be inside the triangle`);
  check(Number.isFinite(radius) && radius >= 0, `"radius" in ${where} must be at least 0`);
  check(isVector(target), `"target" in ${where} must be 3 numbers`);
  check(Number.isFinite(force) && force >= 0, `"force" in ${where} must be at least 0`);
  check(Number.isFinite(speed) && speed > 0, `"speed" in ${where} must be a positive number`);
  return { triangle, u, v, radius, target: Array.from(target) as Vector, force, speed };
}

/** Checks a scene and fills in every default. Throws a TypeError if anything is wrong. */
export function resolveScene(scene: Scene, supported: Capabilities): ResolvedScene {
  checkKeys(scene, ["version", "fps", "frameCount", "stillSpeed", "gravity", "cloth", "hands", "solver",
    "colliders", "constraints"], "the scene");
  const { version, fps, frameCount, stillSpeed = 0, gravity = [0, -9.8, 0], cloth, hands = [], solver,
    colliders = [], constraints = [] } = scene;
  check(version === 1, "version must be 1");
  check(Number.isFinite(fps) && fps > 0, "fps must be a positive number");
  check(Number.isInteger(frameCount) && frameCount > 0, "frameCount must be a positive whole number");
  check(Number.isFinite(stillSpeed) && stillSpeed >= 0, "stillSpeed must be at least 0");
  check(isVector(gravity), "gravity must be 3 numbers");
  check(Array.isArray(hands), "hands must be a list");
  check(Array.isArray(colliders), "colliders must be a list");
  check(Array.isArray(constraints), "constraints must be a list");
  const resolvedCloth = resolveCloth(cloth);
  return {
    fps, frameCount, stillSpeed,
    gravity: Array.from(gravity) as Vector,
    cloth: resolvedCloth,
    hands: hands.map((h, i) => resolveHand(h, resolvedCloth.triangles.length / 3, `hands[${i}]`)),
    solver: resolveTechnique(solver, supported.solvers, "solver"),
    colliders: colliders.map((c, i) => resolveTechnique(c, supported.colliders, `colliders[${i}]`)),
    constraints: constraints.map((c, i) => resolveTechnique(c, supported.constraints, `constraints[${i}]`)),
  };
}
