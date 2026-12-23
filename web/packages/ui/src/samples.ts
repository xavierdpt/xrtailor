// The cloths to choose from, until garments can be loaded.
import type { TechniqueChoice } from "@xrtailor/protocol";

export interface Ball { x: number; y: number; z: number; radius: number }
export interface Sample {
  id: string;
  name: string;
  description: string;
  rest: Float32Array;
  triangles: Uint32Array;
  pinned: number[];
  ball?: Ball;
}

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
  return { rest: Float32Array.from(rest), triangles: Uint32Array.from(triangles) };
}

export const samples: Sample[] = [
  {
    id: "hanging", name: "Hanging square", description: "Held by its whole top edge.",
    ...square((u, v) => [WIDTH * (u - 0.5), 1.4 - WIDTH * v, 0]),
    pinned: Array.from({ length: SIZE }, (_, i) => i),
  },
  {
    id: "ball", name: "Square over a ball", description: "Nothing holds it: it drapes over a still ball.",
    ...square((u, v) => [WIDTH * (u - 0.5), 1.22, WIDTH * (v - 0.5)]),
    pinned: [], ball: { x: 0, y: 1, z: 0, radius: 0.2 },
  },
];

/** Kilograms per square metre: light cotton. */
export const DENSITY = 0.2;

// How cloth is simulated. Not offered in the UI yet: options are added one by one.
// With fewer iterations, a hanging cloth never quite comes to rest.
export const SOLVER: TechniqueChoice = { type: "xpbd", substeps: 20, iterations: 5, damping: 3 };
export const FABRIC: TechniqueChoice[] = [
  // In radians per newton metre. The default suits vertices of 1 kg, not real cloth.
  { type: "bend-xpbd", compliance: 20000 },
  { type: "stretch-xpbd" }, { type: "long-range" }, { type: "self-collision" },
  { type: "body-contact" },
];
