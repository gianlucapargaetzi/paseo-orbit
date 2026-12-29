import assert from "node:assert/strict";
import { test } from "node:test";
import { finished } from "../client/day.ts";

const node = (key: string, state: string, children: any[] = [], kind = "session") => ({ key, state, kind, children }) as any;

test("a star for each session that goes from working to idle", () => {
  const before = new Map();
  assert.equal(finished(before, [node("a", "idle"), node("b", "working", [node("c", "working")])]), 0);
  assert.equal(finished(before, [node("a", "idle"), node("b", "idle", [node("c", "waiting")])]), 1);
  assert.equal(finished(before, [node("b", "idle", [node("c", "idle")])]), 0);
});

test("subagents and closed sessions leave none", () => {
  const before = new Map();
  finished(before, [node("a", "working"), node("s", "working", [], "subagent")]);
  assert.equal(finished(before, [node("a", "inactive"), node("s", "idle", [], "subagent")]), 0);
});
