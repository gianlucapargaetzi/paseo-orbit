import assert from "node:assert/strict";
import { test } from "node:test";
import { serviceOf, servicesInUse, TOOL_LINGER_MS } from "../client/tools.ts";

test("only external services are named", () => {
  assert.equal(serviceOf("mcp__plugin_playwright_playwright__browser_click"), "Browser");
  assert.equal(serviceOf("mcp__claude_ai_Microsoft_365__outlook_email_search"), "Microsoft 365");
  assert.equal(serviceOf("mcp__claude_ai_Notion__notion-fetch"), "Notion");
  assert.equal(serviceOf("mcp__paseo__create_agent"), null);
  assert.equal(serviceOf("Bash"), null);
});

test("a service stays a moment after its call, and a cut off call does not hold it", () => {
  const calls = [
    { service: "Notion", running: true },
    { service: "Browser", running: false, ended: 1000 },
    { service: "Strava", running: false },
  ];
  assert.deepEqual(servicesInUse(calls, true, 2000), ["Browser", "Notion"]);
  assert.deepEqual(servicesInUse(calls, false, 1000 + TOOL_LINGER_MS), []);
});
