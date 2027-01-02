import assert from "node:assert/strict";
import { test } from "node:test";
import { attachPulls, placed, pullColor } from "../client/pulls.ts";
import { buildTree, dropDonePulls, dropIdle, onlyActive, workflowSteps } from "../client/model.ts";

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

test("a pull request finds the build of an issue it closes, its branch naming another or none", () => {
  const closes = (number: number, branch: string, ...issues: number[]) => ({ ...pull(number, branch), closes: issues });
  const built = node("b", "Build #31: double save", { project: "shop" });
  const numbered = node("n", "Build #32", { project: "shop", issue: 32 });
  const named = node("m", "#33 totals", { project: "shop" });
  const branch = node("c", "Build #50", { project: "shop" });
  const other = node("o", "Build #31", { project: "blog" });
  const tree = attachPulls(
    [built, numbered, named, branch, other],
    [closes(40, "feat/x", 31, 32), closes(41, "feat/y", 32), closes(42, "feat/z", 33), closes(43, "feat/50-a", 31), closes(44, "feat/w", 3)],
    new Map(),
    "h",
  );
  assert.deepEqual([built, numbered, named, branch, other].map((n) => n.pulls?.map((p: any) => p.number)), [[40], [41], [42], [43], undefined]);
  assert.deepEqual(tree.slice(5).map((n) => n.name), ["#44 t"]);
});

const GREEN = "#3fb950";

test("a draft is not green, whatever its checks", () => {
  const colors = ["none", "success", "pending", "failure"].map((checks) => pullColor({ state: "draft", checks }));
  assert.deepEqual(colors, ["#8b949e", "#8b949e", "#d29922", "#f85149"]);
});

test("an open one keeps the colour of its checks, green without any", () => {
  const colors = ["none", "success", "pending", "failure"].map((checks) => pullColor({ state: "open", checks }));
  assert.deepEqual(colors, [GREEN, GREEN, "#d29922", "#f85149"]);
  assert.deepEqual(["merged", "closed"].map((state) => pullColor({ state, checks: "none", building: true })), ["#a371f7", "#f85149"]);
});

/** The colour of pull request 34 among sessions of one host. */
const colorAmong = (sessions: any[], branch = "fix/31-save") => {
  const host = {
    serverId: "h",
    label: "h",
    workspaces: [{ id: "w", name: "desk", status: "done", generic: true, project: "shop", checkout: { repo: "github.com/me/shop", branch: "main" } }],
    sessions: sessions.map((s) => ({ workspaceId: "w", title: s.id, status: "idle", waiting: false, parentId: null, parentHost: null, role: null, subagents: [], ...s })),
    pulls: [pull(34, branch)],
  };
  const all = (nodes: any[]): any[] => nodes.flatMap((n) => [n, ...all(n.children)]);
  return pullColor(all(buildTree([host], "h")).flatMap((n) => n.pulls ?? [])[0]);
};
const step = (going: boolean) => workflowSteps({ "orbit.steps": [{ id: "1", label: "review", state: "done", going }] }, "idle");
const workflow = (running: boolean) => [{ id: "r", label: "build", running, workflow: true }];

test("one whose issue workflow still runs is not green", () => {
  for (const subagents of [step(true), workflow(true)]) {
    assert.equal(colorAmong([{ id: "maker", created: ["u34"], subagents }]), "#d29922");
    assert.equal(colorAmong([{ id: "Build #31", subagents }]), "#d29922");
    // Opened by one session while the issue's build still runs in another.
    assert.equal(colorAmong([{ id: "maker", created: ["u34"] }, { id: "Build #31", subagents }]), "#d29922");
  }
});

test("it is green again once the workflow has ended, and beside another issue's workflow", () => {
  for (const subagents of [step(false), workflow(false)]) assert.equal(colorAmong([{ id: "Build #31", subagents }]), GREEN);
  assert.equal(colorAmong([{ id: "maker", created: ["u34"] }, { id: "Build #7", subagents: step(true) }]), GREEN);
});

test("no open pull request is left out, however many a shape holds", () => {
  const open = [119, 121, 123, 125, 127].map((n) => pull(n, `feat/${n}`));
  const merged = { ...pull(130, "feat/done"), state: "merged" };
  assert.deepEqual(placed([...open, merged]).map((p) => p.number), [127, 125, 123, 121, 119]);
});

// Issue #67, as gianlucapargaetzi/skills#151: its lead opened it unseen, removed the worktree and sits on main.
test("one no session holds circles the lead whose scope is its repository, whatever became of it", () => {
  const lead = node("L", "Lead shop", { role: "project-lead", scope: "Me/Shop" });
  const other = node("O", "Lead shop", { role: "project-lead", scope: "you/shop" });
  const done = ["open", "merged", "closed"].map((state, i) => ({ ...pull(i + 1, `loose-${i}`), state }));
  const tree = attachPulls([other, lead], [...done, pull(4, "x", "github.com/me/docs")], new Map(), "h", [pull(5, "gone")]);
  assert.deepEqual(lead.pulls.map((p: any) => p.number), [1, 2, 3]);
  assert.equal(lead.past, undefined);
  assert.equal(other.pulls, undefined);
  assert.deepEqual(tree.filter((n) => n.kind === "pull").map((n) => n.key), ["pull:u4"]);
});

test("a session that holds one comes before its repository's lead", () => {
  const lead = node("L", "Lead shop", { role: "project-lead", scope: "me/shop" });
  const build = node("B", "Build #31", { project: "shop", issue: 31 });
  attachPulls([lead, build], [pull(1, "fix/31-save")], new Map(), "h");
  assert.deepEqual([lead.pulls, build.pulls.length], [undefined, 1]);
});
