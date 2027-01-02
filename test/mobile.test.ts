// Issue #53. Every log line and registration here is made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { drawMail } from "../client/mail.web.ts";
import { createFlights, createMoon, FLIGHT_MS, HOME, LANDED_MS, mobileOf, moonShown, phoneOrbit, pushColor, type Mobile } from "../client/mobile.ts";
import { drawMobile } from "../client/mobile.web.ts";
import { pushesIn, registeredPhone } from "../shared/push-log.ts";

const NOW = Date.parse("2027-01-01T12:00:00Z");
const line = (over: object = {}) =>
  JSON.stringify({ level: 30, time: NOW - 1000, module: "push", msg: "Sending push notification", tokenCount: 1, kind: { kind: "agent", reason: "permission" }, ...over });
const registration = (over: object = {}) => JSON.stringify({ subscriptions: [{ token: "made-up", expiresAt: new Date(NOW + 60_000).toISOString(), preferences: { enabled: true }, ...over }] });

test("a phone is one with a registration that has not run out and has notices on", () => {
  assert.equal(registeredPhone(registration(), NOW), true);
  assert.equal(registeredPhone(registration({ preferences: undefined }), NOW), true);
  assert.equal(registeredPhone(registration({ expiresAt: new Date(NOW - 1).toISOString() }), NOW), false);
  assert.equal(registeredPhone(registration({ preferences: { enabled: false } }), NOW), false);
  assert.equal(registeredPhone("", NOW), false);
});

test("only a push that just went to a phone counts, and only its kind is passed on", () => {
  const log = [
    'cut off"}',
    line(),
    line({ time: NOW - 60_000 }),
    line({ tokenCount: 0 }),
    line({ msg: "Failed to send push notification" }),
    line({ time: NOW - 500, kind: { kind: "plugin", pluginId: "example" } }),
  ].join("\n");
  assert.deepEqual(pushesIn(log, NOW), [
    { id: `${NOW - 1000} agent permission`, kind: "agent", reason: "permission" },
    { id: `${NOW - 500} plugin undefined`, kind: "plugin" },
  ]);
});

test("without a registration or a push there is no phone, and AFK is only what the daemon said", () => {
  assert.equal(mobileOf(null, 3), undefined);
  assert.equal(mobileOf({ registered: false, afk: true, pushes: [] }, 1), undefined);
  assert.deepEqual(mobileOf({ registered: true, afk: null, pushes: [] }, 2), { afk: false, waiting: 2, pushes: [] });
  assert.equal(mobileOf({ registered: true, afk: true, pushes: [] }, 0)!.afk, true);
});

test("a push flies once, however often it is reported", () => {
  const fly = createFlights();
  const pushes = [{ id: "a", kind: "agent", reason: "finished" }];
  assert.deepEqual(fly(pushes, 0), [{ color: pushColor(pushes[0]!), age: 0 }]);
  assert.equal(fly(pushes, 2000).length, 1);
  assert.equal(fly(pushes, FLIGHT_MS + LANDED_MS).length, 0);
  assert.equal(fly(pushes, 10_000).length, 0);
});

// Issue #66: the phone is a moon on a ring round the figure.
const phone = (over: Partial<Mobile> = {}): Mobile => ({ afk: false, waiting: 0, pushes: [], ...over });
/** The moon after `ms` of frames. */
const after = (step: ReturnType<typeof createMoon>, mobile: Mobile, ms: number, from = 0, flying = false) => {
  let at = step(mobile, flying, from);
  for (let t = from + 16; t <= from + ms; t += 16) at = step(mobile, flying, t);
  return at;
};
const off = (angle: number) => Math.abs(Math.atan2(Math.sin(angle - HOME), Math.cos(angle - HOME)));

test("the moon is parked in front while AFK is off or unknown, and circles while it is on", () => {
  for (const afk of [false, null]) {
    const step = createMoon();
    const at = after(step, mobileOf({ registered: true, afk, pushes: [] }, 0)!, 5000);
    assert.equal(at.angle, HOME);
    assert.equal(at.afk, 0);
  }
  const step = createMoon();
  const first = step(phone({ afk: true }), false, 0);
  assert.equal(first.afk, 1);
  assert.ok(off(after(step, phone({ afk: true }), 3500, 16).angle) > 1);
});

test("something waiting, or a push on its way, brings the moon back in front", () => {
  for (const [mobile, flying] of [[phone({ afk: true, waiting: 1 }), false], [phone({ afk: true }), true]] as const) {
    const step = createMoon();
    after(step, phone({ afk: true }), 5000);
    assert.ok(off(after(step, mobile, 3000, 5016, flying).angle) < 0.01);
  }
  assert.ok(Math.sin(HOME) > 0, "in front of the figure, not behind");
});

test("a still moon neither circles nor eases", () => {
  const step = createMoon(true);
  assert.equal(after(step, phone({ afk: true }), 5000).angle, HOME);
});

test("the phone is smaller than in the mock, and its ring clears the figure", () => {
  for (const small of [false, true])
    for (const r of [20, 45, 67, 94]) {
      const orbit = phoneOrbit(r, small);
      assert.ok(orbit.size < Math.max(small ? 13 : 19, r * 0.4), `${small} ${r}`);
      assert.ok(orbit.rx - orbit.size / 2 > r);
      assert.equal(orbit.reach, orbit.rx + orbit.size / 2);
    }
});

test("the moon is faint behind the figure and clear everywhere else", () => {
  const orbit = phoneOrbit(60, false);
  assert.ok(moonShown(-Math.PI / 2, orbit, 60) < 0.2);
  assert.equal(moonShown(Math.PI / 2, orbit, 60), 1);
  assert.equal(moonShown(Math.PI, orbit, 60), 1);
});

/** A canvas that only notes the colours drawn with, the texts and the points of its lines. */
function canvas() {
  const colors: string[] = [];
  const texts: string[] = [];
  const points: [number, number][] = [];
  const note = (style: unknown) => typeof style === "string" && colors.push(style);
  const ctx: any = {
    beginPath() {}, closePath() {}, save() {}, restore() {}, arc() {},
    moveTo: (x: number, y: number) => points.push([x, y]),
    lineTo: (x: number, y: number) => points.push([x, y]),
    stroke: () => note(ctx.strokeStyle),
    fill: () => note(ctx.fillStyle),
    fillText: (text: string) => texts.push(text),
    createRadialGradient: () => ({ addColorStop: (_: number, color: string) => note(color) }),
  };
  const has = (rgb: string) => colors.some((color) => color.startsWith(`rgba(${rgb},`));
  return { ctx, colors, texts, points, has };
}
const robot = { x: 300, y: 300, r: 60 };
const RED = "255,77,79";
function draw(mobile: Mobile, flights: { color: string; age: number }[] = [], small = false) {
  const out = canvas();
  drawMobile(out.ctx, mobile, flights, robot, small, { angle: HOME, afk: mobile.afk ? 1 : 0 }, 1000);
  return out;
}

for (const small of [false, true])
  test(`${small ? "sidebar" : "full view"}: each state of the phone is drawn`, () => {
    const dim = draw(phone(), [], small);
    assert.ok(!dim.has(RED));
    assert.deepEqual(dim.texts, []);
    // The trail: only while AFK is on.
    const on = draw(phone({ afk: true }), [], small);
    assert.ok(on.points.length >= dim.points.length + 40);
    const one = draw(phone({ waiting: 1 }), [], small);
    assert.ok(one.has(RED));
    assert.deepEqual(one.texts, []);
    assert.deepEqual(draw(phone({ afk: true, waiting: 3 }), [], small).texts, ["3"]);
    const color = "74,222,128";
    assert.ok(draw(phone(), [{ color, age: FLIGHT_MS / 2 }], small).has(color));
    assert.ok(draw(phone(), [{ color, age: FLIGHT_MS + LANDED_MS / 2 }], small).has(color));
  });

test("a tether passes under the phone's ring", () => {
  const out = canvas();
  const line = { lead: "lead", director: "director", color: "64,224,190", age: 1e6 };
  const bodies = new Map([["lead", { x: 40, y: 300, r: 10 }], ["director", { x: 560, y: 300, r: 10 }]]);
  const clear = 80;
  drawMail(out.ctx, { flights: [], tethers: [line], dissolves: [] }, bodies, { x: 300, y: 300 }, 500, 0, new Map(), clear);
  const middle = out.points.filter(([x]) => Math.abs(x - 300) < 10);
  assert.ok(middle.length);
  for (const [, y] of middle) assert.ok(Math.abs(y - 300) >= clear - 1, `${y}`);
});
