// Collision with a still body made of triangles.
import assert from "node:assert/strict";
import { test } from "node:test";
import { backend } from "./backend.ts";
import { distance, grid, makeScene } from "./helpers.mjs";
import { box, sphere, torus } from "./shapes.mjs";

const contact = { type: "body-contact" }, stretch = { type: "stretch-xpbd" };
const solver = { type: "xpbd", substeps: 20, iterations: 10, damping: 3 };
const collider = (mesh) => ({ type: "mesh-bvh", ...mesh });
const last = ({ meshes: [{ frames }], frameCount }) => frames.slice(frames.length / frameCount * (frameCount - 1));
const heights = (p) => Array.from(p).filter((_, i) => i % 3 === 1);

test("cloth drapes over a ball made of triangles, and never enters it", async () => {
  const at = [0.5, 1.5, 0.5], radius = 0.25, cloth = grid(31, 1.8);
  const recording = await backend.simulate(makeScene({
    frameCount: 91, solver, cloth: { ...cloth, density: 0.2 }, constraints: [stretch, contact],
    colliders: [collider(sphere({ x: at[0], y: at[1], z: at[2], radius, rings: 24, sides: 48 }))] }));
  const { frames } = recording.meshes[0];
  let deepest = Infinity;
  for (let i = 0; i < frames.length; i += 3) {
    deepest = Math.min(deepest, Math.hypot(frames[i] - at[0], frames[i + 1] - at[1], frames[i + 2] - at[2]) - radius);
  }
  // The flat triangles are up to 1 mm inside the ball.
  assert(deepest > 0.0015, `closest vertex at ${deepest} m`);
  const end = last(recording);
  assert(Math.abs(Math.max(...heights(end)) - 1.754) < 0.01, `top at ${Math.max(...heights(end))}`);
  assert(Math.min(...heights(end)) < 1.5, "the cloth must drape");
  const worst = Math.max(...cloth.triangles.map((a, i) => {
    const b = cloth.triangles[i % 3 === 2 ? i - 2 : i + 1];
    return distance(end, a, b) / distance(cloth.positions, a, b) - 1;
  }));
  assert(worst < 0.08, `stretch ${worst}`);
});

test("friction holds a vertex on a slope up to its limit", async () => {
  const slide = async (degrees, friction) => {
    const a = degrees * Math.PI / 180;
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      cloth: { positions: [1.004 * Math.sin(a), 1.004 * Math.cos(a), 0.01], triangles: [] },
      colliders: [collider(sphere({ radius: 1, rings: 60, sides: 120 }))], constraints: [{ ...contact, friction }] }));
    return Math.hypot(frames.at(-3) - frames[0], frames.at(-2) - frames[1]);
  };
  // atan(0.5) is 26.6 degrees. The slope of the triangles changes by 3 degrees from one to the next.
  const held = await slide(20, 0.5), slipped = await slide(33, 0.5), free = await slide(20, 0);
  assert(held < 0.004, `moved by ${held}`);
  assert(slipped > 0.05, `only moved by ${slipped}`);
  assert(free > 0.1, `only moved by ${free}`);
});

test("a vertex that starts inside comes out gently", async () => {
  for (const depth of [0.003, 0.015]) {
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      gravity: [0, 0, 0], cloth: { positions: [0.02, 1 - depth, 0.01], triangles: [] },
      colliders: [collider(sphere({ radius: 1, rings: 60, sides: 120 }))], constraints: [contact] }));
    const end = Math.hypot(...frames.slice(-3));
    assert(end > 1.002 && end < 2.1, `from ${depth} m inside, ended at ${end}`);
  }
});

test("hands can't pull the cloth through a body", async () => {
  const cloth = grid(21, 1.12); // lies on a table, 1 m wide
  const table = box([-0.2, 1, -0.2], [1.2, 1.1, 1.2]);
  const recording = await backend.simulate(makeScene({
    frameCount: 91, solver, cloth: { ...cloth, density: 0.2 }, constraints: [stretch, contact], colliders: [collider(table)],
    hands: [{ triangle: 420, u: 0, v: 0, radius: 0.08, target: [0.5, 0.6, 0.5], force: 5 }] }));
  const { frames } = recording.meshes[0];
  assert(Math.min(...heights(frames)) > 1.099, `lowest vertex at ${Math.min(...heights(frames))}, the table is at 1.1`);
});

test("cloth lands on a ring without passing through its tube", async () => {
  const recording = await backend.simulate(makeScene({
    frameCount: 91, solver, cloth: { ...grid(31, 1.2), density: 0.2 }, constraints: [stretch, contact],
    colliders: [collider(torus({ x: 0.5, y: 1.1, z: 0.5, radius: 0.3, thickness: 0.06, rings: 48, sides: 24 }))] }));
  const { frames } = recording.meshes[0];
  let deepest = Infinity;
  for (let i = 0; i < frames.length; i += 3) {
    const ring = Math.hypot(frames[i] - 0.5, frames[i + 2] - 0.5) - 0.3;
    deepest = Math.min(deepest, Math.hypot(ring, frames[i + 1] - 1.1) - 0.06);
  }
  assert(deepest > 0.0015, `closest vertex at ${deepest} m`);
  assert(Math.max(...heights(last(recording))) > 1.15, "the ring must hold it");
});
