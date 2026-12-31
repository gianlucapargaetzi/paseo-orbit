import assert from "node:assert/strict";
import { test } from "node:test";
import { current, latest, repoOf, toPull } from "../server/pulls.ts";

test("a remote address names its repository", () => {
  for (const remote of ["git@github.com:me/shop.git", "https://github.com/me/shop", "https://x@github.com/me/shop.git"])
    assert.equal(repoOf(remote), "github.com/me/shop");
  assert.equal(repoOf("/srv/git/shop"), null);
});

test("merged and closed count for today only, and a failed check wins", () => {
  const midnight = Date.parse("2026-01-02T00:00:00Z");
  assert.ok(current({ state: "OPEN" }, midnight));
  assert.ok(current({ state: "MERGED", mergedAt: "2026-01-02T10:00:00Z" }, midnight));
  assert.ok(!current({ state: "CLOSED", closedAt: "2026-01-01T10:00:00Z" }, midnight));
  const pull = toPull("r", { state: "OPEN", isDraft: true, statusCheckRollup: [{ conclusion: "SUCCESS" }, { conclusion: "FAILURE" }] });
  assert.deepEqual([pull.state, pull.checks], ["draft", "failure"]);
});

test("a pull request merged between the two questions is listed once, as merged", () => {
  const open = [{ number: 60, state: "OPEN" }, { number: 61, state: "OPEN" }];
  const closed = [{ number: 60, state: "MERGED" }, { number: 59, state: "MERGED" }];
  assert.deepEqual(latest(open, closed).map((p) => `${p.number} ${p.state}`), ["60 MERGED", "61 OPEN", "59 MERGED"]);
});
