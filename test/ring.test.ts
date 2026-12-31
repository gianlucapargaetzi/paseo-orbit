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
let circles: { x: number; y: number; r: number; sweep: number; color: string }[] = [];
let scale = 1;
/** The straight lines of the last frame. */
let lines: { from: number[]; to: number[] }[] = [];
let frame: (now: number) => void = () => {};
const context = () => {
  let arc: Omit<(typeof circles)[number], "color"> | null = null;
  let pen = [0, 0];
  const ctx = nothing({
    beginPath: () => (arc = null),
    moveTo: (x: number, y: number) => (pen = [x, y]),
    lineTo: (x: number, y: number) => lines.push({ from: pen, to: (pen = [x, y]) }),
    arc: (x: number, y: number, r: number, from: number, to: number) => (arc = { x, y, r, sweep: (to - from) / (Math.PI * 2) }),
    stroke: () => arc && ["#ffa257", "#d9ccff"].includes(ctx.strokeStyle) && circles.push({ ...arc, color: ctx.strokeStyle }),
    setTransform: (a: number) => a !== 1 && (scale = a),
    measureText: () => ({ width: 10 }),
  });
  return ctx;
};

const size = { clientWidth: 760, clientHeight: 600 };
const listeners: Record<string, (event: any) => void> = {};
Object.assign(globalThis, {
  window: nothing({ devicePixelRatio: 1, matchMedia: () => nothing({ matches: false }) }),
  document: nothing({
    createElement: () => {
      const ctx = context();
      return nothing({ ...size, getContext: () => ctx });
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
  return { bodies: center ? center.children : tree, center, busy: true, settings: { ...DEFAULT_SETTINGS, summariseWorkflow: false, perMachine: view === "machines" } };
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
    show: (given: unknown) => engine.set(given),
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
const whole = () => circles.filter((c) => c.color === "#ffa257" && c.sweep > 0.999);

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

// One session with a subagent, a tool in use and a run of two steps.
function busy(view: View, summed: { subagents: boolean; tools: boolean; workflow: boolean }) {
  const steps = ["0", "1"].map((id) => ({ id, label: `step ${id}`, run: "r", state: "running", going: true }));
  const subagents = [{ id: "sub", label: "helper", running: true }, ...workflowSteps({ "orbit.steps": steps }, "running")];
  const session = { id: "build", workspaceId: "build", title: "build", status: "running", waiting: false, parentId: null, parentHost: null, role: null, subagents, tools: ["github"] };
  const tree = buildTree([{ serverId: "a", label: "a", sessions: [session], workspaces: [{ id: "build", name: "build", status: "running" }] }], "a");
  const center = view === "inside" ? tree[0]! : null;
  const settings = {
    ...DEFAULT_SETTINGS,
    perMachine: view === "machines",
    summariseSubagents: summed.subagents,
    summariseTools: summed.tools,
    summariseWorkflow: summed.workflow,
  };
  // Grouping by machine takes two of them.
  const other = buildTree([{ serverId: "b", label: "b", sessions: [{ ...session, id: "other", workspaceId: "other", subagents: [], tools: [] }], workspaces: [{ id: "other", name: "other", status: "running" }] }], "b");
  return { bodies: center ? center.children : view === "machines" ? [...tree, ...other] : tree, center, busy: true, settings };
}

/** Which symbols a frame shows, and whether the run has its circle. */
function drawn(orbit: ReturnType<typeof open>) {
  orbit.wait(16);
  const symbol = (color: string) => circles.some((c) => c.color === color && c.r < 14 && c.sweep > 0.999);
  return {
    subagents: symbol("#ffa257"),
    tools: symbol("#d9ccff"),
    workflow: circles.some((c) => c.r < 14 && c.sweep > 0.1 && c.sweep < 0.6),
    run: circles.some((c) => c.color === "#ffa257" && c.r > 14 && c.sweep > 0.999),
  };
}

for (const view of ["overview", "inside", "machines"] as const)
  test(`${view}: each toggle switches its own kind while it runs`, () => {
    const orbit = open();
    for (const bits of [0, 1, 2, 3, 4, 5, 6, 7, 0]) {
      const summed = { subagents: !!(bits & 1), tools: !!(bits & 2), workflow: !!(bits & 4) };
      orbit.show(busy(view, summed));
      // What was there leaves first.
      for (let i = 0; i < 100; i++) orbit.wait(50);
      assert.deepEqual(drawn(orbit), { ...summed, run: !summed.workflow }, JSON.stringify(summed));
    }
  });

/** A project lead with two issue builds and a chat; `waits` adds a run of the lead's own. */
function project(view: View, workflow: boolean, waits = false) {
  const session = (id: string, title: string, parentId: string | null, steps: number, role: string | null = null) => ({
    id,
    workspaceId: id,
    title,
    status: "running",
    waiting: false,
    parentId,
    parentHost: null,
    role,
    subagents: workflowSteps({ "orbit.steps": Array.from({ length: steps }, (_, i) => ({ id: `${i}`, label: `${id} ${i}`, run: "r", state: "running", going: true })) }, "running"),
  });
  const sessions = [
    session("lead", "Lead", null, waits ? 2 : 0, "project-lead"),
    session("b2", "Build #2", "lead", 2),
    session("b9", "Build #9", "lead", 3),
    session("chat", "Chat", "lead", 0),
  ];
  const workspaces = sessions.map((s) => ({ id: s.id, name: s.title, status: "running" }));
  const tree = buildTree([{ serverId: "a", label: "a", sessions, workspaces }], "a");
  const other = buildTree([host2()], "b");
  const center = view === "inside" ? tree[0]! : null;
  return {
    bodies: center ? center.children : view === "machines" ? [...tree, ...other] : tree,
    center,
    busy: true,
    settings: { ...DEFAULT_SETTINGS, summariseWorkflow: workflow, perMachine: view === "machines" },
  };
}
const host2 = () => ({
  serverId: "b",
  label: "b",
  sessions: [{ id: "x", workspaceId: "x", title: "x", status: "idle", waiting: false, parentId: null, parentHost: null, role: null, subagents: [] }],
  workspaces: [{ id: "x", name: "x", status: "done" }],
});

for (const view of ["overview", "inside", "machines"] as const)
  for (const summed of [true, false])
    for (const waits of [false, true])
      test(`${view}: a lead has a ring per build with its agents, ${summed ? "as dots" : "in full"}${waits ? ", beside its own run" : ""}`, () => {
        const orbit = open();
        orbit.show(project(view, summed, waits));
        const now = orbit.wait(16);
        // The lead's own run is one circle more, unless it is summarised.
        const all = whole().filter((c) => c.r > 14);
        assert.equal(all.length, waits && !summed ? 3 : 2);
        if (view === "machines") return;
        const [inner, outer] = all.sort((a, b) => a.r - b.r).slice(-2);
        assert.ok(Math.abs(inner!.x - outer!.x) < 1e-6 && Math.abs(inner!.y - outer!.y) < 1e-6);
        for (const [ring, key, n] of [[inner!, "b2", 2], [outer!, "b9", 3]] as const)
          for (let i = 0; i < n; i++) {
            const angle = stepAngle(i, now);
            assert.equal(orbit.click(ring.x + Math.cos(angle) * ring.r, ring.y + Math.sin(angle) * ring.r), `${key} ${i}`);
          }
      });
