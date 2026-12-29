import assert from "node:assert/strict";
import { test } from "node:test";
import { drift, type Mote } from "../client/drift.ts";

const room = {
  halfWidth: 265,
  halfHeight: 235,
  obstacles: [{ x: 0, y: 0, r: 60 }, { x: 150, y: 80, r: 25 }, { x: -140, y: -90, r: 30 }],
  reach: 22,
  speed: 45,
};

test("loose pull requests move about and never touch a shape or leave the view", () => {
  const motes = new Map<string, Mote>();
  const keys = ["a", "b", "c", "d"];
  const travelled = new Map(keys.map((k) => [k, 0]));
  for (let i = 0; i < 3000; i++) {
    const before = new Map([...motes].map(([k, m]) => [k, { ...m }]));
    drift(motes, keys, room, i * 32, 0.032);
    for (const [key, mote] of motes) {
      for (const disc of room.obstacles) assert.ok(Math.hypot(mote.x - disc.x, mote.y - disc.y) >= disc.r + room.reach - 1, `${key} at ${i}`);
      assert.ok(Math.abs(mote.x) <= room.halfWidth && Math.abs(mote.y) <= room.halfHeight);
      const was = before.get(key);
      if (was) travelled.set(key, travelled.get(key)! + Math.hypot(mote.x - was.x, mote.y - was.y));
    }
  }
  for (const [key, far] of travelled) assert.ok(far > 1000, `${key} travelled ${far}`);
});

test("a held one stands still and a gone one is forgotten", () => {
  const motes = new Map<string, Mote>();
  drift(motes, ["a", "b"], room, 0, 0.032);
  const at = { ...motes.get("a")! };
  drift(motes, ["a"], room, 32, 0.032, "a");
  assert.deepEqual(motes.get("a"), at);
  assert.equal(motes.has("b"), false);
});
