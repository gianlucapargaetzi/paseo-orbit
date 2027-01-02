// #68: once a workflow is over its ring goes, its pull request circles the lead alone, and the
// sessions that follow it up circle that.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTree, dropDonePulls, dropIdle, dropMerged, needingYou, pathTo, withNeedingYou, workflowSteps, type Fate, type Node } from "../client/model.ts";

const url = "https://github.com/me/shop/pull/72";
const steps = (going: boolean) =>
  workflowSteps({ "orbit.steps": [{ id: "1", label: "tdd", run: "r", state: going ? "running" : "done", going }] }, "idle");
const session = (id: string, title: string, parentId: string | null, over: Record<string, unknown> = {}) => ({
  id, workspaceId: id, title, status: "idle", waiting: false, parentId, parentHost: null, role: null as string | null, subagents: [] as any[], ...over,
});
const build = (going: boolean, over: Record<string, unknown> = {}) =>
  session("b", "Build #61: push", "lead", { subagents: steps(going), created: [url], ...over });

function tree(sessions: ReturnType<typeof session>[], state = "open", options: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const all = [session("lead", "Lead", null, { role: "project-lead" }), ...sessions];
  const pulls = [{ repo: "me/shop", branch: "feat/61-a", number: 72, title: "A", checks: "success", state, url, ...extra }];
  const workspaces = all.map((s) => ({ id: s.id, name: s.title, status: "done", project: "shop" }));
  const built = buildTree([{ serverId: "h", label: "h", sessions: all, workspaces, pulls }], "h");
  return dropDonePulls(dropMerged(built, new Map<string, Fate>(), options), 1000, 10_000, options.pulls !== false);
}
const lead = (nodes: Node[]) => nodes.find((n) => n.role === "project-lead")!;
const names = (nodes: readonly Node[] = []) => nodes.map((n) => n.name);

test("the pull request stays on the ring while the workflow runs", () => {
  const [ring] = lead(tree([build(true)])).children;
  assert.equal(ring!.issue, 61);
  assert.equal(ring!.pulls?.[0]?.number, 72);
  assert.equal(lead(tree([build(true)])).pulls, undefined);
});

test("the workflow over, the ring goes and the pull request circles the lead alone", () => {
  const over = lead(tree([build(false)]));
  assert.deepEqual(names(over.children), []);
  assert.deepEqual(over.pulls?.map((p) => p.number), [72]);
});

test("a finished workflow keeps its ring while its session still works, waits or failed", () => {
  for (const over of [{ status: "running" }, { waiting: true }, { status: "error" }]) {
    const node = lead(tree([build(false, over)]));
    assert.equal(node.children[0]?.issue, 61, JSON.stringify(over));
    assert.equal(node.pulls, undefined);
  }
});

test("without a pull request, or with pull requests off, the ring stays", () => {
  assert.equal(lead(tree([build(false, { created: [] })], "open", {}, { branch: "other" })).children[0]?.issue, 61);
  assert.equal(lead(tree([build(false)], "open", { pulls: false })).children[0]?.issue, 61);
});

for (const title of ["Review #72", "Repair #72: sizes", "Fix #72", "After #72", "Review #61", "Review PR #72 and mark ready"])
  test(`"${title}" follows the pull request up: it circles that, not the lead`, () => {
    const node = lead(tree([build(false), session("f", title, "lead", { status: "running" })]));
    assert.deepEqual(names(node.children), []);
    assert.deepEqual(names(node.pulls?.[0]?.follow), [title]);
  });

test("several follow-ups keep their order, and a finished one stays with them", () => {
  const node = lead(tree([build(false), session("f1", "Review #72", "lead"), session("f2", "Fix #72", "lead", { status: "running" })]));
  assert.deepEqual(node.pulls?.[0]?.follow?.map((n) => [n.name, n.state]), [["Review #72", "idle"], ["Fix #72", "working"]]);
});

test("nothing is guessed: another number, another title or another repository stays a session", () => {
  for (const title of ["Review #99", "Fix: the sizes of #72", "Explore: #72", "Reviewer #72"]) {
    const node = lead(tree([build(false), session("f", title, "lead", { status: "running" })]));
    assert.deepEqual(names(node.children), [title]);
    assert.equal(node.pulls?.[0]?.follow, undefined);
  }
  const node = lead(tree([build(false), session("f", "Review #72", "lead")], "open", {}, { repo: "me/other", branch: "x", url: url.replace("shop", "other") }));
  assert.equal(node.pulls?.[0]?.follow, undefined);
});

test("while the workflow runs, its ring has the pull request and no moons", () => {
  const node = lead(tree([build(true), session("f", "Review #72", "lead", { status: "running" })]));
  assert.equal(node.children[0]?.pulls?.[0]?.follow, undefined);
  assert.deepEqual(names(node.children).sort(), ["Build #61: push", "Review #72"]);
});

test("a follow-up is still found, waited for and reached by its key", () => {
  const all = tree([build(false), session("f", "Fix #72", "lead", { waiting: true })]);
  assert.deepEqual(names(needingYou(all)), ["Fix #72"]);
  assert.equal(pathTo(all, "h:f").pop()?.name, "Fix #72");
  assert.equal(withNeedingYou(all, all).length, all.length);
});

test("a merged pull request stays while a follow-up is at work, then the follow-ups are sessions again", () => {
  const merged = (status: string) => tree([build(false), session("f", "After #72", "lead", { status })], "merged", {}, { doneAt: 0 });
  const busy = lead(merged("running"));
  assert.deepEqual(names(busy.pulls?.[0]?.follow), ["After #72"]);
  const done = lead(merged("idle"));
  assert.equal(done.pulls, undefined);
  assert.deepEqual(names(done.children), ["After #72"]);
});

test("a follow-up that is long idle leaves its moon", () => {
  const all = tree([build(false), session("f", "Review #72", "lead", { info: { updatedAt: new Date(0).toISOString() } })]);
  assert.equal(lead(dropIdle(all, 1000, 10_000)).pulls?.[0]?.follow, undefined);
});
