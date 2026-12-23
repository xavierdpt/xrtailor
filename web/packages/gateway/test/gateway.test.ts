import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { remoteBackend } from "@xrtailor/backend-remote";
import type { Backend, Scene, SimulationEvent } from "@xrtailor/protocol";
import { encode } from "@xrtailor/protocol";
import { WebSocket as Client } from "ws";
import { createGateway } from "../src/index.ts";

const none = { solvers: [], colliders: [], constraints: [] };
const fake = async (run: Backend["run"]): Promise<Backend> => ({ name: "fake", capabilities: none, run });
async function serve(backend: Promise<Backend>, files?: string, port = 0) {
  const server = createGateway(backend, { files }).listen(port, "127.0.0.1");
  await once(server, "listening");
  server.unref();
  return { server, port: (server.address() as AddressInfo).port };
}
const connect = (port: number) => remoteBackend(`http://127.0.0.1:${port}/api`);
const state = (index: number): SimulationEvent =>
  ({ type: "state", index, time: index, positions: new Float32Array(3), hands: [] });
const scene = {} as Scene;
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

test("the server stops computing when the client leaves the loop, or disconnects", async () => {
  let stopped = () => {};
  const { port } = await serve(fake(async function* (_scene, { signal } = {}) {
    try {
      for (let i = 0; ; i++) {
        yield state(i);
        await pause();
        signal?.throwIfAborted();
      }
    } finally { stopped(); }
  }));
  let stop = new Promise<void>((resolve) => { stopped = resolve; });
  for await (const event of (await connect(port)).run(scene)) if (event.type === "state" && event.index === 3) break;
  await stop;

  stop = new Promise<void>((resolve) => { stopped = resolve; });
  const client = new Client(`ws://127.0.0.1:${port}/api`);
  await once(client, "message");
  client.send(encode({ id: 1, scene }));
  await once(client, "message");
  client.terminate();
  await stop;
});

test("an error in the middle of a run reaches the client, which can run again", async () => {
  const { port } = await serve(fake(async function* () { yield state(0); throw new Error("exploded"); }));
  const backend = await connect(port);
  for (let i = 0; i < 2; i++) await assert.rejects(Array.fromAsync(backend.run(scene)), /exploded/);
});

test("a lost connection ends the run, and the next run connects again", async () => {
  const slow = fake(async function* () { for (let i = 0; i < 20; i++) { yield state(i); await pause(); } yield { type: "end", reason: "frames" }; });
  const { server, port } = await serve(slow);
  const sockets = new Set<import("node:net").Socket>();
  server.on("connection", (socket) => sockets.add(socket));
  const backend = await connect(port);
  await assert.rejects(async () => {
    for await (const _ of backend.run(scene)) sockets.forEach((socket) => socket.destroy());
  }, /connection was lost/);
  assert.equal((await Array.fromAsync(backend.run(scene))).length, 21);
});

test("a backend that can't open says why", async () => {
  const { port } = await serve(Promise.reject(new Error("no graphics card")));
  await assert.rejects(connect(port), /no graphics card/);
});

test("other sites can't connect, and files outside the UI stay private", async () => {
  const root = await mkdtemp(join(tmpdir(), "gateway-"));
  await mkdir(join(root, "ui"));
  await writeFile(join(root, "ui", "index.html"), "hello");
  await writeFile(join(root, "secret"), "secret");
  const { port } = await serve(fake(async function* () {}), join(root, "ui"));
  const attempt = (headers: Record<string, string>) => new Promise<string>((resolve) => {
    const client = new Client(`ws://127.0.0.1:${port}/api`, { headers });
    client.on("open", () => { client.close(); resolve("open"); });
    client.on("error", (e) => resolve(e.message));
  });
  assert.equal(await attempt({}), "open");
  assert.equal(await attempt({ origin: `http://127.0.0.1:${port}` }), "open");
  assert.match(await attempt({ origin: "https://example.com" }), /403/);
  // A name of theirs that leads to this machine.
  assert.match(await attempt({ origin: "http://example.com", host: "example.com" }), /403/);

  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), "hello");
  // fetch() would tidy up these addresses before sending them.
  for (const path of ["/../secret", "/%2e%2e/secret", "/..%2fsecret", "/%00", "/%"]) {
    const [response] = await once(request({ port, host: "127.0.0.1", path }).end(), "response");
    response.resume();
    assert.equal(response.statusCode, 404, path);
  }
});
