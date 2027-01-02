import assert from "node:assert/strict";
import { dirname } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { HUES, project as onRing, type Gyro } from "../client/gyro.ts";
import { layout } from "../client/layout.ts";
import { buildTree, dropDonePulls, dropMerged, sidebarShapes, workflowSteps } from "../client/model.ts";
import { phoneOrbit } from "../client/mobile.ts";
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
let circles: { x: number; y: number; r: number; sweep: number; color: string; alpha: number; g?: Gyro }[] = [];
/** The rows the last frame laid on rings, each with where its things are on its ring. */
let rows: { g: Gyro; angles: number[] }[] = [];
let scale = 1;
/** The straight lines of the last frame. */
let lines: { from: number[]; to: number[] }[] = [];
/** The violet wireframes and the texts of the last frame. */
let wires: { x: number; y: number }[] = [];
let texts: { text: string; x: number; y: number }[] = [];
let frame: (now: number) => void = () => {};
/** Every element made, the hover cards among them. */
let elements: Record<string, any>[] = [];
const context = () => {
  let arc: Omit<(typeof circles)[number], "color" | "alpha"> | null = null;
  let pen = [0, 0];
  let path: number[][] = [];
  const ctx = nothing({
    beginPath: () => ((arc = null), (path = [])),
    moveTo: (x: number, y: number) => path.push((pen = [x, y])),
    lineTo: (x: number, y: number) => (lines.push({ from: pen, to: (pen = [x, y]) }), path.push(pen)),
    fillText: (text: string, x: number, y: number) => texts.push({ text, x, y }),
    arc: (x: number, y: number, r: number, from: number, to: number) => (arc = { x, y, r, sweep: (to - from) / (Math.PI * 2) }),
    stroke: () => {
      if (arc && /^(#ffa257|#d9ccff|rgb\()/.test(String(ctx.strokeStyle))) circles.push({ ...arc, color: ctx.strokeStyle, alpha: Number(ctx.globalAlpha) });
      else if (!arc && path.length && ctx.strokeStyle === "#d9ccff") {
        const mean = (i: number) => path.reduce((sum, point) => sum + point[i]!, 0) / path.length;
        wires.push({ x: mean(0), y: mean(1) });
      }
    },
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
      const own: Record<string, any> = { ...size, getContext: () => ctx, style: nothing(), remove: () => (own.textContent = "") };
      elements.push(own);
      made.push(own);
      return nothing(own);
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
  // The figure's drawing library, with where the figure is told to look noted.
  plugins: [{
    // What the drawing asks of the rings' geometry, noted on the way.
    name: "rings",
    setup(builder) {
      builder.onResolve({ filter: /^\.\/gyro(\.ts)?$/ }, ({ resolveDir }) => ({ path: `${resolveDir}/gyro.ts`, namespace: "rings" }));
      builder.onLoad({ filter: /.*/, namespace: "rings" }, ({ path }) => ({
        resolveDir: dirname(path),
        contents: `import * as real from ${JSON.stringify(path)};
          export * from ${JSON.stringify(path)};
          export const orbitPath = (g, from, sweep, look) => {
            globalThis.ringDrawn(g, sweep, look);
            return real.orbitPath(g, from, sweep, look);
          };
          export const train = (g, ...rest) => {
            const angles = real.train(g, ...rest);
            globalThis.rowLaid(g, angles);
            return angles;
          };`,
      }));
    },
  }, {
    name: "gaze",
    setup(builder) {
      builder.onResolve({ filter: /^\.\/vendor\/scene$/ }, ({ resolveDir }) => ({ path: `${resolveDir}/vendor/scene.js`, namespace: "gaze" }));
      builder.onLoad({ filter: /.*/, namespace: "gaze" }, ({ path }) => ({
        resolveDir: dirname(path),
        contents: `import { createSim as create } from ${JSON.stringify(path)};
          export * from ${JSON.stringify(path)};
          export const createSim = (...given) => {
            const sim = create(...given);
            const move = sim.pointer.move.bind(sim.pointer);
            sim.pointer.move = (x, y) => (globalThis.gazed(x, y), move(x, y));
            return sim;
          };`,
      }));
    },
  }],
});
/** Where the figure was told to look in the last frame, from its own middle. */
let looks: { x: number; y: number }[] = [];
Object.assign(globalThis, {
  gazed: (x: number, y: number) => looks.push({ x, y }),
  ringDrawn: (g: Gyro, sweep: number, { color, strength }: { color: string; strength: number }) =>
    circles.push({ x: g.x, y: g.y, r: g.radius, sweep: Math.min(1, sweep), color, alpha: strength, g }),
  rowLaid: (g: Gyro, angles: number[]) => rows.push({ g, angles }),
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

/** `shift` moves the clock on, which turns the rings elsewhere. */
function open(shift = 0) {
  let opened = "";
  let drilled = "";
  const host = nothing({
    ...size,
    addEventListener: (type: string, listener: (event: any) => void) => (listeners[type] = listener),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 760, height: 600 }),
  });
  const engine = createEngine(host, { onDrill: (key: string) => (drilled = key), onOpen: (node: { name: string }) => (opened = node.name) });
  let now = performance.now() + shift;
  elements = elements.filter((element) => element.textContent);
  return {
    /** The session a click or tap drilled into. */
    drilled: () => drilled,
    /** What the hover cards say. */
    cards: () => elements.map((element) => element.textContent).filter((text) => typeof text === "string" && text),
    hover(x: number, y: number) {
      listeners.pointermove!({ clientX: x * scale, clientY: y * scale });
    },
    /** A phone's tap: a click without the pointer having moved there first. */
    tap(x: number, y: number) {
      opened = "";
      listeners.pointerleave!({});
      listeners.click!({ clientX: x * scale, clientY: y * scale });
      return opened;
    },
    set: (view: View, n: number) => engine.set(scene(view, n)),
    show: (given: unknown) => engine.set(given),
    wait(ms: number) {
      circles = [];
      lines = [];
      wires = [];
      texts = [];
      looks = [];
      rows = [];
      frame((now += ms));
      return now;
    },
    click(x: number, y: number) {
      opened = drilled = "";
      const at = { clientX: x * scale, clientY: y * scale };
      listeners.pointermove!(at);
      listeners.click!(at);
      return opened;
    },
  };
}
const whole = () => circles.filter((c) => HUES.includes(c.color) && c.sweep > 0.999);
type Drawn = (typeof circles)[number];
/** The angles of the row on a ring. */
const rowOf = ({ g }: Drawn) => rows.find((row) => row.g.radius === g!.radius && row.g.node === g!.node && row.g.incl === g!.incl)!.angles;
/** Where the `i`th thing of its row shows. */
const spot = (ring: Drawn, i: number) => onRing(ring.g!, rowOf(ring)[i]!);
/** Points all round a ring. */
const round = (ring: Drawn) => Array.from({ length: 90 }, (_, i) => onRing(ring.g!, (i / 90) * Math.PI * 2));
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
/** A point of a ring well off its row and off the other rings. */
const free = (ring: Drawn, others: Drawn[] = []) => {
  const taken = [...rowOf(ring).map((a) => onRing(ring.g!, a)), ...others.flatMap(round)];
  const room = (p: { x: number; y: number }) => Math.min(Infinity, ...taken.map((q) => apart(p, q)));
  // Clear of the middle too, where the shape it circles hides what passes behind it.
  return round(ring).filter((p) => apart(p, ring) > 30).reduce((a, b) => (room(b) > room(a) ? b : a));
};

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
        const at = spot(ring!, i);
        assert.equal(orbit.click(at.x, at.y), `step ${i}`);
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
      const step = ([x, y]: number[]) => Array.from({ length: n }, (_, i) => spot(ring!, i)).some((p) => apart(p, { x: x!, y: y! }) < 0.5);
      // The ring itself is drawn in short pieces.
      const long = ([x, y]: number[], [a, b]: number[]) => Math.hypot(x! - a!, y! - b!) > ring!.r / 5;
      assert.deepEqual(lines.filter((line) => long(line.from, line.to) && step(line.from) && step(line.to)), []);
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
    run: whole().some((c) => c.r > 14),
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
function project(view: View, workflow: boolean, waits = false, first: Record<string, unknown> = {}) {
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
    { ...session("b2", "Build #2", "lead", 2), ...first },
    session("b9", "Build #9", "lead", 3),
    session("chat", "Chat", "lead", 0),
  ];
  const workspaces = sessions.map((s) => ({ id: s.id, name: s.title, status: s.status === "idle" ? "done" : "running" }));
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
            const at = spot(ring, i);
            // Behind the lead it is hidden, and a click there is the lead's.
            if (at.depth < 0.5 && apart(at, ring) < 30) continue;
            assert.equal(orbit.click(at.x, at.y), `Build #${key.slice(1)}`);
          }
      });

/** A lead with one build that has two agents, a task, a subagent, a tool in use and a pull request. */
function loaded(view: View, summed: { subagents: boolean; tools: boolean; workflow: boolean }) {
  const url = "https://github.com/me/shop/pull/12";
  const base = { status: "running", waiting: false, parentHost: null };
  const steps = ["0", "1"].map((id) => ({ id, label: `step ${id}`, run: "r", state: "running", going: true }));
  const sessions = [
    { ...base, id: "lead", workspaceId: "lead", title: "Lead", parentId: null, role: "project-lead", subagents: [] },
    {
      ...base, id: "b2", workspaceId: "b2", title: "Build #2", parentId: "lead", role: null,
      subagents: [{ id: "sub", label: "helper", running: true }, ...workflowSteps({ "orbit.steps": steps }, "running")],
      tasks: [{ id: "task", label: "watch" }],
      tools: ["github"],
      created: [url],
    },
  ];
  const workspaces = sessions.map((s) => ({ id: s.id, name: s.title, status: "running" }));
  const pulls = [{ repo: "me/shop", branch: "feat/2-a", number: 12, title: "A", checks: "success", state: "open", url }];
  const tree = buildTree([{ serverId: "a", label: "a", sessions, workspaces, pulls }], "a");
  const center = view === "inside" ? tree[0]! : null;
  return {
    bodies: center ? center.children : view === "machines" ? [...tree, ...buildTree([host2()], "b")] : tree,
    center,
    busy: true,
    settings: {
      ...DEFAULT_SETTINGS,
      perMachine: view === "machines",
      summariseSubagents: summed.subagents,
      summariseTools: summed.tools,
      summariseWorkflow: summed.workflow,
    },
  };
}

for (const view of ["overview", "inside", "machines"] as const)
  test(`${view}: what a build has rides on its ring, each kind by its toggle`, () => {
    const orbit = open();
    for (const bits of [0, 1, 2, 3, 4, 5, 6, 7, 0]) {
      const summed = { subagents: !!(bits & 1), tools: !!(bits & 2), workflow: !!(bits & 4) };
      const where = JSON.stringify(summed);
      orbit.show(loaded(view, summed));
      for (let i = 0; i < 100; i++) orbit.wait(50);
      orbit.wait(16);
      const ring = whole().find((c) => c.r > 14)!;
      const place = (i: number) => spot(ring, i);
      const at = (i: number) => (spot: { x: number; y: number }) => Math.hypot(spot.x - place(i).x, spot.y - place(i).y) < 0.5;
      const symbol = (i: number, color: string) => circles.some((c) => c.color === color && c.r < 14 && at(i)(c));
      // After the two agents: what is in full (task, subagent), then the symbols (tools, tasks, subagents), then tools in full.
      const tool = summed.tools && summed.subagents ? 2 : 4;
      assert.equal(wires.some(at(tool)), true, `${where}: tool`);
      assert.equal(symbol(tool, "#d9ccff"), summed.tools, `${where}: tool symbol`);
      const first = summed.tools && summed.subagents ? 3 : 2;
      for (const i of [first, first + 1]) assert.equal(symbol(i, "#ffa257"), summed.subagents, `${where}: symbol ${i}`);
      // The number stands outside the ring, at the end of the row.
      const number = texts.find((t) => t.text === "#12")!;
      assert.ok(number, `${where}: pull request`);
      const last = spot(ring, rowOf(ring).length - 1);
      const turn = Math.atan2(number.y - ring.y, number.x - ring.x) - Math.atan2(last.y - ring.y, last.x - ring.x);
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.2, `${where}: number at ${turn}`);
      assert.ok(apart(number, ring) > apart(last, ring), `${where}: number outside`);
      if (!summed.subagents && view !== "machines") {
        const click = (i: number) => orbit.click(place(i).x, place(i).y);
        for (const [i, name] of [[first, "watch"], [first + 1, "helper"]] as const) {
          // Behind the lead it is hidden, and a click there is the lead's.
          if (place(i).depth < 0.5 && apart(place(i), ring) < 30) continue;
          assert.equal(click(i), name, where);
        }
      }
    }
  });

for (const view of ["overview", "inside", "machines"] as const)
  for (const summed of [true, false])
    test(`${view}: a ring between its agents belongs to its build, ${summed ? "as dots" : "in full"}`, () => {
      const orbit = open();
      orbit.show(project(view, summed));
      const now = orbit.wait(16);
      const [inner, outer] = whole().filter((c) => c.r > 14).sort((a, b) => a.r - b.r);
      for (const [ring, other, name] of [[inner!, outer!, "Build #2"], [outer!, inner!, "Build #9"]] as const) {
        const at = free(ring, [other]);
        assert.equal(orbit.click(at.x, at.y), name);
        assert.equal(orbit.tap(at.x, at.y), name);
      }
      // A build is opened, never looked inside.
      assert.equal(orbit.drilled(), "");
    });

test("the lead and the background behave as before", () => {
  const orbit = open();
  orbit.show(project("inside", true));
  orbit.wait(16);
  const ring = whole().find((c) => c.r > 14)!;
  assert.equal(orbit.click(ring.x, ring.y), "Lead");
  assert.equal(orbit.click(2, 2), "");
});

for (const summed of [true, false])
  test(`hovering a ring or an agent shows its build, ${summed ? "as dots" : "in full"}`, () => {
    const orbit = open();
    orbit.show(project("overview", summed));
    orbit.wait(16);
    const [inner, outer] = whole().filter((c) => c.r > 14).sort((a, b) => a.r - b.r);
    const first = spot(inner!, 0);
    for (const at of [...(first.depth < 0.5 && apart(first, inner!) < 30 ? [] : [first]), free(inner!, [outer!])]) {
      orbit.hover(at.x, at.y);
      orbit.wait(16);
      const [card, ...others] = orbit.cards();
      assert.deepEqual(others, []);
      assert.match(card!, /^Build #2\n[\s\S]*click to open$/);
    }
    orbit.hover(2, 2);
    orbit.wait(16);
    assert.deepEqual(orbit.cards(), []);
  });

test("hovering a ring counts what is summarised on it", () => {
  const orbit = open();
  orbit.show(loaded("overview", { subagents: true, tools: true, workflow: true }));
  orbit.wait(16);
  const ring = whole().find((c) => c.r > 14)!;
  const at = free(ring);
  orbit.hover(at.x, at.y);
  orbit.wait(16);
  assert.match(orbit.cards().join(), /1 tools · 1 tasks · 1 subagents/);
});

const RED = "rgb(255,77,79)";
/** The colour of an issue's ring. */
const hue = (issue: number) => HUES[issue % HUES.length]!;
const GREEN = "rgb(74,222,128)";
for (const view of ["overview", "inside", "machines"] as const)
  test(`${view}: only the ring of the build that needs you is lit`, () => {
    const orbit = open();
    const colors = (state: Record<string, unknown>) => {
      orbit.show(project(view, true, false, state));
      orbit.wait(16);
      // Each ring's own circle, the inner first: a lit one glows round it too.
      const rings = circles.filter((c) => c.r > 14 && c.sweep > 0.999).sort((a, b) => a.r - b.r);
      return [...new Map(rings.map((c) => [c.r, c.color])).values()];
    };
    assert.deepEqual(colors({ waiting: true }), [RED, hue(9)]);
    assert.deepEqual(colors({ status: "error" }), [RED, hue(9)]);
    // Finished: nothing under it runs.
    assert.deepEqual(colors({ status: "idle", unread: true, subagents: [] }), [GREEN, hue(9)]);
    assert.deepEqual(colors({}), [hue(2), hue(9)]);
  });

for (const view of ["overview", "inside", "machines"] as const)
  test(`${view}: the figure turns to the ring of a build that waits for you`, () => {
    const orbit = open();
    orbit.show(project(view, true));
    orbit.wait(16);
    assert.equal(looks.length, 0);
    orbit.show(project(view, true, false, { waiting: true }));
    orbit.wait(16);
    const ring = circles.find((c) => c.r > 14 && c.sweep > 0.999 && c.color === RED)!;
    assert.equal(looks.length, 1);
    // Towards where the ring's first agent is, as seen from the middle of the view.
    const x = spot(ring, 0).x - size.clientWidth / 2 / scale;
    const y = spot(ring, 0).y - size.clientHeight / 2 / scale;
    const turn = Math.atan2(looks[0]!.y, looks[0]!.x) - Math.atan2(y, x);
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 0.01, `off by ${turn}`);
    orbit.show(project(view, true));
    orbit.wait(16);
    assert.equal(looks.length, 0);
  });

/** Where the project lead is, in what the sidebar shows. `run`: the director has a workflow of its own. */
type Place = "beside a chat" | "nested" | "under a director" | "deep under a director" | "in a workspace under a director";
type Member = { id: string; parent?: string; workspace?: string; role?: string; title?: string } & Record<string, unknown>;

const member = ({ id, parent, workspace, role, title, ...over }: Member) => ({
  id,
  workspaceId: workspace ?? id,
  title: title ?? id,
  status: "running",
  waiting: false,
  parentId: parent ?? null,
  parentHost: null,
  role: role ?? null,
  subagents: [],
  ...over,
});

/** The sidebar's shapes for these sessions; `machines` adds a second host, grouped by machine. */
function sidebar(members: Member[], machines = false) {
  const sessions = members.map(member);
  const workspaces = [...new Set(sessions.map((s) => s.workspaceId))].map((id) => ({ id, name: id, status: "running" }));
  const hosts = [{ serverId: "a", label: "a", sessions, workspaces }, ...(machines ? [host2()] : [])];
  const { bodies, center } = sidebarShapes(buildTree(hosts, "a"), 180_000, 0, Date.now());
  return { bodies, center, busy: true, settings: { ...DEFAULT_SETTINGS, perMachine: machines } };
}

/** A lead with one issue build, which has no agents yet. */
function led(place: Place, state: Record<string, unknown>, run = false): Member[] {
  const director: Member = {
    id: "boss",
    role: "director",
    subagents: run ? workflowSteps({ "orbit.steps": [{ id: "0", label: "s", run: "r", state: "running", going: true }] }, "running") : [],
  };
  const lead: Member = { id: "lead", role: "project-lead" };
  const around: Record<Place, Member[]> = {
    "beside a chat": [{ ...lead, workspace: "w" }, { id: "chat", workspace: "w" }],
    nested: [{ id: "top" }, { ...lead, parent: "top" }],
    "under a director": [director, { ...lead, parent: "boss" }],
    "deep under a director": [director, { id: "top", parent: "boss" }, { id: "mid", parent: "top" }, { ...lead, parent: "mid" }],
    "in a workspace under a director": [director, { ...lead, parent: "boss", workspace: "w" }, { id: "chat", parent: "boss", workspace: "w" }],
  };
  return [...around[place], { id: "build", parent: "lead", title: "Build #5", ...state }];
}

const STATES = [["waiting", { waiting: true }, RED], ["failed", { status: "error" }, RED], ["working", {}, HUES[5]!]] as const;

for (const place of ["beside a chat", "nested", "under a director", "deep under a director", "in a workspace under a director"] as const)
  for (const [name, state, color] of STATES)
    for (const [how, machines, run] of [["", false, false], [", by machine", true, false], [", beside the director's run", false, true]] as const) {
      // Machines group only without a director, and only a director has the run.
      const directed = place.includes("director");
      if ((machines && directed) || (run && !directed)) continue;
      test(`sidebar: a ${name} build of a lead ${place}${how} is one ring and no shape`, () => {
        const scene = sidebar(led(place, state, run), machines);
        assert.deepEqual(scene.bodies.filter((body) => body.key === "a:build"), []);
        const orbit = open();
        // With the director's own run summarised, every circle this large is a ring.
        orbit.show({ ...scene, settings: { ...scene.settings, summariseWorkflow: true } });
        orbit.wait(16);
        assert.equal(ringsIn(circles.filter((c) => c.color === color)), 1);
      });
    }

test("sidebar: a waiting build of a lead outside the director is no shape of its own", () => {
  const scene = sidebar([{ id: "boss", role: "director" }, ...led("nested", { waiting: true })]);
  assert.deepEqual(scene.bodies.map((body) => body.key), ["a:boss", "a:top"]);
});

test("sidebar: a waiting chat, or a build without a lead, deep in the tree is no second shape", () => {
  for (const title of ["Chat", "Build #5"]) {
    const scene = sidebar([{ id: "top" }, { id: "mid", parent: "top" }, { id: "low", parent: "mid", title, waiting: true }]);
    assert.deepEqual(scene.bodies.map((body) => body.key), ["a:top"]);
  }
});

/** How many rings a frame shows: one stroked twice, as a lit one is, counts once. */
const ringsIn = (frame: typeof circles) =>
  new Set(frame.filter((c) => c.r > 14 && c.sweep > 0.999).map((c) => `${c.x.toFixed(3)} ${c.y.toFixed(3)} ${c.r.toFixed(3)}`)).size;

/** A lead that needs you itself, so it may be added as a shape of its own, rings and all. */
const LEADS = {
  "nested": [{ id: "top" }, { id: "lead", parent: "top" }],
  "two levels down": [{ id: "top" }, { id: "mid", parent: "top" }, { id: "lead", parent: "mid" }],
  "below a waiting chat": [{ id: "top" }, { id: "mid", parent: "top" }, { id: "low", parent: "mid", waiting: true }, { id: "lead", parent: "low" }],
  "deep under a director": [{ id: "boss", role: "director" }, { id: "top", parent: "boss" }, { id: "mid", parent: "top" }, { id: "lead", parent: "mid" }],
  "outside a director": [{ id: "boss", role: "director" }, { id: "lead" }],
  "nested outside a director": [{ id: "boss", role: "director" }, { id: "top" }, { id: "lead", parent: "top" }],
} satisfies Record<string, Member[]>;

for (const [place, around] of Object.entries(LEADS))
  for (const [leadName, leadState] of STATES.slice(0, 2))
    for (const [name, state] of STATES) {
      // Outside the director, a working build of its lead is on the lead's ring like the others.
      test(`sidebar: a ${name} build of a ${leadName} lead ${place} is one ring and no shape`, () => {
        const members = around.map((m) => (m.id === "lead" ? { ...m, role: "project-lead", ...leadState } : m));
        const scene = sidebar([...members, { id: "build", parent: "lead", title: "Build #5", ...state }]);
        assert.deepEqual(scene.bodies.filter((body) => body.key === "a:build"), []);
        const orbit = open();
        orbit.show(scene);
        orbit.wait(16);
        assert.equal(ringsIn(circles), 1);
      });
    }

test("sidebar: a lead that needs you deep in the tree is not shown a second time", () => {
  const { bodies } = sidebar([
    { id: "top" },
    { id: "mid", parent: "top" },
    { id: "lead", parent: "mid", role: "project-lead", waiting: true },
    { id: "build", parent: "lead", title: "Build #5" },
    { id: "review", parent: "build" },
  ]);
  assert.deepEqual(bodies.map((body) => body.key), ["a:top"]);
});

declare const window: any;
/** Puts a session on screen, or none, as the app's address does; a workspace here has its session's name. */
const visit = (id?: string) => (window.location = { pathname: id ? `/h/a/workspace/${id}` : "/" });

/** How strongly each build's ring is drawn in a frame, the inner first. */
const strengths = () => {
  const rings = circles.filter((c) => c.r > 14 && c.sweep > 0.999).sort((a, b) => a.r - b.r);
  const radii = [...new Set(rings.map((c) => c.r.toFixed(1)))];
  return radii.map((r) => Math.max(...rings.filter((c) => c.r.toFixed(1) === r).map((c) => c.alpha)));
};

/** Whether each ring's strength changes over a few seconds. */
function flashing(orbit: ReturnType<typeof open>) {
  const seen = Array.from({ length: 8 }, () => (orbit.wait(330), strengths()));
  return seen[0]!.map((_, i) => new Set(seen.map((frame) => frame[i]!.toFixed(3))).size > 1);
}

const ON_SCREEN = [
  ["plain", {}],
  ["failed", { status: "error" }],
  ["answered", { status: "idle", unread: true, subagents: [] }],
] as const;

for (const view of ["overview", "inside", "machines"] as const)
  for (const [name, state] of ON_SCREEN)
    test(`${view}: the ${name} ring of the chat you are in flashes, and no other, until you leave`, () => {
      const orbit = open();
      orbit.show(project(view, true, false, state));
      visit("b2");
      assert.deepEqual(flashing(orbit), [true, false]);
      visit("b9");
      assert.deepEqual(flashing(orbit), [false, true]);
      visit();
      assert.deepEqual(flashing(orbit), [false, false]);
    });

for (const view of ["overview", "inside", "machines"] as const)
  test(`${view}: a waiting ring flashes the same whether or not its chat is on screen`, () => {
    const orbit = open();
    orbit.show(project(view, true, false, { waiting: true }));
    for (let i = 0; i < 8; i++) {
      visit();
      orbit.wait(330);
      const away = strengths()[0];
      visit("b2");
      orbit.wait(0);
      assert.equal(strengths()[0], away);
    }
    visit();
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

// Issue #60: a plain build, one session of an issue without workflow steps, is a shard.
const PULL = "https://github.com/me/shop/pull/12";
type Plain = { state?: Record<string, unknown>; steps?: number; also?: string[]; pull?: string; helper?: boolean; task?: boolean; tool?: boolean; chat?: boolean };
/** A lead with `Build #5`, `also` further sessions under it, and with `chat` a session of its own. */
function plainHosts({ state = {}, steps = 0, also = [], pull, helper, task, tool, chat }: Plain) {
  const has = { ...(task ? { tasks: [{ id: "task", label: "watch" }] } : {}), ...(tool ? { tools: ["github"] } : {}) };
  const ran = Array.from({ length: steps }, (_, i) => ({ id: `${i}`, label: `step ${i}`, run: "r", state: "running", going: true }));
  const subagents = [...(helper ? [{ id: "sub", label: "helper", running: true }] : []), ...workflowSteps({ "orbit.steps": ran }, "running")];
  const sessions = [
    member({ id: "lead", role: "project-lead", title: "Lead" }),
    member({ id: "build", parent: "lead", title: "Build #5", subagents, ...has, ...(pull ? { created: [PULL] } : {}), ...state }),
    ...also.map((title, i) => member({ id: `also${i}`, parent: "lead", title })),
    ...(chat ? [member({ id: "chat", parent: "lead", title: "Chat" })] : []),
  ];
  // Paseo keeps a workspace "running" only while something in it does.
  const workspaces = sessions.map((s) => ({ id: s.id, name: s.title, status: s.status === "idle" ? "done" : "running" }));
  const pulls = pull ? [{ repo: "me/shop", branch: "feat/5-a", number: 12, title: "A", checks: "success", state: pull, url: PULL }] : [];
  return [{ serverId: "a", label: "a", sessions, workspaces, pulls }];
}
/** As the views build it. */
const plainTree = (given: Plain) => dropMerged(buildTree(plainHosts(given), "a"), new Map());
const leadOf = (given: Plain) => plainTree(given).find((node) => node.key === "a:lead")!;
const childrenOf = (given: Plain) => leadOf(given).children.map((c) => [c.name, !!c.shard, c.issue]);
const DONE = { status: "idle" };

const VIEWS = ["overview", "inside", "machines", "sidebar"] as const;
function plain(view: (typeof VIEWS)[number], given: Plain) {
  const tree = plainTree(given);
  const settings = { ...DEFAULT_SETTINGS, summariseWorkflow: false, perMachine: view === "machines" };
  if (view === "sidebar") return { ...sidebarShapes(tree, 180_000, 0, Date.now()), busy: true, settings };
  const center = view === "inside" ? tree[0]! : null;
  const bodies = center ? center.children : view === "machines" ? [...tree, ...buildTree([host2()], "b")] : tree;
  return { bodies, center, busy: true, settings };
}
/** Draws it, long enough for everyone to have arrived. */
function shown(view: (typeof VIEWS)[number], given: Plain) {
  const orbit = open();
  orbit.show(plain(view, given));
  orbit.wait(16);
  return orbit;
}
const rings = () => circles.filter((c) => c.r > 14 && c.sweep > 0.999);
/** Every point of the view that opens `name`. */
function where(orbit: ReturnType<typeof open>, name: string) {
  const points: { x: number; y: number }[] = [];
  for (let x = 0; x < size.clientWidth / scale; x += 3)
    for (let y = 0; y < size.clientHeight / scale; y += 3) if (orbit.click(x, y) === name) points.push({ x, y });
  return points;
}

for (const [name, state] of [["working", {}], ["waiting", { waiting: true }], ["failed", { status: "error" }]] as const)
  test(`a ${name} plain build is a shard`, () => {
    assert.deepEqual(childrenOf({ state }), [["Build #5", true, 5]]);
  });

test("workflow steps or a second session of the issue make a ring, not a shard", () => {
  assert.deepEqual(childrenOf({ steps: 1 }), [["Build #5", false, 5]]);
  // Steps long over are still told by the session.
  assert.deepEqual(childrenOf({ state: DONE, steps: 2, pull: "open" }), [["Build #5", false, 5]]);
  assert.deepEqual(childrenOf({ also: ["Review #5"] }), [["Build #5", false, 5], ["Review #5", false, 5]]);
  assert.deepEqual(childrenOf({ also: ["Build #5"] }), [["Build #5", false, 5], ["Build #5", false, 5]]);
  // A review of an issue nobody builds is an ordinary session.
  assert.deepEqual(childrenOf({ also: ["Review #7"] }), [["Build #5", true, 5], ["Review #7", false, undefined]]);
});

test("a done plain build is its pull request, round its lead", () => {
  for (const state of [DONE, { status: "idle", unread: true }])
    for (const pull of ["open", "draft", "closed"]) {
      const lead = leadOf({ state, pull });
      assert.deepEqual(lead.children, [], pull);
      assert.deepEqual(lead.pulls!.map((p) => p.number), [12], pull);
    }
  // With no pull request to show, it stays as it was: its ring.
  assert.deepEqual(childrenOf({ state: DONE }), [["Build #5", false, 5]]);
});

test("a shard sits close to its lead, its subagent close to it", () => {
  const out = layout(plainTree({ helper: true, chat: true }), { width: 760, height: 600, robot: 60, now: 0 });
  assert.deepEqual(out.builds, []);
  const [lead, shard, helper, chat] = ["a:lead", "a:build", "a:build/sub", "a:chat"].map((key) => out.spots.get(key)!);
  const from = (a: typeof lead, b: typeof lead) => Math.hypot(a!.x - b!.x, a!.y - b!.y);
  assert.ok(shard!.r < lead!.r / 2, "as small as a step");
  assert.ok(from(shard, lead) < from(chat, lead), "inside the child sessions");
  assert.ok(from(helper, shard) < from(shard, lead), "by its shard");
});

for (const view of VIEWS) {
  test(`${view}: a plain build is one shape, with no ring`, () => {
    const orbit = shown(view, {});
    assert.deepEqual(rings(), []);
    assert.ok(where(orbit, "Build #5").length);
  });

  test(`${view}: a working plain build shows its pull request`, () => {
    shown(view, { pull: "open" });
    assert.equal(texts.filter((t) => t.text === "#12").length, 1);
    assert.deepEqual(rings(), []);
  });

  test(`${view}: a done plain build shows only its pull request`, () => {
    const orbit = shown(view, { state: DONE, pull: "open" });
    assert.equal(texts.filter((t) => t.text === "#12").length, 1);
    assert.deepEqual(rings(), []);
    assert.deepEqual(where(orbit, "Build #5"), []);
  });

  test(`${view}: child sessions of a lead are outside its rings`, () => {
    const orbit = shown(view, { steps: 2, chat: true });
    const [ring, ...more] = rings();
    assert.deepEqual(more, []);
    const points = where(orbit, "Chat");
    assert.ok(points.length);
    const from = points.reduce((sum, p) => sum + apart(p, ring!), 0) / points.length;
    assert.ok(from > ring!.r + 3, `${from} within ${ring!.r}`);
  });
}

test("a shard and its helper stay outside the rings of the other issues, the helper by its shard", () => {
  const ran = workflowSteps({ "orbit.steps": [{ id: "0", label: "s", run: "r", state: "running", going: true }] }, "running");
  const sessions = [
    member({ id: "lead", role: "project-lead" }),
    member({ id: "build", parent: "lead", title: "Build #5", subagents: [{ id: "sub", label: "helper", running: true }] }),
    member({ id: "other", parent: "lead", title: "Build #7", subagents: ran }),
  ];
  const tree = dropMerged(buildTree([{ serverId: "a", label: "a", sessions, workspaces: [] }], "a"), new Map());
  const out = layout(tree, { width: 760, height: 600, robot: 60, now: 0 });
  const [ring, ...more] = out.builds;
  assert.deepEqual([ring!.issue, more.length], [7, 0]);
  for (const key of ["a:build", "a:build/sub"]) {
    const spot = out.spots.get(key)!;
    assert.ok(Math.hypot(spot.x - ring!.x, spot.y - ring!.y) - spot.r > ring!.reach, key);
  }
  const [shard, helper] = [out.spots.get("a:build")!, out.spots.get("a:build/sub")!];
  assert.ok(Math.hypot(helper.x - shard.x, helper.y - shard.y) < Math.hypot(helper.x - ring!.x, helper.y - ring!.y) - ring!.reach + shard.r);
});

test("the pull request of a working plain build circles its lead, as when it is done", () => {
  const lead = leadOf({ pull: "open" });
  assert.deepEqual(lead.pulls!.map((p) => p.number), [12]);
  assert.deepEqual(lead.children.map((c) => [c.shard, c.pulls]), [[true, undefined]]);
});

test("inside its lead a shard circles close to the figure, the sessions further out", () => {
  const orbit = shown("inside", { chat: true });
  const middle = { x: size.clientWidth / 2 / scale, y: size.clientHeight / 2 / scale };
  const from = (name: string) => where(orbit, name).map((p) => Math.hypot(p.x - middle.x, p.y - middle.y));
  assert.ok(Math.max(...from("Build #5")) < Math.min(...from("Chat")));
  assert.ok(Math.max(...from("Build #5")) < 130, `${Math.max(...from("Build #5"))}`);
});

test("on the ring of two sessions each one without steps is a diamond", () => {
  const dots = (given: Plain) =>
    layout(plainTree(given), { width: 760, height: 600, robot: 60, now: 0 }).builds[0]!.dots.map((dot) => dot.node.name);
  assert.deepEqual(dots({ also: ["Review #5"] }), ["Build #5", "Review #5"]);
  // One with steps has those, also beside a review.
  assert.deepEqual(dots({ steps: 2, also: ["Review #5"] }), ["step 0", "step 1", "Review #5"]);
  // A single build of a workflow is no diamond itself, its steps long over included.
  assert.deepEqual(dots({ state: DONE, steps: 0 }), []);
});

for (const view of VIEWS)
  test(`${view}: a build and its review show the pull request once`, () => {
    shown(view, { pull: "open", also: ["Review #5"] });
    assert.equal(texts.filter((t) => t.text === "#12").length, 1);
  });

// A user's bug: what a plain build has must read as its shard's, never as its lead's.
for (const view of VIEWS)
  for (const summed of [false, true])
    test(`${view}: a shard's subagent, task and tool circle it, ${summed ? "summarised" : "in full"}`, () => {
      const scene = plain(view, { helper: true, task: true, tool: true });
      const orbit = open();
      orbit.show({ ...scene, settings: { ...scene.settings, summariseSubagents: summed, summariseTools: summed } });
      // A service curls out of its session.
      for (let i = 0; i < 100; i++) orbit.wait(50);
      orbit.wait(16);
      const found = new Map<string, { x: number; y: number }[]>();
      for (let x = 0; x < size.clientWidth / scale; x += 2)
        for (let y = 0; y < size.clientHeight / scale; y += 2) {
          // The lead is looked inside by a click, not opened.
          const name = orbit.click(x, y) || (orbit.drilled() === "a:lead" ? "Lead" : "");
          if (name) found.set(name, [...(found.get(name) ?? []), { x, y }]);
        }
      const middleOf = (points: { x: number; y: number }[]) => ({
        x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
        y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
      });
      const shard = middleOf(found.get("Build #5")!);
      const lead = view === "inside" ? { x: size.clientWidth / 2 / scale, y: size.clientHeight / 2 / scale } : middleOf(found.get("Lead")!);
      const far = Math.hypot(shard.x - lead.x, shard.y - lead.y);
      const withShard = (what: string, at: { x: number; y: number }) => {
        const near = Math.hypot(at.x - shard.x, at.y - shard.y);
        assert.ok(near < far * 0.7, `${what}: ${near.toFixed(0)} from its shard, which is ${far.toFixed(0)} from the lead`);
      };
      const symbols = (color: string) => circles.filter((c) => c.color === color && c.r < 14 && c.sweep > 0.999);
      if (summed) {
        const [tools, tasks] = [symbols("#d9ccff"), symbols("#ffa257")];
        assert.equal(tools.length, 1, "a symbol for its tool");
        assert.equal(tasks.length, 2, "one for its subagent, one for its task");
        for (const symbol of [...tools, ...tasks]) withShard("symbol", symbol);
      } else {
        for (const name of ["helper", "watch"]) {
          assert.ok(found.get(name), `${name} is there`);
          withShard(name, middleOf(found.get(name)!));
        }
        assert.ok(wires.length, "its tool is there");
        for (const wire of wires) withShard("tool", wire);
      }
    });

// Issue #66: with a phone, all round the figure keeps outside its ring.
/** Two leads with eight sessions under each, all with a run: families large enough to close in on the figure. */
function crowded() {
  const steps = ["0", "1"].map((id) => ({ id, label: `step ${id}`, run: "r", state: "running", going: true }));
  const session = (id: string, parentId: string | null, role: string | null) => ({ id, workspaceId: id, title: id, status: "running", waiting: false, parentId, parentHost: null, role, subagents: workflowSteps({ "orbit.steps": steps }, "running") });
  const sessions = ["a", "b"].flatMap((lead) => [session(lead, null, "project-lead"), ...Array.from({ length: 8 }, (_, i) => session(`${lead}${i}`, lead, null))]);
  const bodies = buildTree([{ serverId: "a", label: "a", sessions, workspaces: sessions.map(({ id }) => ({ id, name: id, status: "running" })) }], "a");
  return { bodies, center: null, busy: true, settings: { ...DEFAULT_SETTINGS, summariseWorkflow: false } };
}

for (const view of ["inside", "overview"] as const)
  test(`${view}: all keeps off the phone's ring`, () => {
    const orbit = open();
    orbit.show({ ...(view === "inside" ? scene(view, 2) : crowded()), mobile: { afk: true, waiting: 0, pushes: [] } });
    for (let i = 0; i < 100; i++) orbit.wait(50);
    // The figure is 258 wide here, and the middle of the view is the middle of the scene.
    const { reach } = phoneOrbit(258 * 0.26, false);
    if (view === "inside") return assert.ok(whole()[0]!.r >= reach + 10, `${whole()[0]!.r} ${reach}`);
    assert.equal(whole().length, 18);
    for (const ring of whole()) assert.ok(Math.hypot(ring.x, ring.y) - ring.r >= reach, `${Math.hypot(ring.x, ring.y) - ring.r} ${reach}`);
  });

// Issue #68: the workflow over, its ring goes, the pull request circles the lead alone and what
// follows it up circles that.
function followed(running: boolean, view: View, follow: Record<string, unknown> | null = null) {
  const sessions = [
    member({ id: "lead", role: "project-lead", title: "Lead" }),
    member({ id: "build", parent: "lead", title: "Build #5", status: running ? "running" : "idle", created: [PULL], subagents: workflowSteps({ "orbit.steps": [{ id: "0", label: "tdd", run: "r", state: running ? "running" : "done", going: running }] }, running ? "running" : "idle") }),
    ...(follow ? [member({ id: "check", parent: "lead", title: "Review #12", ...follow })] : []),
  ];
  const workspaces = sessions.map((s) => ({ id: s.id, name: s.title, status: s.status === "idle" ? "done" : "running", project: "shop" }));
  const pulls = [{ repo: "me/shop", branch: "feat/5-a", number: 12, title: "A", checks: "success", state: "open", url: PULL }];
  const tree = dropDonePulls(dropMerged(buildTree([{ serverId: "a", label: "a", sessions, workspaces, pulls }], "a"), new Map()), 180_000, Date.now());
  const center = view === "inside" ? tree[0]! : null;
  return { bodies: center ? center.children : view === "machines" ? [...tree, ...buildTree([host2()], "b")] : tree, center, busy: true, settings: { ...DEFAULT_SETTINGS, summariseWorkflow: false, perMachine: view === "machines" } };
}
const ringed = () => whole().filter((c) => c.r > 14);

for (const view of ["overview", "inside", "machines"] as const) {
  test(`${view}: when the workflow is over its ring runs into the pull request and is gone`, () => {
    const orbit = open();
    orbit.show(followed(true, view));
    orbit.wait(16);
    assert.equal(ringed().length, 1);
    orbit.show(followed(false, view));
    orbit.wait(16);
    // Sessions grouped by machine keep no ring to play out.
    if (view !== "machines") assert.ok(circles.some((c) => c.r > 14 && c.g), "the ring unwinds");
    for (let i = 0; i < 100; i++) orbit.wait(50);
    assert.deepEqual(ringed(), []);
    assert.equal(texts.filter((t) => t.text === "#12").length, 1);
  });

  test(`${view}: a follow-up circles the pull request as a moon, and a click opens it`, () => {
    const orbit = shownAt(followed(false, view, {}));
    assert.deepEqual(ringed(), []);
    const points = where(orbit, "Review #12");
    assert.ok(points.length);
    const number = texts.find((t) => t.text === "#12")!;
    assert.ok(points.every((p) => Math.hypot(p.x - number.x, p.y - number.y) < 60), "round the pull request");
  });
}

test("a moon circles, and one that needs you is lit red", () => {
  const orbit = shownAt(followed(false, "overview", { waiting: true }));
  /** The middle of the moon, from its pull request's number. */
  const moon = () => {
    const points = where(orbit, "Review #12");
    const number = texts.find((t) => t.text === "#12")!;
    return { x: points.reduce((sum, p) => sum + p.x, 0) / points.length - number.x, y: points.reduce((sum, p) => sum + p.y, 0) / points.length - number.y };
  };
  const before = moon();
  orbit.wait(2400);
  assert.ok(apart(moon(), before) > 5);
});

function shownAt(given: unknown) {
  const orbit = open();
  orbit.show(given);
  orbit.wait(16);
  return orbit;
}

// A tilted ring passes in front of the shape it circles, where its agents must stay clickable.
test("an agent is clicked wherever its ring has turned, unless it is hidden behind the lead", () => {
  let front = 0;
  for (let shift = 0; shift < 120_000; shift += 1900) {
    const orbit = open(shift);
    orbit.show(project("overview", false));
    orbit.wait(16);
    for (const ring of whole().filter((c) => c.r > 14))
      for (let i = 0; i < rowOf(ring).length; i++) {
        const at = spot(ring, i);
        if (at.depth <= 0.5) continue;
        front += Number(apart(at, ring) < 23);
        assert.ok(orbit.click(at.x, at.y).startsWith("Build #"), `at ${shift}: ${orbit.drilled() || "nothing"}`);
      }
  }
  assert.ok(front > 0, "some passed in front of the lead");
});
