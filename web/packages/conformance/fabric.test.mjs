// Bending and FEM strain.
import assert from "node:assert/strict";
import { backend, supports } from "./backend.ts";
import { bend, distance, grid, makeScene, stretch } from "./helpers.mjs";

// Bending: cloth at rest doesn't move, whether it starts flat or folded.
{
  const folded = grid(5, 2);
  folded.positions.forEach((v, i) => { if (i % 3 === 1) folded.positions[i] += Math.abs(folded.positions[i - 1] - 0.5); });
  for (const cloth of [grid(5, 2), folded]) {
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      gravity: [0, 0, 0], cloth, constraints: [{ ...bend, compliance: 0 }, stretch] }));
    frames.slice(-75).forEach((v, i) => assert(Math.abs(v - cloth.positions[i]) < 1e-5, "must not move"));
  }
}

// A hinge of two triangles, with one of them pinned. Gravity turns the other one, a 1 kg
// vertex 0.5 m from the hinge, by compliance x torque. `from` is its starting angle
// below the horizontal, so it also tests rest angles on both sides and above 90 degrees. Uses few substeps,
// because rounding adds up to 0.4 degrees of error with the default 50.
let hingeError = 0;
for (const [compliance, from] of [[0.02, 0], [0.1, 0], [0.3, 0], [0.1, 0.8], [0.1, -0.8], [0.1, -2]]) {
  for (const iterations of [1, 5]) {
    const cloth = {
      positions: [0, 0, -0.2, 0, 0, 0.2, -0.5, 0, 0, 0.5 * Math.cos(from), -0.5 * Math.sin(from), 0],
      triangles: [0, 1, 2, 1, 0, 3], pinned: [0, 1, 2],
    };
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      frameCount: 301, cloth, solver: { type: "xpbd", damping: 2, iterations, substeps: 10 },
      constraints: [{ ...bend, compliance }, stretch] }));
    const angle = Math.atan2(-frames.at(-2), frames.at(-3));
    const error = Math.abs(angle - from - compliance * 9.8 * 0.5 * Math.cos(angle));
    hingeError = Math.max(hingeError, error);
    assert(error < 0.001, `compliance ${compliance} from ${from}: turned ${angle - from}, off by ${error}`);
  }
}

// The same with only one end of the hinge free, and the other two vertices closer to that
// end. Lowering it by y changes the angle by y x slope, so it sags by compliance x force /
// slope^2.
{
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    frameCount: 21, solver: { type: "xpbd", damping: 2, substeps: 10 },
    cloth: { positions: [0, 0, 0, 0, 0, 0.4, -0.5, 0, 0.1, 0.5, 0, 0.1], triangles: [0, 1, 2, 1, 0, 3], pinned: [1, 2, 3] },
    constraints: [{ ...bend, compliance: 0.001 }] }));
  // It also drifts slowly towards the middle, where a wrong slope wouldn't show, so
  // stop early and use where it ended up.
  const slope = 0.3 / (0.4 - frames.at(-10)) * (1 / 0.5 + 1 / 0.5), sag = -frames.at(-11);
  assert(Math.abs(sag / (0.001 * 9.8 / slope ** 2) - 1) < 0.01, `sagged ${sag}`);
}

// FEM strain and isometric bending: cloth at rest doesn't move.
{
  const cloth = grid(5, 2);
  for (const constraints of [[{ type: "stretch-fem" }], [{ type: "bend-isometric", compliance: 0 }]]) {
    if (!supports(constraints[0].type)) continue;
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({ gravity: [0, 0, 0], cloth, constraints }));
    assert.deepEqual(frames.slice(-75), Float32Array.from(cloth.positions), constraints[0].type);
  }
}

// FEM strain: a hanging cloth stretches less than with stretch-xpbd, and a soft one
// stretches as much whatever the number of iterations.
let femStretch = [];
if (supports("stretch-fem")) {
  const size = 21, cloth = { ...grid(size, 2), pinned: [0, size - 1] };
  const worst = async (strain, iterations = 2) => {
    const { meshes: [{ frames, triangles }] } = await backend.simulate(makeScene({
      frameCount: 91, cloth, solver: { type: "xpbd", iterations }, constraints: [bend, strain] }));
    let w = 0;
    for (let f = 1; f < 91; f++) {
      const now = frames.subarray(f * 3 * size * size, (f + 1) * 3 * size * size);
      triangles.forEach((a, i) => {
        const b = triangles[i % 3 === 2 ? i - 2 : i + 1];
        w = Math.max(w, distance(now, a, b) / distance(cloth.positions, a, b) - 1);
      });
    }
    return w;
  };
  femStretch = [await worst(stretch), await worst({ type: "stretch-fem" })];
  assert(femStretch[1] < femStretch[0] && femStretch[1] < 0.02, `${femStretch}`);
  const soft = { type: "stretch-fem", compliance: 1e-4 };
  const [one, eight] = [await worst(soft, 1), await worst(soft, 8)];
  assert(one > 0.5 && Math.abs(one / eight - 1) < 0.02, `soft: ${one}, ${eight}`);
}

// Isometric bending: the hinge above, starting flat, turns by atan(compliance x area /
// (3 x edge^2) x torque).
let isometricError = 0;
for (const compliance of supports("bend-isometric") ? [0.05, 0.2, 0.7] : []) {
  const cloth = { positions: [0, 0, -0.2, 0, 0, 0.2, -0.5, 0, 0, 0.5, 0, 0],
    triangles: [0, 1, 2, 1, 0, 3], pinned: [0, 1, 2] };
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    frameCount: 301, cloth, solver: { type: "xpbd", damping: 2, iterations: 1, substeps: 10 },
    constraints: [{ type: "bend-isometric", compliance }, stretch] }));
  const angle = Math.atan2(-frames.at(-2), frames.at(-3));
  const error = Math.abs(angle - Math.atan(compliance * 0.2 / (3 * 0.16) * 9.8 * 0.5));
  isometricError = Math.max(isometricError, error);
  assert(error < 0.001, `compliance ${compliance}: turned ${angle}, off by ${error}`);
}

console.log(`bending: angle within ${hingeError.toFixed(4)} rad of the exact one`);
console.log(`FEM strain: worst stretch of a hanging cloth ${femStretch.map((w) => (w * 100).toFixed(1)).join(" -> ")} %`);
console.log(`isometric bending: angle within ${isometricError.toFixed(5)} rad of the exact one`);
