// Cloth that meets itself.
import assert from "node:assert/strict";
import { backend } from "./backend.ts";
import { countCrossings } from "./crossings.mjs";
import { bend, distance, grid, makeScene, stretch } from "./helpers.mjs";

// Self-collision: balls dropped between pinned ones never overlap. Checks every pair, so
// it would notice any that the neighbour search misses.
{
  const thickness = 0.1, positions = [], pinned = [];
  for (let i = 0; i < 400; i++) {
    const [x, y, z] = [i % 8, Math.floor(i / 64), Math.floor(i / 8) % 8];
    const free = y > 0;
    if (!free) pinned.push(i);
    positions.push(0.13 * x + (free ? 0.03 * Math.sin(i * 7) : 0) - 0.5, 0.13 * y,
      0.13 * z + (free ? 0.03 * Math.cos(i * 5) : 0) - 0.5);
  }
  const run = async (constraints) => {
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      cloth: { positions, triangles: [], pinned }, solver: { type: "xpbd" }, constraints }));
    let overlap = 0;
    for (let f = 1; f < 31; f++) {
      const now = frames.subarray(f * positions.length, (f + 1) * positions.length);
      for (let a = 0; a < 400; a++) {
        for (let b = 0; b < a; b++) {
          if (distance(positions, a, b) > thickness * 1.02) overlap = Math.max(overlap, 1 - distance(now, a, b) / thickness);
        }
      }
    }
    return overlap;
  };
  assert(await run([]) > 0.5, "the balls must meet");
  const overlap = await run([{ type: "self-collision", thickness }]);
  assert(overlap < 0.03, `overlap ${overlap}`);
}
// A ball rests on a pinned one at the right height, but ignores one it started close to.
{
  const run = async (y, gravity) => {
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      frameCount: 61, gravity: [0, gravity, 0], cloth: { positions: [0, 0, 0, 0, y, 0], triangles: [], pinned: [0] },
      constraints: [{ type: "self-collision", thickness: 0.1 }] }));
    return frames.at(-2);
  };
  assert(Math.abs(await run(0.3, -9.8) - 0.1) < 1e-4);
  assert.equal(await run(0.05, 0), Math.fround(0.05));
}

// Draped cloth: it cuts through itself without self-collision and not with it, and even
// stiff fabric comes to rest.
const drape = async (compliance, more) => {
  const size = 41, cloth = grid(size, 2), warnings = [];
  const { meshes: [{ frames, triangles }] } = await backend.simulate(makeScene({
    frameCount: 121, cloth, solver: { type: "xpbd" },
    colliders: [{ type: "sphere", x: 0.5, y: 1.5, z: 0.5, radius: 0.25 }],
    constraints: [{ ...bend, compliance }, stretch, ...more, { type: "body-contact" }],
  }), { onWarning: (w) => warnings.push(w) });
  // Self-collision keeps this cloth untangled, so untangling never has to act.
  assert.deepEqual(warnings, []);
  const stride = 3 * size * size, at = (f) => frames.subarray(f * stride, (f + 1) * stride);
  const end = at(120), before = at(119);
  let crossings = 0, speed = 0;
  for (let f = 10; f <= 120; f += 10) crossings += countCrossings(at(f), triangles);
  for (let i = 0; i < end.length; i += 3) {
    speed = Math.max(speed, 30 * Math.hypot(end[i] - before[i], end[i + 1] - before[i + 1], end[i + 2] - before[i + 2]));
  }
  return { crossings, speed };
};
const crossed = (await drape(10, [])).crossings;
assert(crossed > 50, "this test needs cloth that meets itself");
for (const compliance of [0.01, 0.3, 10]) {
  const { crossings, speed } = await drape(compliance, [{ type: "self-collision" }]);
  assert.equal(crossings, 0, `compliance ${compliance}`);
  assert(speed < 0.5, `compliance ${compliance}: still moving at ${speed} m/s`);
}

// Untangling: a bump that pokes through a sheet is pushed back out in the first frame,
// with a warning that says how to turn it off. Without it, the bump stays through.
if (backend.describe().constraints.find((c) => c.type === "self-collision").settings.untangle) {
  const positions = [], triangles = [];
  const sheet = (size, width, bump) => {
    const first = positions.length / 3;
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const u = width * (i / (size - 1) - 0.5), v = width * (j / (size - 1) - 0.5);
        positions.push(u + 0.013, bump * (1 - 12 * (u * u + v * v) / width ** 2), v + 0.007);
        if (i && j) {
          const d = first + j * size + i, c = d - 1, b = d - size, a = b - 1;
          triangles.push(a, c, b, b, c, d);
        }
      }
    }
  };
  sheet(21, 0.4, 0);
  sheet(11, 0.1, 0.004);
  const run = async (untangle) => {
    const warnings = [];
    const { meshes: [{ frames }] } = await backend.simulate(makeScene({
      frameCount: 2, gravity: [0, 0, 0], cloth: { positions, triangles }, solver: { type: "xpbd" },
      constraints: [stretch, { type: "self-collision", untangle }],
    }), { onWarning: (w) => warnings.push(w) });
    return { crossings: countCrossings(frames.subarray(positions.length), triangles), warnings };
  };
  assert(countCrossings(positions, triangles) > 20, "this test needs a bump through the sheet");
  const off = await run(0), on = await run(1);
  assert(off.crossings > 20 && off.warnings.length === 0, `untangle 0: ${off.crossings}`);
  assert.equal(on.crossings, 0);
  assert.equal(on.warnings.length, 1);
  assert.match(on.warnings[0], /frame 1: self-collision found \d+ places.*untangle: 0/);
}

console.log(`draped cloth: cuts through itself ${crossed} times without self-collision, 0 with it`);
