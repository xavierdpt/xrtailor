// Motion, stretch, and how scenes are checked.
import assert from "node:assert/strict";
import { assertSame, backend, supports } from "./backend.ts";
import { distance, grid, heights, makeScene, stretch } from "./helpers.mjs";

// Free fall: within 2 cm of the exact 4.9 m after one second, and closer with more
// substeps.
const fallError = async (substeps) => {
  const scene = makeScene({ solver: { type: "xpbd", damping: 0, substeps } });
  return Math.max(...heights(await backend.simulate(scene))
    .map((y, f) => Math.abs(y - (2 - 4.9 * (f / 30) ** 2))));
};
const errors = [];
for (const substeps of [4, 10, 20, 100]) errors.push(await fallError(substeps));
assert(errors[1] < 0.02, `free fall error ${errors[1]}`);
assert(errors.every((e, i) => i === 0 || e < errors[i - 1]), `errors ${errors}`);
assert(errors[3] < 0.003, `rounding errors add up: ${errors[3]}`);

// Gravity can point anywhere.
{
  const { meshes: [{ frames }] } = await backend.simulate(
    makeScene({ gravity: [3, 0, -2], solver: { type: "xpbd", damping: 0, substeps: 20 } }));
  const [x, y, z] = frames.slice(-75);
  assert(Math.abs(x - 1.5) < 0.01 && y === 2 && Math.abs(z + 1) < 0.01, `${[x, y, z]}`);
}

// Damping slows the fall; even a huge value never reverses it.
{
  const free = heights(await backend.simulate(makeScene())).at(-1);
  const damped = heights(await backend.simulate(makeScene({ solver: { type: "xpbd" } }))).at(-1);
  assert(damped > free && damped < 2);
  const huge = heights(await backend.simulate(makeScene({ solver: { type: "xpbd", damping: 1e6 } })));
  assert(huge.every((y, f) => f === 0 || y <= huge[f - 1]));
}

// Pinned vertices don't move at all; the others do.
{
  const scene = makeScene({ cloth: { ...grid(5, 2), pinned: [0, 4] } });
  const recording = await backend.simulate(scene);
  for (const vertex of [0, 4]) assert(heights(recording, vertex).every((y) => y === 2));
  assert(heights(recording, 1).at(-1) < -2);

  // The recording: one starting frame, then one per step. Same scene, same result.
  const { version, fps, frameCount, meshes: [cloth] } = recording;
  assert.deepEqual([version, fps, frameCount, cloth.name], [1, 30, 31, "cloth"]);
  assert.deepEqual(cloth.frames.slice(0, 75), Float32Array.from(scene.cloth.positions));
  assert.deepEqual(cloth.triangles, Uint32Array.from(scene.cloth.triangles));
  assertSame(await backend.simulate(structuredClone(scene)), recording);
  for (const again of await Promise.all([backend.simulate(scene), backend.simulate(scene)])) {
    assertSame(again, recording);
  }
}

// Every constraint: pinned vertices stay put, even inside a body, and results are
// finite and repeatable.
for (const { type } of backend.describe().constraints) {
  const scene = makeScene({ cloth: { ...grid(5, 2), pinned: [0, 4] }, constraints: [{ type }],
    colliders: [{ type: "sphere", x: 0.1, y: 1.9, radius: 0.16 }] });
  const recording = await backend.simulate(scene); // throws if not finite
  for (const vertex of [0, 4]) {
    for (let f = 0; f < 31; f++) {
      assert.deepEqual(recording.meshes[0].frames.slice(f * 75 + vertex * 3).slice(0, 3),
        Float32Array.from(scene.cloth.positions.slice(vertex * 3).slice(0, 3)), type);
    }
  }
  assertSame(await backend.simulate(scene), recording, type);
}

// Stretch: a hanging cloth keeps its edge lengths within a few percent, at all times.
let worstStretch = 0;
{
  const size = 21, cloth = { ...grid(size, 2), pinned: [0, size - 1] };
  const { frameCount, meshes: [{ frames, triangles }] } = await backend.simulate(
    makeScene({ frameCount: 91, cloth, solver: { type: "xpbd" }, constraints: [{ type: "stretch-xpbd" }] }));
  const stride = 3 * size * size;
  for (let f = 0; f < frameCount; f++) {
    const now = frames.subarray(f * stride, (f + 1) * stride);
    triangles.forEach((a, i) => {
      const b = triangles[i % 3 === 2 ? i - 2 : i + 1];
      const stretch = distance(now, a, b) / distance(cloth.positions, a, b) - 1;
      worstStretch = Math.max(worstStretch, Math.abs(stretch));
    });
  }
  assert(worstStretch < 0.04, `stretch ${worstStretch}`);
  assert(heights({ frameCount, meshes: [{ frames }] }, size * size - 1).at(-1) < 1.2, "the cloth must hang");
}

// Long-range attachments: with few substeps, a finer hanging cloth stretches far less,
// and at the end of every frame no vertex is further from a pin than the shortest path
// along the cloth times the allowance.
let longRange = [];
if (supports("long-range")) {
  const size = 51, cloth = { ...grid(size, 2), pinned: [0, size - 1] }, n = size * size;
  const run = async (more) => {
    const { meshes: [{ frames, triangles }] } = await backend.simulate(makeScene({
      frameCount: 61, cloth, solver: { type: "xpbd", substeps: 4, iterations: 10 },
      constraints: [{ type: "stretch-xpbd" }, ...more] }));
    let worst = 0;
    for (let f = 1; f < 61; f++) {
      const now = frames.subarray(3 * n * f, 3 * n * (f + 1));
      triangles.forEach((a, i) => {
        const b = triangles[i % 3 === 2 ? i - 2 : i + 1];
        worst = Math.max(worst, distance(now, a, b) / distance(cloth.positions, a, b) - 1);
      });
    }
    return { frames, worst };
  };
  // Shortest paths along the edges, from one vertex to all others (Dijkstra, without a heap).
  const paths = (from) => {
    const neighbours = Array.from({ length: n }, () => []);
    cloth.triangles.forEach((a, i) => {
      const b = cloth.triangles[i % 3 === 2 ? i - 2 : i + 1];
      neighbours[a].push(b);
      neighbours[b].push(a);
    });
    const d = new Array(n).fill(Infinity), done = new Array(n).fill(false);
    d[from] = 0;
    for (let k = 0; k < n; k++) {
      let v = -1;
      for (let i = 0; i < n; i++) if (!done[i] && (v < 0 || d[i] < d[v])) v = i;
      done[v] = true;
      for (const w of neighbours[v]) d[w] = Math.min(d[w], d[v] + distance(cloth.positions, v, w));
    }
    return d;
  };
  const without = await run([]), stretch = 1.2;
  const { frames, worst } = await run([{ type: "long-range", stretch }]);
  assert(without.worst > 2, `without: ${without.worst}`);
  assert(worst < 0.5, `with: ${worst}`);
  let past = 0;
  for (const pin of cloth.pinned) {
    const limits = paths(pin);
    for (let f = 1; f < 61; f++) {
      const now = frames.subarray(3 * n * f, 3 * n * (f + 1));
      for (let v = 0; v < n; v++) {
        if (v !== pin) past = Math.max(past, distance(now, pin, v) / (limits[v] * stretch) - 1);
      }
    }
  }
  assert(past < 1e-5, `a vertex ended a frame ${past * 100}% past its limit`);
  longRange = [without.worst, worst];
}

// Compliance: a 1 kg vertex hanging from two pins stretches each edge by
// compliance x force, whatever the number of iterations.
for (const iterations of [1, 10]) {
  const cloth = { positions: [-0.3, 0, 0, 0.3, 0, 0, 0, -0.4, 0], triangles: [0, 1, 2], pinned: [0, 1] };
  const { meshes: [{ frames }] } = await backend.simulate(makeScene({
    frameCount: 301, cloth, solver: { type: "xpbd", damping: 5, iterations },
    constraints: [{ type: "stretch-xpbd", compliance: 0.01 }],
  }));
  const height = -frames.at(-2), length = Math.hypot(0.3, height);
  const expected = 0.01 * (9.8 / 2) * (length / height);
  assert(Math.abs(length - 0.5 - expected) < 0.001, `stretched ${length - 0.5}, expected ${expected}`);
}

// Shared edges count once: listing every triangle twice changes nothing.
{
  const cloth = { ...grid(5, 2), pinned: [0, 4] };
  const run = (triangles) => backend.simulate(makeScene({
    cloth: { ...cloth, triangles }, constraints: [{ type: "stretch-xpbd", compliance: 0.001 }] }));
  const twice = await run([...cloth.triangles, ...cloth.triangles]);
  const once = await run(cloth.triangles);
  assertSame({ ...twice, meshes: [{ ...twice.meshes[0], triangles: once.meshes[0].triangles }] }, once);
}

// Progress and cancelling.
{
  const progress = [];
  await backend.simulate(makeScene({ frameCount: 3 }), { onProgress: (...p) => progress.push(p) });
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
  const controller = new AbortController();
  let last = 0;
  await assert.rejects(backend.simulate(makeScene(), {
    signal: controller.signal,
    onProgress: (frame) => { last = frame; if (frame === 5) controller.abort(); },
  }), { name: "AbortError" });
  assert.equal(last, 5);
  // Cancelling from outside, as a button would.
  const outside = new AbortController();
  setTimeout(() => outside.abort(), 20);
  await assert.rejects(backend.simulate(makeScene({ frameCount: 1e5 }), { signal: outside.signal }),
    { name: "AbortError" });
}

// Mistakes are reported, and name the problem.
for (const [changes, message] of [
  [{ solver: { type: "magic" } }, /"magic".*supported: xpbd/],
  [{ solver: { type: "xpbd", substep: 4 } }, /unknown setting "substep"/],
  [{ solver: { type: "xpbd", substeps: 0 } }, /"substeps".*at least 1/],
  [{ solver: { type: "xpbd", substeps: 1.5 } }, /"substeps".*whole/],
  [{ solver: { type: "xpbd", damping: "a lot" } }, /"damping".*number/],
  [{ solver: undefined }, /solver must be an object/],
  [{ constraints: [{ type: "glue" }] }, /constraints\[0\].*"glue"/],
  [{ colliders: [{ type: "ghost" }] }, /colliders\[0\].*"ghost"/],
  [{ colliders: [{ type: "sphere", radius: -1 }] }, /"radius".*at least 0/],
  ...(supports("long-range") ? [[{ constraints: [{ type: "long-range", stretch: 0.9 }] }, /"stretch".*at least 1/]] : []),
  [{ version: 2 }, /version/],
  [{ fps: 0 }, /fps/],
  [{ frameCount: 1.5 }, /frameCount/],
  [{ gravity: [0, 1] }, /gravity/],
  [{ wind: 3 }, /unknown setting "wind"/],
  [{ cloth: { positions: [0, 0], triangles: [] } }, /positions/],
  [{ cloth: { positions: [0, NaN, 0], triangles: [] } }, /only numbers/],
  [{ cloth: { positions: [0, 0, 0], triangles: [0, 0, 1] } }, /missing vertex/],
  [{ cloth: { positions: [0, 0, 0], triangles: [], pinned: [-1] } }, /pinned/],
]) {
  await assert.rejects(backend.simulate(makeScene(changes)), (e) =>
    e instanceof TypeError && message.test(e.message) || assert.fail(`${message}: ${e.message}`));
}
await assert.rejects(backend.simulate(makeScene({ fps: 1, gravity: [0, -1e38, 0] })), /unstable/);

assert.deepEqual(backend.describe().solvers[0].settings.substeps, { default: 50, min: 1, whole: true });

console.log(`free fall error after 1 s: ${errors.map((e) => (e * 100).toFixed(1)).join(", ")} cm ` +
  "with 4, 10, 20, 100 substeps");
console.log(`hanging cloth: worst stretch ${(worstStretch * 100).toFixed(1)} %`);
console.log(`long-range attachments: worst stretch ${longRange.map((w) => (w * 100).toFixed(0)).join(" -> ")} % ` +
  "for a 51x51 hanging cloth at 4 x 10");
