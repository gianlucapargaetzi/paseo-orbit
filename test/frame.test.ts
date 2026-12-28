import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { frameModule } from "../scripts/frame.mjs";

test("the phone page matches the drawing code", async () => {
  const built = await readFile(new URL("../client/vendor/frame.js", import.meta.url), "utf8");
  assert.ok(built === (await frameModule()), "run `npm run frame`");
});
