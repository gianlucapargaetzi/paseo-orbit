import assert from "node:assert/strict";
import { test } from "node:test";
import { buildTree, dropDonePulls, dropIdle, dropMerged, type Fate, type HostData, type Node, onlyActive, type Session } from "../client/model.ts";
import { withFates } from "../client/opened.ts";
import type { RepoPull } from "../shared/pulls.ts";

const HOUR = 3_600_000;
const NOW = Date.parse("2026-03-10T12:00:00Z");
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * HOUR).toISOString();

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
  info: { createdAt: at(100), updatedAt: at(50) },
  ...over,
});
/** A build of a workflow, whose one step is long over: it has a ring. */
const build = (id: string, issue: number, over: Partial<Session> = {}) =>
  session(id, { parentId: "lead", title: `Build #${issue}`, subagents: [{ id: "step:0", label: "s", running: false, step: true }], ...over });
const pull = (state: string, over: Partial<RepoPull> = {}): RepoPull => ({
  repo: "github.com/me/shop",
  number: 40,
  title: "t",
  state,
  checks: "none",
  url: "u40",
  branch: "feat/31-save",
  doneAt: state === "merged" || state === "closed" ? NOW - 40 * HOUR : undefined,
  ...over,
});
function host(sessions: Session[], github: { pulls?: RepoPull[]; ended?: RepoPull[] } = {}): HostData {
  const all = [session("lead", { role: "project-lead" }), ...sessions];
  return {
    serverId: "h",
    label: "h",
    sessions: all,
    // Named unlike the issue, as a build's own workspace is.
    workspaces: all.map((s) => ({ id: s.workspaceId!, name: `desk ${s.id}`, status: "done", project: "shop" })),
    ...github,
  };
}
const keys = (nodes: readonly Node[]): string[] =>
  nodes.flatMap((n) => [...(n.kind === "subagent" ? [] : [n.key.slice(2)]), ...keys(n.children)]);
/** What is left after an hour's "Hide when idle for". */
const shown = (data: HostData, fates = new Map<string, Fate>()) =>
  keys(dropIdle(dropMerged(buildTree([data], "h"), fates), HOUR, NOW));

test("a finished ring stays while its pull request is open, however long it was idle", () => {
  assert.deepEqual(shown(host([build("b", 31)], { pulls: [pull("open")] })), ["lead", "b"]);
  assert.deepEqual(shown(host([build("b", 31)], { pulls: [pull("draft")] })), ["lead", "b"]);
});

test("a finished ring goes once its pull request is merged, an unread answer or not", () => {
  const data = host([build("b", 31, { unread: true })], { pulls: [pull("merged", { doneAt: NOW })] });
  assert.deepEqual(shown(data), ["lead"]);
});

test("a ring merged days ago, before Orbit was opened, does not come back", () => {
  const data = host([build("b", 31, { unread: true })], { ended: [pull("merged")] });
  assert.deepEqual(shown(data), ["lead"]);
});

test("a ring that went with its merge stays gone when GitHub no longer lists it", () => {
  const fates = new Map<string, Fate>();
  const sessions = [build("b", 31, { unread: true })];
  shown(host(sessions, { pulls: [pull("merged")] }), fates);
  assert.deepEqual(shown(host(sessions), fates), ["lead"]);
});

test("GitHub not answering takes no ring away, also with inactive ones hidden", () => {
  const fates = new Map<string, Fate>();
  const sessions = [build("b", 31, { status: "closed" })];
  shown(host(sessions, { pulls: [pull("open")] }), fates);
  const tree = dropMerged(buildTree([host(sessions)], "h"), fates);
  assert.deepEqual(keys(dropIdle(onlyActive(tree, true), HOUR, NOW)), ["lead", "b"]);
});

test("without a pull request, or with one closed unmerged, a ring follows the idle setting", () => {
  assert.deepEqual(shown(host([build("b", 31)])), ["lead"]);
  assert.deepEqual(shown(host([build("b", 31, { info: { updatedAt: at(0.5) } })])), ["lead", "b"]);
  const fates = new Map<string, Fate>();
  shown(host([build("b", 31)], { pulls: [pull("open")] }), fates);
  assert.deepEqual(shown(host([build("b", 31)], { ended: [pull("closed")] }), fates), ["lead"]);
  // Closed and no longer listed: the earlier "open" is not held on to.
  assert.deepEqual(shown(host([build("b", 31)]), fates), ["lead"]);
});

test("a build still at work, waiting or failed stays after the merge", () => {
  for (const over of [{ status: "running" }, { waiting: true }, { status: "error" }])
    assert.deepEqual(shown(host([build("b", 31, over)], { pulls: [pull("merged")] })), ["lead", "b"]);
});

test("what a merged build started itself stays", () => {
  const review = session("r", { parentId: "b", unread: true });
  assert.deepEqual(shown(host([build("b", 31), review], { pulls: [pull("merged")] })), ["lead", "r"]);
});

test("a ring shared by retries is held and taken away as one", () => {
  const retries = [build("b1", 31, { created: ["u40"] }), build("b2", 31)];
  assert.deepEqual(shown(host(retries, { pulls: [pull("open", { branch: "feat/x" })] })), ["lead", "b2", "b1"]);
  assert.deepEqual(shown(host(retries, { ended: [pull("merged", { branch: "feat/x" })] })), ["lead"]);
});

test("a build started after the merge is not taken by it", () => {
  const again = build("b2", 31, { info: { createdAt: at(1), updatedAt: at(0.5) } });
  assert.deepEqual(shown(host([build("b1", 31), again], { ended: [pull("merged")] })), ["lead", "b2"]);
});

test("a chat is not taken away by the merge of the pull request it opened", () => {
  const chat = session("c", { parentId: "lead", created: ["u40"], unread: true });
  assert.deepEqual(shown(host([chat], { pulls: [pull("merged")] })), ["lead", "c"]);
});

// Issue #60: without workflow steps a done build is its pull request, round its lead.
const plain = (id: string, issue: number) => build(id, issue, { subagents: [], created: ["u40"] });
const leadPulls = (tree: readonly Node[]) => tree.find((n) => n.key === "h:lead")!.pulls?.map((p) => p.state);

test("a done plain build's merged pull request stays round its lead for the keep-merged time", () => {
  const fates = new Map<string, Fate>();
  const open = dropMerged(buildTree([host([plain("b", 31)], { pulls: [pull("open")] })], "h"), fates);
  assert.deepEqual([keys(open), leadPulls(open)], [["lead"], ["open"]]);
  const parting = new Map<string, number | null>();
  /** As the views build it. */
  const merged = (now: number) => {
    const tree = buildTree([host([plain("b", 31)], { pulls: [pull("merged", { doneAt: NOW })] })], "h");
    return dropDonePulls(dropMerged(tree, fates, { now, keep: HOUR, parting, hidden: false }), HOUR, now);
  };
  for (const later of [0, HOUR - 1]) assert.deepEqual([keys(merged(NOW + later)), leadPulls(merged(NOW + later))], [["lead"], ["merged"]]);
  assert.deepEqual([keys(merged(NOW + HOUR)), leadPulls(merged(NOW + HOUR))], [["lead"], undefined]);
  // GitHub no longer lists it: no ring comes back.
  assert.deepEqual(keys(dropMerged(buildTree([host([plain("b", 31)])], "h"), fates)), ["lead"]);
});

test("what a merged plain build started itself stays, its pull request round the lead", () => {
  const review = session("r", { parentId: "b", unread: true });
  const tree = dropMerged(buildTree([host([plain("b", 31), review], { pulls: [pull("merged", { doneAt: NOW })] })], "h"), new Map(), { now: NOW + HOUR });
  assert.deepEqual([keys(tree), leadPulls(tree)], [["lead", "r"], ["merged"]]);
});

test("what became of a build is kept on this device", () => {
  const stored = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) },
  };
  withFates((fates) => fates.set("h:b", "merged"));
  assert.deepEqual([...stored.values()], ['[["h:b","merged"]]']);
  delete (globalThis as any).window;
});
