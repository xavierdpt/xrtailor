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
import { createGateway } from "../src/index.ts";

const none = { solvers: [], colliders: [], constraints: [] };
async function serve(run: Backend["run"], files?: string) {
  const server = createGateway({ name: "fake", capabilities: none, run }, { files }).listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref();
  return (server.address() as AddressInfo).port;
}
const state = (index: number): SimulationEvent =>
  ({ type: "state", index, time: index, positions: new Float32Array(3), hands: [] });
const scene = {} as Scene;

test("the server stops computing when the client leaves", async () => {
  let stopped = () => {};
  const stop = new Promise<void>((resolve) => { stopped = resolve; });
  const port = await serve(async function* (_scene, { signal } = {}) {
    try {
      for (let i = 0; ; i++) {
        yield state(i);
        await new Promise((resolve) => setTimeout(resolve, 5));
        signal?.throwIfAborted();
      }
    } finally { stopped(); }
  });
  const backend = await remoteBackend(`http://127.0.0.1:${port}/api/`);
  for await (const event of backend.run(scene)) if (event.type === "state" && event.index === 3) break;
  await stop;
});

test("an error in the middle of a run reaches the client", async () => {
  const port = await serve(async function* () { yield state(0); throw new Error("exploded"); });
  const backend = await remoteBackend(`http://127.0.0.1:${port}/api/`);
  await assert.rejects(Array.fromAsync(backend.run(scene)), /exploded/);
});

test("other sites can't start a run, and files outside the UI stay private", async () => {
  const root = await mkdtemp(join(tmpdir(), "gateway-"));
  await mkdir(join(root, "ui"));
  await writeFile(join(root, "ui", "index.html"), "hello");
  await writeFile(join(root, "secret"), "secret");
  const port = await serve(async function* () { assert.fail("must not run"); }, join(root, "ui"));
  const url = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(`${url}/api/run`, { method: "POST", body: "x" })).status, 415);
  assert.equal(await (await fetch(`${url}/`)).text(), "hello");
  // fetch() would tidy up these addresses before sending them.
  for (const path of ["/../secret", "/%2e%2e/secret", "/..%2fsecret", "/%00", "/%"]) {
    const sent = request({ port, host: "127.0.0.1", path }).end();
    const [response] = await once(sent, "response");
    response.resume();
    assert.equal(response.statusCode, 404, path);
  }
});
