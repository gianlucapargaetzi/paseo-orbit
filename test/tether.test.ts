// The user saw the line from a lead to the director jump while the bodies move.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { Shows } from "../client/mail.ts";

const out = await build({ entryPoints: [fileURLToPath(new URL("../client/mail.web.ts", import.meta.url))], bundle: true, format: "esm", write: false });
const { drawMail } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0]!.text)}`);

/** The points of the one line drawn in a frame. */
function recorder() {
  const points: { x: number; y: number }[] = [];
  const gradient = { addColorStop() {} };
  const ctx = new Proxy({} as any, {
    get: (own, name) =>
      name in own ? own[name]
      : name === "createRadialGradient" ? () => gradient
      : name === "moveTo" ? (x: number, y: number) => points.length || points.push({ x, y })
      : name === "lineTo" ? (x: number, y: number) => points.push({ x, y })
      : () => {},
  });
  return { ctx, points };
}
const shows: Shows = { flights: [], dissolves: [], tethers: [{ lead: "a", director: "d", color: "1,2,3", age: 1e9 }] };
const middle = { x: 500, y: 400 };
const director = { x: 800, y: 400, r: 20 };

test("the tether stays on both ends and never jumps while the lead goes round", () => {
  const turns = new Map();
  let before: { x: number; y: number }[] = [];
  // Twice round in each direction, a frame every 16 ms.
  for (let i = 0; i <= 4000; i++) {
    const angle = 0.3 + (i <= 2000 ? i : 4000 - i) * ((4 * Math.PI) / 2000);
    const lead = { x: middle.x + Math.cos(angle) * 300, y: middle.y + Math.sin(angle) * 250, r: 20 };
    const { ctx, points } = recorder();
    drawMail(ctx, shows, new Map([["a", lead], ["d", director]]), middle, 800, i * 16, turns);
    const first = points[0]!, end = points.at(-1)!;
    assert.ok(Math.hypot(first.x - lead.x, first.y - lead.y) < 1, `off the lead in frame ${i}`);
    assert.ok(Math.hypot(end.x - director.x, end.y - director.y) < 1, `off the director in frame ${i}`);
    if (before.length)
      for (const k of [0.25, 0.5, 0.75]) {
        const at = Math.round(k * (points.length - 1));
        const moved = Math.hypot(points[at]!.x - before[at]!.x, points[at]!.y - before[at]!.y);
        assert.ok(moved < 30, `the line jumped ${moved.toFixed(0)} px in frame ${i}`);
      }
    before = points;
  }
});
