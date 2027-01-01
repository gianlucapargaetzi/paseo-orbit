// Issue #42: a build's ring goes with its merge, but not before the burst could play.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dropMerged, type Fate, type Node, PARTING_MS } from "../client/model.ts";

const build = (state: "open" | "merged"): Node => ({
  key: "h:b",
  name: "Build #2",
  kind: "session",
  state: "idle",
  role: null,
  project: "shop",
  host: null,
  open: { serverId: "h" },
  children: [],
  issue: 2,
  pulls: [{ number: 2, title: "t", state, checks: "none", url: "u" }],
});

/** Whether the ring of a build, open until now, is still there at each of these moments after its merge. */
function ring() {
  const fates = new Map<string, Fate>();
  const parting = new Map<string, number | null>();
  dropMerged([build("open")], fates, { now: 0, parting });
  return (now: number, hidden = false) => dropMerged([build("merged")], fates, { now, parting, hidden }).length === 1;
}

test("a merged build's ring stays for its burst and then goes", () => {
  const there = ring();
  assert.equal(there(1000), true);
  assert.equal(there(999 + PARTING_MS), true);
  assert.equal(there(1000 + PARTING_MS), false);
});

test("the time of a ring starts only once the app is in sight", () => {
  const there = ring();
  assert.equal(there(1000, true), true);
  assert.equal(there(900_000, true), true);
  assert.equal(there(900_000), true);
  assert.equal(there(900_000 + PARTING_MS), false);
});
