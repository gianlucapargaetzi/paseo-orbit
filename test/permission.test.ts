import assert from "node:assert/strict";
import { test } from "node:test";
import { allAnswered, answersOf, questionsOf, subjectOf } from "../client/permission.ts";

const questions = questionsOf({
  questions: [
    { header: "Links", question: "Remove them?", options: [{ label: "Yes" }, { label: "No" }] },
    { header: "Also", question: "What else?", options: [{ label: "Docs" }, { label: "Tests" }], multiSelect: true },
  ],
});

test("answers are keyed by header and by question", () => {
  const choices = [{ picked: [1], other: "" }, { picked: [0, 1], other: "CI" }];
  assert.deepEqual(answersOf(questions, choices), {
    Links: "No",
    "Remove them?": "No",
    Also: "Docs, Tests, CI",
    "What else?": "Docs, Tests, CI",
  });
  assert.equal(allAnswered(questions, choices), true);
  assert.equal(allAnswered(questions, [choices[0]]), false);
});

test("a request shows its command or file", () => {
  assert.equal(subjectOf({ input: { command: "make test" } }), "make test");
  assert.equal(subjectOf({ detail: { filePath: "/a.ts" }, input: {} }), "/a.ts");
});
