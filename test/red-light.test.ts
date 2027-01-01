// Issue #38: the director's red light gives way to the tether, and only where there is one. The
// real engine draws on a canvas that notes what is red and what is in a lead's colour.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { LEAD_COLORS, mailOf } from "../client/mail.ts";
import { buildTree, pathTo, type Session } from "../client/model.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";

/** Any canvas, element or observer: everything is there and does nothing. */
const nothing = (own: Record<string, any> = {}): any =>
  new Proxy(function () {}, {
    get: (_, key) => (key in own ? own[key as string] : key === Symbol.toPrimitive ? () => 0 : (own[key as string] = nothing())),
    set: (_, key, value) => ((own[key as string] = value), true),
    apply: () => nothing(),
    construct: () => nothing(),
  });

/** In the frames since the last look: red lights and red names, and lines in a lead's colour. */
let red = 0;
let lines = 0;
let frame: (now: number) => void = () => {};
const context = () => {
  const ctx = nothing({
    createRadialGradient: () => nothing({ addColorStop: (_: number, color: string) => String(color).startsWith("rgba(255,77,79") && red++ }),
    fillText: () => String(ctx.fillStyle) === "rgb(255,77,79)" && red++,
    stroke: () => LEAD_COLORS.some((color) => String(ctx.strokeStyle).startsWith(`rgba(${color},`)) && lines++,
    measureText: () => ({ width: 10 }),
  });
  return ctx;
};
const size = { clientWidth: 760, clientHeight: 600 };
Object.assign(globalThis, {
  window: nothing({ devicePixelRatio: 1, matchMedia: () => nothing({ matches: false }) }),
  document: nothing({
    createElement: () => {
      const ctx = context();
      return nothing({ ...size, getContext: () => ctx, style: nothing() });
    },
  }),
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
const { createEngine } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0]!.text)}`);

const session = (id: string, role: string | null, over: Partial<Session> = {}): Session => ({
  id,
  workspaceId: id,
  title: id,
  status: "idle",
  waiting: false,
  parentId: null,
  parentHost: null,
  role,
  subagents: [],
  ...over,
});
const asks = (...headers: string[]): Partial<Session> => ({
  status: "running",
  waiting: true,
  pending: [{ kind: "question", input: { questions: headers.map((header) => ({ header, question: "Merge?", options: [] })) } }],
});

type Setup = {
  director?: Partial<Session>;
  /** Where the director sits: by itself, in a workspace with another session, or under a parent. */
  place?: "own" | "shared" | "child";
  /** Of the other session in the director's workspace, or of its parent. */
  other?: Partial<Session>;
  /** The node looked inside. */
  inside?: string;
  /** Leads left out of what the view draws. */
  hidden?: readonly string[];
  perMachine?: boolean;
};
function scene({ director = asks("orbit"), place = "own", other = {}, inside, hidden = [], perMachine = false }: Setup) {
  const sessions = [
    session("director", "director", {
      ...director,
      ...(place === "shared" ? { workspaceId: "home" } : {}),
      ...(place === "child" ? { parentId: "other" } : {}),
    }),
    session("orbit", "project-lead", { status: "running" }),
    session("skills", "project-lead", { status: "running" }),
    ...(place === "own" ? [] : [session("other", null, { status: "running", ...(place === "shared" ? { workspaceId: "home" } : {}), ...other })]),
  ];
  const ids = [...new Set(sessions.map((s) => s.workspaceId!))];
  const workspaces = ids.map((id) => ({ id, name: id, status: "running" }));
  const all = buildTree([{ serverId: "h", label: "h", sessions, workspaces }], "h");
  const center = inside ? pathTo(all, inside).pop()! : null;
  const bodies = (center ? center.children : all).filter((node) => !hidden.includes(node.name));
  return { bodies, center, busy: true, mail: mailOf(all), settings: { ...DEFAULT_SETTINGS, perMachine } };
}

let now = 10_000;
function open(small = false) {
  const host = nothing({ ...size, addEventListener: () => {} });
  const engine = createEngine(host, { onDrill: () => {}, onOpen: () => {} }, small);
  /** Runs `frames` frames and says what any of them showed. */
  const run = (frames: number) => {
    red = lines = 0;
    for (let i = 0; i < frames; i++) frame((now += 40));
    return { red: red > 0, tether: lines > 0 };
  };
  return { show: (setup: Setup) => engine.set(scene(setup)), run };
}
/** What the view shows once it has settled, the tether grown. */
function settled(setup: Setup, small = false) {
  // Long enough away that nothing is left of the test before.
  now += 60_000;
  const view = open(small);
  view.show(setup);
  view.run(150);
  return view.run(30);
}

const CALM = { red: false, tether: true };

for (const [title, setup] of [
  ["a body of its own", { place: "own" }],
  ["in a workspace with another session", { place: "shared" }],
  ["under a parent", { place: "child" }],
  ["in a workspace, grouped by machine", { place: "shared", perMachine: true }],
  ["under a parent, grouped by machine", { place: "child", perMachine: true }],
] as const)
  test(`a director ${title} has a tether and no red light`, () => {
    assert.deepEqual(settled(setup), CALM);
  });

test("a question that arrives while the view is open never turns anything red", () => {
  now += 60_000;
  const view = open();
  view.show({ place: "shared", director: { status: "running" } });
  assert.equal(view.run(30).red, false);
  view.show({ place: "shared" });
  assert.equal(view.run(150).red, false);
  assert.deepEqual(view.run(30), CALM);
});

for (const [title, setup] of [
  ["inside the workspace that holds the director", { place: "shared", inside: "h:home" }],
  ["inside the director's parent", { place: "child", inside: "h:other" }],
  ["with the asking lead not drawn", { hidden: ["orbit"] }],
  ["in its workspace, with the asking lead not drawn", { place: "shared", hidden: ["orbit"] }],
  ["with one of two asking leads not drawn", { director: asks("orbit", "skills"), hidden: ["skills"] }],
] as const)
  test(`the director stays red ${title}`, () => {
    assert.equal(settled(setup).red, true);
  });

test("looking inside the director there is no tether", () => {
  const director = { ...asks("orbit"), subagents: [{ id: "sub", label: "helper", running: true }] };
  assert.equal(settled({ director, inside: "h:director" }).tether, false);
});

test("a view that stops drawing the lead turns the director red again", () => {
  now += 60_000;
  const view = open();
  view.show({ place: "shared" });
  view.run(150);
  view.show({ place: "shared", hidden: ["orbit"] });
  view.run(3);
  assert.equal(view.run(30).red, true);
});

test("the director stays red in the sidebar, and for any other request", () => {
  assert.equal(settled({ place: "shared" }, true).red, true);
  const pending = [...asks("orbit").pending!, { kind: "tool", input: {} }];
  assert.equal(settled({ place: "shared", director: { ...asks("orbit"), pending } }).red, true);
});

test("a workspace with another session that needs you stays red", () => {
  const other = { waiting: true };
  assert.deepEqual(settled({ place: "shared", other }), { red: true, tether: true });
});
