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
/** Below this scale what circles a shape is summarised instead of shrinking further. */
const TIGHT = 0.8;
/** Summarised or not, no disc shrinks below this. */
const LEAST = 0.6;
/**
 * What gives way as room runs out, one level after another: tools, background tasks, subagents
 * and the workflow each become one symbol, and at the last level no room is kept for the
 * numbers of pull requests.
 */
const ORDER = ["tools", "tasks", "subagents", "workflow"] as const;
const LAST = ORDER.length + 1;
/** A symbol's radius on a 500 high view. */
const SUM = 9;
/** A title spans at most this many radians. */
const TITLE_ARC = 3.4;
/** How slowly shapes rearrange, in ms: most of the way after half a second, all but there after one and a half. */
const GLIDE_MS = 200;

export type Placed = { key: string; node: Node; x: number; y: number; r: number; depth: number };
export type Run = { id: string; run: string; owner: string; x: number; y: number; radius: number; steps: (Placed & { angle: number })[] };
export type Title = { key: string; node: Node; text: string; x: number; y: number; radius: number };
export type Link = { from: Placed; to: Placed };
export type Layout = { spots: Map<string, Placed>; runs: Run[]; titles: Title[]; links: Link[]; sums: Sum[]; sizes: Map<string, Size> };
/** One symbol for several of a kind; tools have no nodes, only a count. */
export type Sum = { owner: string; kind: (typeof ORDER)[number]; members: Node[]; count: number; x: number; y: number; r: number };
/** How simply a shape is drawn, how many places its leaves and symbols take, and the radius of their circle. */
export type Size = { level: number; moons: number; ring: number };
type Spring = { x: number; v: number };
type Point = { x: number; y: number };
/** What is left of a jump, round what the shape circles, and where it was last shown. */
type Offset = { r: Spring; a: Spring; shown: Point };
/** What is kept between frames, so shapes glide to new places and sizes instead of jumping. */
export type Memory = { ks: Map<string, Spring>; offsets: Map<string, Offset>; levels: Map<string, number>; cast: string };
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
  extra?(node: Node, level: number): number;
  /** How many external tools circle a body. */
  tools?(node: Node): number;
  /**
   * How far out those reach, for a body of radius `own` whose runs reach `run`; 0 without any.
   * `ring` is the circle of its symbols, 0 without one.
   */
  outer?(node: Node, own: number, run: number, level: number, ring: number): number;
  /** Milliseconds since the last frame; without, everything is placed at once. */
  elapsed?: number;
};

type Shape = {
  node: Node;
  own: number;
  leaves: Node[];
  sums: { kind: Sum["kind"]; members: Node[]; count: number }[];
  leafRing: number;
  runs: { run: string; radius: number; steps: Node[] }[];
  kids: Shape[];
  orbit: number;
  /** How far the body sits from the middle of its disc: an only child takes the other side. */
  shift: number;
  title?: { text: string; radius: number };
  level: number;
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

/**
 * The sessions, subagents and tasks that circle a body where no layout places them. With more
 * than `max`, active ones are picked first; all keep their order, so none swaps when one ends.
 */
export function shownMoons(node: Node, max: number) {
  const all = node.children.filter((c) => !c.step);
  const active = (c: Node) => Number(c.state !== "inactive");
  const picked = new Set([...all].sort((a, b) => active(b) - active(a)).slice(0, max));
  return all.filter((c) => picked.has(c));
}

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
function measure(node: Node, depth: number, unit: number, k: number, input: Input, level: number): Shape {
  const u = unit * k;
  // A workspace is no session: what is in it stands for itself.
  const inside = node.kind === "workspace" ? node.children.filter(isGroup) : [];
  if (inside.length === 1) return measure(inside[0]!, depth, unit, k, input, level);
  if (inside.length) return couple(node, inside.map((child) => measure(child, depth, unit, k, input, level)), u, input, level);
  const kids = node.children.filter(isGroup).map((child) => measure(child, depth + 1, unit, k, input, level));
  const lead = depth === 0 && kids.length > 0;
  const own = u * (lead ? SIZE.lead : depth ? SIZE.child : SIZE.single);
  const step = u * SIZE.step;
  // A kind gives way from its level on, where one symbol stands for `fewest` or more.
  const sums: Shape["sums"] = [];
  const gives = (kind: Sum["kind"], members: Node[], count = members.length, fewest = 2) => {
    const given = level > ORDER.indexOf(kind) && count >= fewest;
    if (given) sums.push({ kind, members, count });
    return given;
  };
  const all = leavesOf(node);
  const tasks = all.filter((leaf) => leaf.kind === "task");
  const subagents = all.filter((leaf) => leaf.kind !== "task");
  gives("tools", [], input.tools?.(node) ?? 0);
  const noTasks = gives("tasks", tasks);
  const noSubagents = gives("subagents", subagents);
  const leaves = all.filter((leaf) => !(leaf.kind === "task" ? noTasks : noSubagents));
  const circles = runsOf(node);
  // A workflow gives way also with a single step: as a circle it would look unlike the others.
  const noRuns = gives("workflow", circles.flatMap(([, steps]) => steps), undefined, 1);
  const leafRing = own + (sums.length ? u * SUM : step) + 5 * u;
  const runs = (noRuns ? [] : circles).map(([run, steps], i) => ({
    run,
    radius: leafRing + (i + (leaves.length ? 1 : 0)) * (2 * step + 3 * u),
    steps,
  }));
  const outer = runs.at(-1)?.radius ?? (leaves.length || sums.length ? leafRing : 0);
  const edge = outer ? outer + (sums.length && !runs.length ? u * SUM : step) : own;
  const local = Math.max(edge, input.outer?.(node, own * (input.trim ?? 1), runs.at(-1)?.radius ?? 0, level, sums.length ? leafRing : 0) ?? 0);
  if (!kids.length) return { node, own, leaves, sums, leafRing, runs, kids, orbit: 0, shift: 0, level, r: local };

  const inner = local + u;
  const widest = Math.max(...kids.map((kid) => kid.r));
  // Side by side instead of all round: a chain of sessions grows by one disc a step, not two.
  if (kids.length === 1)
    return { node, own, leaves, sums, leafRing, runs, kids, orbit: inner + widest, shift: widest, level, r: inner + widest + u };
  const orbit = Math.max(
    inner + widest,
    kids.length > 1 ? (widest + u) / Math.sin(Math.PI / kids.length) : 0,
  );
  return { node, own, leaves, sums, leafRing, runs, kids, orbit, shift: 0, level, r: orbit + widest + 2 * u };
}

/** Sessions of one workspace, round a point with nothing on it. */
function couple(node: Node, kids: Shape[], u: number, input: Input, level: number): Shape {
  const widest = Math.max(...kids.map((kid) => kid.r));
  const orbit = (widest + u) / Math.sin(Math.PI / kids.length);
  const text = titleText(node.name);
  const radius = Math.max(orbit + widest + 4 * u, input.textWidth(text) / TITLE_ARC);
  const r = input.compact ? orbit + widest : radius + input.textSize * 0.8 + 1;
  return { node, own: 0, leaves: [], sums: [], leafRing: 0, runs: [], kids, orbit, shift: 0, title: { text, radius }, level, r };
}

/**
 * The largest scale for each disc at which all of them fit on one orbit round the figure.
 * All are drawn at one level, the one the most crowded family needs, so that equal sessions
 * look the same under any lead. A family still too large for its place shrinks by itself.
 * None ever reaches the figure.
 */
function fit(bodies: readonly Node[], input: Input) {
  const grow = input.grow ?? 1;
  const unit = Math.min(1.25, Math.min(input.width, input.height) / 500) * grow;
  const half = Math.min(input.width, input.height) / 2 - EDGE;
  const largest = (half - input.robot - CLEAR) / 2;
  const radius = (node: Node, k: number, level: number) => measure(node, 0, unit, k, input, level).r;
  /** The largest scale down to `bound` at which a disc is not too large by itself, if any is. */
  const scale = (node: Node, level: number, bound: number) => {
    let k = 1;
    while (k > bound && radius(node, k, level) > largest) k -= 0.02;
    return { k, fits: radius(node, k, level) <= largest };
  };
  const bound = (level: number, before: number) => (level === LAST ? LEAST : level < before ? TIGHT + 0.04 : TIGHT);
  const needs = bodies.map((node) => {
    // Going back to more detail takes a little air to spare, so that nothing flickers.
    const before = input.memory?.levels.get(node.key) ?? 0;
    let level = 0;
    while (level < LAST && !scale(node, level, bound(level, before)).fits) level += 1;
    return level;
  });
  // Where all of them together are too many, all are drawn a level simpler still.
  for (let level = Math.max(0, ...needs); ; level += 1) {
    const own = bodies.map((node) => scale(node, level, bound(level, 0)).k);
    for (let most = 1; ; most -= 0.02) {
      const ks = own.map((k) => Math.min(k, most));
      const radii = bodies.map((node, i) => radius(node, ks[i]!, level));
      const widest = Math.max(0, ...radii);
      const orbit = half - widest;
      const used = radii.reduce((sum, r) => sum + 2 * Math.asin(Math.min(1, (r + 4) / Math.max(1, orbit))), 0);
      const fits = orbit - widest >= input.robot && used <= TAU;
      // At the end grown shapes stop early, as the view fades what reaches its edge.
      if (fits || (level >= LAST && most < (grow > 1 ? TIGHT : LEAST))) return { unit, ks, level, needs };
      if (level < LAST && most < TIGHT) break;
    }
  }
}

export function layout(bodies: readonly Node[], input: Input): Layout {
  const out: Layout = { spots: new Map(), runs: [], titles: [], links: [], sums: [], sizes: new Map() };
  if (!bodies.length) return out;
  const target = fit(bodies, input);
  const { now, elapsed } = input;
  const memory = elapsed === undefined ? undefined : input.memory;
  bodies.forEach((node, i) => memory?.levels.set(node.key, target.needs[i]!));
  const ks = bodies.map((node, i) => {
    if (!memory) return target.ks[i]!;
    const s = memory.ks.get(node.key) ?? { x: target.ks[i]!, v: 0 };
    memory.ks.set(node.key, s);
    return spring(s, target.ks[i]!, elapsed!);
  });

  const shapes = bodies.map((node, i) => measure(node, 0, target.unit, ks[i]!, input, target.level));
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
  const present = memory ? bodies.map((node, i) => cast(measure(node, 0, 1, 1, input, 0)) + target.level).join() : "";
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
    // An only child lies along the orbit, its parent on the other side.
    const along = angle + TAU / 4;
    const { x, y, turn } = settle(shape.node.key, centre, cx - Math.cos(along) * shape.shift, cy - Math.sin(along) * shape.shift);
    // Without a size of its own there is no body, only what circles the point.
    const spot = shape.own ? place(shape.node, x, y, shape.own * (input.trim ?? 1), angle + turn) : null;
    const step = target.unit * k * SIZE.step;
    const moons = shape.leaves.length + shape.sums.length;
    out.sizes.set(shape.node.key, { level: shape.level, moons, ring: shape.sums.length ? shape.leafRing : 0 });
    const places = moons + (input.extra?.(shape.node, shape.level) ?? 0);
    const on = (i: number) => {
      const a = around(i, places, now);
      return { a, x: x + Math.cos(a) * shape.leafRing, y: y + Math.sin(a) * shape.leafRing };
    };
    shape.leaves.forEach((leaf, i) => {
      const at = on(i);
      place(leaf, at.x, at.y, step, at.a);
    });
    shape.sums.forEach((sum, i) => {
      const at = on(shape.leaves.length + i);
      out.sums.push({ owner: shape.node.key, ...sum, x: at.x, y: at.y, r: target.unit * k * SUM });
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
