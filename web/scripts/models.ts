// Makes the models that the UI offers, from the character and garments that XRTailor's scripts
// generate in Assets/: scripts/web.sh npm run models. The results are in git, as Assets/ isn't.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { encode, mergeVertices } from "@xrtailor/protocol";

const ASSETS = new URL("../../Assets/", import.meta.url), OUTPUT = new URL("../packages/ui/public/models/", import.meta.url);

async function readObj(path: string) {
  const file = new URL(path, ASSETS);
  if (!existsSync(file)) {
    throw new Error(`${file.pathname} is missing: run scripts/docker_run.sh --headless ` +
      "examples/universal/simulation_conf_universal_jqr.json once, which generates it");
  }
  const positions: number[] = [], triangles: number[] = [];
  for (const line of (await readFile(file, "utf8")).split("\n")) {
    const [kind, ...values] = line.trim().split(/\s+/);
    if (kind === "v") positions.push(...values.slice(0, 3).map(Number));
    if (kind !== "f") continue;
    const face = values.map((v) => parseInt(v) - 1);
    for (let i = 2; i < face.length; i++) triangles.push(face[0]!, face[i - 1]!, face[i]!);
  }
  const { frames, triangles: kept } = mergeVertices(positions, triangles);
  return { positions: frames, triangles: kept };
}

/** Hands around the waist: it is a little too wide to stay up by itself. */
function waist({ positions, triangles }: { positions: Float32Array; triangles: Uint32Array }, count: number) {
  const vertices = Array.from({ length: positions.length / 3 }, (_, i) => positions.subarray(3 * i, 3 * i + 3) as unknown as number[]);
  const top = Math.max(...vertices.map((v) => v[1]!)), rim = vertices.map((_, i) => i).filter((i) => vertices[i]![1]! > top - 0.02);
  const center = [0, 2].map((k) => rim.reduce((sum, i) => sum + vertices[i]![k]!, 0) / rim.length);
  return Array.from({ length: count }, (_, n) => {
    const angle = 2 * Math.PI * n / count; // the first one is in front
    const along = (i: number) => {
      const x = vertices[i]![0]! - center[0]!, z = vertices[i]![2]! - center[1]!;
      return (x * Math.sin(angle) + z * Math.cos(angle)) / Math.hypot(x, z);
    };
    const vertex = rim.reduce((best, i) => along(i) > along(best) ? i : best);
    const corner = triangles.indexOf(vertex);
    return { triangle: Math.floor(corner / 3), u: corner % 3 === 1 ? 1 : 0, v: corner % 3 === 2 ? 1 : 0,
      radius: 0.05, force: 5, target: Array.from(vertices[vertex]!) };
  });
}

await mkdir(OUTPUT, { recursive: true });
const [skirt, body] = await Promise.all([readObj("Garment/JQR/Template/lower_skirt.obj"), readObj("Character/JQR.obj")]);
const hands = waist(skirt, Number(process.argv[2] ?? 4));
const bytes = encode({ cloth: skirt, body, hands });
await writeFile(new URL("skirt.bin", OUTPUT), bytes);
console.log(`skirt.bin: ${(bytes.length / 1e3).toFixed(0)} kB, skirt ${skirt.positions.length / 3} vertices, ` +
  `body ${body.positions.length / 3} vertices and ${body.triangles.length / 3} triangles`);
