// Issue #58: one project lead per project, decided in the drawing itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../client/layout.ts";
import { buildTree, type HostData, type Node, type Session, sidebarShapes } from "../client/model.ts";

const session = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  workspaceId: id,
  title: id,
  status: "idle",
  waiting: false,
  parentId: null,
  parentHost: null,
  role: null,
  subagents: [],
  ...over,
});
const host = (serverId: string, sessions: Session[], projects: Record<string, string> = {}): HostData => ({
  serverId,
  label: serverId,
  sessions,
  workspaces: [...new Set(sessions.map((s) => s.workspaceId!))].map((id) => ({ id, name: id, status: "done", project: projects[id] })),
});
const lead = (id: string, day: number, over: Partial<Session> = {}) =>
  session(id, { role: "project-lead", scope: "me/shop", info: { createdAt: `2026-01-0${day}T00:00:00Z` }, ...over });
const under = (parentId: string, id: string, over: Partial<Session> = {}) => session(id, { parentId, ...over });
/** The tree as names, one with sessions under it as its name and theirs. */
const shape = (nodes: readonly Node[]): unknown[] =>
  nodes.map((n) => (n.children.length ? [n.name, ...shape(n.children)] : n.name));
const find = (nodes: readonly Node[], name: string): Node | undefined =>
  nodes.map((n) => (n.name === name ? n : find(n.children, name))).find(Boolean);

test("a replaced, closed lead is not drawn, and what it started circles the new one", () => {
  const sessions = [lead("old", 1, { status: "closed" }), lead("new", 2), under("old", "kid"), under("old", "b", { title: "Build #5" })];
  const tree = buildTree([host("a", sessions)], "a");
  assert.deepEqual(shape(tree), [["new", "kid", "b"]]);
  assert.equal(find(tree, "b")!.issue, 5);
});

test("an old lead on another host, with the orbit's labels, is replaced too", () => {
  const old = host("b", [lead("old", 1, { status: "closed" })]);
  const kid = session("kid", { parentId: "old", parentHost: "b" });
  const tree = buildTree([host("a", [lead("new", 2)]), old, host("c", [kid])], "a");
  assert.deepEqual(shape(tree), [["new", "kid"]]);
});

test("a live lead comes before a newer closed one", () => {
  const tree = buildTree([host("a", [lead("live", 1), lead("gone", 2, { status: "closed" })])], "a");
  assert.deepEqual(shape(tree), ["live"]);
});

test("a replaced lead that is still open circles the new one as an ordinary session", () => {
  const sessions = [lead("old", 1, { status: "running" }), lead("new", 2), under("old", "kid")];
  const tree = buildTree([host("a", sessions)], "a");
  assert.deepEqual(shape(tree), [["new", "kid", "old"]]);
  const old = find(tree, "old")!;
  assert.deepEqual([old.role, old.badge], [null, undefined]);
  assert.equal(find(tree, "new")!.waitingFor, undefined);
});

test("a replaced, closed lead that is unread or waits for you stays, as an ordinary session", () => {
  for (const over of [{ unread: true }, { waiting: true }]) {
    const tree = buildTree([host("a", [lead("old", 1, { status: "closed", ...over }), lead("new", 2)])], "a");
    assert.deepEqual(shape(tree), [["new", "old"]]);
    assert.equal(find(tree, "old")!.badge, undefined);
  }
});

test("a new lead the old one started stands on its own, and the old one circles it", () => {
  const between = under("old", "helper");
  const sessions = [lead("old", 1), under("helper", "new", lead("new", 2)), between];
  assert.deepEqual(shape(buildTree([host("a", sessions)], "a")), [["new", "helper", "old"]]);
});

test("the project is the one the scope names, else that of the workspace, and each keeps its lead", () => {
  const sessions = [lead("one", 1, { scope: null }), lead("two", 2), lead("docs", 3, { scope: "me/docs" })];
  const tree = buildTree([host("a", sessions, { one: "shop", two: "setup", docs: "setup" })], "a");
  assert.deepEqual(shape(tree), ["docs", ["two", "one"]]);
});

test("the director's mail goes to the new lead only", () => {
  const director = session("d", {
    role: "director",
    waiting: true,
    pending: [{ kind: "question", input: { questions: [{ header: "shop", question: "Ship it?" }] } }],
    sent: [{ id: "m1", to: "old", at: 1 }, { id: "m2", to: "new", at: 2 }],
  });
  const tree = buildTree([host("a", [director, lead("old", 1, { status: "running" }), lead("new", 2)])], "a");
  const mail = find(tree, "d")!.mail!;
  assert.deepEqual(mail.asking.map((a) => a.to), ["a:new"]);
  assert.deepEqual(mail.sent.map((s) => s.id), ["m2"]);
});

test("a lead's child session without workflow steps is one shape round it, without a ring", () => {
  const sessions = [lead("lead", 1, { status: "running" }), under("lead", "kid", { status: "running" })];
  const { bodies } = sidebarShapes(buildTree([host("a", sessions)], "a"), 180_000, 0, Date.now());
  assert.deepEqual(shape(bodies), [["lead", "kid"]]);
  const { spots, builds, runs, sums } = layout(bodies, { width: 760, height: 600, robot: 60, now: 0 });
  assert.deepEqual([...spots.keys()].sort(), ["a:kid", "a:lead"]);
  assert.deepEqual([builds, runs, sums], [[], [], []]);
});
