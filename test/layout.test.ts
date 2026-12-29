import assert from "node:assert/strict";
import { test } from "node:test";
import { layout, type Placed } from "../client/layout.ts";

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

test("a lead's title stays clear of everything round it", () => {
  for (let now = 0; now < 200_000; now += 997) {
    const { spots, titles } = at("full", now);
    for (const title of titles)
      for (const spot of spots.values())
        if (spot.key !== title.key)
          assert.ok(Math.hypot(spot.x - title.x, spot.y - title.y) - spot.r * 0.95 >= title.radius + 12 * 0.8);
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

test("a ring holds twelve and a title is cut short", () => {
  const { spots, titles } = at("full", 0, [node("a very long project name indeed", [worker("w", 30)])]);
  assert.equal([...spots.keys()].filter((k) => k.startsWith("w/w")).length, 12);
  assert.equal(titles[0]!.text, "A VERY LONG PRO…");
});

test("a narrow view gives titles no room, so shapes stay larger", () => {
  const input = { width: 530, height: 640, robot: 60, textSize: 19, textWidth, now: 0 };
  const sizes = (compact: boolean) =>
    [...layout(scene(), { ...input, compact }).spots.values()].reduce((sum, spot) => sum + spot.r, 0);
  assert.ok(sizes(true) > sizes(false));
});

test("a role title stays on a session without sessions under it, at any depth", () => {
  const lead = { ...node("lead"), badge: "project lead" };
  const boss = node("boss", [{ ...node("inner"), badge: "project lead" }]);
  const { titles, spots } = at("full", 0, [lead, boss, node("plain")]);
  assert.deepEqual(titles.map((t) => [t.key, t.text]).sort(), [["boss", "BOSS"], ["inner", "PROJECT LEAD"], ["lead", "PROJECT LEAD"]]);
  for (const title of titles)
    for (const spot of spots.values())
      if (spot.key !== title.key && spot.key !== "boss")
        assert.ok(Math.hypot(spot.x - title.x, spot.y - title.y) - spot.r * 0.95 >= title.radius + 12 * 0.8);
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
  assert.deepEqual(titles.map((t) => t.key), ["one"]);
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
