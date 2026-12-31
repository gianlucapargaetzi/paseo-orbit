import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { stepAngle } from "../client/layout.ts";
import { buildTree, workflowSteps } from "../client/model.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";

/** Any canvas, element or observer: everything is there and does nothing. */
const nothing = (own: Record<string, any> = {}): any =>
  new Proxy(function () {}, {
    get: (_, key) => (key in own ? own[key as string] : key === Symbol.toPrimitive ? () => 0 : (own[key as string] = nothing())),
    set: (_, key, value) => ((own[key as string] = value), true),
    apply: () => nothing(),
    construct: () => nothing(),
  });

/** The step circles of the last frame, and the scale the canvases are drawn at. */
let circles: { x: number; y: number; r: number; sweep: number }[] = [];
let scale = 1;
/** The straight lines of the last frame. */
let lines: { from: number[]; to: number[] }[] = [];
let frame: (now: number) => void = () => {};
const context = () => {
  let arc: (typeof circles)[number] | null = null;
  let pen = [0, 0];
  const ctx = nothing({
    beginPath: () => (arc = null),
    moveTo: (x: number, y: number) => (pen = [x, y]),
    lineTo: (x: number, y: number) => lines.push({ from: pen, to: (pen = [x, y]) }),
    arc: (x: number, y: number, r: number, from: number, to: number) => (arc = { x, y, r, sweep: (to - from) / (Math.PI * 2) }),
    stroke: () => arc && ctx.strokeStyle === "#ffa257" && circles.push(arc),
    setTransform: (a: number) => a !== 1 && (scale = a),
    measureText: () => ({ width: 10 }),
  });
  return ctx;
};

const size = { clientWidth: 760, clientHeight: 600 };
/** Every element made, so that the text of a hover card can be read back. */
const made: any[] = [];
const listeners: Record<string, (event: any) => void> = {};
Object.assign(globalThis, {
  window: nothing({ devicePixelRatio: 1, matchMedia: () => nothing({ matches: false }) }),
  document: nothing({
    createElement: () => {
      const ctx = context();
      const element = nothing({ ...size, getContext: () => ctx });
      made.push(element);
      return element;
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

type View = "overview" | "inside" | "machines";
/** A scene with a run of `n` steps; 0 is the run before its first step. */
function scene(view: View, n: number) {
  const steps = Array.from({ length: n }, (_, i) => ({ id: `${i}`, label: `step ${i}`, run: "r", state: "running", going: true }));
  const subagents = [{ id: "run", label: "build", running: true, workflow: true }, ...workflowSteps({ "orbit.steps": steps }, "running")];
  const host = (serverId: string, id: string, subs: typeof subagents) => ({
    serverId,
    label: serverId,
    sessions: [{ id, workspaceId: id, title: id, status: "running", waiting: false, parentId: null, parentHost: null, role: null, subagents: subs }],
    workspaces: [{ id, name: id, status: "running" }],
  });
  const tree = buildTree([host("a", "build", subagents), host("b", "other", [])], "a");
  const center = view === "inside" ? tree[0]! : null;
  return { bodies: center ? center.children : tree, center, busy: true, settings: { ...DEFAULT_SETTINGS, perMachine: view === "machines" } };
}

function open() {
  let opened = "";
  const host = nothing({
    ...size,
    addEventListener: (type: string, listener: (event: any) => void) => (listeners[type] = listener),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 760, height: 600 }),
  });
  const engine = createEngine(host, { onDrill: () => {}, onOpen: (node: { name: string }) => (opened = node.name) });
  let now = performance.now();
  return {
    set: (view: View, n: number) => engine.set(scene(view, n)),
    wait(ms: number) {
      circles = [];
      lines = [];
      frame((now += ms));
      return now;
    },
    click(x: number, y: number) {
      opened = "";
      const at = { clientX: x * scale, clientY: y * scale };
      listeners.pointermove!(at);
      listeners.click!(at);
      return opened;
    },
  };
}
const whole = () => circles.filter((c) => c.sweep > 0.999);

for (const view of ["overview", "inside", "machines"] as const)
  for (const n of [1, 2, 4])
    test(`${view}: a run of ${n} is on its circle`, () => {
      const orbit = open();
      orbit.set(view, n);
      const now = orbit.wait(16);
      assert.equal(whole().length, 1);
      // Sessions grouped by machine have nothing to click but the sessions themselves.
      if (view === "machines") return;
      const [ring] = whole();
      for (let i = 0; i < n; i++) {
        const angle = stepAngle(i, now);
        assert.equal(orbit.click(ring!.x + Math.cos(angle) * ring!.r, ring!.y + Math.sin(angle) * ring!.r), `step ${i}`);
      }
    });

test("the circle is there while a run still opens into its first steps", () => {
  const orbit = open();
  orbit.set("overview", 0);
  orbit.wait(16);
  orbit.set("overview", 1);
  orbit.wait(16);
  orbit.wait(900);
  assert.equal(whole().length, 1);
});

for (const view of ["overview", "inside", "machines"] as const)
  for (const n of [2, 4])
    test(`${view}: no line joins the ${n} steps`, () => {
      const orbit = open();
      orbit.set(view, n);
      const now = orbit.wait(16);
      const [ring] = whole();
      /** Whether a point is the middle of a step. */
      const step = ([x, y]: number[]) =>
        Array.from({ length: n }, (_, i) => stepAngle(i, now)).some(
          (angle) => Math.hypot(ring!.x + Math.cos(angle) * ring!.r - x!, ring!.y + Math.sin(angle) * ring!.r - y!) < 0.5,
        );
      assert.deepEqual(lines.filter((line) => step(line.from) && step(line.to)), []);
    });

/**
 * A director on one machine with a lead that has a build, a lead without one, and a lead with
 * a build on a second machine.
 */
function company(perMachine: boolean) {
  const session = (id: string, parentId: string | null, role: string | null, parentHost: string | null = null) => ({
    id, workspaceId: id, title: id, status: "idle", waiting: false, parentId, parentHost, role, subagents: [],
  });
  const host = (serverId: string, sessions: ReturnType<typeof session>[]) => ({
    serverId,
    label: serverId,
    sessions,
    workspaces: sessions.map(({ id }) => ({ id, name: id, status: "done" })),
  });
  const tree = buildTree(
    [
      host("a", [session("director", null, "director"), session("lead", "director", "project-lead"), session("build", "lead", null), session("bare lead", "director", "project-lead")]),
      // The second machine's own session, without which there is only one orbit to draw.
      host("b", [session("far lead", "director", "project-lead", "a"), session("far build", "far lead", null), session("other", null, null)]),
    ],
    "a",
  );
  return { bodies: tree, center: null, busy: false, settings: { ...DEFAULT_SETTINGS, perMachine } };
}
const COMPANY = ["director", "lead", "build", "bare lead", "far lead", "far build"];

for (const perMachine of [true, false])
  test(`${perMachine ? "one orbit per machine" : "one orbit"}: a director, its leads and their builds take the pointer`, () => {
    let got = "";
    const engine = createEngine(
      nothing({
        ...size,
        addEventListener: (type: string, listener: (event: any) => void) => (listeners[type] = listener),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 760, height: 600 }),
      }),
      // A click on a lead looks inside it, one on a session without sessions under it opens it.
      { onDrill: (key: string) => (got = `inside ${key}`), onOpen: (node: { key: string }) => (got = `open ${node.key}`) },
    );
    engine.set(company(perMachine));
    let now = performance.now();
    frame((now += 16));
    /** Every point that gives each answer. */
    const clicked = new Map<string, { clientX: number; clientY: number }[]>();
    for (let x = 0; x < 760; x += 4)
      for (let y = 0; y < 600; y += 4) {
        got = "";
        const at = { clientX: x * scale, clientY: y * scale };
        listeners.pointermove!(at);
        listeners.click!(at);
        if (got) clicked.set(got, [...(clicked.get(got) ?? []), at]);
      }
    const host = (name: string) => (name.startsWith("far") ? "b" : "a");
    const expected = COMPANY.map((name) =>
      name === "lead" || name === "far lead" ? `inside ${host(name)}:${name}` : `open ${host(name)}:${name}`,
    );
    for (const want of expected) {
      assert.ok(clicked.has(want), `nothing to click gives "${want}", only ${[...clicked.keys()].join(", ")}`);
      // The middle of them, so that the shape is still there a frame later.
      const points = clicked.get(want)!;
      const mean = (of: "clientX" | "clientY") => points.reduce((sum, point) => sum + point[of], 0) / points.length;
      listeners.pointermove!({ clientX: mean("clientX"), clientY: mean("clientY") });
      frame((now += 16));
      const name = want.slice(want.indexOf(":") + 1);
      assert.ok(made.some((element) => String(element.textContent).startsWith(`${name}\n`)), `no hover card for ${name}`);
      made.forEach((element) => (element.textContent = ""));
    }
    engine.destroy();
  });
