import assert from "node:assert/strict";
import { test } from "node:test";
import { orbitSettings } from "../shared/settings.ts";

test("values stored before the summarising toggles still load, with all three on", () => {
  const stored = { keepMerged: "15", hideIdle: "5", tools: false, perMachine: true };
  const values = orbitSettings.schema.parse(stored);
  assert.deepEqual(values, { ...values, ...stored, summariseSubagents: true, summariseTools: true, summariseWorkflow: true });
});

test("a toggle switched off is remembered", () => {
  const values = orbitSettings.schema.parse({ summariseTools: false });
  assert.deepEqual([values.summariseSubagents, values.summariseTools, values.summariseWorkflow], [true, false, true]);
});
