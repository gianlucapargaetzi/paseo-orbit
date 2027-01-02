// The canvas engine, desktop and web only. The figure and the orbit are Infinitary's
// (./vendor/scene.js); this file sizes the canvases, runs the loop and handles the pointer.
import { createSky } from "./sky.web";
import { seenStates } from "./opened";
import { BURST_MS, dissolves, placed, watchEnds, pullColor } from "./pulls";
import { DEFAULT_SETTINGS, type OrbitSettings } from "../shared/settings";
import { drift, type Mote } from "./drift";
import { gapOf, hueOf, orbitPath, ringPoints, project, gyro, type Gyro, type Point } from "./gyro";
import { onScreen } from "./current";
import { createEffects } from "./effects.web";
import { type Anchor, createSatellites, drawService } from "./satellites.web";
import { details } from "./hover";
import { createPost, tethered, type Mail } from "./mail";
import { drawMail, type Turns } from "./mail.web";
import { createFlights, createMoon, type Mobile, phoneOrbit } from "./mobile";
import { drawMobile } from "./mobile.web";
import { helpersOf, NEAR, TINY, layout, shownMoons, summarise, type Summed, type Sum, type Size, type Layout, type Memory, around, leavesOf, runsOf, runRing, absorbing, buildsOf, buildRing, ridersOf, ringRadii, roomOf, beyond, type Build, type BuildRing, DOT } from "./layout";
import { atWork, hasSteps, hasBuilds, looksInside, ungroup, type Node, type Pull, type State } from "./model";
import {
  CrewOrbit,
  createSim,
  DEFAULT_ORBIT,
  drawCrewmate,
  drawFrame,
  FirstmateMachine,
  fitBacking,
  paintFrame,
  resolvePointerSetup,
  TIER_SOLIDS,
} from "./vendor/scene";
import { ANTIPRISM, DIAMOND } from "./shapes";

// The plugin typechecks without the DOM library.
declare const document: any;
declare const window: any;
declare const ResizeObserver: any;
declare const requestAnimationFrame: (cb: (now: number) => void) => number;
declare const cancelAnimationFrame: (id: number) => void;

/** The figure's canvas: at most, at least, and in between a share of the view's shorter side. */
const FIGURE = { max: 258, min: 200, share: 0.445 };
/** The part of that canvas the figure itself fills, as a radius. */
const FIGURE_REACH = 0.26;
/** A pull request's diamond where space is tight: how far out, and how large, in body radii. */
const BARE = { out: 1.2, size: 0.4 };
/** Inside a session: how far outside the figure its symbols circle, and their radius at most and on a 500 high view. */
const HUB = { out: 18, max: 12, r: 9 };
/** How far in pixels from a build's ring a pointer still means it. The nearer of two rings wins. */
const RIM_GRIP = 10;
/** A solid is drawn at about 0.45 of the size the painter is given. */
const SIZE_PER_RADIUS = 2.2;
/** A workflow that ended: its steps fly into the session and the circle unwinds. */
const EXIT_MS = 1600;
/** With a pull request on its circle, the steps go into that instead. */
const ABSORB_MS = 3000;
/** Inside a session: room between the figure and its first run's circle, and between circles. */
const RING_AIR = 40;
const RING_GAP = 22;
/** Inside a lead: room between its build rings, in full and as dots, and a step's radius there. */
const BUILD_GAP = { full: 18, dots: 12 };
/** How long a new step grows and a new circle draws itself. */
const GROW_MS = 350;
const CIRCLE_MS = 500;
/** A workflow run's own shape moving onto its circle and splitting into the steps. */
const OPEN_MS = 2200;
/** The design size the whole scene is scaled from. */
const STAGE = { width: 760, height: 600 };
/** The sidebar's small view keeps less air round the rings, so things stay legible. */
const SMALL_STAGE = { width: 530, height: 330 };
const SMALL_RADIUS = 200;
/** How much larger the sidebar draws its shapes. */
const SMALL_GROW = 1.35;
/** Sessions alone give some of that back, so subagents, steps and tools have room round them. */
const SMALL_TRIM = 0.85;
/** The sidebar's last 32 pixels dissolve on every side, so nothing is cut off hard. */
const EDGE_FADE = ["90deg", "180deg"]
  .map((turn) => `linear-gradient(${turn}, transparent, #000 32px, #000 calc(100% - 32px), transparent)`)
  .join(",");
/** The sidebar draws the director's mail this much smaller. */
const SMALL_MAIL = 0.55;
/** Colours for projects, kept off the ones that mean a state. */
const NEBULAE = ["160,100,255", "40,200,180", "255,110,170", "90,120,255", "70,180,230", "200,90,210"];
/** How often the figure turns to the next session waiting for you. */
const GAZE_MS = 3000;
/** A lead's shape and its steady glow. */
const GOLD_RGB = [255, 209, 102];
/** A phone held upright: a tall stage, so shapes and names stay large enough to tap. */
const NARROW_WIDTH = 500;
const NARROW_STAGE = { width: 440, height: 600 };
const NARROW_RADIUS = 170;
/** With something over the lower part, the scene flattens to fit what is left. */
const COVERED_HEIGHT = 400;
const COVERED_TILT = 0.55;
/** How quickly the picture glides under what covers it, in ms. */
const GLIDE_MS = 140;
const COLORS = {
  accent: [127, 220, 255],
  hot: [255, 162, 87],
  quiet: [148, 156, 168],
  bg: [5, 7, 13],
  boost: 1,
};
const CSS_VARS: Record<string, string> = {
  "--wire-accent": "#7fdcff",
  "--wire-hot": "#ffa257",
  "--wire-dim": "#5d6884",
  "--fg-3": "#949ca8",
  "--bg-0": "#05070d",
};

export type Scene = { bodies: Node[]; center: Node | null; busy: boolean; settings?: OrbitSettings; inset?: number; stars?: number; mail?: Mail[]; mobile?: Mobile };
export type Engine = { set(scene: Scene): void; destroy(): void };

/** A role's solid, from plain to intricate. */
const SOLID: Record<string, string> = {
  "issue-lead": "medium",
  "project-lead": "high",
  director: "premium",
};
Object.assign(TIER_SOLIDS, { antiprism: ANTIPRISM, diamond: DIAMOND });
/**
 * A session, or a workspace holding several, is an antiprism (or its role's solid), a subagent
 * a tetrahedron, a workflow step a diamond, and a background task a ball.
 */
const tierOf = (node: Node) => {
  if (node.shard) return "diamond";
  if (node.kind === "task") return "premium";
  if (node.kind === "subagent") return node.step ? "diamond" : undefined;
  // Whoever has sessions under them is drawn as a lead, with or without the role.
  const lead = node.children.some((c) => c.kind === "session") ? SOLID["project-lead"] : "antiprism";
  return SOLID[node.role ?? ""] ?? lead;
};
const STATE_WORDS: Record<State, string> = {
  waiting: "needs you",
  error: "failed",
  working: "working",
  idle: "idle",
  inactive: "not active",
};
const RED = "#ff4d4f";
const GREEN = "#4ade80";
const RED_RGB = [255, 77, 79];
const GREEN_RGB = [74, 222, 128];
/** A build workflow alone has nine steps, and they all stay while it runs. */
const MAX_MOONS = 12;

/** Kept across views, so that a message does not fly again in the next one. */
const post = createPost();
/** Likewise for the pushes on their way to the phone. */
const flights = createFlights();
/** Kept across views and reloads, so a merge made while none was drawing still bursts. */
const seePull = watchEnds(seenStates);
/** How long a merged or closed diamond takes to dissolve when its time is up. */
const FADE_MS = 1600;
/** What a loose pull request takes up, number included, and how fast it swirls, in pixels. */
const LOOSE_REACH = 24;
/** How far the sessions that follow a pull request up circle it, and how large they are, in pixels. */
const MOON = { out: 25, r: 6 };
const SMALL_MOON = { out: 14, r: 3.5 };
/** Of a follow-up that is done. */
const DONE = "#7c86a6";
const LOOSE_SPEED = 48;
/** Its diamond sits this far left of the middle of diamond and number. */
const LOOSE_OFFSET = 16;
/** Where they were, kept across views so they do not start over. */
const motes = new Map<string, Mote>();
const PULL_COLORS: Record<string, string> = { open: "#3fb950", draft: "#3fb950", merged: "#a371f7", closed: "#f85149" };
const CHECK_COLORS: Record<string, string> = { success: "#3fb950", failure: "#f85149", pending: "#d29922" };

export function createEngine(
  host: any,
  handlers: {
    onDrill(key: string): void;
    onOpen(node: Node): void;
    onBackground?(): void;
    /** Opens a pull request in the browser. */
    onPull?(url: string): void;
    /** A tap on a session picks it, even when only subagents hang under it. */
    tapOpens?: boolean;
  },
  small = false,
): Engine {
  let stage = small ? SMALL_STAGE : STAGE;
  // The sidebar lays its own sky, which reaches beyond this view.
  const sky = small ? null : createSky(host, false);
  const layer = (zIndex: number, tag = "canvas") => {
    const element = document.createElement(tag);
    Object.assign(element.style, { position: "absolute", zIndex: String(zIndex), pointerEvents: "none" });
    for (const [name, value] of Object.entries(CSS_VARS)) element.style.setProperty(name, value);
    host.appendChild(element);
    return element;
  };
  const far = layer(1);
  const figure = layer(2);
  const near = layer(3);
  const over = layer(4);
  const fx = createEffects();
  const satellites = createSatellites();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const moon = createMoon(still);
  let settings = DEFAULT_SETTINGS;
  const labels = layer(5, "div");
  Object.assign(labels.style, { inset: "0", overflow: "hidden" });
  Object.assign(host.style, { position: "relative", overflow: "hidden", background: small ? "transparent" : "#060a1c" });
  if (small)
    Object.assign(host.style, {
      maskImage: EDGE_FADE,
      webkitMaskImage: EDGE_FADE,
      maskComposite: "intersect",
      webkitMaskComposite: "source-in",
    });

  const start = performance.now();
  const machine = new FirstmateMachine(start);
  machine.requestEmote("greet", start);
  const orbit = new CrewOrbit(start, {
    ...DEFAULT_ORBIT,
    radius: small ? SMALL_RADIUS : 250,
    glyph: DEFAULT_ORBIT.glyph * (small ? 1.6 : 1),
  });
  const pointerSetup = resolvePointerSetup(true);
  let sim: any = null;
  /** What is drawn, its states calmed where tethers show instead. */
  let scene: Scene = { bodies: [], center: null, busy: false };
  /** The same bodies with their states as they are. */
  let raw: Node[] = [];
  /** Which way round each of the director's lines goes, in this view. */
  const turns: Turns = new Map();
  /** The directors now calmed. */
  let calm = new Set<string>();
  let shown: string | null = "";
  let hovered: string | null = null;
  /** Whether what is under the pointer is a build's ring. */
  let onRim = false;
  let here = new Set<string>();
  let pointer: { clientX: number; clientY: number } | null = null;
  /** `height` is what can be seen, below `top`, the covered part left out. */
  let view = { width: 0, height: 0, scale: 1, top: 0 };
  let full = { width: 0, height: 0 };
  /** Pixels covered, negative when at the top: where they are, and where they are going. */
  let inset = 0;
  let insetTarget = 0;
  /** The figure's size without anything covering it. */
  let baseScale = 1;
  let figurePx = FIGURE.max;
  const memory: Memory = { offsets: new Map(), cast: "" };
  /** When each step and each workflow circle was first drawn in this view. */
  const born = new Map<string, number>();
  /** A run's circle, or with `pulls` a build's ring. */
  type Ring = { owner: string; radius: number; index: number; item: number; steps: { angle: number; r: number; node: Node }[]; pulls?: string[] };
  let rings = new Map<string, Ring>();
  /** The runs on a circle in this frame, wherever their session is drawn. */
  let circled: Layout["runs"] = [];
  let ended: (Ring & { t: number; into: boolean })[] = [];
  /** Where a pull request still is after taking in its ring, and how far it is on its way (0..1), by address. */
  const arriving = new Map<string, { owner: string; x: number; y: number; move: number }>();
  let fresh = true;
  /** Where a run without steps was last drawn, by the session it circles, and measured from it. */
  const seeds = new Map<string, { dx: number; dy: number; r: number; node: Node; at: number }>();
  /** The runs now opening into their circles. */
  const opening = new Map<string, { seed: { dx: number; dy: number; r: number; node: Node }; t: number }>();
  /** Everything a pointer can land on, in scene coordinates, from the last frame. */
  /** `dot` marks an agent on a build's ring: the pointer means the ring there, not the agent. */
  let targets: { node: Node; x: number; y: number; reach: number; solid: number; dot?: boolean }[] = [];
  /** The build rings of the last frame, each for its issue's session; `spread` is how far its agents reach off it. */
  let rims: { node: Node; path: Point[]; at: Point; spread: number; dots: BuildRing["dots"] }[] = [];
  /** How the layout sized each shape, and the symbols it drew in place of several. */
  let sizes = new Map<string, Size>();
  let sums: Sum[] = [];
  /** What of the session looked inside is drawn as symbols round the figure. */
  let hub: ReturnType<typeof summarise>["sums"] = [];
  /** The build rings round the figure, inside a lead. */
  let hubBuilds: BuildRing[] = [];
  /** Inside a lead: its working plain builds, which circle the figure with the symbols. */
  let hubShards: Node[] = [];
  /** Whether the figure is looking at a session by itself. */
  let gazing = false;
  const tags = new Map<string, any>();

  function resize() {
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    // Decided here: a frame has no width yet when the engine is made.
    if (!small) {
      const narrow = width < NARROW_WIDTH;
      stage = narrow ? NARROW_STAGE : STAGE;
      orbit.tuning.radius = narrow ? NARROW_RADIUS : 250;
      orbit.tuning.glyph = DEFAULT_ORBIT.glyph * (narrow ? 1.8 : 1);
    }
    baseScale = Math.min(1.4, width / stage.width, height / stage.height);
    full = { width, height };
    for (const canvas of [far, near, over]) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      Object.assign(canvas.style, { left: "0", top: "0", width: `${width}px`, height: `${height}px` });
    }
    // A taller small view opens the rings towards a circle, so the height gets used.
    if (small)
      orbit.tuning.tilt = Math.min(1, Math.max(0.55, (height / baseScale / 2 - 45) / SMALL_RADIUS));
    const shorter = Math.min(width, height) / baseScale;
    figurePx = Math.min(FIGURE.max, Math.max(FIGURE.min, shorter * FIGURE.share));
    const size = Math.round(figurePx * baseScale);
    Object.assign(figure.style, {
      width: `${size}px`,
      height: `${size}px`,
      left: `${(width - size) / 2}px`,
      top: `${(height - size) / 2}px`,
    });
    sim = createSim(size, figure, 0, 0);
    place();
  }

  /** Centres the scene in what can be seen and sizes it to fit. */
  function place() {
    if (!full.width) return;
    const dpr = window.devicePixelRatio || 1;
    const covered = Math.min(Math.abs(inset), full.height * 0.75);
    const top = inset < 0 ? covered : 0;
    const height = full.height - covered;
    const t = Math.min(1, covered / 200);
    const narrow = !small && full.width < NARROW_WIDTH;
    const stageHeight = stage.height + (Math.min(stage.height, COVERED_HEIGHT) - stage.height) * t;
    if (!small) {
      const tilt = narrow ? 0.9 : DEFAULT_ORBIT.tilt;
      orbit.tuning.tilt = tilt + (Math.min(tilt, COVERED_TILT) - tilt) * t;
    }
    const scale = Math.min(1.4, full.width / stage.width, height / stageHeight);
    view = { width: full.width, height, scale, top };
    for (const canvas of [far, near, over])
      canvas.getContext("2d").setTransform(dpr * scale, 0, 0, dpr * scale, 0, (top - covered / 2) * dpr);
    // The figure is moved and shrunk as it is, so it does not start over.
    figure.style.transform = `translateY(${top - covered / 2}px) scale(${scale / baseScale})`;
  }

  /** Changes whenever a session does something. */
  const activity = (node: Node) => `${node.info?.updatedAt} ${node.info?.contextUsed} ${node.info?.cost}`;

  /** The workspace of each session taken out of its group. */
  let groups = new Map<string, string>();

  /** Pull requests with no session: they are no bodies of the orbit. */
  let loose: Node[] = [];

  function set(given: Scene) {
    sky?.earned(given.stars ?? 0);
    loose = given.bodies.filter((b) => b.kind === "pull");
    settings = given.settings ?? DEFAULT_SETTINGS;
    const inside = given.center;
    hub = inside ? summaryOf(inside, inside.children.filter((c) => !c.step)).sums : [];
    hubShards = inside?.children.filter((c) => c.shard) ?? [];
    // What a symbol stands for is no body of the orbit. Steps beyond those counted go too.
    const summed = new Set(hub.flatMap((sum) => sum.members.map((m) => m.key)));
    if (inside && settings.summariseWorkflow) for (const child of inside.children) if (child.step) summed.add(child.key);
    // Builds of the session looked inside are rings; what they started themselves are bodies.
    const ringed = new Set(inside?.children.filter((c) => c.issue !== undefined).map((c) => c.key));
    let bodies = given.bodies
      .flatMap((b) => (ringed.has(b.key) ? b.children.filter((c) => c.kind === "session") : [b]))
      .filter((b) => b.kind !== "pull" && !summed.has(b.key));
    // Grouped by machine there is no layout, and a workspace would be a body its sessions circle.
    groups = new Map();
    if (settings.perMachine && !inside && new Set(bodies.map((b) => b.machine ?? "")).size > 1)
      bodies = ungroup(bodies, groups);
    raw = bodies;
    // By what the last frame drew, so that a question that arrives is never red first.
    calm = tetheredNow(given.mail);
    const next = { ...given, bodies: bodies.map(hush) };
    const t = performance.now();
    const center = next.center?.key ?? null;
    // A change of view places everyone at once; within a view, arrivals fly in.
    const settled = center !== shown || scene.bodies.length === 0;
    if (center !== shown) {
      delete memory.k;
      memory.offsets.clear();
      delete memory.bare;
      born.clear();
      seeds.clear();
      opening.clear();
      rings = new Map();
      ended = [];
      fresh = true;
    }
    const wanted = new Map(next.bodies.map((b) => [b.key, b]));
    insetTarget = next.inset ?? 0;
    for (const id of orbit.present())
      if (!wanted.has(id)) {
        if (!settled && settings.sparks) fx.leave(id, t);
        orbit.discard(id);
      }
    // What circled a body and is gone collapses and flies into it.
    if (!settled && settings.sparks)
      for (const before of scene.bodies) {
        const after = wanted.get(before.key);
        if (!after) continue;
        const still = new Set(after.children.map((c) => c.key));
        for (const child of before.children)
          // Workflow steps have their own way out, and a run that opens into them does not leave.
          if (!child.step && !(child.workflow && after.children.some((c) => c.step)) && !still.has(child.key) && !wanted.has(child.key)) fx.leave(child.key, t, before.key);
      }
    for (const b of next.bodies) {
      const status = b.state === "working" ? "working" : "idle";
      const previous = scene.bodies.find((p) => p.key === b.key);
      // Arrivals take their seat at once and appear there when their spark lands.
      orbit.spawn(b.key, status, t, true);
      if (!settled && settings.sparks) {
        if (!previous) fx.arrive(b.key, t);
        else if (b.state === "working" && previous.state !== "working") fx.send(b.key, t);
        else if (b.state === "waiting" && previous.state !== "waiting") fx.burst(b.key, t);
        else if (previous.state === "working" && b.state === "idle") fx.back(b.key, t);
      }
      if (!settled && settings.flicker && previous && activity(b) !== activity(previous))
        fx.flicker(b.key, t);
      orbit.setStatus(b.key, status);
      orbit.setTier(b.key, tierOf(b));
      // A failed turn stutters.
      if (b.state === "error" && previous?.state !== "error") orbit.nudge(b.key, t);
    }
    shown = center;
    scene = next;
  }

  const tetheredNow = (mail: Mail[] = []) => tethered(mail, new Set(targets.map((t) => t.node.key)));

  /** A lead's question shows as its tether, not as red light on the director. */
  function hush(node: Node): Node {
    const children = node.children.map(hush);
    return { ...node, children, ...(calm.has(node.key) && node.hushed ? { state: node.hushed } : {}) };
  }

  /** Follows what the last frame drew: a lead or director that appears or leaves changes who is calm. */
  function rehush() {
    const next = tetheredNow(scene.mail);
    if (next.size === calm.size && [...next].every((key) => calm.has(key))) return;
    calm = next;
    scene = { ...scene, bodies: raw.map(hush) };
    for (const b of scene.bodies) orbit.setStatus(b.key, b.state === "working" ? "working" : "idle");
  }

  function tagFor(id: string) {
    let tag = tags.get(id);
    if (!tag) {
      tag = document.createElement("div");
      Object.assign(tag.style, {
        position: "absolute",
        transform: "translateX(-50%)",
        font: "12px system-ui, sans-serif",
        textAlign: "center",
        whiteSpace: "nowrap",
      });
      labels.appendChild(tag);
      tags.set(id, tag);
    }
    return tag;
  }

  /** `ring`: the card of a build's ring, where a click never looks inside. */
  function card(node: Node, open: boolean, ring = false): string {
    const short = node.name.length > 30 && !open ? `${node.name.slice(0, 29)}…` : node.name;
    if (!open) return short;
    const lines = [short.slice(0, 70), node.reason ?? STATE_WORDS[node.state]];
    lines.push(...details(node, settings));
    if (node.unread) lines.push("finished, not read yet");
    if (node.role) lines.push(node.role);
    if (node.host) lines.push(`on ${node.host}`);
    for (const child of node.children.slice(0, MAX_MOONS)) lines.push(`↳ ${child.name.slice(0, 50)}`);
    if (node.children.length > MAX_MOONS) lines.push(`↳ ${node.children.length - MAX_MOONS} more`);
    lines.push(looksInside(node) && !ring ? "click to look inside" : "click to open");
    return lines.join("\n");
  }

  /** What a finished one dissolves in: merged purple, closed red. */
  const PULL_COLORS: Record<string, string> = { open: "#3fb950", draft: "#3fb950", merged: "#a371f7", closed: "#f85149" };
  /** Where the diamonds are drawn now, in canvas units, so that each can be clicked. */
  let pullHits: { left: number; right: number; y: number; url: string }[] = [];
  const inCanvas = (event: { clientX: number; clientY: number }) => {
    const rect = over.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / view.scale, y: (event.clientY - rect.top) / view.scale };
  };
  function pullAt(event: { clientX: number; clientY: number }): string | null {
    const { x, y } = inCanvas(event);
    return pullHits.find((p) => x >= p.left && x <= p.right && Math.abs(y - p.y) <= 10 / view.scale)?.url ?? null;
  }
  /** The sessions following pull requests up, where this frame drew them, in canvas units. */
  let moonsAt: { node: Node; x: number; y: number }[] = [];
  const moonSize = () => (small ? SMALL_MOON : MOON);

  /**
   * The sessions that follow a pull request up, as small moons round it: one half of them behind
   * its diamond, which `between` draws. Each is orange at work, red where it needs you, else grey.
   */
  function drawFollowers(ctx: any, follow: readonly Node[], x: number, y: number, time: number, between: () => void) {
    if (!follow.length) return between();
    const out = moonSize().out / view.scale;
    const r = moonSize().r / view.scale;
    const tilt = -0.35;
    const moons = follow.map((node, k) => {
      const a = clockOf(time) / 1500 + (k / follow.length) * Math.PI * 2;
      const X = Math.cos(a) * out;
      const Y = Math.sin(a) * out * 0.5;
      return { node, k, front: Math.sin(a) > 0, x: x + X * Math.cos(tilt) - Y * Math.sin(tilt), y: y + X * Math.sin(tilt) + Y * Math.cos(tilt) };
    });
    const draw = ({ node, k, x, y }: (typeof moons)[number]) => {
      const needs = node.state === "waiting" || node.state === "error";
      const color = needs ? RED : node.state === "working" ? "#ffa257" : DONE;
      const middle = middleOf();
      if (node.state === "waiting") drawLight(ctx, x - middle.x, y - middle.y, r * 4, time);
      ctx.save();
      ctx.globalAlpha = needs ? 0.55 + 0.45 * flash(time) : 1;
      ctx.strokeStyle = color;
      ctx.fillStyle = color + "66";
      ctx.lineWidth = 1.4;
      // A little wider and narrower in turn, as a solid that turns.
      const wide = r * (0.45 + 0.3 * Math.abs(Math.cos(clockOf(time) / (node.state === "working" ? 400 : 1600) + k)));
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + wide, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - wide, y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      moonsAt.push({ node, x, y });
      targets.push({ node, x: x - middle.x, y: y - middle.y, reach: r * 1.4, solid: r });
    };
    ctx.save();
    ctx.strokeStyle = "#a9b4d6";
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, out, out * 0.5, tilt, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    moons.filter((m) => !m.front).forEach(draw);
    between();
    moons.filter((m) => m.front).forEach(draw);
  }

  /** The pull requests of the builds drawn in this frame, on their rings. */
  let ridden: { pull: Pull; x: number; y: number; outward: number; bare?: number }[] = [];
  const openPull = (url: string) => (handlers.onPull ? handlers.onPull(url) : void window.open(url, "_blank", "noopener"));

  const see = (pull: Pull, time: number) => seePull(pull, time, settings.keepMerged === "0");

  /** A diamond beside whoever's branch it is: the colour is its state and checks. */
  /** `bare` is the radius of the body it circles where space is tight: a smaller diamond, the number away from the figure. */
  function drawPull(ctx: any, pull: Pull, x: number, y: number, reach: number, time: number, outward?: number, bare?: number) {
    const color = pullColor(pull);
    const px = x + reach * 0.55 + 8;
    const py = y - reach * 0.55;
    const r = Math.min(7 / view.scale, bare === undefined ? Infinity : bare * BARE.size);
    ctx.save();
    const k = (time - see(pull, time).burst) / BURST_MS;
    let grow = 1;
    if (k < 1) {
      const out = 1 - (1 - k) ** 3;
      const flash = ctx.createRadialGradient(px, py, 0, px, py, 20 + out * 90);
      flash.addColorStop(0, `rgba(214,180,255,${0.95 * (1 - k)})`);
      flash.addColorStop(1, "rgba(163,113,247,0)");
      ctx.fillStyle = flash;
      ctx.beginPath();
      ctx.arc(px, py, 20 + out * 90, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255,255,255,${1 - k})`;
      for (let i = 0; i < 18; i++) {
        const far = 8 + out * (50 + (i % 3) * 18);
        ctx.beginPath();
        ctx.arc(px + Math.cos((i / 18) * Math.PI * 2) * far, py + Math.sin((i / 18) * Math.PI * 2) * far, 2.2 * (1 - k) + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      grow = 1 + 0.8 * (1 - k);
    }
    // Where only the animation is wanted, the diamond is used up by its own burst.
    const left = settings.keepMerged === "0" && pull.state === "merged" ? Math.max(0, 1 - k) : 1;
    ctx.globalAlpha = left;
    const size = r * grow * left;
    ctx.strokeStyle = color;
    ctx.fillStyle = color + "55";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(px, py - size);
    ctx.lineTo(px + size, py);
    ctx.lineTo(px, py + size);
    ctx.lineTo(px - size, py);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `600 ${11 / view.scale}px system-ui`;
    ctx.textAlign = "left";
    const label = `#${pull.number ?? "?"}`;
    // On a circle the number stands outside it, clear of the neighbours in the row.
    const width = ctx.measureText(label).width;
    // No room is kept for it there, so it points away from the figure, unless the view ends.
    const flip = bare !== undefined && (outward === undefined ? px < middleOf().x : Math.cos(outward) < 0) && px - size - 3 - width > 0;
    if (flip) ctx.fillText(label, px - size - 3 - width, py + 4);
    else if (outward === undefined || bare !== undefined) ctx.fillText(label, px + size + 3, py + 4);
    else {
      const far = 17 / view.scale;
      ctx.textAlign = "center";
      ctx.fillText(label, px + Math.cos(outward) * far * 1.3, py + Math.sin(outward) * far + 4 / view.scale);
    }
    if (pull.url)
      pullHits.push({ left: px - 12 / view.scale - (flip ? width : 0), right: px + size + (flip ? 0 : width) + 6 / view.scale, y: py, url: pull.url });
    ctx.restore();
  }

  /** The merged and closed diamonds drawn last, and those on their way out. */
  let shownDone = new Map<string, { x: number; y: number; color: string }>();
  let leaving: { x: number; y: number; color: string; t: number }[] = [];

  /** A diamond whose time is up turns, shrinks and scatters upwards, like sparks joining the sky. */
  function drawLeaving(ctx: any, drawn: typeof shownDone, time: number) {
    for (const [key, at] of shownDone) if (!drawn.has(key)) leaving.push({ ...at, t: time });
    shownDone = drawn;
    leaving = leaving.filter((l) => time - l.t < FADE_MS);
    for (const { x, y, color, t } of leaving) {
      const k = (time - t) / FADE_MS;
      const size = (7 / view.scale) * (1 - k);
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.6;
      ctx.translate(x, y - k * 10);
      ctx.rotate(k * Math.PI * 2);
      ctx.strokeRect(-size * 0.7, -size * 0.7, size * 1.4, size * 1.4);
      ctx.rotate(-k * Math.PI * 2);
      for (let i = 0; i < 9; i++) {
        const out = 4 + k * (18 + (i % 3) * 10);
        ctx.beginPath();
        ctx.arc(Math.cos(i * 0.7) * out, Math.sin(i * 0.7) * out * 0.6 - k * k * 40, 2 * (1 - k) + 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /** The pull requests a shape shows. */
  const shownPulls = (pulls: readonly Pull[] | undefined, time: number) => placed((pulls ?? []).filter((pull) => see(pull, time).visible || !!pull.follow?.length));

  const toggles = (): Summed => ({
    subagents: settings.summariseSubagents,
    tools: settings.summariseTools,
    workflow: settings.summariseWorkflow,
  });
  const toolCount = (node: Node) => (settings.tools ? (node.tools?.length ?? 0) : 0);
  /** The pull requests of every attempt of a build. */
  const pullsOf = (attempts: readonly Node[], time: number) =>
    settings.pullRequests ? shownPulls(attempts.flatMap((node) => node.pulls ?? []), time) : [];
  /** What they take of a ring: the diamond on it and its number outside; where space is tight, nothing. */
  const pullRoom = (build: Build, bare: boolean, time: number) => ({
    count: pullsOf(build.attempts, time).length,
    in: bare ? 0 : 7 / view.scale,
    out: bare ? 0 : 25 / view.scale,
  });
  /** What of a body's circle is drawn in full and what as symbols. */
  const summaryOf = (node: Node, members: Node[]) => summarise(members, runsOf(node), toolCount(node), toggles());

  /**
   * Who circles a shape, so that all share the circle evenly: its subagents, tasks and symbols
   * first (`moons` of them), then its pull requests, then its services.
   */
  function crowd(node: Node | null | undefined, moons: number, time: number) {
    const pulls = settings.pullRequests ? shownPulls(node?.pulls, time) : [];
    // Summarised tools are a symbol, counted among the moons.
    const services = settings.tools && !settings.summariseTools ? (node?.tools ?? []) : [];
    // With a run's circle there, they ride on it and take no place among the rest.
    // A summarised run has no circle to ride on.
    const onRun = pulls.length > 0 && !settings.summariseWorkflow && !!node?.children.some((child) => child.step) && !buildsOf(node).length;
    return { pulls, services, moons, onRun, total: moons + (onRun ? 0 : pulls.length) + services.length };
  }
  const extraOf = (node: Node, time: number) => crowd(node, 0, time).total;

  /** How far out a shape's pull requests and services reach, so that the next keeps clear. */
  function outerReach(node: Node, own: number, bare: boolean, ring: number, clear: number, time: number) {
    const { pulls, services, onRun } = crowd(node, 0, time);
    const reach = own * SIZE_PER_RADIUS;
    // A diamond with its number beside it takes about as much again as the way out to it.
    // With symbols the diamonds share their circle. Where space is tight no room is kept for the number.
    const moonRoom = pulls.some((pull) => pull.follow?.length) ? (moonSize().out + moonSize().r) / view.scale : 0;
    const number = Math.max(bare ? 7 / view.scale : 18 / view.scale, moonRoom);
    // Outside rings all share one circle. Pull requests on a circle of steps take no room of their own.
    if (clear) {
      const room = Math.max(pulls.length && !onRun ? number : 0, services.length ? 10 : 0);
      return room ? clear + room : 0;
    }
    const diamonds = !pulls.length ? 0
      : ring ? ring + number
      : bare ? own * BARE.out + own * BARE.size
      : Math.max(reach * 0.55, 0) + 16 / view.scale + number;
    const satellites = !services.length ? 0 : reach + 14 + 10;
    return Math.max(diamonds, satellites);
  }

  /**
   * A shape's pull requests circling it. `inner` is how far out its own circles reach, so the
   * diamonds pass outside them.
   */
  function circling(round: ReturnType<typeof crowd>, x: number, y: number, inner: number, time: number, pace: number, run?: Layout["runs"][number]) {
    return round.pulls.map((pull, i) => {
      // On its run's circle, next in the row behind the last step.
      if (run) {
        const angle = (run.steps.at(-1)?.angle ?? 0) + 1.5 * (i + 1) * gapOf(run.radius, run.item);
        const at = project({ ...run.gyro, x, y }, angle);
        return { pull, x: at.x, y: at.y, outward: Math.atan2(at.y - y, at.x - x) };
      }
      const angle = around(round.moons + i, round.total, time, pace);
      const radius = inner + 16 / view.scale;
      return { pull, x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius };
    });
  }

  /** How far out a shape's circles of steps reach, and at least `reach`. */
  const outerOf = (key: string, reach: number) =>
    Math.max(reach, ...[...rings.values()].filter((ring) => ring.owner === key).map((ring) => ring.radius));

  let machines: string[] = [];
  /** The middle and size of one machine's orbit, around the figure. */
  function seat(i: number) {
    const width = view.width / view.scale;
    const height = view.height / view.scale;
    const angle = (i / machines.length) * Math.PI * 2 + Math.PI;
    return {
      x: Math.cos(angle) * width * 0.32,
      y: Math.sin(angle) * height * 0.3 + (machines.length > 2 ? height * 0.04 : 0),
      rx: Math.min(width * 0.13, 110),
      ry: Math.min(height * 0.1, 60),
    };
  }
  function cluster(crew: any[], byKey: Map<string, Node>, now: number) {
    machines.forEach((name, i) => {
      const at = seat(i);
      const members = crew
        .filter((cm) => (byKey.get(cm.id)?.machine ?? "") === name)
        // The sessions of a workspace next to each other.
        .sort((a, b) => (groups.get(a.id) ?? a.id).localeCompare(groups.get(b.id) ?? b.id) || a.id.localeCompare(b.id));
      members.forEach((cm, k) => {
        const angle = now / 6000 + (k / members.length) * Math.PI * 2;
        cm.x = at.x + Math.cos(angle) * at.rx;
        cm.y = at.y + Math.sin(angle) * at.ry;
        cm.depth = (Math.sin(angle) + 1) / 2;
        cm.trail = [];
      });
    });
  }

  /** What a ring's turning goes by: it stands with reduced motion asked for. */
  const clockOf = (time: number) => (still ? 0 : time);

  /** A node's runs on their circles round (`x`, `y`), where no layout places them. */
  function ring(node: Node, x: number, y: number, radius: number, gap: number, item: number, time: number): Layout["runs"] {
    const of = (settings.summariseWorkflow ? 0 : runsOf(node).length) + buildsOf(node).length;
    const runs = (settings.summariseWorkflow ? [] : runsOf(node)).map(([run, steps], i) =>
      runRing(node.key, run, steps, x, y, radius + i * gap, item, time, { i, of }, clockOf(time)),
    );
    circled.push(...runs);
    return runs;
  }

  /**
   * A workflow's ring in its colour, from angle `from` for `sweep` of a turn: the half behind its
   * middle under the shapes, the half in front over them. `tint` is a state that outshines the
   * colour, `lit` that the pointer is on it and `dim` that it is on another.
   */
  function drawOrbit(g: Gyro, index: number, sweep: number, { from = 0, strength = 1, tint, lit, dim }: { from?: number; strength?: number; tint?: number[] | null; lit?: boolean; dim?: boolean } = {}) {
    if (sweep <= 0) return;
    const middle = middleOf();
    const color = tint ? `rgb(${tint})` : hueOf(index);
    const thin = (lit ? 2 : 1) * (small ? 0.8 : 1);
    const shifted = { ...g, x: middle.x + g.x, y: middle.y + g.y };
    for (const [a, b] of orbitPath(shifted, from, sweep, { color, strength: strength * (dim ? 0.28 : 1), width: thin })) {
      const deep = (a.depth + b.depth) / 2;
      const ctx = (a.z + b.z > 0 ? near : far).getContext("2d");
      const width = (0.6 + 1.3 * deep) * thin;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      // A ring that needs you glows round its line.
      if (tint) {
        ctx.lineWidth = width * 5;
        ctx.globalAlpha = 0.25 * strength;
        ctx.stroke();
      }
      ctx.lineWidth = width;
      ctx.globalAlpha = (tint ? 1 : 0.16 + 0.68 * deep) * strength * (dim ? 0.28 : 1);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** A build's ring round its lead, with all it has on it. */
  function drawBuild(ring: BuildRing, time: number) {
    const tint = tintOf(ring.node);
    // A retry's ring is on screen with any of its attempts.
    const strength = pulse(ring.node, time, ring.attempts);
    const over = onRim ? hovered : null;
    const lit = over === ring.node.key;
    drawOrbit(ring.gyro, ring.index, 1, { strength, tint: tint === RED_RGB || tint === GREEN_RGB ? tint : null, lit, dim: !!over && !lit });
    const path = ringPoints(ring.gyro);
    const spread = Math.max(0, ...ring.dots.map((dot) => dot.r * 1.4));
    // Where the figure looks for it: at its first agent, else at where its row starts.
    const at = ring.dots[0] ?? path[0]!;
    rims.push({ node: ring.node, path, at: { x: at.x, y: at.y, z: 0, depth: 0.5 }, spread, dots: ring.dots });
    sums.push(...ring.sums);
    const ctx = near.getContext("2d");
    const middle = middleOf();
    const solid = (spot: BuildRing["dots"][number], i: number) =>
      drawSmall(spot.node, spot.x, spot.y, spot.depth, spot.r * SIZE_PER_RADIUS, i, time);
    ring.dots.forEach((dot, i) => {
      if (ring.full) solid(dot, i);
      else {
        ctx.save();
        ctx.fillStyle = sumColor(dot.node);
        ctx.globalAlpha = dot.node.state === "inactive" ? 0.45 : 1;
        ctx.beginPath();
        ctx.arc(middle.x + dot.x, middle.y + dot.y, Math.max(1.4, dot.r), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    });
    ring.leaves.forEach(solid);
    for (const { node, x, y, r } of ring.dots) targets.push({ node, x, y, reach: r * 1.4, solid: r, dot: true });
    for (const { node, x, y, r } of ring.leaves) targets.push({ node, x, y, reach: r * 1.4, solid: r });
    ring.sums.forEach((sum, i) => drawSum(sum, i, time));
    for (const service of ring.services) {
      ctx.save();
      ctx.strokeStyle = "#d9ccff";
      ctx.lineWidth = 1.2;
      drawService(ctx, service.name, middle.x + service.x, middle.y + service.y, service.r, time);
      ctx.restore();
    }
    const pulls = pullsOf(ring.attempts, time);
    // The radius `drawPull` takes its smaller diamond from, where space is tight.
    const bare = sizes.get(ring.owner)?.bare ? 10 / view.scale : undefined;
    ring.pulls.forEach((spot, i) =>
      ridden.push({ pull: pulls[i]!, x: middle.x + spot.x, y: middle.y + spot.y, outward: spot.angle, bare }),
    );
  }

  /** Inside a lead: its builds on rings round the figure, outside all else of it. */
  function ringsRound(center: Node | null, time: number): BuildRing[] {
    const builds = center ? buildsOf(center) : [];
    if (!center || !builds.length) return [];
    const diamonds = !settings.summariseWorkflow;
    const runs = diamonds ? runsOf(center).length : 0;
    const own = crowd(center, inHub(), time);
    const agent = hubRadius() * (diamonds ? 0.7 : 0.7 * DOT);
    // Innermost: round the figure, or round the circles of its own workflow.
    const from = (runs ? runsFrom() + (runs - 1) * RING_GAP : core() + HUB.out) + agent + 8;
    const rings = builds.map((build) => {
      const pull = pullRoom(build, false, time);
      const riders = ridersOf(build, toggles(), toolCount, pull.count);
      return { build, riders, marks: { dot: agent, leaf: hubRadius() * 0.7, sum: hubRadius(), pull } };
    });
    const rooms = rings.map(({ riders, marks }) => roomOf(riders, marks));
    // Sessions beside the rings need room further out.
    const around = inHub() || own.pulls.length || own.services.length ? 4 * hubRadius() : 0;
    const edge = Math.min(view.width, view.height) / view.scale / 2 - (scene.bodies.some((b) => !b.step) ? 60 : 12) - around;
    const extra = rooms.reduce((sum, room) => sum + room.in + room.out - 2 * agent, 0);
    const gap = builds.length > 1 ? Math.max(3, Math.min(diamonds ? BUILD_GAP.full : BUILD_GAP.dots, (edge - from - agent - extra) / (builds.length - 1))) : 0;
    const radii = ringRadii(rooms, from, gap, agent);
    const own_runs = diamonds ? runsOf(center).length : 0;
    return rings.map(({ build, riders, marks }, i) =>
      buildRing(build, riders, marks, center.key, 0, 0, radii[i]!, diamonds, time, { i: own_runs + i, of: own_runs + rings.length }, clockOf(time)),
    );
  }

  /**
   * Inside a session with workflow steps: each run on its circle round the figure, which stands
   * for the session, and everyone else in a fixed seat further out. Steps without a place on a
   * circle are taken out of `crew`.
   */
  function line(crew: any[], center: Node, time: number) {
    const runs = ring(center, 0, 0, runsFrom(), RING_GAP, hubRadius() * 0.7, time);
    const spots = new Map(runs.flatMap((run) => run.steps).map((spot) => [spot.key, spot]));
    const others = scene.bodies.filter((n) => !n.step).map((n) => n.key);
    const past = hubRim() ? hubReach(time) + 30 : 0;
    const rx = Math.max(90, past, Math.min(view.width / view.scale / 2 - 70, 270));
    const ry = Math.max(70, past, Math.min(full.height / view.scale / 2 - 60, 190));
    return crew.filter((cm) => {
      const spot = spots.get(cm.id);
      const i = others.indexOf(cm.id);
      if (spot) Object.assign(cm, { x: spot.x, y: spot.y, depth: spot.depth, trail: [] });
      else if (i >= 0) {
        const angle = -Math.PI / 2 + (i / others.length) * Math.PI * 2;
        Object.assign(cm, { x: Math.cos(angle) * rx, y: Math.sin(angle) * ry, depth: (Math.sin(angle) + 1) / 2, trail: [] });
      }
      return spot || !scene.bodies.some((n) => n.key === cm.id && n.step);
    });
  }

  /** Whether a node is, or holds, a chat that is on screen. */
  function holds(node: Node, keys: Set<string>): boolean {
    return (
      keys.has(node.key) ||
      (!!node.place && keys.has(node.place)) ||
      node.children.some((child) => holds(child, keys))
    );
  }

  /** What needs you is red and a finished, unread answer green, whatever else it is. */
  function tintOf(node: Node): number[] | null {
    if (node.state === "waiting" || node.state === "error") return RED_RGB;
    if (node.unread && node.state !== "working") return GREEN_RGB;
    return node.badge ? GOLD_RGB : null;
  }

  /** A request for permission flashes; the chat you are in breathes slowly. */
  const pulse = (node: Node, time: number, all = [node]) => {
    if (node.state === "waiting") return 0.25 + 0.75 * flash(time);
    return all.some((n) => holds(n, here)) ? 0.6 + 0.4 * Math.sin((time / 2600) * Math.PI * 2) : 1;
  };

  /** 0 or 1, switching hard: on at once, off after a short tail. Under two flashes a second. */
  const flash = (time: number) => {
    const phase = (time % 700) / 700;
    return phase < 0.45 ? 1 : Math.max(0, 1 - (phase - 0.45) / 0.12);
  };

  /** A red light behind what waits for you: no outline, only glow. */
  function drawLight(ctx: any, x: number, y: number, size: number, time: number) {
    const cx = view.width / 2 / view.scale + x;
    const cy = full.height / 2 / view.scale + y;
    const wide = size * (1.2 + 0.3 * flash(time));
    // The full screen has no fade, so there the light stays inside it.
    const radius = small ? wide : Math.min(wide, cx, cy, view.width / view.scale - cx, full.height / view.scale - cy);
    if (radius <= 0) return;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    const strength = 0.05 + 0.95 * flash(time);
    glow.addColorStop(0, `rgba(255,77,79,${strength})`);
    glow.addColorStop(0.45, `rgba(255,77,79,${strength * 0.45})`);
    glow.addColorStop(1, "rgba(255,77,79,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHalo(ctx: any, x: number, y: number, radius: number, strength: number) {
    const cx = view.width / 2 / view.scale + x;
    const cy = full.height / 2 / view.scale + y;
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    halo.addColorStop(0, `rgba(${GOLD_RGB},${0.42 * strength})`);
    halo.addColorStop(0.5, `rgba(${GOLD_RGB},${0.16 * strength})`);
    halo.addColorStop(1, `rgba(${GOLD_RGB},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBody(ctx: any, frame: any, node: Node, time: number) {
    const tint = tintOf(node);
    const waits = node.state === "waiting";
    // A closed lead stays gold, but faint.
    const dim = tint === GOLD_RGB && node.state === "inactive" ? 0.5 : 1;
    if (waits) drawLight(ctx, frame.x, frame.y, frame.size, time);
    else if (tint === GOLD_RGB) drawHalo(ctx, frame.x, frame.y, frame.size * 1.25, dim);
    drawCrewmate(
      ctx,
      // Tinted shapes are drawn as brightly as working ones, so the colour reads.
      {
        ...frame,
        size: frame.size * (waits ? 1.35 : 1),
        alpha: (tint ? fx.shown(frame.id, time) * dim : frame.alpha) * pulse(node, time),
        ...(tint ? { status: "working", work: 1 } : {}),
      },
      view.width / 2 / view.scale,
      full.height / 2 / view.scale,
      tint ? { ...COLORS, accent: tint, hot: tint, quiet: tint } : COLORS,
      time,
    );
  }

  function drawLabels() {
    const { width, height, scale, top } = view;
    const seen = new Set<string>();
    for (const { node, x, y, reach, rim } of labelled()) {
      const open = hovered === node.key;
      const current = holds(node, here);
      // Names show under the pointer only: what needs you blinks instead.
      if (!open) continue;
      const urgent = node.state === "waiting" || node.state === "error";
      seen.add(node.key);
      const tag = tagFor(node.key);
      const text = node.kind === "pull"
        ? `${node.name.length > 34 ? `${node.name.slice(0, 33)}…` : node.name}\n${node.project} · ${node.pulls?.[0]?.state}`
        : small
        ? `${node.name.length > 26 ? `${node.name.slice(0, 25)}…` : node.name}${open ? `\n${[node.reason ?? STATE_WORDS[node.state], ...details(node, settings)].join("\n")}` : ""}`
        : card(node, open, rim);
      const running = node.children.filter((c) => c.kind === "subagent" && c.state === "working").length;
      const tasks = node.children.filter((c) => c.kind === "task").length;
      const counts = [running ? `${running} sub` : "", tasks ? `${tasks} task` : ""].filter(Boolean);
      const summed = sums.filter((sum) => sum.owner === node.key).map((sum) => `${sum.count} ${sum.kind === "workflow" ? "steps" : sum.kind}`);
      const listed = summed.length ? `${text}\n${summed.join(" · ")}` : text;
      const counted = !open && counts.length ? `${listed} · ${counts.join(" · ")}` : listed;
      // The hover card already says it, as the reason.
      const full = !open && node.waitingFor ? `${counted}\nwaiting for ${node.waitingFor.join(", ").slice(0, 40)}` : counted;
      if (tag.textContent !== full) tag.textContent = full;
      Object.assign(tag.style, {
        left: `${width / 2 + x * scale}px`,
        top: `${top + height / 2 + (y + reach * 0.8) * scale}px`,
        color: urgent ? RED : current ? "#ffffff" : node.unread && node.state !== "working" ? GREEN : "#c9d1e0",
        fontWeight: urgent || current ? "600" : "400",
        opacity: String(open ? 1 : node.state === "inactive" ? 0.45 : 0.9),
        whiteSpace: "pre",
        background: open ? "#10162aee" : "transparent",
        padding: open ? "6px 10px" : "0",
        borderRadius: "8px",
        zIndex: open ? "2" : "1",
        fontSize: small ? "11px" : "12px",
      });
      // Nothing is cut off at the edges of a small view.
      const half = tag.offsetWidth / 2;
      tag.style.left = `${Math.min(width - half - 2, Math.max(half + 2, width / 2 + x * scale))}px`;
      tag.style.top = `${top + Math.min(height - tag.offsetHeight - 2, height / 2 + (y + reach * 0.8) * scale)}px`;
    }
    for (const [id, tag] of tags) {
      if (seen.has(id)) continue;
      tag.remove();
      tags.delete(id);
    }
  }

  /** What may carry a name. A ring has no one place, so its card is at the pointer. */
  function labelled(): { node: Node; x: number; y: number; reach: number; rim?: boolean }[] {
    const rim = onRim ? rims.find((r) => r.node.key === hovered) : undefined;
    if (!rim || !pointer) return targets.filter((t) => !t.dot);
    return [{ node: rim.node, ...inScene(pointer), reach: 14, rim: true }];
  }

  /** To a subagent or step at work: dashes that run towards it. Sessions only circle, with no line. */
  function drawLink(ctx: any, fromX: number, fromY: number, toX: number, toY: number, child: Node, time: number) {
    const cx = view.width / 2 / view.scale;
    const cy = full.height / 2 / view.scale;
    ctx.save();
    ctx.strokeStyle = child.state === "waiting" ? RED : "#ffa257";
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    ctx.lineDashOffset = -time / 60;
    ctx.beginPath();
    ctx.moveTo(cx + fromX, cy + fromY);
    ctx.lineTo(cx + toX, cy + toY);
    ctx.stroke();
    ctx.restore();
  }

  /** A shape that is not one of the orbit's bodies: it circles one. */
  function drawSmall(node: Node, x: number, y: number, depth: number, size: number, i: number, time: number) {
    const shape = {
      id: node.key,
      status: node.state === "working" ? "working" : "idle",
      phase: "orbiting",
      leaveMode: null,
      x,
      y,
      depth,
      size,
      // A finished step of a running workflow stays readable.
      alpha: node.state !== "inactive" ? 1 : node.step ? 0.75 : small ? 0.6 : 0.35,
      unfold: 1,
      spark: 0,
      trail: [],
      work: node.state === "working" ? 1 : 0,
      spin: time / 900 + i,
      nudge: 0,
      flash: 0,
      flicker: 0,
      seed: i * 137,
      tier: tierOf(node),
    };
    drawBody((depth >= 0.5 ? near : far).getContext("2d"), shape, node, time);
    // Where it is, so it can leave from there.
    fx.seen(node.key, { ...shape, alpha: 1, work: 0, status: "idle" });
  }

  const middleOf = () => ({ x: view.width / 2 / view.scale, y: full.height / 2 / view.scale });

  /** The phone round the figure as it is now drawn, in CSS pixels. */
  const handset = () => phoneOrbit(figurePx * FIGURE_REACH * view.scale, small);
  /** How far out the figure reaches, the ring of the phone included. */
  const core = () => Math.max(figurePx * FIGURE_REACH, scene.mobile ? handset().reach / view.scale : 0);
  /** The innermost run's circle round the figure: its steps keep off the phone too. */
  const runsFrom = () => Math.max(figurePx * FIGURE_REACH + RING_AIR, core() + 14);
  const hubRadius = () => {
    const unit = Math.min(1.25, Math.min(view.width, view.height) / view.scale / 500) * (small ? SMALL_GROW : 1);
    return Math.min(HUB.max, HUB.r * unit);
  };
  /** Whether anything circles a shard. */
  const hasHelpers = (shard: Node) => {
    const { leaves, sums } = helpersOf(shard, toggles(), toolCount(shard));
    return !!(leaves.length || sums.length || (settings.tools && shard.tools?.length));
  };

  /**
   * A shard's subagents, tasks and symbols close round it, where no layout places them. Its
   * services share that circle, so nothing of its own is ever out where it reads as its lead's.
   */
  function drawHelpers(shard: Node, x: number, y: number, r: number, time: number, pace: number) {
    const { leaves, sums: symbols } = helpersOf(shard, toggles(), toolCount(shard));
    const total = crowd(shard, leaves.length + symbols.length, time).total;
    const at = (i: number) => {
      const angle = around(i, total, time, pace);
      return { x: x + Math.cos(angle) * r * NEAR, y: y + Math.sin(angle) * r * NEAR, depth: (Math.sin(angle) + 1) / 2 };
    };
    leaves.forEach((leaf, i) => {
      const spot = at(i);
      drawSmall(leaf, spot.x, spot.y, spot.depth, r * TINY * SIZE_PER_RADIUS, i, time);
      targets.push({ node: leaf, x: spot.x, y: spot.y, reach: r * TINY * 1.4, solid: r * TINY });
    });
    symbols.forEach((symbol, i) => {
      const spot = at(leaves.length + i);
      const sum = { owner: shard.key, ...symbol, x: spot.x, y: spot.y, r: r * TINY };
      sums.push(sum);
      drawSum(sum, i, time);
    });
  }

  /** How many circle the figure closely: symbols and shards. */
  const inHub = () => hub.length + hubShards.length;
  /** How far past the figure they reach, with what circles a shard, where there is no ring. */
  const hubWidth = () => (inHub() ? HUB.out + hubRadius() * (hubShards.some(hasHelpers) ? 3 : 1) : 0);
  /** How far out the rings round the figure go, 0 without any. */
  const hubRim = () => {
    const runs = !scene.center || settings.summariseWorkflow ? 0 : runsOf(scene.center).length;
    const circles = runs ? runsFrom() + (runs - 1) * RING_GAP + hubRadius() : 0;
    return Math.max(circles, hubBuilds.at(-1)?.reach ?? 0);
  };
  /** How far what circles a shard reaches from it, 0 where none has anything round it. */
  const hubSpread = () => (hubShards.some(hasHelpers) ? hubRadius() * 0.7 * (NEAR + TINY) : 0);
  /** The circle of all round the figure that is on no ring: close to it, or outside the rings. */
  const hubCircle = () => {
    const rim = hubRim();
    return rim ? beyond(rim, hubRadius() * 0.7, Math.max(hubRadius(), hubSpread())) : core() + HUB.out;
  };
  /** How far out the figure, the rings and what circles round it reach. */
  const hubReach = (time: number) => {
    const rim = hubRim();
    if (!rim) return core() + hubWidth();
    const { pulls, services, onRun } = crowd(scene.center, 0, time);
    const room = Math.max(
      inHub() ? Math.max(hubRadius(), hubSpread()) : 0,
      (pulls.length && !onRun) || services.length ? 25 / view.scale : 0,
    );
    return room ? hubCircle() + room : rim;
  };

  /** The symbols and shards of the session looked inside, sharing a circle with its pull requests and services. */
  function drawHub(time: number, pace: number) {
    if (!scene.center) return;
    const { total } = crowd(scene.center, inHub(), time);
    const radius = hubCircle();
    const ringed = !!hubRim();
    hub.forEach((sum, i) => {
      const angle = around(i, total, time, pace);
      drawSum({ owner: scene.center!.key, ...sum, x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, r: hubRadius() }, i, time);
    });
    const r = hubRadius() * 0.7;
    hubShards.forEach((shard, n) => {
      const angle = around(hub.length + n, total, time, pace);
      // Further out with something round it, which so keeps off the figure. Outside rings there is room.
      const out = radius + (!ringed && hasHelpers(shard) ? r * NEAR : 0);
      const x = Math.cos(angle) * out;
      const y = Math.sin(angle) * out;
      drawSmall(shard, x, y, (Math.sin(angle) + 1) / 2, r * SIZE_PER_RADIUS, n, time);
      targets.push({ node: shard, x, y, reach: r * 1.4, solid: r });
      drawHelpers(shard, x, y, r, time, pace);
    });
  }

  /** Where the layout puts every shape, or nothing when this view keeps fixed seats or clusters. */
  function arrange(time: number, elapsed: number): Layout | null {
    if (machines.length > 1 || (scene.center && scene.bodies.some((b) => b.step))) return null;
    return layout(scene.bodies, {
      width: view.width / view.scale,
      height: view.height / view.scale,
      robot: hubReach(time),
      grow: small ? SMALL_GROW : 1,
      trim: small ? SMALL_TRIM : 1,
      now: time,
      still,
      memory,
      summed: toggles(),
      extra: (node) => extraOf(node, time),
      tools: toolCount,
      pulls: (build, bare) => pullRoom(build, bare, time),
      outer: (node, own, bare, ring, clear) => outerReach(node, own, bare, ring, clear, time),
      elapsed,
    });
  }

  /** How far `k` is from `a` to `b`, 0..1. */
  const part = (k: number, a: number, b: number) => Math.max(0, Math.min(1, (k - a) / (b - a)));
  const easeBoth = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
  /** Past the target and back. */
  const spring = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;

  /** The light where a step splits off. */
  function drawBud(x: number, y: number, strength: number, radius = 16) {
    const ctx = far.getContext("2d");
    const middle = middleOf();
    const glow = ctx.createRadialGradient(middle.x + x, middle.y + y, 0, middle.x + x, middle.y + y, radius);
    glow.addColorStop(0, `rgba(255,200,130,${0.8 * strength})`);
    glow.addColorStop(1, "rgba(255,200,130,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(middle.x + x, middle.y + y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  /**
   * A run at `m` (0..1) of opening: its shape moves to the first seat, each step splits off
   * the one before and slides round to its own on the circle, drawn as the shape arrives.
   * Gives back where each step is and how large.
   */
  function drawOpening(run: Layout["runs"][number], from: { x: number; y: number; r: number; node: Node }, m: number, time: number) {
    const first = run.steps[0]!;
    const move = easeBoth(part(m, 0, 0.25));
    const size = from.r * SIZE_PER_RADIUS * (1 - part(m, 0.25, 0.4));
    if (size > 0.1) drawSmall(from.node, from.x + (first.x - from.x) * move, from.y + (first.y - from.y) * move, 1, size, 0, time);
    const each = 0.6 / run.steps.length;
    const at = run.steps.map((step, i) => {
      const p = part(m, 0.25 + i * each, 0.25 + (i + 1) * each);
      if (p === 0) return { key: step.key, x: step.x, y: step.y, grow: 0 };
      const before = run.steps[i - 1] ?? step;
      const angle = before.angle + (step.angle - before.angle) * easeBoth(p);
      const { x, y } = project(run.gyro, angle);
      if (p < 1) drawBud(x, y, Math.sin(p * Math.PI));
      return { key: step.key, x, y, grow: i ? 0.3 + 0.7 * spring(p) : spring(p) };
    });
    drawOrbit(run.gyro, run.index, move, { from: first.angle });
    return at;
  }

  /** 0..1 since something first showed; what was there when the view opened is complete. */
  function since(key: string, time: number, ms: number) {
    let at = born.get(key);
    if (at === undefined) born.set(key, (at = fresh ? -Infinity : time));
    return Math.min(1, (time - at) / ms);
  }

  /** Where `a` is on a ring of `owner`, as it turns now. */
  const onRing = (ring: Ring, owner: { x: number; y: number }, time: number) => gyro(ring.index, owner.x, owner.y, ring.radius, clockOf(time));
  /** Where its pull request is on it: just past the last step. */
  const pastRow = (ring: Ring) => (ring.steps.at(-1)?.angle ?? 0) + 1.5 * gapOf(ring.radius, ring.item);

  /**
   * A workflow that ended with a pull request on its ring: at `k` (0..1) its steps slide round
   * into that, the ring unwinds behind them, and the diamond then leaves for its own orbit.
   */
  function drawAbsorbed(ring: Ring, owner: { x: number; y: number }, url: string | undefined, k: number, time: number) {
    const n = ring.steps.length;
    const gather = part(k, 0, 0.7);
    const g = onRing(ring, owner, time);
    const at = pastRow(ring);
    let taken = 0;
    ring.steps.forEach((step, i) => {
      const p = easeBoth(absorbing(i, n, gather));
      if (p === 1) return void (taken += 1);
      const spot = project(g, step.angle + (at - step.angle) * p);
      drawSmall(step.node, spot.x, spot.y, spot.depth, step.r * SIZE_PER_RADIUS * (1 - 0.6 * p), i, time);
    });
    const from = (ring.steps[0]?.angle ?? at) + (at - (ring.steps[0]?.angle ?? at)) * easeBoth(gather);
    drawOrbit(g, ring.index, 1 - gather, { from: at });
    const spot = project(g, n ? at : from);
    const move = easeBoth(part(k, 0.75, 1));
    // The light grows with every step it has taken in.
    if (taken) drawBud(spot.x, spot.y, 1 - move, 10 + taken * 3);
    if (url) arriving.set(url, { owner: ring.owner, x: spot.x - owner.x, y: spot.y - owner.y, move });
  }

  const sumColor = (node: Node) => {
    const tint = tintOf(node);
    if (tint) return `rgb(${tint})`;
    return node.state === "working" ? "#ffa257" : "#7fdcff";
  };

  /**
   * One symbol for several of a kind: a small ring with a dot for each in its own colour, or for
   * a workflow an arc for each step, round the shape of the most urgent one.
   */
  function drawSum(sum: Sum, i: number, time: number) {
    const ctx = near.getContext("2d");
    const middle = middleOf();
    const x = middle.x + sum.x;
    const y = middle.y + sum.y;
    const tools = sum.kind === "tools";
    const step = (Math.PI * 2) / sum.count;
    ctx.save();
    if (sum.kind === "workflow")
      sum.members.forEach((node, n) => {
        ctx.strokeStyle = sumColor(node);
        ctx.globalAlpha = node.state === "inactive" ? 0.3 : 1;
        ctx.lineWidth = Math.max(1.5, sum.r / 4);
        ctx.beginPath();
        ctx.arc(x, y, sum.r, -Math.PI / 2 + n * step + step * 0.15, -Math.PI / 2 + (n + 1) * step - step * 0.15);
        ctx.stroke();
      });
    else {
      ctx.strokeStyle = tools ? "#d9ccff" : "#ffa257";
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, sum.r, 0, Math.PI * 2);
      ctx.stroke();
      for (let n = 0; n < sum.count; n++) {
        const node = sum.members[n];
        const angle = time / 1100 + n * step;
        ctx.globalAlpha = node?.state === "inactive" ? 0.35 : 1;
        ctx.fillStyle = node ? sumColor(node) : "#d9ccff";
        ctx.beginPath();
        ctx.arc(x + Math.cos(angle) * sum.r, y + Math.sin(angle) * sum.r, Math.max(1.4, sum.r * 0.19), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (tools) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#d9ccff";
      ctx.lineWidth = 1.2;
      drawService(ctx, "", x, y, sum.r * 0.5, time);
    }
    ctx.restore();
    if (tools) return;
    const urgent = ["waiting", "error", "working"].map((state) => sum.members.find((m) => m.state === state)).find(Boolean) ?? sum.members[0]!;
    // Under a key of its own, so the member it is drawn after is not tracked here.
    drawSmall({ ...urgent, key: `${sum.owner}|${sum.kind}` }, sum.x, sum.y, 1, sum.r * 0.55 * SIZE_PER_RADIUS, i, time);
  }

  /** Everything that circles a body, and the sessions round a lead. */
  function drawArranged(plan: Layout, time: number) {
    const next = new Map<string, Ring>();
    const steps = new Set<string>();
    /** Steps still splitting off, where each is meanwhile. */
    const riding = new Map<string, { x: number; y: number; grow: number }>();
    for (const run of plan.runs) {
      const owner = plan.spots.get(run.owner);
      const seed = seeds.get(run.owner);
      if (!born.has(run.id) && !fresh && owner && seed && time - seed.at < 1000) {
        opening.set(run.id, { seed, t: time });
        born.set(run.id, -Infinity);
        for (const step of run.steps) born.set(step.key, -Infinity);
        seeds.delete(run.owner);
      }
      const open = opening.get(run.id);
      const m = open && owner ? (time - open.t) / OPEN_MS : 1;
      if (m >= 1) {
        opening.delete(run.id);
        drawOrbit(run.gyro, run.index, since(run.id, time, CIRCLE_MS));
      } else {
        const { seed } = open!;
        const from = { ...seed, x: owner!.x + seed.dx, y: owner!.y + seed.dy };
        for (const step of drawOpening(run, from, m, time)) riding.set(step.key, step);
      }
      for (const step of run.steps) steps.add(step.key);
      next.set(run.id, { owner: run.owner, radius: run.radius, index: run.index, item: run.item, steps: run.steps.map(({ angle, r, node }) => ({ angle, r, node })) });
    }
    // Bodies are painted with the orbit; all others here.
    const bodies = new Set(scene.bodies.map((b) => b.key));
    let i = 0;
    for (const spot of plan.spots.values()) {
      i += 1;
      if (bodies.has(spot.key)) continue;
      const ride = riding.get(spot.key);
      const grow = ride ? ride.grow : steps.has(spot.key) ? since(spot.key, time, GROW_MS) : 1;
      // A step not split off yet is not there to be seen.
      if (grow > 0) drawSmall(spot.node, ride?.x ?? spot.x, ride?.y ?? spot.y, spot.depth, spot.r * SIZE_PER_RADIUS * grow, i, time);
      const owner = spot.node.workflow && plan.spots.get(spot.key.slice(0, spot.key.lastIndexOf("/")));
      if (owner) seeds.set(owner.key, { dx: spot.x - owner.x, dy: spot.y - owner.y, r: spot.r, node: spot.node, at: time });
      targets.push({ node: spot.node, x: spot.x, y: spot.y, reach: spot.r * 1.4, solid: spot.r });
    }
    plan.sums.forEach((sum, n) => drawSum(sum, n, time));
    for (const build of plan.builds) drawBuild(build, time);
    keepRings(next, plan, time);
    fresh = false;
  }

  /**
   * Keeps what is on a ring now, and plays out those that are gone: a run that ended, and a
   * build's ring whose pull request went on to circle its lead alone.
   */
  function keepRings(next: Map<string, Ring>, plan: Layout | null, time: number) {
    for (const build of [...(plan?.builds ?? []), ...hubBuilds]) {
      // Angles are only those of the dots' places, measured on the ring itself.
      const g = build.gyro;
      const angle = (spot: { x: number; y: number }) => {
        const dx = spot.x - g.x;
        const dy = spot.y - g.y;
        const turned = Math.atan2(dy, dx) - g.node;
        return Math.atan2(Math.sin(turned) / Math.cos(g.incl), Math.cos(turned));
      };
      const urls = pullsOf(build.attempts, time).flatMap((pull) => pull.url ?? []);
      next.set(`${build.owner}|build|${build.issue}`, {
        owner: build.owner,
        radius: build.radius,
        index: build.index,
        item: build.dots[0]?.r ?? hubRadius() * 0.7,
        steps: build.dots.map((dot) => ({ angle: angle(dot), r: dot.r, node: dot.node })),
        pulls: urls,
      });
    }
    const ownerAt = (key: string) => plan?.spots.get(key) ?? (scene.center?.key === key ? { x: 0, y: 0, node: scene.center } : undefined);
    // A run that became a symbol has not ended.
    const summed = new Set((plan?.sums ?? []).filter((sum) => sum.kind === "workflow").map((sum) => sum.owner));
    for (const [id, ring] of rings) {
      if (next.has(id) || (!ring.pulls && summed.has(ring.owner))) continue;
      const theirs = ownerAt(ring.owner)?.node.pulls;
      if (ring.pulls) {
        // A build's ring plays out only where its pull request moved on to the lead.
        if (theirs?.some((pull) => ring.pulls!.includes(pull.url ?? ""))) ended.push({ ...ring, t: time, into: true });
      } else ended.push({ ...ring, t: time, into: settings.pullRequests && !!theirs?.length });
    }
    rings = next;
    ended = ended.filter((ring) => time - ring.t < (ring.into ? ABSORB_MS : EXIT_MS) && ownerAt(ring.owner));
    for (const ring of ended) {
      const owner = ownerAt(ring.owner)!;
      if (ring.into) {
        const pulls = shownPulls(owner.node.pulls, time);
        const url = (ring.pulls ? pulls.find((pull) => ring.pulls!.includes(pull.url ?? "")) : pulls[0])?.url;
        drawAbsorbed(ring, owner, url, (time - ring.t) / ABSORB_MS, time);
        continue;
      }
      const exit = (time - ring.t) / EXIT_MS;
      const g = onRing(ring, owner, time);
      // The circle unwinds once most steps have left it.
      drawOrbit(g, ring.index, 1 - Math.max(0, (exit - 0.45) / 0.55));
      ring.steps.forEach((step, n) => {
        // One after another, each spirals into its session and shrinks.
        const q = Math.max(0, Math.min(1, (exit - (n / ring.steps.length) * 0.45) / 0.5));
        if (q === 1) return;
        const spot = project({ ...g, radius: ring.radius * (1 - q * q) }, step.angle + q * 1.4);
        const size = step.r * SIZE_PER_RADIUS * (1 - 0.7 * q);
        drawSmall(step.node, spot.x, spot.y, spot.depth, size, n, time);
      });
    }
  }

  /** The sessions `drawMoons` placed in this frame, for the pointer to land on. */
  let moonTargets: typeof targets = [];

  /** A body's children circle it, drawn as the same solids, smaller. */
  function drawMoons(cm: any, node: Node, time: number) {
    const size = cm.size * (small ? 0.6 : 0.5);
    const runs = ring(node, cm.x, cm.y, cm.size * 1.25, cm.size * 0.4, size / SIZE_PER_RADIUS, time);
    const { leaves: others, sums: symbols } = summaryOf(node, shownMoons(node, MAX_MOONS));
    const moons = others.length + symbols.length;
    const places = moons + extraOf(node, time);
    const builds = buildsOf(node);
    runs.forEach((run) =>
      run.steps.forEach((spot, i) => {
        if (atWork(spot.node)) drawLink(far.getContext("2d"), cm.x, cm.y, spot.x, spot.y, spot.node, time);
        drawSmall(spot.node, spot.x, spot.y, spot.depth, size, i, time);
      }),
    );
    // Outside the circles of steps, where there are any.
    const outer = runs.at(-1)?.radius;
    // Its circles of steps are innermost, then its build rings; all else goes round outside them.
    const diamonds = !settings.summariseWorkflow;
    const solid = size / SIZE_PER_RADIUS;
    const steps = outer ? outer + solid : 0;
    const from = steps ? steps + cm.size * 0.1 : cm.size * 1.25;
    const agent = cm.size * 0.17 * (diamonds ? 1 : DOT);
    const rings = builds.map((build) => {
      const pull = pullRoom(build, false, time);
      const riders = ridersOf(build, toggles(), toolCount, pull.count);
      return { build, riders, marks: { dot: agent, leaf: solid, sum: Math.max(5 / view.scale, cm.size * 0.22), pull } };
    });
    const rooms = rings.map(({ riders, marks }) => roomOf(riders, marks));
    const radii = ringRadii(rooms, from + agent, cm.size * (diamonds ? 0.4 : 0.25), agent);
    const rim = rings.length ? radii.at(-1)! + rooms.at(-1)!.out : steps;
    const spread = others.some((moon) => moon.shard && hasHelpers(moon)) ? solid * (NEAR + TINY) : 0;
    const clear = rim ? beyond(rim, solid, Math.max(solid, spread, symbols.length ? cm.size * 0.22 : 0)) : 0;
    // Its own pull requests and services go round that circle too.
    sizes.set(node.key, { bare: false, moons, ring: 0, clear });
    others.forEach((moon, i) => {
      const angle = around(i, places, time, 2200);
      // A session with steps, builds or sessions under it sits further out, to leave room for its own ring.
      // So does a shard with something round it, off its lead's body.
      const session = moon.kind === "session" && !moon.shard;
      const own = !moon.shard && (hasSteps(moon) || hasBuilds(moon) || moon.children.some((c) => c.kind === "session"));
      const keep = moon.shard && hasHelpers(moon) ? cm.size / SIZE_PER_RADIUS * 1.4 + solid * (NEAR + TINY) : 0;
      let x = cm.x + Math.cos(angle) * (clear ? clear + (own ? size * 2 : 0) : Math.max(cm.size * 1.25 * (own ? 1.7 : 1), keep));
      let y = cm.y + Math.sin(angle) * (clear ? clear + (own ? size * 2 : 0) : Math.max(cm.size * (own ? 1.19 : 0.7), keep));
      // A ring of rings can reach past the edge of a narrow view.
      if (own || (session && clear)) {
        const halfW = view.width / view.scale / 2 - cm.size * 1.5;
        const halfH = full.height / view.scale / 2 - cm.size;
        x = Math.max(-halfW, Math.min(halfW, x));
        y = Math.max(-halfH, Math.min(halfH, y));
      }
      const depth = (Math.sin(angle) + 1) / 2;
      if (moon.kind !== "session" && atWork(moon)) drawLink(far.getContext("2d"), cm.x, cm.y, x, y, moon, time);
      drawSmall(moon, x, y, depth, size, i, time);
      if (moon.kind === "session") moonTargets.push({ node: moon, x, y, reach: solid * 1.4, solid });
      // Its steps and build rings are shown from here too, so a build is seen without looking inside anything.
      if (own) drawMoons({ x, y, size: size * 1.6 }, moon, time);
      if (moon.shard) drawHelpers(moon, x, y, solid, time, 2200);
    });
    symbols.forEach((symbol, n) => {
      const angle = around(others.length + n, places, time, 2200);
      const sum = {
        owner: node.key,
        ...symbol,
        x: cm.x + Math.cos(angle) * (clear || cm.size * 1.25),
        y: cm.y + Math.sin(angle) * (clear || cm.size * 0.7),
        r: Math.max(5 / view.scale, cm.size * 0.22),
      };
      sums.push(sum);
      drawSum(sum, n, time);
    });
    rings.forEach(({ build, riders, marks }, i) =>
      drawBuild(buildRing(build, riders, marks, node.key, cm.x, cm.y, radii[i]!, diamonds, time, { i: runs.length + i, of: runs.length + rings.length }, clockOf(time)), time),
    );
  }

  /** A faint cloud behind each family, in its project's colour. */
  function drawNebulae(plan: Layout) {
    const ctx = far.getContext("2d");
    const middle = middleOf();
    ctx.save();
    // Behind what is already painted there.
    ctx.globalCompositeOperation = "destination-over";
    for (const body of scene.bodies) {
      if (!body.project) continue;
      const family: Node[] = [body];
      for (let i = 0; i < family.length; i++) family.push(...family[i]!.children);
      const spots = family.flatMap((node) => plan.spots.get(node.key) ?? []);
      if (!spots.length) continue;
      const x = spots.reduce((sum, s) => sum + s.x, 0) / spots.length;
      const y = spots.reduce((sum, s) => sum + s.y, 0) / spots.length;
      const keys = new Set(family.map((node) => node.key));
      const radius = Math.max(
        ...spots.map((s) => Math.hypot(s.x - x, s.y - y) + s.r * 3.2),
        ...plan.builds.filter((ring) => keys.has(ring.owner)).map((ring) => Math.hypot(ring.x - x, ring.y - y) + ring.reach),
      );
      const hash = [...body.project].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
      const color = NEBULAE[hash % NEBULAE.length];
      const cloud = ctx.createRadialGradient(middle.x + x, middle.y + y, 0, middle.x + x, middle.y + y, radius);
      cloud.addColorStop(0, `rgba(${color},0.24)`);
      cloud.addColorStop(0.55, `rgba(${color},0.11)`);
      cloud.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = cloud;
      ctx.beginPath();
      ctx.arc(middle.x + x, middle.y + y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** A light inside a session that grows as its context fills, white and pulsing when nearly full. */
  function drawCores(ctx: any, time: number) {
    const middle = middleOf();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const { node, x, y, solid } of targets) {
      const { contextUsed, contextMax } = node.info ?? {};
      // What waits for you has its own light.
      if (!contextUsed || !contextMax || node.state === "waiting") continue;
      const full = Math.min(1, contextUsed / contextMax);
      const hot = full > 0.85;
      const radius = solid * (0.25 + 0.75 * full);
      const color = hot ? "255,255,255" : "255,180,110";
      const strength = (node.state === "inactive" ? 0.35 : 0.85) * (hot ? 0.8 + 0.2 * Math.sin(time / 260) : 1);
      const core = ctx.createRadialGradient(middle.x + x, middle.y + y, 0, middle.x + x, middle.y + y, radius);
      core.addColorStop(0, `rgba(${color},${strength})`);
      core.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(middle.x + x, middle.y + y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** The figure turns to whoever waits for you, unless the pointer has its attention. */
  function gaze(time: number) {
    if (pointer) return;
    // A build waits on its ring, where its first agent is: the ring's middle may be the figure itself.
    const waiting = [
      ...targets.filter((t) => t.node.kind !== "subagent"),
      ...rims.map(({ node, at }) => ({ node, x: at.x, y: at.y })),
    ].filter((t) => t.node.state === "waiting");
    const at = waiting[Math.floor(time / GAZE_MS) % (waiting.length || 1)];
    if (at) sim.pointer.move(at.x / figurePx, at.y / figurePx);
    else if (gazing) sim.pointer.leave();
    gazing = !!at;
  }

  /** Lets the pull requests without a session swirl between the shapes. */
  function drawLoose(ctx: any, middle: { x: number; y: number }, now: number, elapsed: number, done: Map<string, { x: number; y: number; color: string }>) {
    const here = loose.filter((n) => shownPulls(n.pulls, now).length);
    const unit = 1 / view.scale;
    const obstacles = [
      { x: 0, y: 0, r: hubReach(now) },
      // Wider than the shape, so that none drifts close enough to look like its own.
      ...targets.map(({ x, y, reach }) => ({ x, y, r: reach * 1.8 + 8 * unit })),
      // The diamonds sessions hold.
      ...targets.filter((t) => t.node.kind !== "pull" && t.node.pulls?.length).map((t) => ({ x: t.x, y: t.y, r: (sizes.get(t.node.key)?.clear || outerOf(t.node.key, t.reach * 0.55)) + 16 * unit + LOOSE_REACH * unit })),
    ];
    // Inside the faded edge.
    const room = { halfWidth: (view.width / 2 - 24) * unit, halfHeight: (full.height / 2 - 24) * unit, obstacles, reach: LOOSE_REACH * unit, speed: LOOSE_SPEED * unit };
    drift(motes, here.map((n) => n.key), room, now, elapsed / 1000, hovered);
    for (const node of here) {
      const mote = motes.get(node.key)!;
      const pull = node.pulls![0]!;
      const x = mote.x - LOOSE_OFFSET * unit;
      // drawPull puts the diamond beside a shape: here there is none.
      drawFollowers(ctx, pull.follow ?? [], middle.x + x, middle.y + mote.y, now, () => drawPull(ctx, pull, middle.x + x - 8, middle.y + mote.y, 0, now));
      if (dissolves(pull.state, settings.keepMerged === "0"))
        done.set(pull.url ?? String(pull.number), { x: middle.x + x, y: middle.y + mote.y, color: PULL_COLORS[pull.state]! });
      targets.push({ node, x: mote.x, y: mote.y, reach: LOOSE_REACH * unit, solid: 0 });
    }
  }

  let raf = 0;
  let drawnAt = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    // The small view is always on screen, so it draws half as often.
    if (!sim || (small && now - drawnAt < 32)) return;
    const elapsed = Math.min(64, now - drawnAt);
    drawnAt = now;
    if (inset !== insetTarget) {
      inset += (insetTarget - inset) * (1 - Math.exp(-elapsed / GLIDE_MS));
      if (Math.abs(insetTarget - inset) < 0.5) inset = insetTarget;
      place();
    }
    // The shifted picture leaves a strip that the painter's own clear misses.
    for (const canvas of [far, near, over]) {
      const ctx = canvas.getContext("2d");
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
    machine.setInputs(
      { listening: false, busy: scene.busy, crystalActive: false, folding: false, hidden: false },
      now,
    );
    const snap = machine.update(now);
    fitBacking(figure, sim.size);
    drawFrame(sim, figure, now, now, snap, 0, 0, pointerSetup);
    rehush();
    const orbitFrame = orbit.update(now);
    for (const cue of orbit.takeCues()) {
      if (cue.kind === "receive") sim.receiveAt = now;
      else {
        sim.sendoffAt = now;
        sim.sendoffDir = { dx: cue.dx, dy: cue.dy };
        sim.sendoffStrength = cue.strength;
      }
    }
    const byKey = new Map(scene.bodies.map((b) => [b.key, b]));
    here = onScreen();
    machines =
      settings.perMachine && !scene.center
        ? [...new Set(scene.bodies.map((b) => b.machine ?? ""))].sort()
        : [];
    // Coloured or breathing bodies are painted here, one by one, instead of with the rest.
    const own: any[] = [];
    const rest: any[] = [];
    for (const cm of orbitFrame.crew) {
      const node = byKey.get(cm.id);
      if (node?.state === "inactive") cm.alpha *= 0.35;
      cm.alpha *= fx.shown(cm.id, now);
      (node && (tintOf(node) || holds(node, here)) ? own : rest).push(cm);
    }
    // Before the layout, which keeps off them.
    hubBuilds = ringsRound(scene.center, now);
    const plan = arrange(now, elapsed);
    sizes = plan?.sizes ?? new Map();
    // A copy: what rides on the build rings is added as they are drawn.
    sums = [...(plan?.sums ?? [])];
    // A workspace of several sessions has no shape of its own.
    const bare = new Set(plan ? scene.bodies.filter((b) => !plan.spots.has(b.key)).map((b) => b.key) : []);
    let crew = orbitFrame.crew.filter((cm: any) => !bare.has(cm.id));
    for (const cm of crew) {
      const spot = plan?.spots.get(cm.id);
      if (spot) Object.assign(cm, { x: spot.x, y: spot.y, size: spot.r * SIZE_PER_RADIUS, depth: spot.depth, trail: [] });
    }
    if (machines.length > 1) cluster([...own, ...rest], byKey, now);
    circled = [...(plan?.runs ?? [])];
    if (machines.length <= 1 && scene.center && scene.bodies.some((b) => b.step)) {
      crew = line(crew, scene.center, now);
      const placed = new Set(crew.map((cm: any) => cm.id));
      for (const cm of orbitFrame.crew) if (!placed.has(cm.id)) bare.add(cm.id);
    }
    paintFrame(
      { canvas: near, ctx: near.getContext("2d") },
      { canvas: far, ctx: far.getContext("2d") },
      { width: full.width / view.scale, height: full.height / view.scale },
      { ...orbitFrame, crew: rest.filter((cm) => !bare.has(cm.id)) },
      COLORS,
      now,
      hovered,
      null,
      null,
      null,
    );
    if (plan) drawNebulae(plan);
    for (const cm of own.filter((c) => !bare.has(c.id)))
      drawBody((cm.depth >= 0.5 ? near : far).getContext("2d"), cm, byKey.get(cm.id)!, now);
    const overlay = over.getContext("2d");
    targets = [];
    rims = [];
    moonTargets = [];
    pullHits = [];
    moonsAt = [];
    ridden = [];
    for (const cm of crew) {
      const node = byKey.get(cm.id);
      if (!node || cm.phase === "leaving") continue;
      // After the clusters have moved it, so sparks aim where it is drawn.
      fx.seen(cm.id, cm);
      targets.push({ node, x: cm.x, y: cm.y, reach: cm.size, solid: cm.size / SIZE_PER_RADIUS });
      // Looking inside, the link to a subagent starts at the figure.
      if (node.kind !== "session" && atWork(node) && scene.center?.children.some((c) => c.key === node.key))
        drawLink(far.getContext("2d"), 0, 0, cm.x, cm.y, node, now);
      if (!plan) drawMoons(cm, node, now);
    }
    // The layout draws its own circles.
    if (!plan) for (const run of circled) drawOrbit(run.gyro, run.index, 1);
    arriving.clear();
    if (plan) drawArranged(plan, now);
    const middle = { x: view.width / 2 / view.scale, y: full.height / 2 / view.scale };
    if (machines.length > 1) {
      overlay.fillStyle = "#8b95ab";
      overlay.font = `${small ? 10 : 12}px system-ui`;
      overlay.textAlign = "center";
      machines.forEach((name, i) => {
        const at = seat(i);
        overlay.fillText(name.toUpperCase(), middle.x + at.x, middle.y + at.y - at.ry - (small ? 16 : 26));
      });
    }
    drawCores(overlay, now);
    // What left is still drawn while it dissolves.
    for (const ghost of fx.ghosts(now)) drawCrewmate(overlay, ghost, middle.x, middle.y, COLORS, now);
    fx.draw(overlay, middle, now);
    // External services circle whoever is calling them, outside its own circles.
    const anchors: Anchor[] = [];
    // The same pace as the moons they share a circle with.
    const pace = plan ? 3500 : 2200;
    const moonsOf = (node: Node) => {
      if (node.shard) {
        const { leaves, sums } = helpersOf(node, toggles(), toolCount(node));
        return leaves.length + sums.length;
      }
      if (plan) return sizes.get(node.key)?.moons ?? leavesOf(node).length;
      const { leaves, sums } = summaryOf(node, shownMoons(node, MAX_MOONS));
      return leaves.length + sums.length;
    };
    drawHub(now, pace);
    for (const build of hubBuilds) drawBuild(build, now);
    gaze(now);
    if (settings.tools) {
      // A shard circling its lead has its services too: it has no ring that would carry them.
      for (const { node, x, y, reach, solid } of [...targets, ...moonTargets.filter((moon) => moon.node.shard)]) {
        if (!node.tools?.length) continue;
        const round = crowd(node, moonsOf(node), now);
        const clear = sizes.get(node.key)?.clear;
        anchors.push({ key: node.key, x, y, radius: node.shard ? solid * NEAR : clear || reach + 14, services: round.services, first: round.total - round.services.length, total: round.total, pace });
      }
      // Looking inside a session, it is the figure.
      if (scene.center?.tools?.length) {
        const round = crowd(scene.center, inHub(), now);
        anchors.push({ key: scene.center.key, x: 0, y: 0, radius: hubCircle(), services: round.services, first: round.total - round.services.length, total: round.total, pace });
      }
    }
    satellites.draw(overlay, anchors, middle, now, small ? 6 : 8, small ? undefined : 11 / view.scale);
    // On every shape that has one, also a session circling its lead, and on the figure.
    const done = new Map<string, { x: number; y: number; color: string }>();
    if (settings.pullRequests) {
      const show = (pull: Pull, x: number, y: number, outward?: number, bare?: number) => {
        // drawPull puts the diamond beside a shape: here the place is already the diamond's.
        drawFollowers(overlay, pull.follow ?? [], x, y, now, () => drawPull(overlay, pull, x - 8, y, 0, now, outward, bare));
        if (dissolves(pull.state, settings.keepMerged === "0"))
          done.set(pull.url ?? String(pull.number), { x, y, color: PULL_COLORS[pull.state]! });
      };
      /** Round its owner from the ring to its place, the short way, never across it. */
      const way = (pull: Pull, centre: { x: number; y: number }, from: { x: number; y: number; move: number }, to: { x: number; y: number }, bare?: number) => {
        const a = Math.atan2(from.y, from.x);
        const turn = Math.atan2(to.y - centre.y, to.x - centre.x) - a;
        const angle = a + Math.atan2(Math.sin(turn), Math.cos(turn)) * from.move;
        const r = Math.hypot(from.x, from.y);
        const radius = r + (Math.hypot(to.x - centre.x, to.y - centre.y) - r) * from.move;
        show(pull, centre.x + Math.cos(angle) * radius, centre.y + Math.sin(angle) * radius, from.move ? undefined : angle, bare);
      };
      for (const { node, x, y, reach, solid } of targets)
        if (node.kind !== "pull") {
          const bare = sizes.get(node.key)?.bare ? solid : undefined;
          // With symbols the diamonds share their circle. `circling` adds its own gap to what it is given.
          const shared = sizes.get(node.key)?.ring;
          // Outside rings, on the circle that all on none of them shares.
          const clear = sizes.get(node.key)?.clear;
          const at = clear || shared || (bare === undefined ? 0 : solid * BARE.out);
          const inner = at ? at - 16 / view.scale : reach * 0.55;
          const round = crowd(node, moonsOf(node), now);
          const run = round.onRun ? circled.findLast((run) => run.owner === node.key) : undefined;
          for (const spot of circling(round, middle.x + x, middle.y + y, inner, now, pace, run)) {
            // Still where it took in its ring, or on its way from there.
            const taken = arriving.get(spot.pull.url ?? "");
            const from = taken?.owner === node.key ? taken : undefined;
            const outward = "outward" in spot ? spot.outward : clear ? Math.atan2(spot.y - middle.y - y, spot.x - middle.x - x) : undefined;
            if (!from) show(spot.pull, spot.x, spot.y, outward, bare);
            else {
              // Round the session to its place, the short way, never across it.
              way(spot.pull, { x: middle.x + x, y: middle.y + y }, from, spot, bare);
            }
          }
        }
      // On their build's ring, where the row has them.
      for (const { pull, x, y, outward, bare } of ridden) show(pull, x, y, outward, bare);
      // With symbols or rings round the figure the diamonds share their circle; `circling` adds its own gap.
      const ringed = !!hubRim();
      const inner = ringed || inHub() ? hubCircle() - 16 / view.scale : core();
      const round = crowd(scene.center, inHub(), now);
      const run = round.onRun ? circled.findLast((run) => run.owner === scene.center?.key) : undefined;
      for (const spot of circling(round, middle.x, middle.y, inner, now, pace, run)) {
        const taken = arriving.get(spot.pull.url ?? "");
        if (taken && taken.owner === scene.center?.key) way(spot.pull, middle, taken, spot);
        else show(spot.pull, spot.x, spot.y, "outward" in spot ? spot.outward : ringed ? Math.atan2(spot.y - middle.y, spot.x - middle.x) : undefined);
      }
    }
    if (settings.pullRequests) drawLoose(overlay, middle, now, elapsed, done);
    drawLeaving(overlay, done, now);
    // Only now, so that they gain a pointer and a name, but no diamonds or light of their own.
    targets.push(...moonTargets);
    if (scene.mobile) drawHandset(overlay, scene.mobile, now);
    if (scene.mail) drawPost(overlay, scene.mail, now);
    // Something may drift under a resting pointer.
    if (pointer && !hovered) point(hit(pointer));
    host.style.cursor = hovered || (pointer && pullAt(pointer)) ? "pointer" : "default";
    drawLabels();
  }

  function drawHandset(ctx: any, mobile: Mobile, now: number) {
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const robot = { x: view.width / 2, y: view.top + view.height / 2, r: figurePx * FIGURE_REACH * view.scale };
    const flying = flights(mobile.pushes, now);
    drawMobile(ctx, mobile, flying, robot, small, moon(mobile, flying.length > 0, now), now, still);
    ctx.restore();
  }

  function drawPost(ctx: any, mail: Mail[], now: number) {
    const dpr = window.devicePixelRatio || 1;
    // The moons and dust are sized in pixels, for the full screen.
    const s = small ? SMALL_MAIL : 1;
    const middle = { x: view.width / 2 / s, y: (view.top + view.height / 2) / s };
    const bodies = new Map(
      targets.map(({ node, x, y, reach, solid }) => [
        node.key,
        // The director's body is the larger solid; a lead's dust starts inside its reach.
        { x: middle.x + (x * view.scale) / s, y: middle.y + (y * view.scale) / s, r: ((node.role === "director" ? solid * 1.1 : reach * 0.75) * view.scale) / s },
      ]),
    );
    ctx.save();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    // Under the phone's ring, so that no line runs through it.
    const phone = scene.mobile && handset();
    const clear = phone ? (phone.drop + phone.ry + phone.size / 2 + 4) / s : 0;
    drawMail(ctx, post(mail, now), bodies, middle, Math.min(view.width, view.height) / s, now, turns, clear);
    ctx.restore();
  }

  /** Where an event is, in scene coordinates. */
  function inScene(event: { clientX: number; clientY: number }) {
    const rect = host.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - view.width / 2) / view.scale,
      y: (event.clientY - rect.top - view.top - view.height / 2) / view.scale,
    };
  }

  /** What is under the pointer: a shape, or with `rim` the build whose ring it is. */
  function hit(event: { clientX: number; clientY: number }): { node: Node; rim?: boolean } | null {
    const { x, y } = inScene(event);
    let best: (typeof targets)[number] | null = null;
    let near2 = Number.POSITIVE_INFINITY;
    for (const target of targets) {
      if (target.dot) continue;
      const d = Math.hypot(target.x - x, target.y - y);
      // What waits for you is easier to hit.
      const reach = Math.max(14, target.reach) * (target.node.state === "waiting" ? 1.7 : 1);
      if (d < reach && d < near2) {
        best = target;
        near2 = d;
      }
    }
    // An agent on a ring comes first where it passes in front of a shape, or over none.
    const onShape = !!best && near2 < best.solid;
    let agent: (typeof rims)[number] | null = null;
    let close = Number.POSITIVE_INFINITY;
    for (const ring of rims)
      for (const dot of ring.dots) {
        const d = Math.hypot(dot.x - x, dot.y - y);
        // Beside one that is drawn on the ring too, the nearer of the two.
        if (d < dot.r * 1.4 && d < close && (!onShape || (dot.depth > 0.5 && d < near2))) {
          agent = ring;
          close = d;
        }
      }
    if (agent) return { node: agent.node, rim: true };
    // On a shape itself it is that; else a ring comes before the room round a shape.
    if (onShape) return { node: best!.node };
    let rim: (typeof rims)[number] | null = null;
    let off = Number.POSITIVE_INFINITY;
    for (const ring of rims) {
      const d = Math.min(...ring.path.map((a, i) => {
        const b = ring.path[(i + 1) % ring.path.length]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
      }));
      if (d < Math.max(RIM_GRIP / view.scale, ring.spread) && d < off) {
        rim = ring;
        off = d;
      }
    }
    if (rim) return { node: rim.node, rim: true };
    return best && { node: best.node };
  }
  function point(at: ReturnType<typeof hit>) {
    hovered = at?.node.key ?? null;
    onRim = !!at?.rim;
  }
  // The pick holds until the pointer moves off, so a drifting body keeps its card and click.
  const onMove = (event: any) => {
    pointer = { clientX: event.clientX, clientY: event.clientY };
    point(hit(pointer));
    const rect = figure.getBoundingClientRect();
    const size = rect.width || 1;
    sim?.pointer.move(
      (event.clientX - (rect.left + size / 2)) / size,
      (event.clientY - (rect.top + size / 2)) / size,
    );
  };
  const onLeave = () => {
    pointer = null;
    hovered = null;
    sim?.pointer.leave();
  };
  const onClick = (event: any) => {
    // The diamond comes before the shape it sits on.
    // Unless the pointer is on one of its moons.
    const at2 = inCanvas(event);
    const url = moonsAt.some((m) => Math.hypot(m.x - at2.x, m.y - at2.y) <= (moonSize().r * 1.4) / view.scale) ? null : pullAt(event);
    if (url) return openPull(url);
    const held = onRim ? rims.find((r) => r.node.key === hovered) : targets.find((t) => !t.dot && t.node.key === hovered);
    const at = held ? { node: held.node, rim: onRim } : hit(event);
    const node = at?.node;
    hovered = null;
    pointer = null;
    // A pull request without a session opens on GitHub.
    if (node?.kind === "pull" && node.pulls?.[0]?.url) {
      openPull(node.pulls[0].url);
      return;
    }
    // A ring or a dot on it is its issue's session, whatever hangs under that.
    if (node && at.rim) return handlers.onOpen(node);
    if (node) {
      // To accept a request you need the chat, whatever else hangs under it. The small view
      // goes to the chat too when only subagents do.
      const chat =
        !!node.open.agentId &&
        (node.state === "waiting" || ((small || handlers.tapOpens) && node.children.every((c) => c.kind === "subagent" || c.kind === "task")));
      if (looksInside(node) && !chat) handlers.onDrill(node.key);
      else handlers.onOpen(node);
      return;
    }
    // A click on the figure opens what it stands for.
    const rect = host.getBoundingClientRect();
    const off = Math.hypot(
      event.clientX - rect.left - view.width / 2,
      event.clientY - rect.top - view.top - view.height / 2,
    );
    if (scene.center && off < (figurePx * view.scale) / 3) handlers.onOpen(scene.center);
    else handlers.onBackground?.();
  };
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerleave", onLeave);
  host.addEventListener("click", onClick);

  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  raf = requestAnimationFrame(frame);

  return {
    set,
    destroy() {
      cancelAnimationFrame(raf);
      sky?.destroy();
      observer.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("click", onClick);
      for (const element of [far, figure, near, over, labels]) element.remove();
    },
  };
}
