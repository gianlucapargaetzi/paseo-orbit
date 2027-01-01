// Issue #42: Paseo knows of a merge made with its button before the kept list does. The real
// server code with a real repository; only `gh` is made up.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock, test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

test("a list that still calls a merged one open is asked again before its time", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "orbit-"));
  const saved = process.env.PATH;
  t.after(async () => {
    process.env.PATH = saved;
    mock.timers.reset();
    await rm(dir, { recursive: true, force: true });
  });
  const url = "https://github.com/me/shop/pull/1";
  const answer = async (state: "OPEN" | "MERGED") => {
    const raw = { number: 1, title: "t", state, url, headRefName: "fix/1-x", mergedAt: state === "MERGED" ? new Date().toISOString() : null };
    const [open, closed] = state === "OPEN" ? [[raw], []] : [[], [raw]];
    const gh = `#!/bin/sh\ncase "$*" in *"--state open"*) echo '${JSON.stringify(open)}';; *) echo '${JSON.stringify(closed)}';; esac\n`;
    await writeFile(path.join(dir, "gh"), gh);
    await chmod(path.join(dir, "gh"), 0o755);
  };
  execFileSync("git", ["init", "-q", dir]);
  execFileSync("git", ["-C", dir, "remote", "add", "origin", "https://github.com/me/shop.git"]);
  process.env.PATH = `${dir}:${saved}`;
  const out = await build({ entryPoints: [fileURLToPath(new URL("../server/pulls.ts", import.meta.url))], bundle: true, platform: "node", format: "esm", write: false });
  const { listPulls } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0]!.text)}`);
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const state = async (merged?: string[]) => (await listPulls({ directories: [dir], merged })).pulls[0]?.state;

  await answer("OPEN");
  assert.equal(await state(), "open");
  await answer("MERGED");
  mock.timers.tick(6000);
  assert.equal(await state(), "open");
  // The new answer arrives with a following request.
  let seen = await state([url]);
  for (let i = 0; i < 100 && seen !== "merged"; i++) {
    await new Promise((done) => setTimeout(done, 50));
    seen = await state([url]);
  }
  assert.equal(seen, "merged");
});
