// Where everything sits in the orbit, so that nothing overlaps. Pure: no canvas, no DOM.
//
// Every body takes a disc as wide as all that circles it, and the discs share one orbit round
// the figure. A body with sessions under it is a lead: they circle it. No session has its name
// written; a workspace's several sessions have no body between them, so they circle a shared
// empty point inside the workspace's name.
import type { Node } from "./model";

const TAU = Math.PI * 2;
/** Radii on a 500 high view. */
const SIZE = { lead: 23, child: 15, single: 21, step: 6 };
/** Places on a workflow's circle, and how many subagents and tasks are shown. */
const PLACES = 12;
const MAX_RUNS = 3;
const TITLE_CHARS = 16;
/** Room between a disc and the edge, for a shape that grows while it flashes. */
const EDGE = 10;
/** Room that stays empty between the figure and every disc. */
const CLEAR = 14;
/** A disc that would have to shrink below this scale to fit is drawn simply instead. */
const TIGHT = 0.8;
/** A title spans at most this many radians. */
const TITLE_ARC = 3.4;
/** How slowly shapes rearrange, in ms: most of the way after half a second, all but there after one and a half. */
const GLIDE_MS = 200;

export type Placed = { key: string; node: Node; x: number; y: number; r: number; depth: number };
export type Run = { id: string; run: string; owner: string; x: number; y: number; radius: number; steps: (Placed & { angle: number })[] };
export type Title = { key: string; node: Node; text: string; x: number; y: number; radius: number };
export type Link = { from: Placed; to: Placed };
export type Layout = { spots: Map<string, Placed>; runs: Run[]; titles: Title[]; links: Link[]; bare: Set<string> };
type Spring = { x: number; v: number };
type Point = { x: number; y: number };
/** What is left of a jump, round what the shape circles, and where it was last shown. */
type Offset = { r: Spring; a: Spring; shown: Point };
/** What is kept between frames, so shapes glide to new places and sizes instead of jumping. */
export type Memory = { ks: Map<string, Spring>; offsets: Map<string, Offset>; cast: string };
export type Input = {
  width: number;
  height: number;
  /** Radius kept free for the figure. */
  robot: number;
  textSize: number;
  textWidth(text: string): number;
  now: number;
  /** Too narrow to keep a ring free for titles: they lie over what passes. */
  compact?: boolean;
  /** Above 1 shapes are drawn larger, and may reach the edge, where the view fades them. */
  grow?: number;
  /** Below 1 sessions are drawn smaller in the same places, which leaves what circles them more air. */
  trim?: number;
  memory?: Memory;
  /** How many circle a body that are not among its children: pull requests and services. */
  extra?(node: Node): number;
  /**
   * How far out those reach, for a body of radius `own` whose runs reach `run`; 0 without any.
   * `bare`: drawn simply, without the numbers of pull requests, so it shrinks with the body.
   */
  outer?(node: Node, own: number, run: number, bare: boolean): number;
  /** Milliseconds since the last frame; without, everything is placed at once. */
  elapsed?: number;
};

type Shape = {
  node: Node;
  own: number;
  leaves: Node[];
  leafRing: number;
  runs: { run: string; radius: number; steps: Node[] }[];
  kids: Shape[];
  orbit: number;
  /** How far the body sits from the middle of its disc: an only child takes the other side. */
  shift: number;
  title?: { text: string; radius: number };
  bare: boolean;
  /** The disc it needs, everything that circles it included. */
  r: number;
};

/**
 * Where the `i`th of `total` circling one shape is: evenly round, all at one pace. Workflow
 * steps are not among them, they keep together on their own circle.
 */
export const around = (i: number, total: number, now: number, pace = 3500) => now / pace + (i / total) * TAU;

/** The subagents and tasks that circle a body. */
export const leavesOf = (node: Node) =>
  node.children
    .filter((c) => !isGroup(c) && !c.step)
    .sort((a, b) => Number(b.state !== "inactive") - Number(a.state !== "inactive"))
    .slice(0, PLACES);

/** The runs that get a circle, each with the steps shown on it: the latest of both. */
export function runsOf(node: Node): [string, Node[]][] {
  const grouped = new Map<string, Node[]>();
  for (const child of node.children)
    if (child.step) grouped.set(child.run ?? "", [...(grouped.get(child.run ?? "") ?? []), child]);
  return [...grouped].slice(-MAX_RUNS).map(([run, steps]) => [run, steps.slice(-PLACES)]);
}

/** Where the `i`th step of a run is: one place after another from the top, the whole row circling. */
export const stepAngle = (i: number, now: number) => now / 3500 - TAU / 4 + (i * TAU) / PLACES;

/**
 * How far the `i`th of `n` steps has gone into their pull request at `k` (0..1): the nearest
 * one, started last, leaves first, and each has half the time, so that all are in at 1.
 */
export const absorbing = (i: number, n: number, k: number) =>
  Math.max(0, Math.min(1, (k - (n > 1 ? (0.5 * (n - 1 - i)) / (n - 1) : 0)) / 0.5));

/**
 * A critically damped spring towards `to`: it starts and stops softly, and keeps its speed
 * when a second change arrives on the way.
 */
function spring(s: Spring, to: number, ms: number) {
  const t = ms / GLIDE_MS;
  const d = s.x - to;
  const b = s.v + d;
  s.x = to + (d + b * t) * Math.exp(-t);
  s.v = (s.v - b * t) * Math.exp(-t);
  return s.x;
}

export const titleText = (name: string) =>
  (name.length > TITLE_CHARS ? `${name.slice(0, TITLE_CHARS - 1).trimEnd()}…` : name).toUpperCase();

const isGroup = (node: Node) => node.kind === "session" || node.kind === "workspace";

/** Sizes in final units for a scale of `k`; the title keeps its size whatever `k` is. */
function measure(node: Node, depth: number, unit: number, k: number, input: Input, bare: boolean): Shape {
  const u = unit * k;
  // A workspace is no session: what is in it stands for itself.
  const inside = node.kind === "workspace" ? node.children.filter(isGroup) : [];
  if (inside.length === 1) return measure(inside[0]!, depth, unit, k, input, bare);
  if (inside.length) return couple(node, inside.map((child) => measure(child, depth, unit, k, input, bare)), u, input, bare);
  const kids = node.children.filter(isGroup).map((child) => measure(child, depth + 1, unit, k, input, bare));
  const lead = depth === 0 && kids.length > 0;
  const own = u * (lead ? SIZE.lead : depth ? SIZE.child : SIZE.single);
  const step = u * SIZE.step;
  const leaves = leavesOf(node);
  const leafRing = own + step + 5 * u;
  const runs = runsOf(node).map(([run, steps], i) => ({
    run,
    radius: leafRing + (i + (leaves.length ? 1 : 0)) * (2 * step + 3 * u),
    steps,
  }));
  const outer = runs.at(-1)?.radius ?? (leaves.length ? leafRing : 0);
  const local = Math.max(outer ? outer + step : own, input.outer?.(node, own * (input.trim ?? 1), runs.at(-1)?.radius ?? 0, bare) ?? 0);
  if (!kids.length) return { node, own, leaves, leafRing, runs, kids, orbit: 0, shift: 0, bare, r: local };

  const inner = local + u;
  const widest = Math.max(...kids.map((kid) => kid.r));
  // Side by side instead of all round: a chain of sessions grows by one disc a step, not two.
  if (kids.length === 1)
    return { node, own, leaves, leafRing, runs, kids, orbit: inner + widest, shift: widest, bare, r: inner + widest + u };
  const orbit = Math.max(
    inner + widest,
    kids.length > 1 ? (widest + u) / Math.sin(Math.PI / kids.length) : 0,
  );
  return { node, own, leaves, leafRing, runs, kids, orbit, shift: 0, bare, r: orbit + widest + 2 * u };
}

/** Sessions of one workspace, round a point with nothing on it. */
function couple(node: Node, kids: Shape[], u: number, input: Input, bare: boolean): Shape {
  const widest = Math.max(...kids.map((kid) => kid.r));
  const orbit = (widest + u) / Math.sin(Math.PI / kids.length);
  const text = titleText(node.name);
  const radius = Math.max(orbit + widest + 4 * u, input.textWidth(text) / TITLE_ARC);
  const r = input.compact ? orbit + widest : radius + input.textSize * 0.8 + 1;
  return { node, own: 0, leaves: [], leafRing: 0, runs: [], kids, orbit, shift: 0, title: { text, radius }, bare, r };
}

/**
 * The largest scale for each disc at which all of them fit on one orbit round the figure.
 * A family too large for its place shrinks by itself: the others keep their size, and none
 * ever reaches the figure. Where that would make it small, it is first drawn simply.
 */
function fit(bodies: readonly Node[], input: Input) {
  const grow = input.grow ?? 1;
  const unit = Math.min(1.25, Math.min(input.width, input.height) / 500) * grow;
  // Grown shapes stop making room for each other early: the view fades what then reaches its edge.
  const floor = grow > 1 ? 0.8 : undefined;
  const half = Math.min(input.width, input.height) / 2 - EDGE;
  const largest = (half - input.robot - CLEAR) / 2;
  const own = bodies.map((node) => {
    const shrink = (bare: boolean, least: number) => {
      let k = 1;
      while (k > least && measure(node, 0, unit, k, input, bare).r > largest) k -= 0.02;
      return { k, bare, fits: measure(node, 0, unit, k, input, bare).r <= largest };
    };
    const full = shrink(false, TIGHT);
    return full.fits ? full : shrink(true, 0.3);
  });
  const bare = own.map((o) => o.bare);
  for (let most = 1; ; most -= 0.02) {
    const ks = own.map((o) => Math.min(o.k, most));
    const radii = bodies.map((node, i) => measure(node, 0, unit, ks[i]!, input, bare[i]!).r);
    const widest = Math.max(0, ...radii);
    const orbit = half - widest;
    const used = radii.reduce((sum, r) => sum + 2 * Math.asin(Math.min(1, (r + 4) / Math.max(1, orbit))), 0);
    // Below this nothing is legible, so discs may then touch.
    if ((orbit - widest >= input.robot && used <= TAU) || most < (floor ?? 0.15)) return { unit, ks, bare };
  }
}

export function layout(bodies: readonly Node[], input: Input): Layout {
  const out: Layout = { spots: new Map(), runs: [], titles: [], links: [], bare: new Set() };
  if (!bodies.length) return out;
  const target = fit(bodies, input);
  const { now, elapsed } = input;
  const memory = elapsed === undefined ? undefined : input.memory;
  const ks = bodies.map((node, i) => {
    if (!memory) return target.ks[i]!;
    const s = memory.ks.get(node.key) ?? { x: target.ks[i]!, v: 0 };
    memory.ks.set(node.key, s);
    return spring(s, target.ks[i]!, elapsed!);
  });

  const shapes = bodies.map((node, i) => measure(node, 0, target.unit, ks[i]!, input, target.bare[i]!));
  const widest = Math.max(...shapes.map((s) => s.r));
  const room = { x: input.width / 2 - widest - EDGE, y: input.height / 2 - widest - EDGE };
  // A view with no room at all: shapes keep off the figure and run into the edge.
  const orbit = Math.max(input.robot + CLEAR + widest, Math.min(room.x, room.y));
  // Stretched along the longer side only, so no two discs come closer than on a circle.
  const rx = Math.max(orbit, Math.min(room.x, orbit * 1.3));
  const ry = Math.max(orbit, Math.min(room.y, orbit * 1.3));
  const wide = shapes.map((s) => 2 * Math.asin(Math.min(1, (s.r + 4) / orbit)));
  const spare = Math.max(0, TAU - wide.reduce((a, b) => a + b, 0)) / shapes.length;

  // Who is there and how much room each takes: when that changes, shapes may jump, while all
  // other movement is continuous.
  const cast = (s: Shape): string => `${s.node.key}:${Math.round(s.r)}(${s.kids.map(cast)})`;
  const present = memory ? bodies.map((node, i) => cast(measure(node, 0, 1, 1, input, false)) + target.bare[i]).join() : "";
  const changed = !!memory && memory.cast !== present;
  if (memory) memory.cast = present;
  const offsets = new Map<string, Offset>();
  /**
   * Where to show a shape that belongs at (`x`, `y`) from `centre`. After a jump it glides there
   * round the centre, so it does not cut through what it circles.
   */
  const settle = (key: string, centre: Point, x: number, y: number) => {
    const home = { x: centre.x + x, y: centre.y + y };
    if (!memory) return { ...home, turn: 0 };
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const o = memory.offsets.get(key) ?? { r: { x: 0, v: 0 }, a: { x: 0, v: 0 }, shown: home };
    if (changed) {
      const dx = o.shown.x - centre.x;
      const dy = o.shown.y - centre.y;
      const was = Math.atan2(dy, dx);
      o.r.x = Math.hypot(dx, dy) - r;
      // The short way round.
      o.a.x = Math.atan2(Math.sin(was - a), Math.cos(was - a));
    }
    const turn = spring(o.a, 0, elapsed!);
    const out = r + spring(o.r, 0, elapsed!);
    o.shown = { x: centre.x + Math.cos(a + turn) * out, y: centre.y + Math.sin(a + turn) * out };
    offsets.set(key, o);
    return { ...o.shown, turn };
  };

  const place = (node: Node, x: number, y: number, r: number, angle: number): Placed => {
    const spot = { key: node.key, node, x, y, r, depth: (Math.sin(angle) + 1) / 2 };
    out.spots.set(node.key, spot);
    return spot;
  };
  const put = (shape: Shape, centre: Point, cx: number, cy: number, angle: number, base: number, k: number) => {
    if (shape.bare) out.bare.add(shape.node.key);
    // An only child lies along the orbit, its parent on the other side.
    const along = angle + TAU / 4;
    const { x, y, turn } = settle(shape.node.key, centre, cx - Math.cos(along) * shape.shift, cy - Math.sin(along) * shape.shift);
    // Without a size of its own there is no body, only what circles the point.
    const spot = shape.own ? place(shape.node, x, y, shape.own * (input.trim ?? 1), angle + turn) : null;
    const step = target.unit * k * SIZE.step;
    shape.leaves.forEach((leaf, i) => {
      const a = around(i, shape.leaves.length + (input.extra?.(shape.node) ?? 0), now);
      place(leaf, x + Math.cos(a) * shape.leafRing, y + Math.sin(a) * shape.leafRing, step, a);
    });
    for (const run of shape.runs) {
      const steps = run.steps.map((node, i) => {
        // Places next to each other, so steps appear one after another.
        const a = stepAngle(i, now);
        return { ...place(node, x + Math.cos(a) * run.radius, y + Math.sin(a) * run.radius, step, a), angle: a };
      });
      out.runs.push({ id: `${shape.node.key}|${run.run}`, run: run.run, owner: shape.node.key, x, y, radius: run.radius, steps });
    }
    if (shape.title) out.titles.push({ key: shape.node.key, node: shape.node, ...shape.title, x, y });
    shape.kids.forEach((kid, i) => {
      const a = shape.shift ? along : now / 9000 + (i / shape.kids.length) * TAU + base;
      const child = put(kid, { x, y }, Math.cos(a) * shape.orbit, Math.sin(a) * shape.orbit, a, base, k);
      if (spot && child) out.links.push({ from: spot, to: child });
    });
    return spot;
  };

  let from = 0;
  shapes.forEach((shape, i) => {
    const base = from + wide[i]! / 2;
    from += wide[i]! + spare;
    const a = base + now / 16000 + 2.4;
    put(shape, { x: 0, y: 0 }, Math.cos(a) * rx, Math.sin(a) * ry, a, base, ks[i]!);
  });
  // Whoever left is forgotten, so a return does not start from an old place.
  if (memory) memory.offsets = offsets;
  return out;
}
