import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_SETTINGS, orbitSettings } from "../shared/settings.ts";

const toggles = (values: Record<string, unknown>) => [values.summariseSubagents, values.summariseTools, values.summariseWorkflow];

/** What the host does with values stored under version 1: migrate, then the schema. */
const update = async (stored: unknown) => orbitSettings.schema.parse(await orbitSettings.migrate!(stored, 1));

test("a fresh install summarises nothing", () => {
  assert.deepEqual(toggles(DEFAULT_SETTINGS), [false, false, false]);
});

// The host calls `migrate` only for values stored under a lower version.
test("the settings have a version above 1, so stored values are migrated", () => {
  assert.equal(orbitSettings.version, 2);
});

test("stored summarising toggles are switched off by the update, whichever were on", async () => {
  for (let bits = 1; bits < 8; bits++) {
    const stored = { summariseSubagents: !!(bits & 1), summariseTools: !!(bits & 2), summariseWorkflow: !!(bits & 4) };
    assert.deepEqual(toggles(await update(stored)), [false, false, false], JSON.stringify(stored));
  }
});

test("the update keeps every other stored value", async () => {
  const stored = {
    keepMerged: "15", hideIdle: "5", tools: false, perMachine: true, sparks: false, flicker: false, pullRequests: false,
    hoverModel: false, hoverContext: false, hoverAge: false, hoverLastMessage: true, hoverCost: true,
  };
  const values = await update({ ...stored, summariseSubagents: true, summariseTools: true, summariseWorkflow: true });
  assert.deepEqual(values, { ...stored, summariseSubagents: false, summariseTools: false, summariseWorkflow: false });
});

test("partial and empty stored values are updated too", async () => {
  assert.deepEqual(await update({}), DEFAULT_SETTINGS);
  assert.deepEqual(await update({ hideIdle: "5", summariseTools: true }), { ...DEFAULT_SETTINGS, hideIdle: "5" });
});

test("a toggle switched on is remembered", () => {
  const values = orbitSettings.schema.parse({ summariseTools: true });
  assert.deepEqual(toggles(values), [false, true, false]);
});
