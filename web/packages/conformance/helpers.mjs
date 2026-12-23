// Shared by the simulation tests.
// A size x size grid of vertices, one metre wide, lying flat at the given height.
export function grid(size, height) {
  const positions = [], triangles = [];
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      positions.push(x / (size - 1), height, z / (size - 1));
      if (x && z) {
        const d = z * size + x, c = d - 1, b = d - size, a = b - 1;
        triangles.push(a, c, b, b, c, d);
      }
    }
  }
  return { positions, triangles };
}
export const makeScene = (changes = {}) => ({
  version: 1, fps: 30, frameCount: 31, cloth: grid(5, 2),
  solver: { type: "xpbd", damping: 0 }, ...changes,
});
export const heights = ({ meshes: [{ frames }], frameCount }, vertex = 0) => {
  const stride = frames.length / frameCount;
  return Array.from({ length: frameCount }, (_, f) => frames[f * stride + 3 * vertex + 1]);
};

export const distance = (p, a, b) => Math.hypot(...[0, 1, 2].map((k) => p[3 * a + k] - p[3 * b + k]));
export const bend = { type: "bend-xpbd" }, stretch = { type: "stretch-xpbd" };
