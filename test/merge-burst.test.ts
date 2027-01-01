// Issue #42: a merge made with Paseo's button shows no burst. The real model and engine, drawn on
// a canvas that only notes the burst's flash, with pull requests as `gh` answers them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildTree, dropFinished, dropMerged, seenWorking, sidebarShapes, type Session } from "../client/model.ts";
import { withFates } from "../client/opened.ts";
import { toPull } from "../server/pulls.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";

/** Any canvas, element or observer: everything is there and does nothing. */
const nothing = (own: Record<string, any> = {}): any =>
  new Proxy(function () {}, {
    get: (_, key) => (key in own ? own[key as string] : key === Symbol.toPrimitive ? () => 0 : (own[key as string] = nothing())),
    set: (_, key, value) => ((own[key as string] = value), true),
    apply: () => nothing(),
    construct: () => nothing(),
  });

/** Flashes of a merge in the frames drawn so far. */
let flashes = 0;
const context = () =>
  nothing({
    createRadialGradient: () => nothing({ addColorStop: (_: number, color: string) => color.startsWith("rgba(214,180,255") && flashes++ }),
    measureText: () => ({ width: 10 }),
  });

const size = { clientWidth: 760, clientHeight: 600 };
const stored = new Map<string, string>();
let frame: (now: number) => void = () => {};
Object.assign(globalThis, {
  // What is kept on the device outlives a reload.
  window: nothing({
    devicePixelRatio: 1,
    matchMedia: () => nothing({ matches: false }),
    localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) },
  }),
  document: nothing({ createElement: () => nothing({ ...size, getContext: context, style: nothing() }) }),
  ResizeObserver: nothing(),
  getComputedStyle: () => nothing({ getPropertyValue: () => "" }),
  requestAnimationFrame: (callback: typeof frame) => ((frame = callback), 1),
  cancelAnimationFrame: () => {},
});

const out = await build({
  entryPoints: [fileURLToPath(new URL("../client/engine.web.ts", import.meta.url))],
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
});
let loads = 0;
/** The engine as loaded anew, as after a reload of the app or the plugin: nothing kept in memory. */
async function load() {
  const { createEngine } = await import(`data:text/javascript,${encodeURIComponent(`${out.outputFiles[0]!.text}\n// ${++loads}`)}`);
  const engine = createEngine(nothing({ ...size }), { onDrill: () => {}, onOpen: () => {} });
  let now = performance.now();
  return (scene: unknown) => {
    engine.set(scene);
    flashes = 0;
    frame((now += 100));
    return flashes > 0;
  };
}

const session = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  workspaceId: id,
  title: id,
  status: "idle",
  waiting: false,
  parentId: null,
  parentHost: null,
  role: null,
  subagents: [],
  info: { createdAt: new Date(Date.now() - 3_600_000).toISOString(), updatedAt: new Date().toISOString() },
  ...over,
});

/** A project lead and one finished session that opened a pull request, as the views draw them. */
function scene(title: string, number: number, state: "OPEN" | "MERGED") {
  const url = `https://github.com/me/shop/pull/${number}`;
  const pull = toPull("github.com/me/shop", {
    number,
    title: "t",
    state,
    url,
    headRefName: `fix/${number}-x`,
    mergedAt: state === "MERGED" ? new Date().toISOString() : null,
  });
  const sessions = [session("lead", { role: "project-lead" }), session(`s${number}`, { parentId: "lead", title, created: [url] })];
  const host = {
    serverId: "h",
    label: "h",
    sessions,
    workspaces: sessions.map(({ id }) => ({ id, name: `desk ${id}`, status: "done", project: "shop" })),
    pulls: [pull],
  };
  const all = withFates((fates) => dropMerged(dropFinished(buildTree([host], "h"), seenWorking, Date.now()), fates));
  return { ...sidebarShapes(all, 180_000, 3_600_000, Date.now()), busy: false, settings: DEFAULT_SETTINGS };
}

test("a merge seen while the view is open bursts: a session of its own shape", async () => {
  const draw = await load();
  assert.equal(draw(scene("Fix the cart", 1, "OPEN")), false);
  assert.equal(draw(scene("Fix the cart", 1, "MERGED")), true);
});

test("a merge seen while the view is open bursts: a finished build on its ring", async () => {
  const draw = await load();
  assert.equal(draw(scene("Build #2: cart", 2, "OPEN")), false);
  assert.equal(draw(scene("Build #2: cart", 2, "MERGED")), true);
});

test("a merge made during a reload bursts once the view is back", async () => {
  const before = await load();
  before(scene("Fix the cart", 3, "OPEN"));
  const after = await load();
  assert.equal(after(scene("Fix the cart", 3, "MERGED")), true);
});

test("a build's merge made during a reload bursts on its ring once the view is back", async () => {
  const before = await load();
  before(scene("Build #4: cart", 4, "OPEN"));
  const after = await load();
  assert.equal(after(scene("Build #4: cart", 4, "MERGED")), true);
});

test("a merge that has burst does not burst again after a reload", async () => {
  const before = await load();
  before(scene("Fix the cart", 5, "OPEN"));
  assert.equal(before(scene("Fix the cart", 5, "MERGED")), true);
  const after = await load();
  assert.equal(after(scene("Fix the cart", 5, "MERGED")), false);
});
