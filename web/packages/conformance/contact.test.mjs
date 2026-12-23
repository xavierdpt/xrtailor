// Impact zones, and contact with bodies.
import assert from "node:assert/strict";
import { backend, name, supports } from "./backend.ts";
import { countCrossings } from "./crossings.mjs";
import { bend, grid, makeScene, stretch } from "./helpers.mjs";

// Impact zones: without self-collision, a draped cloth never cuts through itself, and
// where nothing meets it changes nothing.
let impactCrossed = "(skipped)";
if (supports("impact-zones")) {
  const size = 31, cloth = grid(size, 2);
  const run = async (more) => {
    const warnings = [];
    const { meshes: [{ frames, triangles }] } = await backend.simulate(makeScene({
      frameCount: 61, cloth, solver: { type: "xpbd" },
      colliders: [{ type: "sphere", x: 0.5, y: 1.5, z: 0.5, radius: 0.25 }],
      constraints: [{ ...bend, compliance: 10 }, stretch, ...more, { type: "body-contact" }],
    }), { onWarning: (w) => warnings.push(w) });
    let crossings = 0;
    for (let f = 5; f <= 60; f += 5) crossings += countCrossings(frames.subarray(f * 3 * size * size, (f + 1) * 3 * size * size), triangles);
    return { crossings, warnings };
  };
  impactCrossed = (await run([])).crossings;
  assert(impactCrossed > 50, "this test needs cloth that meets itself");
  assert.deepEqual(await run([{ type: "impact-zones" }]), { crossings: 0, warnings: [] });
  const falling = makeScene({ cloth });
  assert.deepEqual(await backend.simulate({ ...falling, constraints: [{ type: "impact-zones" }] }),
    await backend.simulate(falling));
}

// Contact: a cloth dropped on spheres ends up resting on them, and no vertex is ever
// inside one. The two smaller spheres overlap.
let deepest = Infinity;
for (const spheres of [
  [{ x: 0.5, y: 1.5, z: 0.5, radius: 0.3 }],
  [{ x: 0.35, y: 1.6, z: 0.5, radius: 0.2 }, { x: 0.65, y: 1.55, z: 0.5, radius: 0.2 }],
]) {
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    frameCount: 121, cloth: grid(31, 2), solver: { type: "xpbd" },
    colliders: spheres.map((s) => ({ type: "sphere", ...s })),
    constraints: [{ type: "stretch-xpbd" }, { type: "body-contact" }],
  }));
  for (let i = 0; i < frames.length; i += 3) {
    for (const { x, y, z, radius } of spheres) {
      deepest = Math.min(deepest, Math.hypot(frames[i] - x, frames[i + 1] - y, frames[i + 2] - z) - radius);
    }
  }
  const last = frames.slice(-31 * 31 * 3).filter((_, i) => i % 3 === 1);
  const top = Math.max(...last), highest = Math.max(...spheres.map((s) => s.y + s.radius));
  assert(Math.abs(top - highest) < 0.02, `the cloth's top is at ${top}`);
  assert(Math.min(...last) < highest - 0.3, "the cloth must drape");
}
assert(deepest > 0.0035, `deepest vertex is ${deepest} from the surface`);

// A single vertex on a sphere of radius 1, starting at an angle from the top.
const slide = async (degrees, friction, more = {}) => {
  const a = degrees * Math.PI / 180, r = 1.004;
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    cloth: { positions: [r * Math.sin(a), r * Math.cos(a), 0], triangles: [] },
    colliders: [{ type: "sphere", radius: 1 }],
    constraints: [{ type: "body-contact", friction }], ...more,
  }));
  return frames;
};
// Friction 0.5 holds on slopes up to atan(0.5) = 26.6 degrees.
{
  const held = await slide(24, 0.5), slipped = await slide(29, 0.5);
  assert(Math.hypot(held.at(-3) - held[0], held.at(-2) - held[1]) < 0.002, "must not slide");
  assert(slipped.at(-2) < slipped[1] - 0.05, "must slide");
}
// Without friction, falling turns entirely into speed: v^2 = 2 g h.
{
  const fps = 200, frames = await slide(15, 0, {
    fps, frameCount: 141, solver: { type: "xpbd", damping: 0, substeps: 10 } });
  let f = 1;
  while (frames[3 * f + 1] > 0.8) f++;
  const speed = Math.hypot(...[0, 1].map((k) => frames[3 * (f + 1) + k] - frames[3 * (f - 1) + k])) * fps / 2;
  const expected = Math.sqrt(2 * 9.8 * (frames[1] - frames[3 * f + 1]));
  assert(Math.abs(speed / expected - 1) < 0.005, `speed ${speed}, expected ${expected}`);
}

// A fast vertex can't jump over a small sphere, even in one substep. XRTailor's CUDA code only
// looks at where vertices end up, so there it can: see docs/interface.md.
if (name !== "cuda") {
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    gravity: [0, -2000, 0], cloth: { positions: [0, 2, 0], triangles: [] },
    solver: { type: "xpbd", substeps: 1 }, colliders: [{ type: "sphere", y: 1, radius: 0.05 }],
    constraints: [{ type: "body-contact" }],
  }));
  assert(Math.abs(frames.at(-2) - 1.054) < 1e-4, `ended at ${frames.at(-2)}`);
}

// A vertex that starts inside comes out gently instead of being thrown away, as CUDA does.
if (name !== "cuda") {
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    gravity: [0, 0, 0], cloth: { positions: [0, 0.97, 0], triangles: [] },
    colliders: [{ type: "sphere", radius: 1 }], constraints: [{ type: "body-contact" }],
  }));
  const end = frames.at(-2);
  assert(end > 1.0035 && end < 2.1, `ended at ${end}`);
}

console.log(`impact zones: cloth without self-collision cuts through itself ${impactCrossed} times without them, 0 with them`);
console.log(`cloth on spheres: closest vertex ${(deepest * 1000).toFixed(2)} mm from the surface`);
