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
  assert.equal(desk.pull.number, 40);
  assert.equal(build.pull.number, 34);
  assert.deepEqual(tree.slice(3).map((n) => [n.kind, n.name]), [["pull", "#35 t"]]);
});

test("a shape with a pull request stays, however quiet", () => {
  const nodes = [node("a", "a", { state: "inactive", pull: pull(1, "x") }), node("b", "b", { state: "inactive" })];
  assert.deepEqual(dropIdle(onlyActive(nodes, true), 60_000, Date.now()).map((n) => n.key), ["a"]);
});

test("a merged pull request leaves after its time, with a shape made only for it", () => {
  const done = { ...pull(1, "x"), state: "merged", doneAt: 1000 };
  const nodes = [node("a", "a", { pull: done }), node("p", "p", { kind: "pull", pull: done })];
  assert.equal(dropDonePulls(nodes, 60_000, 2000).length, 2);
  assert.deepEqual(dropDonePulls(nodes, 60_000, 90_000).map((n) => [n.key, n.pull]), [["a", undefined]]);
});
