import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, decodeRecording, decodeStream, encode, encodeRecording } from "@xrtailor/protocol";

const values = [
  { type: "state", index: 3, positions: new Float32Array([1.5, -2, 3]), hands: [{ force: 1 }] },
  { text: "é", a: new Uint32Array([1, 4294967295]), b: new Float32Array(0), c: new Float32Array(1000).fill(7) },
  { numbers: [NaN, Infinity, -Infinity, 0] },
  {},
];

test("messages come back unchanged", () => {
  for (const value of values) assert.deepEqual(decode(encode(value)), value);
});

test("a stream may be cut anywhere", async () => {
  const bytes = Buffer.concat(values.map(encode));
  for (const size of [1, 7, 16, 1000, 1e6]) {
    async function* cut() { for (let i = 0; i < bytes.length; i += size) yield bytes.subarray(i, i + size); }
    assert.deepEqual(await Array.fromAsync(decodeStream(cut())), values);
  }
  async function* early() { yield bytes.subarray(0, bytes.length - 1 - encode({}).length); }
  await assert.rejects(Array.fromAsync(decodeStream(early())), /cut in the middle/);
});

test("damaged messages are refused", () => {
  const message = encode(values[0]);
  assert.throws(() => decode(message.subarray(0, message.length - 1)), /wrong size/);
  const text = Buffer.from(message).toString("latin1").replace('"f32",0,3', '"f32",0,9');
  assert.throws(() => decode(Buffer.from(text, "latin1")), /bad array/);
});

test("recordings are files of the same format", () => {
  const recording = { version: 1 as const, fps: 30, frameCount: 2, meshes: [
    { name: "cloth", vertexCount: 1, triangles: new Uint32Array(), frames: new Float32Array(6) }] };
  assert.deepEqual(decodeRecording(encodeRecording(recording)), recording);
  assert.throws(() => decodeRecording(encodeRecording({ ...recording, frameCount: 3 })), /2 frames/);
});
