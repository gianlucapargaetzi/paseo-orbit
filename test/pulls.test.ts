import assert from "node:assert/strict";
import { test } from "node:test";
import { attachPulls } from "../client/pulls.ts";
import { dropDonePulls, dropIdle, onlyActive } from "../client/model.ts";

const node = (key: string, name: string, extra: any = {}) => ({ key, name, kind: "session", state: "idle", children: [], ...extra }) as any;
const pull = (number: number, branch: string, repo = "github.com/me/shop") => ({ repo, number, branch, title: "t", state: "open", checks: "none", url: `u${number}` });

test("a pull request goes to its branch, its issue's build, or a shape of its own", () => {
  const build = node("b", "Build #31: double save", { project: "shop" });
  const lead = node("l", "lead", { children: [build] });
  const desk = node("d", "desk", { place: "ws" });
  const tree = attachPulls(
    [lead, desk, node("o", "#31 other project", { project: "blog" })],
    [pull(40, "feat/x"), pull(34, "fix/31-save"), pull(35, "feat/loose")],
    new Map([["ws", { repo: "github.com/me/shop", branch: "feat/x" }]]),
    "h",
  );
  assert.equal(desk.pulls[0].number, 40);
  assert.equal(build.pulls[0].number, 34);
  assert.deepEqual(tree.slice(3).map((n) => [n.kind, n.name]), [["pull", "#35 t"]]);
});

test("a shape with a pull request stays, however quiet", () => {
  const nodes = [node("a", "a", { state: "inactive", pulls: [pull(1, "x")] }), node("b", "b", { state: "inactive" })];
  assert.deepEqual(dropIdle(onlyActive(nodes, true), 60_000, Date.now()).map((n) => n.key), ["a"]);
});

test("a merged pull request leaves after its time, with a shape made only for it", () => {
  const done = { ...pull(1, "x"), state: "merged", doneAt: 1000 };
  const nodes = [node("a", "a", { pulls: [done] }), node("p", "p", { kind: "pull", pulls: [done] })];
  assert.equal(dropDonePulls(nodes, 60_000, 2000).length, 2);
  assert.deepEqual(dropDonePulls(nodes, 60_000, 90_000).map((n) => [n.key, n.pulls]), [["a", undefined]]);
});

test("whoever opened it holds it, before branch and name, and may hold several", () => {
  const maker = node("m", "something else", { created: ["u34", "u35"] });
  const tree = attachPulls([node("b", "Build #31", { project: "shop" }), maker], [pull(34, "fix/31-save"), pull(35, "feat/y")], new Map(), "h");
  assert.deepEqual(maker.pulls.map((p: any) => p.number), [34, 35]);
  assert.equal(tree.length, 2);
});

test("a checkout on the wip branch of its issue still holds it", () => {
  const at = (branch: string, repo = "github.com/me/shop") => ({ repo, branch });
  const feat = node("f", "a", { kind: "workspace", project: "shop-c" });
  const fix = node("x", "b", { kind: "workspace", project: "shop-d" });
  const others = ["other issue", "other slug", "other repo", "no issue"].map((name) => node(name, name, { kind: "workspace" }));
  const tree = attachPulls(
    [feat, fix, ...others],
    [pull(16, "feat/7-grouped-amounts"), pull(17, "fix/31-save"), pull(18, "feat/loose")],
    new Map([
      ["f", at("wip/7-grouped-amounts")],
      ["x", at("wip/31-save")],
      ["other issue", at("wip/8-grouped-amounts")],
      ["other slug", at("wip/7-grouped")],
      ["other repo", at("wip/7-grouped-amounts", "github.com/me/blog")],
      ["no issue", at("wip/loose")],
    ]),
    "h",
  );
  assert.deepEqual([feat, fix, ...others].map((n) => n.pulls?.map((p: any) => p.number)), [[16], [17], undefined, undefined, undefined, undefined]);
  assert.deepEqual(tree.slice(6).map((n) => n.name), ["#18 t"]);
});
