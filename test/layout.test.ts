import assert from "node:assert/strict";
import { test } from "node:test";
import { absorbing, layout, type Placed } from "../client/layout.ts";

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
const textWidth = (name: string) => name.length * 8;
const boxes = { full: { width: 760, height: 600 }, portrait: { width: 440, height: 600 }, sidebar: { width: 530, height: 470 } };
const at = (box: keyof typeof boxes, now: number, bodies = scene()) =>
  layout(bodies, { ...boxes[box], robot: 60, textSize: 12, textWidth, now });
const apart = (a: Placed, b: Placed) => Math.hypot(a.x - b.x, a.y - b.y) >= (a.r + b.r) * 0.95;

test("no two shapes overlap, nor the figure, at any time", () => {
  for (const box of Object.keys(boxes) as (keyof typeof boxes)[])
    for (let now = 0; now < 200_000; now += 997) {
      const { spots } = at(box, now);
      const all = [{ x: 0, y: 0, r: 60 } as Placed, ...spots.values()];
      for (let i = 0; i < all.length; i++)
        for (let j = i + 1; j < all.length; j++)
          assert.ok(apart(all[i]!, all[j]!), `${box} at ${now}: ${all[i]!.key} and ${all[j]!.key}`);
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

test("each workflow run has its own circle, outside plain subagents", () => {
  const two = node("s", [node("s/sub", [], "subagent"), step("a", "one"), step("b", "two"), step("c", "two")]);
  const { spots, runs } = at("full", 0, [two]);
  assert.deepEqual(runs.map((r) => [r.run, r.steps.length]), [["one", 1], ["two", 2]]);
  const centre = spots.get("s")!;
  const sub = spots.get("s/sub")!;
  const inner = Math.hypot(sub.x - centre.x, sub.y - centre.y);
  assert.ok(runs[0]!.radius > inner && runs[1]!.radius > runs[0]!.radius);
});

test("a ring holds twelve", () => {
  const { spots } = at("full", 0, [node("project", [worker("w", 30)])]);
  assert.equal([...spots.keys()].filter((k) => k.startsWith("w/w")).length, 12);
});

test("a workspace's sessions circle each other with nothing between them", () => {
  const pair = node("ws", [node("one"), node("two")], "workspace");
  for (const now of [0, 4000, 9000]) {
    const { spots, links, titles } = at("full", now, [pair]);
    assert.deepEqual([...spots.keys()], ["one", "two"]);
    assert.equal(links.length, 0);
    const [a, b] = [spots.get("one")!, spots.get("two")!];
    const [title] = titles;
    // Opposite each other, inside the name.
    for (const spot of [a, b]) {
      const out = Math.hypot(spot.x - title!.x, spot.y - title!.y);
      assert.ok(out > spot.r && out + spot.r < title!.radius);
    }
    assert.ok(Math.hypot((a.x + b.x) / 2 - title!.x, (a.y + b.y) / 2 - title!.y) < 1e-6);
  }
});

test("a workspace with one top session is just that session", () => {
  const { spots, titles } = at("full", 0, [node("ws", [node("one", [node("two")])], "workspace")]);
  assert.deepEqual([...spots.keys()], ["one", "two"]);
  assert.deepEqual(titles, []);
});

test("a deep family shrinks by itself, the others keep their size", () => {
  const deep = node("top", [node("mid", [node("low", [step("a", "run"), step("b", "run")])])]);
  const alone = at("sidebar", 0, [node("one"), node("two")]).spots.get("one")!.r;
  assert.equal(at("sidebar", 0, [node("one"), node("two"), deep]).spots.get("one")!.r, alone);
});

test("nothing leaves the view", () => {
  for (const [box, { width, height }] of Object.entries(boxes))
    for (let now = 0; now < 200_000; now += 997)
      for (const spot of at(box as keyof typeof boxes, now).spots.values()) {
        assert.ok(Math.abs(spot.x) + spot.r <= width / 2, `${box}: ${spot.key}`);
        assert.ok(Math.abs(spot.y) + spot.r <= height / 2, `${box}: ${spot.key}`);
      }
});

test("no session has its name written, only a workspace's group", () => {
  const lead = { ...node("lead", [node("child")]), badge: "project lead" };
  const pair = node("a very long workspace name indeed", [node("one"), node("two")], "workspace");
  const { titles } = at("full", 0, [lead, pair]);
  assert.deepEqual(titles.map((t) => t.text), ["A VERY LONG WOR…"]);
});

test("grown shapes are larger and keep off the figure", () => {
  const bodies = [node("one"), node("two", [node("three")])];
  const input = { ...boxes.sidebar, robot: 60, textSize: 12, textWidth, now: 0 };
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
  const { spots } = layout([body], { ...boxes.full, robot: 60, textSize: 12, textWidth, now: 0, extra: () => 2 });
  const centre = spots.get("s")!;
  const angle = (key: string) => Math.atan2(spots.get(key)!.y - centre.y, spots.get(key)!.x - centre.x);
  assert.ok(Math.abs(angle("s/b") - angle("s/a") - Math.PI / 2) < 1e-6);
});

test("a run's steps circle their session and keep together", () => {
  const body = node("s", [step("s/a", "run"), step("s/b", "run")]);
  const angles = (now: number) => {
    const { spots } = at("full", now, [body]);
    const centre = spots.get("s")!;
    return ["s/a", "s/b"].map((key) => Math.atan2(spots.get(key)!.y - centre.y, spots.get(key)!.x - centre.x));
  };
  const [before, after] = [angles(0), angles(3500)];
  assert.ok(Math.abs(after[0]! - before[0]! - 1) < 1e-6);
  assert.ok(Math.abs(after[1]! - after[0]! - (before[1]! - before[0]!)) < 1e-6);
});

test("sessions keep as far apart as what circles them reaches", () => {
  const family = () => [node("lead", [node("child")])];
  const outer = () => 60;
  for (const now of [0, 5000, 20_000]) {
    const { spots } = layout(family(), { ...boxes.full, robot: 60, textSize: 12, textWidth, now, outer });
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
    narrow: { width: 440, height: 600, robot: 60, compact: true },
    full: { width: 760, height: 600, robot: 67 },
  };
  const pulled = new Set(["c0", "c2"]);
  // How far a pull request circling a session reaches, as the engine reckons it.
  const outer = (of: { key: string }, own: number, _run: number, level: number) =>
    pulled.has(of.key) ? (level === 5 ? own * 1.6 : own * 2.2 * 0.55 + 34) : 0;
  for (let n = 1; n <= 6; n++) {
    const kids = Array.from({ length: n }, (_, i) => node(`c${i}`));
    const bodies = [node("lead", [...kids, node("task", [], "task")]), node("other")];
    for (const [view, box] of Object.entries(views))
      for (let now = 0; now < 120_000; now += 499) {
        const { spots, sizes } = layout(bodies, { ...box, textSize: 12, textWidth, now, outer });
        const family = [...spots.values()].filter((spot) => spot.key !== "other");
        const where = `${n} in ${view} at ${now}`;
        for (const spot of spots.values()) {
          const reach = Math.max(spot.r, outer(spot.node, spot.r, 0, sizes.get(spot.key)?.level ?? 0));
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
  const outer = (of: { key: string }, own: number, _run: number, level: number) => (of.key === "c0" ? (level === 5 ? own * 1.6 : own * 1.2 + 34) : 0);
  const level = (n: number) => layout(kids(n), { ...boxes.full, robot: 67, textSize: 12, textWidth, now: 0, outer }).sizes.get("c0")!.level;
  assert.equal(level(1), 0);
  assert.equal(level(6), 5);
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
const small = { width: 530, height: 330, robot: 52, grow: 1.35, trim: 0.85, textSize: 12, textWidth, now: 0, tools: (of: { key: string }) => (of.key === "lead" ? 2 : 0) };
const kinds = (of: { sums: { kind: string }[] }) => of.sums.map((sum) => sum.kind).sort();

test("what circles a session is summarised only as far as room runs out, tools first and the workflow last", () => {
  const roomy = layout(busy(0), { ...small, ...boxes.full, grow: 1, trim: 1 });
  assert.deepEqual(kinds(roomy), []);
  const order = ["tools", "tasks", "subagents", "workflow"];
  let before = 0;
  for (let n = 0; n <= 6; n++) {
    const seen = kinds(layout(busy(n), small));
    assert.deepEqual(seen, order.slice(0, seen.length).sort(), `${n} sessions under it: ${seen}`);
    assert.ok(seen.length >= before, `${n} sessions under it`);
    before = seen.length;
  }
  assert.equal(before, 4);
});

test("summaries share one circle round their session, and open again once there is room", () => {
  const memory = { ks: new Map(), offsets: new Map(), levels: new Map(), cast: "" };
  const tight = layout(busy(6), { ...small, memory, elapsed: 16 });
  const lead = tight.spots.get("lead")!;
  const out = tight.sums.map((sum) => Math.hypot(sum.x - lead.x, sum.y - lead.y));
  assert.equal(out.length, 4);
  assert.ok(Math.max(...out) - Math.min(...out) < 1e-6, `${out}`);
  assert.equal(tight.runs.length, 0);
  assert.ok(!tight.spots.has("t1") && !tight.spots.has("w1"));
  const wide = layout(busy(0), { ...small, ...boxes.full, grow: 1, trim: 1, memory, elapsed: 16 });
  assert.deepEqual(kinds(wide), []);
  assert.ok(wide.spots.has("t1") && wide.spots.has("w1"));
});

test("under a director, leads circle it and each build circles its own lead", () => {
  const bodies = [node("director", [node("one", [node("b1"), node("b2")]), node("two", [node("b3")]), node("bare")]), node("other")];
  const parents = { one: "director", two: "director", bare: "director", b1: "one", b2: "one", b3: "two" };
  for (let now = 0; now < 200_000; now += 9973) {
    const { spots, links } = at("full", now, bodies);
    const far = (a: string, b: string) => Math.hypot(spots.get(a)!.x - spots.get(b)!.x, spots.get(a)!.y - spots.get(b)!.y);
    for (const build of ["b1", "b2", "b3"]) {
      const own = parents[build as keyof typeof parents];
      for (const not of ["director", "one", "two", "bare"].filter((key) => key !== own))
        assert.ok(far(build, own) < far(build, not), `${build} is nearer ${not} at ${now}`);
    }
    assert.deepEqual(links.map((link) => `${link.from.key}>${link.to.key}`).sort(), Object.entries(parents).map(([to, from]) => `${from}>${to}`).sort());
  }
});
