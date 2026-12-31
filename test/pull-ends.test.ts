import assert from "node:assert/strict";
import { test } from "node:test";
import { BURST_MS, dissolves, watchEnds, placed } from "../client/pulls.ts";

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

test("pull requests keep their places when one is merged, and open ones are shown first", () => {
  const pull = (number: number, state = "open") => ({ number, state });
  const numbers = (pulls: { number?: number }[]) => pulls.map((p) => p.number);
  assert.deepEqual(numbers(placed([pull(1), pull(3), pull(2)])), [3, 2, 1]);
  assert.deepEqual(numbers(placed([pull(1), pull(3, "merged"), pull(2)])), [3, 2, 1]);
  // Only four fit: a merged one gives way to the open ones.
  assert.deepEqual(numbers(placed([pull(1), pull(5, "merged"), pull(2), pull(3), pull(4, "draft")])), [4, 3, 2, 1]);
});

test("pull requests with equal numbers from two repositories keep their places", () => {
  const pull = (repo: string, state = "open") => ({ number: 3, state, url: `https://github.com/o/${repo}/pull/3` });
  const urls = (pulls: { url?: string }[]) => pulls.map((p) => p.url);
  const [a, b] = [pull("a"), pull("b")];
  assert.deepEqual(urls(placed([b, a])), urls(placed([a, b])));
  assert.deepEqual(urls(placed([b, pull("a", "merged")])), urls(placed([a, b])));
  // Five for four places: the same one of the two gets the last, whatever the order.
  const full = [4, 5, 6].map((number) => ({ number, state: "open", url: `u${number}` }));
  assert.deepEqual(urls(placed([...full, b, a])), urls(placed([a, b, ...full])));
});
