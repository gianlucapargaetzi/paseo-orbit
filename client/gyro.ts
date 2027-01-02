// The workflows' rings: each a tilted orbit that turns round its middle, as a gyroscope, in a
// colour of its own. Pure: no canvas, no DOM.
const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
/** Kept off the colours that mean a state. */
export const HUES = ["#7fdcff", "#b08cff", "#35d6b4", "#ff7ab8", "#6f8cff", "#d6a6ff", "#4fc3e8", "#a9c4ff"];
/** How fast the rings turn; what is on them circles at 1. */
export const RING_SPEED = 3;
/** The eye is this many radii away, so a ring shows at most 1.033 of its radius. */
const EYE = 4;
/** Places on a full turn, at most this far apart. */
const PLACES = 12;

export type Gyro = { x: number; y: number; radius: number; incl: number; node: number };
export type Point = { x: number; y: number; z: number; depth: number };

export const hueOf = (index: number) => HUES[index % HUES.length]!;

/** A number a name keeps: of a run's colour and axis, which so stay when another one leaves. */
export const nameHash = (id: string) => [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);

/** The ring of workflow number `index` at `clock` ms; a clock that stands still, stands it still. */
export function gyro(index: number, x: number, y: number, radius: number, clock: number): Gyro {
  const t = (clock / 1000) * RING_SPEED;
  const incl = Math.min(84, 52 + 24 * Math.sin(t * 0.17 + index * 2.1)) * RAD;
  const node = (index * 137.5 + (index % 2 ? -1 : 1) * t * 4) * RAD;
  return { x, y, radius, incl, node };
}

/** Where angle `a` on the ring shows. `z` is towards the eye, `depth` 0 at the back and 1 in front. */
export function project({ x, y, radius, incl, node }: Gyro, a: number): Point {
  const flatX = Math.cos(a) * radius;
  const flatY = Math.sin(a) * radius * Math.cos(incl);
  const z = Math.sin(a) * radius * Math.sin(incl);
  const scale = (EYE * radius) / (EYE * radius - z || 1);
  return {
    x: x + (flatX * Math.cos(node) - flatY * Math.sin(node)) * scale,
    y: y + (flatX * Math.sin(node) + flatY * Math.cos(node)) * scale,
    z,
    depth: radius ? (z / radius + 1) / 2 : 0.5,
  };
}

/** The angle on the ring that shows in direction `screen` from its middle. */
export const local = ({ incl, node }: Gyro, screen: number) => Math.atan2(Math.sin(screen - node) / Math.cos(incl), Math.cos(screen - node));

/** The direction in which what is on ring `i` of `n` round one shape shows: 360/n apart, circling at 1. */
export const seatAngle = (i: number, n: number, now: number) => now / 2000 - TAU / 4 + (i / n) * TAU;

/** How far apart two things of radius `item` are on a ring, as an angle. */
export const gapOf = (radius: number, item: number) => Math.min(TAU / PLACES, (2.6 * item) / radius);

/**
 * The angles of a row on a ring, its middle showing in direction `seat`: `count` places, then
 * `pulls` pull requests, which are wider. With more rings round the same shape it draws together.
 */
export function train(g: Gyro, count: number, pulls: number, item: number, seat: number, rings: number): number[] {
  const places = Array.from({ length: count }, (_, i) => i);
  for (let i = 0; i < pulls; i++) places.push(count ? count + 0.5 + i * 1.5 : i * 1.5);
  const last = places.at(-1) ?? 0;
  let span = Math.min(last * gapOf(g.radius, item), (TAU * places.length) / (places.length + 1));
  if (rings > 1) span = Math.min(span, Math.max((TAU / rings) * 0.8, (last * 1.6 * item) / g.radius));
  const middle = local(g, seat);
  return places.map((place) => middle - span / 2 + (last ? (place * span) / last : 0));
}

/** How a ring is drawn: its line's colour and strength, and how much wider than usual. */
export type Look = { color: string; strength: number; width: number };

const along = (g: Gyro, from: number, i: number, pieces: number) => project(g, from + (i / pieces) * TAU);

/** The pieces of a ring from angle `from`, `sweep` of a turn long, each to be drawn with `look`. */
export function orbitPath(g: Gyro, from: number, sweep: number, _look: Look, pieces = 96): [Point, Point][] {
  const n = Math.max(0, Math.round(pieces * Math.min(1, sweep)));
  return Array.from({ length: n }, (_, i) => [along(g, from, i, pieces), along(g, from, i + 1, pieces)]);
}

/** Points all round a ring, for the pointer to find it by. */
export const ringPoints = (g: Gyro, pieces = 96) => Array.from({ length: pieces }, (_, i) => along(g, 0, i, pieces));
