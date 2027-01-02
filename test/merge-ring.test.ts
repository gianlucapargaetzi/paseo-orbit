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
  // With workflow steps: a plain build has no ring.
  stepped: true,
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

test("a merge past the keep time has no diamond to burst, so its ring goes at once", () => {
  const fates = new Map<string, Fate>([["h:b", "open"]]);
  const old = { ...build("merged"), pulls: [{ ...build("merged").pulls![0], doneAt: 1000 }] };
  assert.equal(dropMerged([old], fates, { now: 61_000, keep: 60_000, parting: new Map() }).length, 0);
});

test("a ring waiting for the app to be in sight goes at once if the keep time ran out meanwhile", () => {
  const fates = new Map<string, Fate>([["h:b", "open"]]);
  const parting = new Map<string, number | null>();
  const merged = { ...build("merged"), pulls: [{ ...build("merged").pulls![0], doneAt: 1000 }] };
  assert.equal(dropMerged([merged], fates, { now: 2000, keep: 60_000, parting, hidden: true }).length, 1);
  assert.equal(dropMerged([merged], fates, { now: 900_000, keep: 60_000, parting, hidden: false }).length, 0);
});
