import assert from "node:assert/strict";
import { test } from "node:test";
import { layout, type Memory } from "../client/layout.ts";

const node = (key: string, children: any[] = [], kind = "session") => ({ key, name: key, kind, children }) as any;
const input = { width: 760, height: 600, robot: 60, textSize: 12, textWidth: (t: string) => t.length * 8, now: 0 };
const FRAME = 16;

/** Where `key` is frame by frame as the scene goes from one set of bodies to the next; time stands still, so only rearranging moves it. */
function track(key: string, ...stages: [bodies: any[], frames: number][]) {
  const memory: Memory = { ks: new Map(), offsets: new Map(), levels: new Map(), cast: "" };
  return stages.flatMap(([bodies, frames]) =>
    Array.from({ length: frames }, () => layout(bodies, { ...input, memory, elapsed: FRAME }).spots.get(key)!),
  );
}
const steps = (path: { x: number; y: number }[]) => path.slice(1).map((p, i) => Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y));

/** Soft start, no sudden change of pace, at rest in the right place after a while but not at once. */
function glides(key: string, before: any[], ...after: [bodies: any[], frames: number][]) {
  const path = track(key, [before, 2], ...after);
  const moved = steps(path);
  const end = layout(after.at(-1)![0], input).spots.get(key)!;
  const far = Math.hypot(end.x - path[0]!.x, end.y - path[0]!.y);
  const top = Math.max(...moved);
  assert.ok(far > 20, "it has somewhere to go");
  assert.ok(moved[1]! < top / 4, `starts at ${moved[1]} of ${top}`);
  for (let i = 1; i < moved.length; i++) assert.ok(Math.abs(moved[i]! - moved[i - 1]!) < top / 4, `jerk at frame ${i}`);
  assert.ok(Math.hypot(path[20]!.x - end.x, path[20]!.y - end.y) > 5, "still on its way after a third of a second");
  assert.ok(moved.at(-1)! < 0.1 && Math.hypot(path.at(-1)!.x - end.x, path.at(-1)!.y - end.y) < 0.5, "arrived");
}

const [a, b, c, d] = ["a", "b", "c", "d"].map((key) => node(key));

test("shapes glide when one leaves, also when another follows on the way", () => {
  glides("c", [a, b, c, d], [[b, c, d], 180]);
  glides("c", [a, b, c, d], [[b, c, d], 15], [[c, d], 180]);
});

test("a session left alone by its workspace or its lead's other sessions glides too", () => {
  glides("one", [node("ws", [node("one"), node("two")], "workspace"), a], [[node("ws", [node("one")], "workspace"), a], 180]);
  glides("x", [node("lead", [node("x"), node("y")]), a], [[node("lead", [node("x")]), a], 180]);
});
