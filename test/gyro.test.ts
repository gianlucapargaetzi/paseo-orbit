import assert from "node:assert/strict";
import { test } from "node:test";
import { gyro, hueOf, local, orbitPath, project, seatAngle, train } from "../client/gyro.ts";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

test("a ring is tilted, and shows at most a few per cent wider than its radius", () => {
  for (let clock = 0; clock < 60_000; clock += 700)
    for (const index of [0, 1, 5]) {
      const g = gyro(index, 10, 20, 100, clock);
      assert.ok(g.incl >= 27 * DEG && g.incl <= 77 * DEG, `${g.incl / DEG}`);
      for (let a = 0; a < TAU; a += 0.2) {
        const p = project(g, a);
        assert.ok(Math.hypot(p.x - 10, p.y - 20) <= 103.4);
      }
    }
});

test("rings turn at three times the pace: 12 degrees a second, and not at all on a clock that stands", () => {
  const at = (clock: number) => gyro(2, 0, 0, 50, clock).node;
  assert.ok(Math.abs(at(1000) - at(0) - 12 * DEG) < 1e-9);
  assert.deepEqual(gyro(2, 0, 0, 50, 0), gyro(2, 0, 0, 50, 0));
});

test("N workflows are 360/N apart, and circle at 1x", () => {
  for (const n of [2, 3, 5])
    for (let i = 1; i < n; i++) assert.ok(Math.abs(turn(seatAngle(i, n, 400) - seatAngle(i - 1, n, 400) - TAU / n)) < 1e-9);
  // Half a radian a second, whatever the ring does.
  assert.ok(Math.abs(seatAngle(0, 3, 1000) - seatAngle(0, 3, 0) - 0.5) < 1e-9);
});

test("a row shows round its seat, and its pull request keeps half a place more", () => {
  const g = gyro(1, 0, 0, 200, 5000);
  const angles = train(g, 3, 1, 8, 1.2, 1);
  assert.equal(angles.length, 4);
  const gaps = angles.slice(1).map((a, i) => a - angles[i]!);
  assert.ok(Math.abs(gaps[0]! - gaps[1]!) < 1e-9 && gaps[2]! > gaps[1]! * 1.4);
  const middle = (angles[0]! + angles.at(-1)!) / 2;
  assert.ok(Math.abs(turn(middle - local(g, 1.2))) < 1e-9);
  const p = project(g, local(g, 1.2));
  assert.ok(Math.abs(turn(Math.atan2(p.y, p.x) - 1.2)) < 1e-9);
});

test("rows of many rings draw together, and never close over themselves", () => {
  const g = gyro(0, 0, 0, 60, 0);
  const span = (rings: number) => { const a = train(g, 12, 0, 8, 0, rings); return a.at(-1)! - a[0]!; };
  assert.ok(span(6) < span(1));
  assert.ok(span(1) < TAU);
});

test("each workflow has its own colour, and a part of a ring has pieces in proportion", () => {
  assert.notEqual(hueOf(1), hueOf(2));
  const g = gyro(0, 0, 0, 10, 0);
  const look = { color: hueOf(0), strength: 1, width: 1 };
  assert.equal(orbitPath(g, 0, 1, look).length, 96);
  assert.equal(orbitPath(g, 0, 0.5, look).length, 48);
  assert.equal(orbitPath(g, 0, 0, look).length, 0);
});
