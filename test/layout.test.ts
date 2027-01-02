import assert from "node:assert/strict";
import { test } from "node:test";
import { gapOf, project, ringPoints, seatAngle, type Gyro } from "../client/gyro.ts";
import type { Node } from "../client/model.ts";
import { absorbing, beyond, buildRings, helpersRound, layout, NEAR, roomOf, TINY, type Build, type Layout, type Placed } from "../client/layout.ts";

/** Whether a point lies on a ring, as it shows. */
const onRing = (g: Gyro, p: { x: number; y: number }) => Math.min(...ringPoints(g, 1440).map((q) => Math.hypot(q.x - p.x, q.y - p.y))) < 0.5;

const node = (key: string, children: any[] = [], kind = "session") => ({ key, name: key, kind, children }) as any;
const step = (key: string, run: string) => ({ key, name: key, kind: "subagent", step: true, run, children: [] }) as any;
const worker = (key: string, steps = 0, subs = 0) =>
  node(key, [
    ...Array.from({ length: subs }, (_, i) => node(`${key}/s${i}`, [], "subagent")),
    ...Array.from({ length: steps }, (_, i) => step(`${key}/w${i}`, "run")),
  ]);
const scene = () => [
  node("harness", [worker("wip", 6), worker("review", 0, 2)]),
  node("mail"),
  node("shop", [worker("checkout", 12, 1), node("docs")]),
  node("setup", [node("setup/a", [], "subagent")]),
  node("director-child", [node("issue-lead", [worker("engineer", 3)])]),
];
const boxes = { full: { width: 760, height: 600 }, portrait: { width: 440, height: 600 }, sidebar: { width: 530, height: 470 } };
const at = (box: keyof typeof boxes, now: number, bodies = scene()) =>
  layout(bodies, { ...boxes[box], robot: 60, now });
const apart = (a: Placed, b: Placed) => Math.hypot(a.x - b.x, a.y - b.y) >= (a.r + b.r) * 0.95;

test("no two shapes overlap, nor the figure, at any time", () => {
  for (const box of Object.keys(boxes) as (keyof typeof boxes)[])
    for (let now = 0; now < 200_000; now += 997) {
      const { spots } = at(box, now);
      const all = [{ x: 0, y: 0, r: 60 } as Placed, ...spots.values()];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++) {
          // A step's tilted ring passes in front of its session and behind it, and on an edge
          // its row draws together; all of that stays within what is kept for the session.
          const own = (a: Placed, b: Placed) => !!a.node?.step && (b.key === a.key.split("/")[0] || (b.node?.step && b.key.split("/")[0] === a.key.split("/")[0]));
          if (own(all[i]!, all[j]!) || own(all[j]!, all[i]!)) continue;
          assert.ok(apart(all[i]!, all[j]!), `${box} at ${now}: ${all[i]!.key} and ${all[j]!.key}`);
        }
    }
});

test("sessions circle their lead", () => {
  const angle = (now: number) => {
    const { spots } = at("full", now);
    const lead = spots.get("harness")!;
    const child = spots.get("wip")!;
    return Math.atan2(child.y - lead.y, child.x - lead.x);
  };
  assert.ok(Math.abs(angle(0) - angle(9000)) > 0.5);
});

test("each workflow run has its own circle, inside plain subagents", () => {
  const two = node("s", [node("s/sub", [], "subagent"), step("a", "one"), step("b", "two"), step("c", "two")]);
  const { spots, runs } = at("full", 0, [two]);
  assert.deepEqual(runs.map((r) => [r.run, r.steps.length]), [["one", 1], ["two", 2]]);
  const centre = spots.get("s")!;
  const sub = spots.get("s/sub")!;
  const inner = Math.hypot(sub.x - centre.x, sub.y - centre.y);
  assert.ok(runs[1]!.radius < inner && runs[1]!.radius > runs[0]!.radius);
});

test("a ring holds twelve", () => {
  const { spots } = at("full", 0, [node("project", [worker("w", 30)])]);
  assert.equal([...spots.keys()].filter((k) => k.startsWith("w/w")).length, 12);
});

test("a workspace's sessions keep together round an empty point, without circling it", () => {
  const pair = node("ws", [node("one"), node("two")], "workspace");
  const ways = [0, 4000, 9000].map((now) => {
    const { spots } = at("full", now, [pair]);
    assert.deepEqual([...spots.keys()], ["one", "two"]);
    const [a, b] = [spots.get("one")!, spots.get("two")!];
    assert.ok(apart(a, b));
    return [a.x - b.x, a.y - b.y];
  });
  // The group travels round the centre as one: neither moves round the other.
  for (const [x, y] of ways) assert.ok(Math.hypot(x! - ways[0]![0]!, y! - ways[0]![1]!) < 1e-6, `${ways}`);
});

test("a workspace with one top session is just that session", () => {
  const { spots } = at("full", 0, [node("ws", [node("one", [node("two")])], "workspace")]);
  assert.deepEqual([...spots.keys()], ["one", "two"]);
});

test("one crowded family makes every session smaller, equal ones alike", () => {
  const crowded = node("top", Array.from({ length: 20 }, (_, i) => node(`top/${i}`)));
  const alone = at("sidebar", 0, [node("one"), node("two")]).spots.get("one")!.r;
  const { spots } = at("sidebar", 0, [node("one"), node("two"), crowded]);
  assert.ok(spots.get("one")!.r < alone);
  assert.equal(spots.get("one")!.r, spots.get("two")!.r);
});

test("nothing leaves the view", () => {
  for (const [box, { width, height }] of Object.entries(boxes))
    for (let now = 0; now < 200_000; now += 997)
      for (const spot of at(box as keyof typeof boxes, now).spots.values()) {
        assert.ok(Math.abs(spot.x) + spot.r <= width / 2, `${box}: ${spot.key}`);
        assert.ok(Math.abs(spot.y) + spot.r <= height / 2, `${box}: ${spot.key}`);
      }
});

test("no title is laid out above any body", () => {
  const lead = { ...node("lead", [node("child")]), badge: "project lead" };
  const pair = node("ws", [node("one"), node("two")], "workspace");
  assert.ok(!("titles" in at("full", 0, [lead, pair])));
});

test("grown shapes are larger and keep off the figure", () => {
  const bodies = [node("one"), node("two", [node("three")])];
  const input = { ...boxes.sidebar, robot: 60, now: 0 };
  const plain = layout(bodies, input);
  const grown = layout(bodies, { ...input, grow: 1.35 });
  for (const [key, spot] of grown.spots) {
    assert.ok(spot.r > plain.spots.get(key)!.r, key);
    assert.ok(Math.hypot(spot.x, spot.y) >= 60, key);
  }
});

test("all that circles a body divides the circle evenly, what is drawn elsewhere included", () => {
  const body = node("s", [node("s/a", [], "subagent"), node("s/b", [], "task"), step("s/w", "run")]);
  // Two more circle it without being nodes: say a pull request and a service.
  const { spots } = layout([body], { ...boxes.full, robot: 60, now: 0, extra: () => 2 });
  const centre = spots.get("s")!;
  const angle = (key: string) => Math.atan2(spots.get(key)!.y - centre.y, spots.get(key)!.x - centre.x);
  assert.ok(Math.abs(angle("s/b") - angle("s/a") - Math.PI / 2) < 1e-6);
});

test("a run's steps circle their session and keep together", () => {
  const body = node("s", [step("s/a", "run"), step("s/b", "run")]);
  for (const now of [0, 3500]) {
    const { spots, runs } = at("full", now, [body]);
    const [run] = runs;
    const centre = spots.get("s")!;
    for (const spot of run!.steps) assert.ok(onRing(run!.gyro, spot));
    const [a, b] = run!.steps.map((spot) => spot.angle);
    assert.ok(Math.abs(b! - a! - gapOf(run!.radius, run!.item)) < 1e-6);
    // The row shows where its seat is, which circles at half a radian a second.
    const middle = project(run!.gyro, (a! + b!) / 2);
    const turn = Math.atan2(middle.y - centre.y, middle.x - centre.x) - seatAngle(0, 1, now);
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 1e-6, `${turn}`);
  }
});

test("the workflows round one shape are spaced 360/N apart", () => {
  const lead = node("s", [step("a", "one"), build("b1", 1, 1), build("b2", 2, 1)]);
  const { runs, builds, spots } = at("full", 5000, [lead]);
  const centre = spots.get("s")!;
  const toward = (p: { x: number; y: number }) => Math.atan2(p.y - centre.y, p.x - centre.x);
  const found = [toward(runs[0]!.steps[0]!), ...builds.map((ring) => toward(ring.dots[0]!))];
  assert.equal(found.length, 3);
  for (let i = 1; i < 3; i++) {
    const turn = found[i]! - found[i - 1]! - (Math.PI * 2) / 3;
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 1e-6, `${found}`);
  }
});

test("sessions keep as far apart as what circles them reaches", () => {
  const family = () => [node("lead", [node("child")])];
  const outer = () => 60;
  for (const now of [0, 5000, 20_000]) {
    const { spots } = layout(family(), { ...boxes.full, robot: 60, now, outer });
    const [a, b] = [spots.get("lead")!, spots.get("child")!];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 120, `at ${now}: ${Math.hypot(a.x - b.x, a.y - b.y)}`);
  }
});

test("every step of a run is taken in by its pull request, however many there are", () => {
  for (let n = 1; n <= 12; n++)
    for (let i = 0; i < n; i++) {
      assert.equal(absorbing(i, n, 0), 0, `step ${i} of ${n} at the start`);
      assert.equal(absorbing(i, n, 1), 1, `step ${i} of ${n} at the end`);
    }
  // The one next to the pull request goes first.
  assert.ok(absorbing(7, 8, 0.3) > absorbing(0, 8, 0.3));
});

test("a lead and its sessions stay clear of the figure and each other", () => {
  // As the sidebar draws them, at its usual and at its least height, then the narrow and the full view.
  const views = {
    sidebar: { width: 530, height: 475, robot: 55, grow: 1.35, trim: 0.85 },
    short: { width: 530, height: 330, robot: 52, grow: 1.35, trim: 0.85 },
    narrow: { width: 440, height: 600, robot: 60 },
    full: { width: 760, height: 600, robot: 67 },
  };
  const pulled = new Set(["c0", "c2"]);
  // How far a pull request circling a session reaches, as the engine reckons it.
  const outer = (of: { key: string }, own: number, bare: boolean) =>
    pulled.has(of.key) ? (bare ? own * 1.6 : own * 2.2 * 0.55 + 34) : 0;
  for (let n = 1; n <= 6; n++) {
    const kids = Array.from({ length: n }, (_, i) => node(`c${i}`));
    const bodies = [node("lead", [...kids, node("task", [], "task")]), node("other")];
    for (const [view, box] of Object.entries(views))
      for (let now = 0; now < 120_000; now += 499) {
        const { spots, sizes } = layout(bodies, { ...box, now, outer });
        const family = [...spots.values()].filter((spot) => spot.key !== "other");
        const where = `${n} in ${view} at ${now}`;
        for (const spot of spots.values()) {
          const reach = Math.max(spot.r, outer(spot.node, spot.r, sizes.get(spot.key)?.bare ?? false));
          const clear = Math.hypot(spot.x, spot.y) - reach - box.robot;
          assert.ok(clear >= 12, `${where}: ${spot.key} is ${clear.toFixed(1)} off the figure`);
          const past = Math.max(Math.abs(spot.x) + reach - box.width / 2, Math.abs(spot.y) + reach - box.height / 2);
          assert.ok(past <= 0, `${where}: ${spot.key} is ${past.toFixed(1)} past the edge`);
          // Simplified rather than tiny.
          assert.ok(spot.node.kind !== "session" || spot.r >= 6.5, `${where}: ${spot.key} has radius ${spot.r.toFixed(1)}`);
        }
        for (const a of family)
          for (const b of family) assert.ok(a === b || apart(a, b), `${where}: ${a.key} and ${b.key}`);
      }
  }
});

test("pull request numbers get room of their own until space runs out", () => {
  const kids = (n: number) => [node("lead", Array.from({ length: n }, (_, i) => node(`c${i}`)))];
  const outer = (of: { key: string }, own: number, bare: boolean) => (of.key === "c0" ? (bare ? own * 1.6 : own * 1.2 + 34) : 0);
  const level = (n: number) => layout(kids(n), { ...boxes.full, robot: 67, now: 0, outer }).sizes.get("c0")!.bare;
  assert.equal(level(1), false);
  assert.equal(level(6), true);
});

// A session with a bit of everything circling it, and as many sessions under it as asked for.
const busy = (kids: number) => [
  node("lead", [
    ...Array.from({ length: kids }, (_, i) => node(`c${i}`)),
    node("t1", [], "task"),
    node("t2", [], "task"),
    node("a1", [], "subagent"),
    node("a2", [], "subagent"),
    step("w1", "run"),
    step("w2", "run"),
  ]),
];
const small = { width: 530, height: 330, robot: 52, grow: 1.35, trim: 0.85, now: 0, tools: (of: { key: string }) => (of.key === "lead" ? 2 : 0) };
const views = {
  sidebar: small,
  medium: { ...small, ...boxes.full, grow: 1, trim: 1 },
  large: { ...small, width: 1600, height: 1000, robot: 67, grow: 1, trim: 1 },
};
const kinds = (of: { sums: { kind: string }[] }) => of.sums.map((sum) => sum.kind).sort();
const combinations = [0, 1, 2, 3, 4, 5, 6, 7].map((bits) => ({ subagents: !!(bits & 1), tools: !!(bits & 2), workflow: !!(bits & 4) }));
/** Background tasks go with the subagents. */
const expected = (summed: (typeof combinations)[number]) =>
  [...(summed.subagents ? ["subagents", "tasks"] : []), ...(summed.tools ? ["tools"] : []), ...(summed.workflow ? ["workflow"] : [])].sort();

test("each kind is summarised by its toggle alone, the same in every size of view", () => {
  for (const summed of combinations)
    for (const [view, box] of Object.entries(views))
      for (const kids of [0, 3, 6]) {
        const out = layout(busy(kids), { ...box, summed });
        const where = `${JSON.stringify(summed)} ${view} with ${kids} sessions`;
        assert.deepEqual(kinds(out), expected(summed), where);
        assert.equal(out.spots.has("a1") && out.spots.has("t1"), !summed.subagents, where);
        assert.equal(out.spots.has("w1") && out.runs.length === 1, !summed.workflow, where);
      }
});

test("a kind is summarised from the first one on", () => {
  const one = [node("s", [node("a", [], "subagent"), step("w", "run")])];
  const out = layout(one, { ...views.large, tools: () => 1, summed: { subagents: true, tools: true, workflow: true } });
  assert.deepEqual(out.sums.map((sum) => [sum.kind, sum.count]), [["tools", 1], ["subagents", 1], ["workflow", 1]]);
});

test("what is drawn in full shrinks when it does not fit, clear of the figure", () => {
  const family = () => [
    ...busy(6),
    node("other", [...Array.from({ length: 6 }, (_, i) => node(`o/a${i}`, [], "subagent")), ...Array.from({ length: 12 }, (_, i) => step(`o/w${i}`, "run"))]),
  ];
  const full = { subagents: false, tools: false, workflow: false };
  for (let now = 0; now < 60_000; now += 997) {
    const { spots, sums, sizes } = layout(family(), { ...small, now, summed: full });
    assert.deepEqual(sums, []);
    assert.equal(spots.size, 1 + 6 + 2 + 2 + 2 + 1 + 6 + 12);
    for (const spot of spots.values()) assert.ok(Math.hypot(spot.x, spot.y) - spot.r >= small.robot, `${spot.key} at ${now}`);
    assert.ok(sizes.get("lead")!.bare);
  }
});

test("summaries share one circle round their session, and open again once switched off", () => {
  const memory = { offsets: new Map(), cast: "" };
  const on = { subagents: true, tools: true, workflow: true };
  const summed = layout(busy(6), { ...small, memory, elapsed: 16, summed: on });
  const lead = summed.spots.get("lead")!;
  const out = summed.sums.map((sum) => Math.hypot(sum.x - lead.x, sum.y - lead.y));
  assert.equal(out.length, 4);
  assert.ok(Math.max(...out) - Math.min(...out) < 1e-6, `${out}`);
  assert.equal(summed.runs.length, 0);
  assert.ok(!summed.spots.has("t1") && !summed.spots.has("w1"));
  const open = layout(busy(0), { ...views.medium, memory, elapsed: 16, summed: { subagents: false, tools: false, workflow: false } });
  assert.deepEqual(kinds(open), []);
  assert.ok(open.spots.has("t1") && open.spots.has("w1"));
});

test("in full too, one family too large for its place makes equal sessions smaller alike", () => {
  const full = { subagents: false, tools: false, workflow: false };
  const family = node("lead", [0, 1, 2].map((i) => worker(`b${i}`, 6, 2)));
  const drawn = (bodies: any[]) => layout(bodies, { ...views.medium, outer: () => 60, summed: full }).spots;
  const spots = drawn([node("one"), node("two"), family]);
  assert.ok(spots.get("one")!.r < drawn([node("one"), node("two")]).get("one")!.r);
  assert.equal(spots.get("one")!.r, spots.get("two")!.r);
});

const agent = (key: string) => step(key, "run");
const build = (key: string, issue: number, agents = 0, over: object = {}) => ({
  ...node(key, Array.from({ length: agents }, (_, i) => agent(`${key}/w${i}`))),
  issue,
  ...over,
});
const led = (issues: number[], extra: any[] = []) => node("lead", [...issues.map((n) => build(`b${n}`, n, n % 4)), ...extra]);
const rings = { sidebar: small, large: views.large, medium: views.medium };

test("a lead has one ring per issue, in the order of the issue numbers, and no build is a shape", () => {
  for (const issues of [[], [4], [31, 4, 12], [8, 7, 6, 5, 4, 3, 2, 1]])
    for (const summed of [combinations[0]!, combinations[7]!]) {
      const { spots, builds } = layout([led(issues)], { ...views.large, summed });
      const sorted = [...issues].sort((a, b) => a - b);
      assert.deepEqual(builds.map((ring) => ring.issue), sorted);
      assert.deepEqual(builds.map((ring) => ring.dots.length), sorted.map((n) => n % 4));
      assert.deepEqual([...spots.keys()], ["lead"]);
      const radii = builds.map((ring) => ring.radius);
      assert.ok(radii.every((r, i) => r > (radii[i - 1] ?? spots.get("lead")!.r)), `${radii}`);
      const lead = spots.get("lead")!;
      for (const ring of builds) {
        assert.deepEqual([ring.x, ring.y], [lead.x, lead.y]);
        for (const dot of ring.dots) assert.ok(onRing(ring.gyro, dot));
      }
    }
});

test("the workflow toggle picks small dots or full diamonds on the ring, apart from the next ring", () => {
  const of = (workflow: boolean) => layout([led([1, 2, 3])], { ...views.large, summed: { subagents: true, tools: true, workflow } });
  const [dots, full] = [of(true), of(false)];
  assert.ok(dots.builds.every((ring) => !ring.full) && full.builds.every((ring) => ring.full));
  assert.ok(dots.builds[0]!.dots[0]!.r < full.builds[0]!.dots[0]!.r);
  // Agents on a ring are not put into a symbol of their own.
  assert.ok(!kinds(dots).includes("workflow"));
  for (const { builds } of [dots, full])
    for (let i = 1; i < builds.length; i++)
      assert.ok(builds[i]!.radius - builds[i - 1]!.radius >= 2 * builds[i]!.dots[0]?.r!);
});

test("no ring reaches the figure or another shape", () => {
  const bodies = () => [led([1, 2, 3, 4, 5, 6, 7, 8]), node("other", [node("other/a", [], "subagent")]), node("chat")];
  for (const [view, box] of Object.entries(rings))
    for (const summed of [combinations[0]!, combinations[7]!])
      for (let now = 0; now < 120_000; now += 997) {
        const { spots, builds } = layout(bodies(), { ...box, now, summed });
        const outer = builds.at(-1)!;
        const reach = outer.radius + Math.max(0, ...outer.dots.map((dot) => dot.r));
        const where = `${view} at ${now}`;
        assert.ok(Math.hypot(outer.x, outer.y) - reach >= box.robot, `${where}: figure`);
        for (const spot of spots.values())
          if (spot.key !== "lead")
            assert.ok(Math.hypot(spot.x - outer.x, spot.y - outer.y) >= reach + spot.r * 0.95, `${where}: ${spot.key}`);
      }
});

test("chats of a lead stay shapes beside its rings, also under a director", () => {
  const director = node("director", [led([2], [node("chat")])]);
  const { spots, builds } = layout([director], { ...views.large });
  assert.deepEqual([...spots.keys()].sort(), ["chat", "director", "lead"]);
  assert.deepEqual(builds.map((ring) => [ring.owner, ring.issue]), [["lead", 2]]);
});

test("a retry shares its issue's ring, which stands for the newest session", () => {
  const old = build("z-old", 3, 1, { info: { createdAt: "2026-01-01T00:00:00Z" } });
  const fresh = build("a-new", 3, 2, { info: { createdAt: "2026-02-01T00:00:00Z" } });
  for (const children of [[old, fresh], [fresh, old]]) {
    const { builds, spots } = layout([node("lead", children)], { ...views.large });
    assert.deepEqual(builds.map((ring) => [ring.node.key, ring.dots.length]), [["a-new", 3]]);
    assert.deepEqual([...spots.keys()], ["lead"]);
  }
});

test("a session a build started itself stays a shape", () => {
  const started = build("b", 1, 0, { children: [node("helper")] });
  const { spots, builds } = layout([node("lead", [started])], { ...views.large });
  assert.deepEqual([...spots.keys()], ["lead", "helper"]);
  assert.equal(builds.length, 1);
});

/** A build with a subagent, a task and a tool in use. */
const loaded = (key: string, issue: number, over: object = {}) =>
  build(key, issue, 2, {
    tools: ["github"],
    ...over,
    children: [agent(`${key}/w0`), agent(`${key}/w1`), node(`${key}/task`, [], "task"), node(`${key}/sub`, [], "subagent")],
  });
const held = { tools: (n: any) => n.tools?.length ?? 0, pulls: (b: any) => ({ count: b.node.key === "b1" ? 1 : 0, in: 7, out: 25 }) };

test("subagents, tasks and tools ride on their build's ring, each by its toggle, and pull requests always", () => {
  for (const summed of combinations) {
    const { builds, spots, sums } = layout([node("lead", [loaded("b1", 1)])], { ...views.large, ...held, summed });
    const ring = builds[0]!;
    assert.deepEqual(ring.leaves.map((leaf) => leaf.key), summed.subagents ? [] : ["b1/task", "b1/sub"], JSON.stringify(summed));
    assert.deepEqual(ring.sums.map((sum) => sum.kind), [...(summed.tools ? ["tools"] : []), ...(summed.subagents ? ["tasks", "subagents"] : [])]);
    assert.deepEqual(ring.services.map((service) => service.name), summed.tools ? [] : ["github"]);
    assert.equal(ring.pulls.length, 1);
    // All on the ring, no two in one place, and none of it a shape or symbol of the lead.
    const riders = [...ring.dots, ...ring.leaves, ...ring.sums, ...ring.services, ...ring.pulls];
    for (const rider of riders) assert.ok(onRing(ring.gyro, rider));
    assert.equal(new Set(riders.map((rider) => `${rider.x.toFixed(3)} ${rider.y.toFixed(3)}`)).size, riders.length);
    assert.deepEqual([...spots.keys()], ["lead"]);
    assert.deepEqual(sums, []);
  }
});

test("a ring takes the room what rides on it needs", () => {
  for (const summed of [combinations[0]!, combinations[7]!]) {
    const { builds, spots } = layout([node("lead", [loaded("b1", 1), loaded("b2", 2), build("b3", 3, 1)])], { ...views.large, ...held, summed });
    const size = (ring: (typeof builds)[number]) => Math.max(...[...ring.dots, ...ring.leaves, ...ring.sums, ...ring.services].map((rider) => rider.r));
    for (let i = 1; i < builds.length; i++) assert.ok(builds[i]!.radius - builds[i - 1]!.radius >= size(builds[i]!) + size(builds[i - 1]!));
    // The number of a pull request stands outside its ring, clear of the next.
    assert.ok(builds[1]!.radius - builds[0]!.radius >= 25);
    assert.ok(Math.hypot(builds[0]!.x, builds[0]!.y) - builds.at(-1)!.reach >= views.large.robot && spots.has("lead"));
  }
});

test("what every attempt of an issue has rides on its ring, more than a full round closing up", () => {
  const old = loaded("z-old", 3, { info: { createdAt: "2026-01-01T00:00:00Z" } });
  const fresh = build("a-new", 3, 12, { info: { createdAt: "2026-02-01T00:00:00Z" }, tools: ["github"] });
  const { builds } = layout([node("lead", [old, fresh])], { ...views.large, ...held, summed: combinations[0]! });
  const ring = builds[0]!;
  assert.deepEqual([ring.dots.length, ring.leaves.length, ring.services.length], [12, 2, 1]);
  const riders = [...ring.dots, ...ring.leaves, ...ring.services];
  assert.equal(new Set(riders.map((rider) => `${rider.x.toFixed(3)} ${rider.y.toFixed(3)}`)).size, riders.length);
});

test("under a director, leads circle it and each build circles its own lead", () => {
  const bodies = [node("director", [node("one", [node("b1"), node("b2")]), node("two", [node("b3")]), node("bare")]), node("other")];
  const parents = { one: "director", two: "director", bare: "director", b1: "one", b2: "one", b3: "two" };
  for (let now = 0; now < 200_000; now += 9973) {
    const { spots } = at("full", now, bodies);
    const far = (a: string, b: string) => Math.hypot(spots.get(a)!.x - spots.get(b)!.x, spots.get(a)!.y - spots.get(b)!.y);
    for (const build of ["b1", "b2", "b3"]) {
      const own = parents[build as keyof typeof parents];
      for (const not of ["director", "one", "two", "bare"].filter((key) => key !== own))
        assert.ok(far(build, own) < far(build, not), `${build} is nearer ${not} at ${now}`);
    }
  }
});

/** A lead with two builds, a workflow of its own and one of everything else. */
const everything = () =>
  node("lead", [
    loaded("b1", 1),
    build("b2", 2, 3),
    agent("mine"),
    node("sub", [], "subagent"),
    node("task", [], "task"),
    { ...node("shard", [node("shard/sub", [], "subagent")]), issue: 9, shard: true },
    node("chat"),
  ]);
const off = (spot: { x: number; y: number }, from: { x: number; y: number }) => Math.hypot(spot.x - from.x, spot.y - from.y);
/** How far out the lead's outermost ring goes, its own workflow's included. */
const rim = (out: Layout) =>
  Math.max(...out.builds.map((ring) => ring.reach), ...out.runs.map((run) => run.radius + Math.max(...run.steps.map((s) => s.r))));

test("all of a lead that is on no ring is clearly outside every ring", () => {
  const own = { ...held, tools: (n: any) => (n.key === "lead" ? 2 : held.tools(n)) };
  for (const [view, box] of Object.entries(rings))
    for (const summed of combinations)
      for (let now = 0; now < 40_000; now += 1999) {
        const out = layout([everything()], { ...box, ...own, now, summed });
        const lead = out.spots.get("lead")!;
        const where = `${view} ${JSON.stringify(summed)} at ${now}`;
        const edge = rim(out);
        // Clearly: more than what keeps two rings apart.
        const clear = (spot: { x: number; y: number; r: number }, what: string) =>
          assert.ok(off(spot, lead) - spot.r >= edge + lead.r * 0.3, `${where}: ${what}`);
        const ringed = new Set(["lead", "mine", "b1/task", "b1/sub"]);
        for (const spot of out.spots.values()) if (!ringed.has(spot.key)) clear(spot, spot.key);
        for (const sum of out.sums) clear(sum, sum.kind);
        // Pull requests and services of the lead go round the circle its symbols are on.
        const size = out.sizes.get("lead")!;
        assert.ok(size.clear > edge + lead.r * 0.3, `${where}: circle`);
        if (summed.tools) assert.ok(out.sums.some((sum) => sum.owner === "lead" && sum.kind === "tools"), where);
      }
});

test("a lead's own workflow and its builds are its innermost circles", () => {
  const out = layout([everything()], { ...views.large, ...held });
  const radii = [out.runs[0]!.radius, ...out.builds.map((ring) => ring.radius)];
  assert.ok(radii.every((r, i) => r > (radii[i - 1] ?? out.spots.get("lead")!.r)), `${radii}`);
});

test("what a shard has keeps off the rings too", () => {
  const out = layout([everything()], { ...views.large, ...held });
  const lead = out.spots.get("lead")!;
  for (let now = 0; now < 40_000; now += 997) {
    const at = layout([everything()], { ...views.large, ...held, now });
    const sub = at.spots.get("shard/sub")!;
    assert.ok(off(sub, at.spots.get("lead")!) - sub.r > rim(at) + lead.r * 0.1, `at ${now}`);
  }
});

test("room is kept for pull requests and services outside the rings, on their circle", () => {
  let asked = { ring: -1, clear: -1 };
  const outer = (_: unknown, __: number, ___: boolean, ring: number, clear: number) => ((asked = { ring, clear }), clear + 20);
  const out = layout([node("lead", [build("b1", 1, 2)])], { ...views.large, outer });
  assert.equal(asked.clear, out.sizes.get("lead")!.clear);
  assert.ok(asked.clear > out.builds[0]!.reach);
});

test("without a ring everything stays close, and no circle is set apart", () => {
  const body = node("s", [node("s/a", [], "subagent"), node("s/b", [], "task")]);
  const out = layout([body], { ...boxes.full, robot: 60, now: 0 });
  const own = out.spots.get("s")!;
  assert.equal(out.sizes.get("s")!.clear, 0);
  assert.ok(off(out.spots.get("s/a")!, own) < own.r * 2);
});

test("outside a ring is past it by two steps and what lies there", () => {
  assert.equal(beyond(100, 6, 9), 121);
});

test("a build's ring is set up with what rides on it and the room that takes", () => {
  const node = (key: string): Node => ({ key, name: key, kind: "subagent", state: "working", role: null, host: null, open: { serverId: "h" }, children: [] });
  const build: Build = { issue: 5, node: node("b"), agents: [], attempts: [node("b")], members: [node("s")] };
  const sizes = { dot: 3, leaf: 4, sum: 5 };
  const [ring] = buildRings([build], undefined, undefined, () => ({ count: 2, in: 1, out: 9 }), sizes);
  assert.equal(ring!.riders.pulls, 2);
  assert.deepEqual(ring!.riders.leaves.map((leaf) => leaf.key), ["s"]);
  assert.deepEqual(ring!.marks, { ...sizes, pull: { count: 2, in: 1, out: 9 } });
  assert.deepEqual(ring!.room, roomOf(ring!.riders, ring!.marks));
});

test("a shard's helpers are placed evenly round it, the leaves before the symbols", () => {
  const leaf = { key: "s" } as Node;
  const { leaves, sums } = helpersRound("shard", { leaves: [leaf], sums: [{ kind: "tools", members: [], count: 2 }] }, 10, 20, 8, 4, 0);
  assert.deepEqual([leaves[0]!.x, leaves[0]!.y, leaves[0]!.r], [10 + 8 * NEAR, 20, 8 * TINY]);
  assert.deepEqual([sums[0]!.owner, Math.round(sums[0]!.x), sums[0]!.y, sums[0]!.r], ["shard", 10, 20 + 8 * NEAR, 8 * TINY]);
});
