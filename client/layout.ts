// Where everything sits in the orbit, so that nothing overlaps. Pure: no canvas, no DOM.
//
// Every body takes a disc as wide as all that circles it, and the discs share one orbit round
// the figure. A body with sessions under it is a lead: they circle it. No session has its name
// written; a workspace's several sessions have no body between them and keep together as a group.
import { gyro, project, nameHash, seatAngle, train, type Gyro } from "./gyro.ts";
import type { Node } from "./model";

const TAU = Math.PI * 2;
/** Radii on a 500 high view. */
const SIZE = { lead: 23, child: 15, single: 21, step: 6 };
/** Places on a workflow's circle, and how many subagents and tasks are shown. */
const PLACES = 12;
const MAX_RUNS = 3;
/** A summarised agent on its build's ring, as a part of a step. */
export const DOT = 0.45;
/** Room between a disc and the edge, for a shape that grows while it flashes. */
const EDGE = 10;
/** Room between the outermost ring and all that is on none, in steps: well over what parts two rings. */
const AIR = 2;
/** Room that stays empty between the figure and every disc. */
const CLEAR = 14;
/** Below this scale no room is kept for the numbers of pull requests. */
const TIGHT = 0.8;
/** What is drawn in full shrinks to fit, but not below this. */
const LEAST = 0.3;
/** What can be drawn as one symbol: tools, background tasks, subagents and the workflow. */
type Kind = "tools" | "tasks" | "subagents" | "workflow";
/** Which kinds are summarised; background tasks go with the subagents. */
export type Summed = { subagents: boolean; tools: boolean; workflow: boolean };
/** A symbol's radius on a 500 high view. */
const SUM = 9;
/** How far from a shard, in steps, all it has circles it, and how large that is drawn. */
export const NEAR = 2;
export const TINY = 0.5;
/** How slowly shapes rearrange, in ms: most of the way after half a second, all but there after one and a half. */
const GLIDE_MS = 200;

export type Placed = { key: string; node: Node; x: number; y: number; r: number; depth: number };
/** `index` gives a run its colour and axis, `item` is how large what rides on it is. */
export type Run = { id: string; run: string; owner: string; x: number; y: number; radius: number; index: number; gyro: Gyro; item: number; steps: (Placed & { angle: number })[] };
export type Layout = { spots: Map<string, Placed>; runs: Run[]; builds: BuildRing[]; sums: Sum[]; sizes: Map<string, Size> };
/** A lead's build of one issue: its newest session, and the workflow agents of every attempt. */
export type Build = { issue: number; node: Node; agents: Node[]; attempts: Node[]; members: Node[] };
/** What rides on a build's ring beside its agents: in full a place each, else symbols. */
export type Riders = { leaves: Node[]; sums: Summary["sums"]; services: string[]; pulls: number };
/** Radii of what can be on a ring, and how far in and out of it pull requests reach. */
export type Marks = { dot: number; leaf: number; sum: number; pull?: Room };
/** How far in and out of its circle a ring reaches. */
export type Room = { in: number; out: number };
/**
 * A build round its lead: `full` draws its agents as diamonds, else they are dots. All that rides
 * on it is in one row, the agents first; `reach` is how far out the ring goes.
 */
export type BuildRing = {
  owner: string;
  issue: number;
  node: Node;
  attempts: Node[];
  x: number;
  y: number;
  radius: number;
  reach: number;
  /** The issue's colour and axis, and where the ring is now. */
  index: number;
  gyro: Gyro;
  full: boolean;
  dots: Placed[];
  leaves: Placed[];
  sums: Sum[];
  services: { name: string; x: number; y: number; r: number }[];
  pulls: { x: number; y: number; angle: number }[];
};
/** One symbol for several of a kind; tools have no nodes, only a count. */
export type Sum = { owner: string; kind: Kind; members: Node[]; count: number; x: number; y: number; r: number };
/**
 * Whether room for pull request numbers ran out, how many places a shape's leaves and symbols
 * take, the radius of their circle where there are symbols, and with rings the radius of the
 * circle outside them that all on no ring shares (else 0).
 */
export type Size = { bare: boolean; moons: number; ring: number; clear: number };
type Spring = { x: number; v: number };
type Point = { x: number; y: number };
/** What is left of a jump, round what the shape circles, and where it was last shown. */
type Offset = { r: Spring; a: Spring; shown: Point };
/** What is kept between frames, so shapes glide to new places and sizes instead of jumping. */
export type Memory = { k?: Spring; bare?: boolean; offsets: Map<string, Offset>; cast: string };
export type Input = {
  width: number;
  height: number;
  /** Radius kept free for the figure. */
  robot: number;
  now: number;
  /** Above 1 shapes are drawn larger, and may reach the edge, where the view fades them. */
  grow?: number;
  /** Below 1 sessions are drawn smaller in the same places, which leaves what circles them more air. */
  trim?: number;
  memory?: Memory;
  /** Which kinds are one symbol each; without, all is drawn in full. */
  summed?: Summed;
  /** How many circle a body that are not among its children: pull requests and services. */
  extra?(node: Node, bare: boolean): number;
  /** How many external tools circle a body. */
  tools?(node: Node): number;
  /** The pull requests that ride on a build's ring, and the room they take. */
  pulls?(build: Build, bare: boolean): Room & { count: number };
  /**
   * How far out those reach, for a body of radius `own`; 0 without any. `ring` is the circle of
   * its symbols, `clear` the one outside its rings, each 0 without one.
   */
  outer?(node: Node, own: number, bare: boolean, ring: number, clear: number): number;
  /** Milliseconds since the last frame; without, everything is placed at once. */
  elapsed?: number;
  /** With reduced motion asked for, rings do not turn. */
  still?: boolean;
};

type Shape = {
  node: Node;
  own: number;
  leaves: Node[];
  sums: Summary["sums"];
  leafRing: number;
  /** `leafRing` where that is outside rings, else 0. */
  clear: number;
  runs: { run: string; radius: number; steps: Node[] }[];
  builds: { build: Build; riders: Riders; radius: number; marks: Marks }[];
  kids: Shape[];
  orbit: number;
  /** How far the body sits from the middle of its disc: an only child takes the other side. */
  shift: number;
  bare: boolean;
  /** The disc it needs, everything that circles it included. */
  r: number;
};

/**
 * Where the `i`th of `total` circling one shape is: evenly round, all at one pace. Workflow
 * steps are not among them, they keep together on their own circle.
 */
export const around = (i: number, total: number, now: number, pace = 3500) => now / pace + (i / total) * TAU;

/**
 * Where what a shard has goes, on a circle of its own close round it at (`x`, `y`): the leaves
 * first, then the symbols, `total` places in all. `r` is a step's radius.
 */
export function helpersRound(
  owner: string,
  { leaves, sums }: Pick<Summary, "leaves" | "sums">,
  x: number,
  y: number,
  r: number,
  total: number,
  now: number,
  pace?: number,
) {
  const on = (i: number) => {
    const angle = around(i, total, now, pace);
    return { angle, x: x + Math.cos(angle) * r * NEAR, y: y + Math.sin(angle) * r * NEAR };
  };
  return {
    leaves: leaves.map((node, i) => ({ node, r: r * TINY, ...on(i) })),
    sums: sums.map((sum, i): Sum => {
      const { x, y } = on(leaves.length + i);
      return { owner, ...sum, x, y, r: r * TINY };
    }),
  };
}

/** Sorts what is active before what is not; equals keep their order. */
const activeFirst = (a: Node, b: Node) => Number(b.state !== "inactive") - Number(a.state !== "inactive");

/** The subagents and tasks that circle a body. */
export const leavesOf = (node: Node) =>
  node.children
    .filter((c) => (!isGroup(c) || c.shard) && !c.step)
    .sort(activeFirst)
    .slice(0, PLACES);

/**
 * The sessions, subagents and tasks that circle a body where no layout places them. With more
 * than `max`, active ones are picked first; all keep their order, so none swaps when one ends.
 */
export function shownMoons(node: Node, max: number) {
  const all = node.children.flatMap((c) => (c.step ? [] : c.issue === undefined ? [c] : [...(c.shard ? [c] : []), ...c.children.filter(isGroup)]));
  const picked = new Set([...all].sort(activeFirst).slice(0, max));
  return all.filter((c) => picked.has(c));
}

/**
 * The circle for all that is on no ring, round rings that reach `rim`: past it by room enough not
 * to be taken for theirs, and by `half` of what lies on it. `step` is a step's radius.
 */
export const beyond = (rim: number, step: number, half: number) => rim + AIR * step + half;

/** A node's builds, one for each issue, in the order of their numbers. */
export function buildsOf(node: Node): Build[] {
  const issues = new Map<number, Node[]>();
  for (const child of node.children)
    if (child.issue !== undefined && !child.shard) issues.set(child.issue, [...(issues.get(child.issue) ?? []), child]);
  const started = (n: Node) => Date.parse(n.info?.createdAt ?? "") || 0;
  return [...issues]
    .sort(([a], [b]) => a - b)
    .map(([issue, attempts]) => {
      attempts.sort((a, b) => started(a) - started(b));
      // Of several sessions, each without steps of its own is a step itself, and looks like one.
      const agents = attempts
        .flatMap((attempt) => {
          const steps = attempt.children.filter((c) => c.step);
          // `stepped`: it had steps, long over. What else it has rides on the ring by itself.
          return steps.length || attempt.stepped || attempts.length === 1 ? steps : [{ ...attempt, shard: true, pulls: undefined, tools: undefined }];
        })
        .slice(-PLACES);
      // Whatever any attempt still has, the active ones first.
      const members = attempts.flatMap(leavesOf).sort(activeFirst).slice(0, PLACES);
      return { issue, node: attempts.at(-1)!, agents, attempts, members };
    });
}

/** What of a build beside its agents is drawn in full and what as symbols, by the same toggles. */
export function ridersOf(build: Build, summed: Summed | undefined, tools: ((node: Node) => number) | undefined, pulls: number): Riders {
  const names = [...new Set(build.attempts.flatMap((node) => (tools?.(node) ? (node.tools ?? []) : [])))];
  const { leaves, sums } = summarise(build.members, [], names.length, summed);
  return { leaves, sums, services: summed?.tools ? [] : names, pulls };
}

/** For each build's ring what rides on it, at which sizes, and the room that takes. */
export function buildRings(
  builds: readonly Build[],
  summed: Summed | undefined,
  tools: ((node: Node) => number) | undefined,
  pulls: (build: Build) => (NonNullable<Marks["pull"]> & { count: number }) | undefined,
  sizes: Omit<Marks, "pull">,
) {
  return builds.map((build) => {
    const pull = pulls(build);
    const riders = ridersOf(build, summed, tools, pull?.count ?? 0);
    const marks: Marks = { ...sizes, pull };
    return { build, riders, marks, room: roomOf(riders, marks) };
  });
}

export function roomOf({ leaves, sums, services, pulls }: Riders, marks: Marks): Room {
  const pull = pulls ? marks.pull : undefined;
  const inner = Math.max(marks.dot, leaves.length || services.length ? marks.leaf : 0, sums.length ? marks.sum : 0, pull?.in ?? 0);
  return { in: inner, out: Math.max(inner, pull?.out ?? 0) };
}

/**
 * The radius of each ring, one outside the other. `first` and `gap` are where the first would be
 * and how far apart they would lie with nothing but agents, of radius `dot`, on them.
 */
export function ringRadii(rooms: readonly Room[], first: number, gap: number, dot: number): number[] {
  const between = gap - 2 * dot;
  let edge = first - gap + dot;
  return rooms.map((room) => {
    const radius = edge + between + room.in;
    edge = radius + room.out;
    return radius;
  });
}

/** Which of the `of` rings round a shape this one is, which says where its row shows. */
export type Seat = { i: number; of: number };

/** How much a thing on a ring that stands at `depth` is drawn larger in front than at the back. */
export const near = (depth: number) => 0.8 + 0.4 * depth;

/**
 * A build's ring round (`x`, `y`): a row of its agents, then all else it has, the pull requests
 * last. `clock` turns the ring, `now` circles what is on it.
 */
export function buildRing(build: Build, riders: Riders, marks: Marks, owner: string, x: number, y: number, radius: number, full: boolean, now: number, seat: Seat = { i: 0, of: 1 }, clock = now): BuildRing {
  const ring = gyro(build.issue, x, y, radius, clock);
  const count = build.agents.length + riders.leaves.length + riders.sums.length + riders.services.length;
  const item = Math.max(marks.dot, riders.leaves.length || riders.services.length ? marks.leaf : 0, riders.sums.length ? marks.sum : 0);
  const angles = train(ring, count, riders.pulls, item, seatAngle(seat.i, seat.of, now), seat.of);
  let taken = 0;
  const next = () => {
    const angle = angles[taken++]!;
    return { angle, ...project(ring, angle) };
  };
  const place = (r: number) => (node: Node) => {
    const at = next();
    return { key: node.key, node, x: at.x, y: at.y, r: r * near(at.depth), depth: at.depth };
  };
  const dots = build.agents.map(place(marks.dot));
  const leaves = riders.leaves.map(place(marks.leaf));
  const sums = riders.sums.map((sum) => {
    const at = next();
    return { owner: build.node.key, ...sum, x: at.x, y: at.y, r: marks.sum };
  });
  const services = riders.services.map((name) => {
    const at = next();
    return { name, x: at.x, y: at.y, r: marks.leaf };
  });
  const pulls = Array.from({ length: riders.pulls }, () => {
    const at = next();
    return { x: at.x, y: at.y, angle: Math.atan2(at.y - y, at.x - x) };
  });
  const reach = radius + roomOf(riders, marks).out;
  return { owner, issue: build.issue, node: build.node, attempts: build.attempts, x, y, radius, reach, index: build.issue, gyro: ring, full, dots, leaves, sums, services, pulls };
}

/** The circle of one workflow run, its steps in a row on it. */
export function runRing(owner: string, run: string, nodes: readonly Node[], x: number, y: number, radius: number, item: number, now: number, seat: Seat, clock = now): Run {
  const id = `${owner}|${run}`;
  const index = nameHash(id);
  const ring = gyro(index, x, y, radius, clock);
  const angles = train(ring, nodes.length, 0, item, seatAngle(seat.i, seat.of, now), seat.of);
  const steps = nodes.map((node, i) => {
    const at = project(ring, angles[i]!);
    return { key: node.key, node, x: at.x, y: at.y, r: item * near(at.depth), depth: at.depth, angle: angles[i]! };
  });
  return { id, run, owner, x, y, radius, index, gyro: ring, item, steps };
}

/** The runs that get a circle, each with the steps shown on it: the latest of both. */
export function runsOf(node: Node): [string, Node[]][] {
  const grouped = new Map<string, Node[]>();
  for (const child of node.children)
    if (child.step) grouped.set(child.run ?? "", [...(grouped.get(child.run ?? "") ?? []), child]);
  return [...grouped].slice(-MAX_RUNS).map(([run, steps]) => [run, steps.slice(-PLACES)]);
}

type Summary = { leaves: Node[]; runs: [string, Node[]][]; sums: { kind: Kind; members: Node[]; count: number }[] };

/**
 * What of a body's circle is drawn in full and what as symbols: each kind by its toggle alone,
 * from the first one on. `members` are what circles it apart from steps; sessions always stay.
 */
export function summarise(members: Node[], runs: [string, Node[]][], tools: number, summed: Summed | undefined): Summary {
  const sums: Summary["sums"] = [];
  const give = (on: boolean | undefined, kind: Kind, of: Node[], count = of.length) => {
    if (on && count) sums.push({ kind, members: of, count });
  };
  give(summed?.tools, "tools", [], tools);
  give(summed?.subagents, "tasks", members.filter((m) => m.kind === "task"));
  give(summed?.subagents, "subagents", members.filter((m) => m.kind === "subagent"));
  give(summed?.workflow, "workflow", runs.flatMap(([, steps]) => steps));
  return {
    leaves: summed?.subagents ? members.filter((m) => m.kind !== "task" && m.kind !== "subagent") : members,
    runs: summed?.workflow ? [] : runs,
    sums,
  };
}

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

const isGroup = (node: Node) => node.kind === "session" || node.kind === "workspace";

/** The sessions that are shapes round a node: not its builds, but what those started themselves. */
const sessionsOf = (node: Node) =>
  node.children.filter(isGroup).flatMap((c) => (c.issue === undefined ? [c] : c.children.filter(isGroup)));

/** The radius of an agent on a build's ring, at `u` to a unit. */
const agentRadius = (u: number, summed: Summed | undefined) => u * SIZE.step * (summed?.workflow ? DOT : 1);

/** What circles a shard: its subagents and tasks, and one symbol for its tools or for each kind summarised. */
export const helpersOf = (node: Node, summed: Summed | undefined, tools: number) => summarise(leavesOf(node), [], tools, summed);

/** Sizes in final units for a scale of `k`. */
function measure(node: Node, depth: number, unit: number, k: number, input: Input, bare: boolean): Shape {
  const u = unit * k;
  // A workspace is no session: what is in it stands for itself.
  const inside = node.kind === "workspace" ? node.children.filter(isGroup) : [];
  if (inside.length === 1) return measure(inside[0]!, depth, unit, k, input, bare);
  if (inside.length) return couple(node, inside.map((child) => measure(child, depth, unit, k, input, bare)), u, bare);
  const kids = sessionsOf(node).map((child) => measure(child, depth + 1, unit, k, input, bare));
  const issues = buildsOf(node);
  const lead = depth === 0 && (kids.length > 0 || node.children.some((c) => c.issue !== undefined));
  const own = u * (lead ? SIZE.lead : depth ? SIZE.child : SIZE.single);
  const step = u * SIZE.step;
  const { leaves, runs: circles, sums } = summarise(leavesOf(node), runsOf(node), input.tools?.(node) ?? 0, input.summed);
  // A shard with something round it keeps that off its lead's body, and off its rings.
  const spread = Math.max(
    0,
    ...leaves
      .filter((leaf) => leaf.shard)
      .map((leaf) => {
        const has = helpersOf(leaf, input.summed, input.tools?.(leaf) ?? 0);
        return has.leaves.length || has.sums.length || input.extra?.(leaf, bare) ? step * (NEAR + TINY) : 0;
      }),
  );
  // The workflows are innermost: its own runs, then one ring for each build.
  const runs = circles.map(([run, steps], i) => ({
    run,
    radius: own + step + 5 * u + i * (2 * step + 3 * u),
    steps,
  }));
  const circled = runs.length ? runs.at(-1)!.radius + step : 0;
  const agent = agentRadius(u, input.summed);
  const rings = buildRings(issues, input.summed, input.tools, (build) => input.pulls?.(build, bare), { dot: agent, leaf: step, sum: u * SUM });
  const radii = ringRadii(rings.map((ring) => ring.room), (circled || own) + 3 * u + agent, 2 * agent + 3 * u, agent);
  const builds = rings.map(({ build, riders, marks }, i) => ({ build, riders, marks, radius: radii[i]! }));
  const rim = rings.length ? radii.at(-1)! + rings.at(-1)!.room.out : circled;
  // All else goes round outside them; without any it stays close.
  const half = sums.length ? u * SUM : step;
  const leafRing = rim
    ? beyond(rim, step, Math.max(half, spread))
    : Math.max(own + half + 5 * u, spread ? own * 1.4 + spread : 0);
  const clear = rim ? leafRing : 0;
  const filled = leaves.length || sums.length;
  const edge = Math.max(spread && leafRing + spread, filled ? leafRing + half : rim || own);
  const local = Math.max(edge, input.outer?.(node, own * (input.trim ?? 1), bare, sums.length ? leafRing : 0, clear) ?? 0);
  if (!kids.length) return { node, own, leaves, sums, leafRing, clear, runs, builds, kids, orbit: 0, shift: 0, bare, r: local };

  const inner = local + u;
  const widest = Math.max(...kids.map((kid) => kid.r));
  // Side by side instead of all round: a chain of sessions grows by one disc a step, not two.
  if (kids.length === 1)
    return { node, own, leaves, sums, leafRing, clear, runs, builds, kids, orbit: inner + widest, shift: widest, bare, r: inner + widest + u };
  const orbit = Math.max(inner + widest, (widest + u) / Math.sin(Math.PI / kids.length));
  return { node, own, leaves, sums, leafRing, clear, runs, builds, kids, orbit, shift: 0, bare, r: orbit + widest + 2 * u };
}

/** Sessions of one workspace, together round a point with nothing on it. */
function couple(node: Node, kids: Shape[], u: number, bare: boolean): Shape {
  const widest = Math.max(...kids.map((kid) => kid.r));
  const orbit = (widest + u) / Math.sin(Math.PI / kids.length);
  return { node, own: 0, leaves: [], sums: [], leafRing: 0, clear: 0, runs: [], builds: [], kids, orbit, shift: 0, bare, r: orbit + widest };
}

/**
 * The largest scale at which all discs fit on one orbit round the figure. All are drawn at one
 * scale, the one the family largest by itself needs, so that equal sessions look the same under
 * any lead. Before they get small, no room is kept for the numbers of pull requests. None ever
 * reaches the figure.
 */
function fit(bodies: readonly Node[], input: Input) {
  const grow = input.grow ?? 1;
  const unit = Math.min(1.25, Math.min(input.width, input.height) / 500) * grow;
  const half = Math.min(input.width, input.height) / 2 - EDGE;
  const largest = (half - input.robot - CLEAR) / 2;
  const radii = (k: number, bare: boolean) => bodies.map((node) => measure(node, 0, unit, k, input, bare).r);
  for (let bare = false; ; bare = true) {
    // Going back to more detail takes a little air to spare, so that nothing flickers.
    const bound = bare ? LEAST : input.memory?.bare ? TIGHT + 0.04 : TIGHT;
    let k = 1;
    while (k > bound && Math.max(...radii(k, bare)) > largest) k -= 0.02;
    if (!bare && Math.max(...radii(k, bare)) > largest) continue;
    for (; ; k -= 0.02) {
      const all = radii(k, bare);
      const widest = Math.max(...all);
      // A family too large even when small reaches towards the edge.
      const orbit = Math.max(input.robot + CLEAR + widest, half - widest);
      const used = all.reduce((sum, r) => sum + 2 * Math.asin(Math.min(1, (r + 4) / Math.max(1, orbit))), 0);
      if (used <= TAU || (bare && k < LEAST)) return { unit, k, bare };
      if (!bare && k < TIGHT) break;
    }
  }
}

export function layout(bodies: readonly Node[], input: Input): Layout {
  const out: Layout = { spots: new Map(), runs: [], builds: [], sums: [], sizes: new Map() };
  if (!bodies.length) return out;
  const target = fit(bodies, input);
  const { now, elapsed } = input;
  const memory = elapsed === undefined ? undefined : input.memory;
  if (memory) memory.bare = target.bare;
  // One spring for all, so that equal sessions also match while the size changes.
  const k = memory ? spring((memory.k ??= { x: target.k, v: 0 }), target.k, elapsed!) : target.k;

  const shapes = bodies.map((node) => measure(node, 0, target.unit, k, input, target.bare));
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
  const present = memory ? bodies.map((node) => cast(measure(node, 0, 1, 1, input, false)) + target.bare).join() : "";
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
  /** What a shard has, on a circle of its own close round it; its services circle there too. */
  const beside = (node: Node, x: number, y: number, step: number) => {
    const has = helpersOf(node, input.summed, input.tools?.(node) ?? 0);
    const moons = has.leaves.length + has.sums.length;
    out.sizes.set(node.key, { bare: false, moons, ring: 0, clear: 0 });
    const round = helpersRound(node.key, has, x, y, step, moons + (input.extra?.(node, false) ?? 0), now);
    for (const leaf of round.leaves) place(leaf.node, leaf.x, leaf.y, leaf.r, leaf.angle);
    out.sums.push(...round.sums);
  };
  const put = (shape: Shape, centre: Point, cx: number, cy: number, angle: number, base: number, k: number) => {
    // An only child lies along the orbit, its parent on the other side.
    const along = angle + TAU / 4;
    const { x, y, turn } = settle(shape.node.key, centre, cx - Math.cos(along) * shape.shift, cy - Math.sin(along) * shape.shift);
    // Without a size of its own there is no body, only what circles the point.
    const spot = shape.own ? place(shape.node, x, y, shape.own * (input.trim ?? 1), angle + turn) : null;
    const step = target.unit * k * SIZE.step;
    const moons = shape.leaves.length + shape.sums.length;
    out.sizes.set(shape.node.key, { bare: shape.bare, moons, ring: shape.sums.length ? shape.leafRing : 0, clear: shape.clear });
    const places = moons + (input.extra?.(shape.node, shape.bare) ?? 0);
    const on = (i: number) => {
      const a = around(i, places, now);
      return { a, x: x + Math.cos(a) * shape.leafRing, y: y + Math.sin(a) * shape.leafRing };
    };
    shape.leaves.forEach((leaf, i) => {
      const at = on(i);
      place(leaf, at.x, at.y, step, at.a);
      if (leaf.shard) beside(leaf, at.x, at.y, step);
    });
    shape.sums.forEach((sum, i) => {
      const at = on(shape.leaves.length + i);
      out.sums.push({ owner: shape.node.key, ...sum, x: at.x, y: at.y, r: target.unit * k * SUM });
    });
    const clock = input.still ? 0 : now;
    // The workflows of one shape are spaced evenly round it, its runs first.
    const of = shape.runs.length + shape.builds.length;
    shape.runs.forEach((run, i) => {
      const placed = runRing(shape.node.key, run.run, run.steps, x, y, run.radius, step, now, { i, of }, clock);
      for (const spot of placed.steps) out.spots.set(spot.key, spot);
      out.runs.push(placed);
    });
    shape.builds.forEach(({ build, riders, marks, radius }, i) =>
      out.builds.push(buildRing(build, riders, marks, shape.node.key, x, y, radius, !input.summed?.workflow, now, { i: shape.runs.length + i, of }, clock)),
    );
    shape.kids.forEach((kid, i) => {
      // A body's sessions circle it. A group has none, so its sessions keep their places in it.
      const a = shape.shift ? along : (shape.own ? now / 9000 : 0) + (i / shape.kids.length) * TAU + base;
      put(kid, { x, y }, Math.cos(a) * shape.orbit, Math.sin(a) * shape.orbit, a, base, k);
    });
    return spot;
  };

  let from = 0;
  shapes.forEach((shape, i) => {
    const base = from + wide[i]! / 2;
    from += wide[i]! + spare;
    const a = base + now / 16000 + 2.4;
    put(shape, { x: 0, y: 0 }, Math.cos(a) * rx, Math.sin(a) * ry, a, base, k);
  });
  // Whoever left is forgotten, so a return does not start from an old place.
  if (memory) memory.offsets = offsets;
  return out;
}
