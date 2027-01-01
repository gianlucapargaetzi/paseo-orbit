// Issue #29, with the shape of the live agents it was seen on: two project leads, and under
// each a build session whose only content is its workflow, a done step and a running one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { layout } from "../client/layout.ts";
import { buildTree, workflowSteps, type Session } from "../client/model.ts";

/** `orbit.steps` as the helper writes it: `done` steps and then a running one. */
const metadata = (done: number) => ({
  "orbit.steps": Array.from({ length: done + 1 }, (_, i) => ({ id: `a${i}`, run: "wf", label: `step ${i}`, state: i < done ? "done" : "running", going: true })),
});
const session = (id: string, parentId: string | null, role: string | null, done?: number): Session => ({
  id,
  workspaceId: id,
  title: id,
  status: "idle",
  waiting: false,
  parentId,
  parentHost: null,
  role,
  subagents: done === undefined ? [] : workflowSteps(metadata(done), "idle"),
});

test("sessions with the same content are drawn the same way, whichever lead they are under", () => {
  const sessions = [
    session("director", null, "director"),
    session("skills", "director", "project-lead"),
    session("orbit", "director", "project-lead"),
    session("build-78", "skills", null, 1),
    session("build-28", "orbit", null, 1),
    session("build-29", "orbit", null, 1),
    session("build-26", "orbit", null, 3),
    // Finished builds, their runs over: nothing circles them, but they take room in this family.
    ...["build-25", "build-26-lines", "build-28-first", "build-26-first"].map((id) => session(id, "orbit", null)),
  ];
  const tree = buildTree([{ serverId: "h", label: "h", sessions, workspaces: [] }], "h");
  // A narrow view: the figure's least size, 200, times the share of it kept free.
  const out = layout(tree, { width: 440, height: 600, robot: 52, textSize: 10, textWidth: (text) => text.length * 8, now: 0, compact: true });
  const drawn = (id: string) => ({
    circle: out.runs.some((run) => run.owner === `h:${id}`),
    summarised: out.sums.some((sum) => sum.owner === `h:${id}` && sum.kind === "workflow"),
  });
  assert.deepEqual(drawn("build-28"), drawn("build-78"));
});

test("a workflow of one step is summarised along with the longer ones", () => {
  const sessions = [
    session("lead", null, "project-lead"),
    session("first-step", "lead", null, 0),
    ...["a", "b", "c", "d", "e", "f"].map((id) => session(id, "lead", null, 3)),
  ];
  const tree = buildTree([{ serverId: "h", label: "h", sessions, workspaces: [] }], "h");
  const out = layout(tree, { width: 440, height: 600, robot: 52, textSize: 10, textWidth: (text) => text.length * 8, now: 0, compact: true, summed: { subagents: true, tools: true, workflow: true } });
  const summarised = (id: string) => out.sums.some((sum) => sum.owner === `h:${id}` && sum.kind === "workflow");
  assert.equal(summarised("a"), true);
  assert.equal(summarised("first-step"), true);
});

test("equal sessions under two leads without a director have the same size", () => {
  const sessions = [
    session("skills", null, "project-lead"),
    session("orbit", null, "project-lead"),
    session("build-78", "skills", null, 1),
    session("build-28", "orbit", null, 1),
    // Five more under one lead only, which makes that family the crowded one.
    ...["a", "b", "c", "d", "e"].map((id) => session(id, "orbit", null)),
  ];
  const tree = buildTree([{ serverId: "h", label: "h", sessions, workspaces: [] }], "h");
  for (const on of [false, true]) {
    const summed = { subagents: on, tools: on, workflow: on };
    const { spots } = layout(tree, { width: 440, height: 600, robot: 52, textSize: 10, textWidth: (text) => text.length * 8, now: 0, compact: true, summed });
    assert.equal(spots.get("h:build-28")!.r, spots.get("h:build-78")!.r, `summed ${on}`);
  }
});
