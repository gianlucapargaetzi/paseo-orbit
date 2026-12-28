// Solids of our own, in the form the vendored painter draws: points, edges, how strong the
// ink is, and how many of the points get a dot.
type Point = [number, number, number];
export type Solid = { v: Point[]; e: [number, number][]; ink: [number, number, number]; nodes?: number };

const TAU = Math.PI * 2;
const ring = (n: number, radius: number, y = 0, turn = 0): Point[] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU + turn) * radius, y, Math.sin((i / n) * TAU + turn) * radius]);
const loop = (from: number, n: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => [from + i, from + ((i + 1) % n)]);

/** A session: two squares, one turned against the other. */
export const ANTIPRISM: Solid = {
  v: [...ring(4, 0.9, -0.6), ...ring(4, 0.9, 0.6, TAU / 8)],
  e: [
    ...loop(0, 4),
    ...loop(4, 4),
    ...[0, 1, 2, 3].flatMap((i): [number, number][] => [[i, i + 4], [(i + 1) % 4, i + 4]]),
  ],
  ink: [0.92, 0.95, 0.9],
};

/** A workflow step: a tall five-sided crystal. */
export const DIAMOND: Solid = {
  v: [...ring(5, 0.8), [0, 1.3, 0], [0, -1.3, 0]],
  e: [...loop(0, 5), ...[0, 1, 2, 3, 4].flatMap((i): [number, number][] => [[i, 5], [i, 6]])],
  ink: [1, 1, 1],
};
