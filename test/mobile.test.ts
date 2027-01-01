// Issue #53. Every log line and registration here is made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFlights, FLIGHT_MS, LANDED_MS, mobileOf, pushColor } from "../client/mobile.ts";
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
