import assert from "node:assert/strict";
import { test } from "node:test";
import { readOpened } from "../helper/server/steps.ts";
import { createdBy } from "../shared/created.ts";

const shell = (command: string, output: string) => ({ type: "tool_call", name: "Bash", detail: { type: "shell", command, output } });
const url = "https://github.com/me/shop/pull/7";

test("only an opened pull request counts, not one that is mentioned", () => {
  assert.deepEqual(createdBy(shell("cd x && git push; gh pr create --fill", `check=0\n${url}\nOPEN`)), [url]);
  assert.deepEqual(createdBy(shell("GH_HOST=github.com gh pr create --fill", url)), [url]);
  assert.deepEqual(createdBy(shell("gh pr view 7", url)), []);
  assert.deepEqual(createdBy(shell('grep -r "gh pr create" .', url)), []);
  assert.deepEqual(createdBy(shell("gh pr create", `see ${url} for the old one`)), []);
  assert.deepEqual(createdBy({ type: "assistant_message", text: url }), []);
});

test("a workflow's journal names what its steps opened", () => {
  const lines = [{ type: "started" }, { type: "result", result: { url } }, { type: "result", result: { url: "https://github.com/me/shop/issues/1" } }];
  assert.deepEqual(readOpened(lines.map((line) => JSON.stringify(line)).join("\n") + "\nbroken"), [url]);
});
