import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { readRun, readSteps } from "../helper/server/steps.ts";
import { buildTree, chain, dropFinished, hasSteps, needingYou, onlyActive, seats, workflowSteps } from "../client/model.ts";

const line = (o: object) => JSON.stringify(o);
const started = (agentId: string, label: string, key = label) => line({ type: "started", key, agentId, label, phase: "P" });
const result = (agentId: string) => line({ type: "result", agentId });
const summary = (states: Record<string, string>) =>
  JSON.stringify({ workflowProgress: Object.entries(states).map(([agentId, state]) => ({ type: "workflow_agent", agentId, state })) });
const states = (journal: string[], end: string | null = null) =>
  readRun(journal.join("\n"), end).map((s) => `${s.label}:${s.state}`);

test("a step runs until it has a result", () => {
  assert.deepEqual(states([started("1", "plan"), result("1"), started("2", "build")]), ["plan:done", "build:running"]);
});

test("the summary of an ended run marks failed steps", () => {
  assert.deepEqual(states([started("1", "plan"), started("2", "build")], summary({ "1": "done", "2": "error" })), ["plan:done", "build:failed"]);
});

test("a retried step replaces the attempt before it", () => {
  assert.deepEqual(states([started("1", "build"), started("2", "build")]), ["build:running"]);
});

test("a missing or unknown log gives no steps", async () => {
  assert.deepEqual(states(["not json", line({ type: "started" }), line({ other: 1 })], "also not json"), []);
  assert.deepEqual(await readSteps("/nonexistent"), []);
});

test("steps show under their session, which works while one runs", () => {
  const steps = [
    { id: "1", label: "plan", phase: "P", state: "failed" },
    { id: "2", label: "build", phase: "P", state: "running" },
  ];
  const subagents = workflowSteps({ "orbit.steps": steps }, "idle");
  const session = { id: "s", workspaceId: "w", title: "Build", status: "idle", waiting: false, parentId: null, parentHost: null, role: null, subagents };
  const tree = buildTree([{ serverId: "a", label: "box", sessions: [session], workspaces: [{ id: "w", name: "W", status: "done" }] }], "b");
  assert.equal(tree[0]!.state, "working");
  assert.deepEqual(tree[0]!.children.map((c) => [c.name, c.state]), [["plan", "error"], ["build", "working"]]);
  assert.equal(needingYou(tree).length, 0);
  assert.deepEqual(dropFinished(tree, new Map(), 0)[0]!.children.map((c) => c.name), ["build"]);
});

test("a closed session or odd metadata shows no running step", () => {
  assert.equal(workflowSteps({ "orbit.steps": [{ id: "1", label: "x", state: "running" }] }, "closed")[0]!.running, false);
  assert.deepEqual(workflowSteps({ "orbit.steps": "?" }, "idle"), []);
  assert.deepEqual(workflowSteps(null, "idle"), []);
});

test("a failure shows while the run is still going", () => {
  assert.deepEqual(states([started("1", "build"), line({ type: "failed", agentId: "1" }), started("2", "review")]), ["build:failed", "review:running"]);
});

test("finished steps stay until their run ends, then leave a few seconds later", () => {
  assert.equal(readRun(started("1", "plan"), null)[0]!.going, true);
  assert.equal(readRun(started("1", "plan"), summary({ "1": "done" }))[0]!.going, false);
  const tree = (going: boolean) => {
    const subagents = workflowSteps({ "orbit.steps": [{ id: "1", label: "plan", state: "done", going }] }, "idle");
    const session = { id: "s", workspaceId: "w", title: "Build", status: "idle", waiting: false, parentId: null, parentHost: null, role: null, subagents };
    return buildTree([{ serverId: "a", label: "box", sessions: [session], workspaces: [{ id: "w", name: "W", status: "done" }] }], "a");
  };
  const seen = new Map<string, number>();
  const left = (going: boolean, now: number) => dropFinished(tree(going), seen, now)[0]!.children.length;
  assert.equal(left(true, 0), 1);
  assert.equal(left(true, 600_000), 1);
  assert.equal(left(false, 603_000), 1);
  assert.equal(left(false, 604_000), 0);
  const [running] = tree(true);
  assert.equal(onlyActive([{ ...running!, state: "working" }])[0]!.children.length, 1);
});

test("the steps of one run are chained in start order", () => {
  const steps = ["a:1", "b:1", "c:2", "d:1"].map((s) => ({ id: s[0], label: s[0], run: s.slice(2), state: "done", going: true }));
  const children = buildTree(
    [{ serverId: "h", label: "box", workspaces: [], sessions: [{ id: "s", workspaceId: null, title: "B", status: "idle", waiting: false, parentId: null, parentHost: null, role: null, subagents: [{ id: "x", label: "x", running: true }, ...workflowSteps({ "orbit.steps": steps }, "idle")] }] }],
    "h",
  )[0]!.children;
  assert.deepEqual(chain(children).map(([from, to]) => from.name + to.name), ["ab", "bd"]);
});

test("steps sit close together, others share the rest of the ring", () => {
  const node = (step: boolean) => ({ step }) as any;
  assert.deepEqual(seats([node(false), node(false)], 0.5), [0, Math.PI]);
  assert.deepEqual(seats([node(true), node(true), node(true)], 0.5), [0, 0.5, 1]);
  const [other, first, second] = seats([node(false), node(true), node(true)], 0.5);
  assert.equal(second! - first!, 0.5);
  assert.equal(other, 0.5 + (Math.PI * 2 - 0.5) / 2);
  const many = seats(Array.from({ length: 20 }, () => node(true)), 0.5);
  assert.ok(many[19]! < Math.PI * 2);
});

test("the running run and then the newest survive the cap, whatever the folders are called", async () => {
  const session = await mkdtemp(path.join(tmpdir(), "orbit-steps-"));
  const write = async (run: string, count: number, ended: boolean) => {
    const folder = path.join(session, "subagents", "workflows", run);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "journal.jsonl"), Array.from({ length: count }, (_, i) => started(`${run}-${i}`, `${run}-${i}`)).join("\n"));
    await mkdir(path.join(session, "workflows"), { recursive: true });
    if (ended) await writeFile(path.join(session, "workflows", `${run}.json`), summary({}));
    await new Promise((done) => setTimeout(done, 20));
  };
  await write("wf_running", 9, false);
  await write("wf_zz_old", 30, true);
  await write("wf_aa_new", 2, true);
  const steps = await readSteps(session);
  assert.equal(steps.length, 30);
  assert.deepEqual([...new Set(steps.map((s) => s.run))], ["wf_zz_old", "wf_aa_new", "wf_running"]);
  // A run that was cut off leaves no summary; it is over once its session closed.
  const cut = new Map([["wf_running", Date.now()]]);
  assert.ok((await readSteps(session, cut)).every((s) => !s.going && s.state !== "running"));
  const later = new Date(Date.now() + 60_000);
  await utimes(path.join(session, "subagents", "workflows", "wf_running", "journal.jsonl"), later, later);
  assert.ok((await readSteps(session, cut)).some((s) => s.going && s.state === "running"));
  await rm(session, { recursive: true });
});

test("steps are found however deep their session sits, and an errored session runs none", () => {
  const node = (children: any[] = [], step = false) => ({ step, children }) as any;
  assert.ok(hasSteps(node([node([node([], true)])])));
  assert.ok(!hasSteps(node([node([node()])])));
  assert.equal(workflowSteps({ "orbit.steps": [{ id: "1", label: "x", state: "running", going: true }] }, "error")[0]!.running, false);
});

test("a resumed run is running again, although the end record of the last attempt is still there", async () => {
  const session = await mkdtemp(path.join(tmpdir(), "orbit-steps-"));
  const journal = path.join(session, "subagents", "workflows", "wf_1", "journal.jsonl");
  await mkdir(path.dirname(journal), { recursive: true });
  await mkdir(path.join(session, "workflows"), { recursive: true });
  await writeFile(journal, started("1", "tdd"));
  await writeFile(path.join(session, "workflows", "wf_1.json"), summary({ "1": "error" }));
  assert.equal((await readSteps(session))[0]!.going, false);
  const later = new Date(Date.now() + 60_000);
  await utimes(journal, later, later);
  assert.deepEqual((await readSteps(session)).map((s) => [s.state, s.going]), [["running", true]]);
  await rm(session, { recursive: true });
});

test("a long step name is cut short", () => {
  const [step] = workflowSteps({ "orbit.steps": [{ id: "1", label: 'verify the slice "Slice 1: show the number"' }] }, "idle");
  assert.equal(step!.label, 'verify the slice "Slice…');
});
