// Tests of memory: the allocator (native/alloc.c), then what a simulation holds.
import assert from "node:assert/strict";
import { load } from "../src/index.ts";
import { solverBytes } from "../src/node.ts";


// Allocator: random alloc/free; live blocks must be aligned and keep their data.
const x = await load(await solverBytes());
let seed = 1;
const random = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0, (seed >>> 8) % n);
const bytes = (ptr, size) => new Uint8Array(x.memory.buffer, ptr, size);
const live = [];
const check = ({ ptr, size, tag }) => assert(bytes(ptr, size).every((b) => b === tag));
for (let i = 0; i < 20000; i++) {
  if (live.length && random(100) < 48) {
    const [block] = live.splice(random(live.length), 1);
    check(block);
    x.free(block.ptr);
  } else {
    const block = { size: random(3000), tag: random(256) };
    block.ptr = x.alloc(block.size);
    assert(block.ptr && block.ptr % 16 === 0);
    bytes(block.ptr, block.size).fill(block.tag);
    live.push(block);
  }
}
live.forEach(check);
live.forEach(({ ptr }) => x.free(ptr));
// Everything was freed and merged: nearly the whole heap fits in one block.
const before = x.memory.buffer.byteLength;
const whole = x.alloc(before - 2 * 65536 - 8192);
assert(whole);
assert.equal(x.memory.buffer.byteLength, before);
x.free(whole);
x.free(0);
assert.equal(x.alloc(0x7fffffff), 0);
assert.equal(x.alloc(-1), 0);
assert.equal(x.alloc(0x40000000), 0);

// Sim_free releases everything, so memory stops growing.
{
  const x = await load(await solverBytes());
  const ptr = x.alloc(120000);
  new Uint8Array(x.memory.buffer, ptr, 120000).fill(0);
  const create = () => {
    const sim = x.sim_new(10000, ptr, ptr, 0.2, ptr, 10000, ptr, 0, ptr, 1, 9);
    assert(sim && x.sim_add_collider(sim, 0, ptr, 0, 0, 0, 0));
    for (const type of [0, 1, 2, 3, 4, 5, 6, 7, 8]) assert(x.sim_add_constraint(sim, type, ptr));
    return sim;
  };
  x.sim_free(create());
  // Adding more than announced fails instead of writing past the end.
  const small = x.sim_new(10, ptr, ptr, 0, ptr, 0, ptr, 0, ptr, 1, 1);
  assert(x.sim_add_constraint(small, 0, ptr) && !x.sim_add_constraint(small, 0, ptr));
  assert(x.sim_add_collider(small, 0, ptr, 0, 0, 0, 0) && !x.sim_add_collider(small, 0, ptr, 0, 0, 0, 0));
  x.sim_free(small);
  const before = x.memory.buffer.byteLength;
  for (let i = 0; i < 100; i++) x.sim_free(create());
  assert.equal(x.memory.buffer.byteLength, before);
}
