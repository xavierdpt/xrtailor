// Hands that pull the cloth: what a manipulation needs from a backend.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { End, Hand, Scene, SimulationEvent, State, Vector } from "@xrtailor/protocol";
import { live } from "./backend.ts";

const N = 21, WIDTH = 0.6, DENSITY = 0.2, G = 9.8; // a 60 cm square of light cotton, 72 g
const WEIGHT = WIDTH ** 2 * DENSITY * G; // 0.71 N

// Hanging in the plane z = 0, with its top edge at y = 0.
const positions: number[] = [], triangles: number[] = [];
for (let j = 0; j < N; j++) {
  for (let i = 0; i < N; i++) {
    positions.push(WIDTH * i / (N - 1), -WIDTH * j / (N - 1), 0);
    if (i && j) {
      const d = j * N + i, c = d - 1, b = d - N, a = b - 1;
      triangles.push(a, c, b, b, c, d);
    }
  }
}
const top = Array.from({ length: N }, (_, i) => i);
const FABRIC = [{ type: "stretch-xpbd" }];

/** A hand on the vertex at column i and row j: the first corner of a triangle, or the last. */
function hand(i: number, j: number, move: Vector, force: number, more: Partial<Hand> = {}): Hand {
  const atEnd = i === N - 1 || j === N - 1;
  assert(!atEnd || (i > 0 && j > 0));
  const cell = (atEnd ? (j - 1) * (N - 1) + i - 1 : j * (N - 1) + i) * 2;
  const p = positions.slice(3 * (j * N + i)).slice(0, 3);
  return {
    triangle: atEnd ? cell + 1 : cell, u: 0, v: atEnd ? 1 : 0, force,
    target: [p[0]! + move[0], p[1]! + move[1], p[2]! + move[2]], ...more,
  };
}
const makeScene = (hands: Hand[], more: Partial<Scene> = {}): Scene => ({
  version: 1, fps: 30, frameCount: 121,
  cloth: { positions, triangles, pinned: top, density: DENSITY },
  solver: { type: "xpbd" }, constraints: FABRIC, hands, ...more,
});
async function run(scene: Scene) {
  const states: State[] = [];
  let end: End | undefined;
  for await (const event of live.run(scene)) {
    if (event.type === "state") states.push(event);
    if (event.type === "end") end = event;
  }
  return { states, last: states.at(-1)!, end: end! };
}
function worstStretch(now: ArrayLike<number>) {
  const length = (p: ArrayLike<number>, a: number, b: number) =>
    Math.hypot(...[0, 1, 2].map((k) => p[3 * a + k]! - p[3 * b + k]!));
  return Math.max(...triangles.map((a, i) => {
    const b = triangles[i % 3 === 2 ? i - 2 : i + 1]!;
    return length(now, a, b) / length(positions, a, b) - 1;
  }));
}
const furthest = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let worst = 0;
  for (let i = 0; i < a.length; i += 3) {
    worst = Math.max(worst, Math.hypot(a[i]! - b[i]!, a[i + 1]! - b[i + 1]!, a[i + 2]! - b[i + 2]!));
  }
  return worst;
};

test("several hands reach what they can, and use no more force than they need", async () => {
  const { last } = await run(makeScene([
    hand(4, 15, [0, 0.15, 0.2], 5), hand(16, 15, [0, 0.15, 0.2], 5, { radius: 0.08 })]));
  for (const { distance, force, reached } of last.hands) {
    assert(reached && distance < 0.005, `distance ${distance}`);
    assert(force > 0.01 && force < WEIGHT, `force ${force}`);
  }
  assert(worstStretch(last.positions) < 0.03, `stretch ${worstStretch(last.positions)}`);
});

test("a hand that can't reach its target pulls with all its force, and the cloth holds", async () => {
  for (const radius of [0, 0.08]) {
    const { states, last } = await run(makeScene([hand(10, 15, [0, -0.3, 0.6], 3, { radius })]));
    const [{ distance, force, reached } = assert.fail()] = last.hands;
    assert(!reached && distance > 0.3, `distance ${distance}`);
    assert(Math.abs(force - 3) < 0.01, `force ${force}`);
    assert(states.every((s) => s.hands[0]!.force <= 3.001));
    assert(worstStretch(last.positions) < 0.1, `stretch ${worstStretch(last.positions)}`);
  }
});

test("forces are in newtons: a hand carries the cloth only if it is stronger than its weight", async () => {
  const cloth = { positions, triangles, density: DENSITY }; // nothing pinned
  const lift = (force: number) => run(makeScene([hand(10, 10, [0, 0, 0], force, { radius: 0.05 })],
    { cloth, solver: { type: "xpbd", damping: 2 }, frameCount: 241 }));
  const [strong, weak] = await Promise.all([lift(WEIGHT * 1.5), lift(WEIGHT * 0.8)]);
  const held = strong.last.hands[0]!;
  assert(held.reached);
  // Averaged over the last second, as the cloth still swings.
  const force = strong.states.slice(-30).reduce((sum, s) => sum + s.hands[0]!.force, 0) / 30;
  assert(Math.abs(force / WEIGHT - 1) < 0.03, `holds ${force} N, the cloth weighs ${WEIGHT} N`);
  assert(weak.last.hands[0]!.distance > 1, "the cloth must fall");
});

test("hands keep holding and pulling when a new run starts from the last state", async () => {
  const hands = [hand(4, 15, [0, 0.15, 0.2], 5, { radius: 0.05 }), hand(16, 15, [0, -0.3, 0.6], 2, { radius: 0.05 })];
  const slow = { solver: { type: "xpbd", damping: 5 } };
  const first = await run(makeScene(hands, { ...slow, frameCount: 301 }));
  assert.deepEqual(first.last.hands.map((h) => h.reached), [true, false]);
  const next = await run(makeScene(hands, { ...slow, frameCount: 61,
    cloth: { positions, triangles, pinned: top, density: DENSITY, start: first.last.positions } }));
  assert.deepEqual(next.states[0]!.positions, first.last.positions);
  assert(next.states.every((s) => furthest(s.positions, first.last.positions) < 0.01),
    `moved ${Math.max(...next.states.map((s) => furthest(s.positions, first.last.positions)))}`);
  assert.deepEqual(next.last.hands.map((h) => h.reached), [true, false]);
});

test("the radius follows the cloth, not the air", async () => {
  // Two layers 1 cm apart, joined only at the top: a folded cloth.
  const folded: number[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const down = Math.abs(j - 10) * 0.03;
      folded.push(0.03 * i, down === 0 ? 0 : -down, j < 10 ? 0.005 : j > 10 ? -0.005 : 0);
    }
  }
  const p = 3 * (4 * N + 10); // on the front layer, 18 cm below the fold
  const scene = makeScene([{ triangle: (4 * (N - 1) + 10) * 2, u: 0, v: 0, radius: 0.07, force: 50,
    speed: 1, target: [folded[p]!, folded[p + 1]!, 0.055] }], {
    gravity: [0, 0, 0], frameCount: 4, constraints: [],
    cloth: { positions: folded, triangles, density: DENSITY } });
  const { last } = await run(scene);
  const moved = (j: number) => Math.abs(last.positions[3 * (j * N + 10) + 2]! - folded[3 * (j * N + 10) + 2]!);
  assert(moved(4) > 0.02, `front ${moved(4)}`);
  assert(moved(16) < 1e-6, `behind ${moved(16)}`);
});

test("the simulation stops when the cloth is still, with every state numbered", async () => {
  const { states, end } = await run(makeScene([hand(10, 15, [0, 0.1, 0.1], 5)],
    { frameCount: 3000, stillSpeed: 0.01, solver: { type: "xpbd", damping: 5 } }));
  assert.equal(end.reason, "still");
  assert(states.length > 15 && states.length < 1000, `${states.length} states`);
  states.forEach((s, i) => assert(s.index === i && Math.abs(s.time - i / 30) < 1e-9));
  assert.equal((await run(makeScene([], { frameCount: 3 }))).end.reason, "frames");
});

test("cloth that nothing holds lands on the floor, and one that hands hold stays up", async () => {
  // Exactly flat, it would land on its edge and stay balanced.
  const start = positions.map((x, i) => i % 3 === 2 ? 0.001 * Math.sin(i / 7) : x);
  const fall = (hands: Hand[]) => run(makeScene(hands, {
    cloth: { positions, triangles, density: DENSITY, start }, frameCount: 301, stillSpeed: 0.02,
    solver: { type: "xpbd", substeps: 20, iterations: 5, damping: 3 },
    colliders: [{ type: "floor", height: -1 }],
    constraints: [{ type: "bend-xpbd", compliance: 20000 }, ...FABRIC, { type: "self-collision" }, { type: "body-contact" }],
  }));
  const heights = (p: Float32Array) => Array.from(p).filter((_, i) => i % 3 === 1);
  const corners = [0, N - 1].map((i): Hand => ({ triangle: i ? 2 * (N - 2) : 0, u: 0, v: i ? 1 : 0, radius: 0.05,
    force: 5, target: [i ? WIDTH : 0, 0, 0] }));
  const [free, held] = await Promise.all([fall([]), fall(corners)]);
  assert(free.states.every((s) => Math.min(...heights(s.positions)) > -1.001), "through the floor");
  assert(Math.max(...heights(free.last.positions)) < -0.6, `highest ${Math.max(...heights(free.last.positions))}`);
  assert(held.last.hands.every((h) => h.reached) && held.end.reason === "still");
  assert(Math.min(...heights(held.last.positions)) > -0.7);
});

test("a cloth that just hangs comes to rest", async () => {
  const { end, last } = await run(makeScene([], { frameCount: 301, stillSpeed: 0.01,
    solver: { type: "xpbd", substeps: 20, iterations: 5, damping: 3 } }));
  assert.equal(end.reason, "still", `still moving after ${last.time} s`);
});

test("states arrive while the simulation runs, and leaving the loop stops it", async () => {
  const scene = makeScene([], { frameCount: 1e6 });
  let seen = 0;
  for await (const event of live.run(scene)) if (event.type === "state" && ++seen === 5) break;
  assert.equal(seen, 5);
});

test("a target inside a body leaves the cloth outside", async () => {
  const { last } = await run(makeScene([hand(10, 15, [0, 0, -0.25], 2, { radius: 0.05 })], {
    colliders: [{ type: "sphere", x: 0.3, y: -0.45, z: -0.25, radius: 0.15 }],
    constraints: [...FABRIC, { type: "body-contact" }],
  }));
  assert(!last.hands[0]!.reached);
  for (let i = 0; i < last.positions.length; i += 3) {
    const [x, y, z] = last.positions.subarray(i, i + 3);
    assert(Math.hypot(x! - 0.3, y! + 0.45, z! + 0.25) > 0.149);
  }
});

test("a hand that makes no sense is refused before anything runs", async () => {
  const good = hand(10, 15, [0, 0, 0], 1);
  for (const [change, message] of [
    [{ triangle: 1e6 }, /missing triangle/], [{ u: 0.8, v: 0.8 }, /inside the triangle/],
    [{ force: -1 }, /"force".*at least 0/], [{ target: [0, NaN, 0] }, /"target"/], [{ spin: 1 }, /unknown setting "spin"/],
  ] as [object, RegExp][]) {
    const events: SimulationEvent[] = [];
    await assert.rejects(async () => {
      for await (const e of live.run(makeScene([{ ...good, ...change }]))) events.push(e);
    }, (e: Error) => e instanceof TypeError && message.test(e.message) || assert.fail(e.message));
    assert.equal(events.length, 0);
  }
});
