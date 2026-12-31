import assert from "node:assert/strict";
import { test } from "node:test";
import { BURST_MS, dissolves, watchEnds } from "../client/pulls.ts";

const pull = (state: string, url = "u") => ({ url, state });

test("removed at once: a merge bursts and then goes, a closed one goes right away", () => {
  const see = watchEnds();
  assert.equal(see(pull("open"), 0, true).visible, true);
  assert.deepEqual(see(pull("merged"), 100, true), { visible: true, burst: 100 });
  assert.equal(see(pull("merged"), 100 + BURST_MS, true).visible, true);
  assert.equal(see(pull("merged"), 101 + BURST_MS, true).visible, false);
  see(pull("open", "c"), 0, true);
  assert.equal(see(pull("closed", "c"), 50, true).visible, true);
  assert.equal(see(pull("closed", "c"), 80, true).visible, false);
  assert.equal(see(pull("merged", "old"), 0, true).visible, false);
});

test("kept: an ended one stays visible", () => {
  const see = watchEnds();
  see(pull("open"), 0, false);
  assert.equal(see(pull("merged"), 1, false).visible, true);
  assert.equal(see(pull("merged"), 99_999, false).visible, true);
});

test("after its burst a merged one is not shown once more, when only the animation is wanted", () => {
  assert.equal(dissolves("merged", true), false);
  assert.equal(dissolves("merged", false), true);
  assert.equal(dissolves("closed", true), true);
  assert.equal(dissolves("open", false), false);
});

// The sidebar and the screen ask on their own, so one can lag behind the other.
test("an outdated open answer after the merge does not start the burst again", () => {
  const see = watchEnds();
  const pull = { url: "u", state: "open" };
  see(pull, 0, false);
  assert.equal(see({ ...pull, state: "merged" }, 100, false).burst, 100);
  see(pull, 200, false);
  assert.equal(see({ ...pull, state: "merged" }, 300, false).burst, 100);
});
