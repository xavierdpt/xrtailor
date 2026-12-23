// The cloths to choose from.
import { decode } from "@xrtailor/protocol";
import type { Hand, TechniqueChoice } from "@xrtailor/protocol";

export interface Ball { x: number; y: number; z: number; radius: number }
export interface Body { positions: Float32Array; triangles: Uint32Array }
export interface Shape {
  /** The shape at rest. */
  rest: Float32Array;
  /** Where it is at the start. */
  start: Float32Array;
  triangles: Uint32Array;
  /** The hands that hold it at the start. Nothing else does: what holds cloth must be visible. */
  hands: (Hand & { radius: number })[];
  ball?: Ball;
  body?: Body;
}
export interface Sample { name: string; description: string; load(): Shape | Promise<Shape> }

const SIZE = 41, WIDTH = 0.8; // vertices along a side, metres

function square(at: (u: number, v: number) => [number, number, number]) {
  const rest: number[] = [], triangles: number[] = [];
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      rest.push(...at(i / (SIZE - 1), j / (SIZE - 1)));
      if (i && j) {
        const d = j * SIZE + i, c = d - 1, b = d - SIZE, a = b - 1;
        triangles.push(a, c, b, b, c, d);
      }
    }
  }
  // Cloth is never exactly flat. If it were, it could stand balanced on its edge.
  const start = rest.map((x, i) => x + 0.001 * Math.sin(i * 1.7 + Math.floor(i / 50)));
  return { rest: Float32Array.from(rest), start: Float32Array.from(start), triangles: Uint32Array.from(triangles) };
}

// Made by scripts/models.ts.
async function loadSkirt(): Promise<Shape> {
  const response = await fetch(new URL("models/skirt.bin", document.baseURI));
  if (!response.ok) throw new Error(`the skirt could not be loaded (${response.status})`);
  const { cloth, body, hands } = decode(new Uint8Array(await response.arrayBuffer())) as
    { cloth: Body; body: Body; hands: Shape["hands"] };
  return { rest: cloth.positions, start: cloth.positions, triangles: cloth.triangles, hands, body };
}

export const samples: Sample[] = [
  {
    name: "Hanging square", description: "Two hands hold its top corners.",
    load: () => ({
      ...square((u, v) => [WIDTH * (u - 0.5), 1.4 - WIDTH * v, 0]),
      hands: [
        { triangle: 0, u: 0, v: 0, radius: 0.05, force: 5, target: [-WIDTH / 2, 1.4, 0] },
        { triangle: 2 * (SIZE - 2), u: 0, v: 1, radius: 0.05, force: 5, target: [WIDTH / 2, 1.4, 0] },
      ],
    }),
  },
  {
    name: "Square over a ball", description: "Nothing holds it: it drapes over a still ball.",
    load: () => ({
      ...square((u, v) => [WIDTH * (u - 0.5), 1.22, WIDTH * (v - 0.5)]),
      hands: [], ball: { x: 0, y: 1, z: 0, radius: 0.2 },
    }),
  },
  {
    name: "Skirt on a body", description: "Four hands hold its waist. In the browser, this takes a minute or more.",
    load: loadSkirt,
  },
];

/** Kilograms per square metre: light cotton. */
export const DENSITY = 0.2;

// How cloth is simulated. Not offered in the UI yet: options are added one by one.
// With fewer iterations, cloth held by its corners never quite comes to rest.
export const SOLVER: TechniqueChoice = { type: "xpbd", substeps: 20, iterations: 10, damping: 3 };
export const FABRIC: TechniqueChoice[] = [
  // In radians per newton metre. The default suits vertices of 1 kg, not real cloth.
  { type: "bend-xpbd", compliance: 20000 },
  { type: "stretch-xpbd" }, { type: "self-collision" }, { type: "body-contact" },
];
