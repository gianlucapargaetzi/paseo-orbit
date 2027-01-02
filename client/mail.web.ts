// The director's and leads' messages and open questions in the orbit: moons, dust and a tether,
// as in the mock-up the user chose (issue #38). All in CSS pixels; `./mail` says what runs when.
import { ARRIVE_MS, FLASH_MS, type Shows, TRAVEL_MS } from "./mail.ts";

// ---- drawing helpers ----
type P = { x: number; y: number; r: number };
type Pt = { x: number; y: number };
/** A point on a path; `z` is nearness, `v` visibility behind the central robot. */
type Dp = Pt & { z?: number; v?: number };
type Path = (k: number) => Dp;
const TAU = Math.PI * 2;
/** The colour `c`, as `r,g,b`, at strength `a`. */
export const rgba = (c: string, a: number) => `rgba(${c},${Math.max(0, Math.min(1, a))})`;
const clamp = (k: number) => Math.max(0, Math.min(1, k));
const ease = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(k));
const swell = (k: number) => Math.sin(Math.PI * clamp(k));
export function glow(ctx: any, x: number, y: number, r: number, c: string, a: number) {
  if (r <= 0 || a <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(c, a)); g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
export function dot(ctx: any, p: Pt, r: number, c: string, a: number) {
  if (r <= 0 || a <= 0) return;
  glow(ctx, p.x, p.y, r * 4, c, a * 0.4);
  ctx.fillStyle = rgba(c, a); ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
}
/** Ease out. */
const out3 = (k: number) => 1 - (1 - clamp(k)) ** 3;
/** Steady pseudo-random 0..1. */
const rnd = (i: number) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
/** A point beside the path: `off` pixels to the left of travel. */
const beside = (path: Path, v: number, off: number): Pt => {
  const p = path(clamp(v)), a = path(clamp(v - 0.004)), b = path(clamp(v + 0.004)), l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: p.x - ((b.y - a.y) / l) * off, y: p.y + ((b.x - a.x) / l) * off };
};
// ---- the path: round the central robot ----
/** The central figure, for the path around it. */
let robot = { x: 0, y: 0, r: 80 };
/** The least height of the path over and under it: with a phone round the figure, outside its ring. */
let least = 0;

/** Which way round each path goes, kept from frame to frame: `swing` is the turn it is leaving, since `at`. */
export type Turns = Map<string, { turn: number; swing: number; at: number }>;
/** A path wound further than this swings over to its other way round, in `SWING_MS`. */
const WOUND = TAU + 0.5;
const SWING_MS = 900;
/**
 * The way a path goes round. The long way is chosen once, when the path appears; choosing it
 * anew in every frame made the line jump to the other side as the bodies moved.
 */
function turnOf(turns: Turns, key: string, direct: number, now: number) {
  let kept = turns.get(key);
  if (!kept) {
    const turn = Math.abs(direct) < 2.5 ? direct - (Math.sign(direct) || 1) * TAU : direct;
    turns.set(key, (kept = { turn, swing: 0, at: -Infinity }));
  }
  kept.turn = direct + TAU * Math.round((kept.turn - direct) / TAU);
  if (Math.abs(kept.turn) > WOUND) {
    kept.swing = Math.sign(kept.turn) * TAU;
    kept.turn -= kept.swing;
    kept.at = now;
  }
  const done = ease((now - kept.at) / SWING_MS);
  return { turn: kept.turn, from: kept.turn + kept.swing, done };
}

/** Sender to receiver round the central figure on a tilted ring: the far side (top) is hidden behind it. */
function around(a: Pt, b: Pt, turns: Turns, key: string, now: number): Path {
  const m = robot, rx = m.r * 2.15, ry = Math.max(m.r * 0.62, least);
  const ang = (p: Pt) => Math.atan2((p.y - m.y) / ry, (p.x - m.x) / rx);
  const a0 = ang(a);
  const { turn, from, done } = turnOf(turns, key, Math.atan2(Math.sin(ang(b) - a0), Math.cos(ang(b) - a0)), now);
  const ra = Math.hypot((a.x - m.x) / rx, (a.y - m.y) / ry), rb = Math.hypot((b.x - m.x) / rx, (b.y - m.y) / ry);
  const going = (turn: number): Path => (k: number): Dp => {
    const t = a0 + turn * k, w = Math.max(0, Math.sin(Math.PI * clamp(k))) ** 0.55;
    const s = (ra + (rb - ra) * k) * (1 - w) + w;
    const x = m.x + Math.cos(t) * rx * s, y = m.y + Math.sin(t) * ry * s;
    const behind = clamp(-Math.sin(t) * 3), covered = clamp((1.15 - Math.hypot(x - m.x, y - m.y) / m.r) * 4);
    return { x, y, z: Math.sin(t) * w, v: 1 - 0.88 * behind * covered };
  };
  const next = going(turn);
  if (done >= 1) return next;
  // Between the two ways, point by point, so that both ends stay where they are.
  const last = going(from);
  return (k: number): Dp => {
    const p = last(k), q = next(k), mix = (x: number, y: number) => x + (y - x) * done;
    return { x: mix(p.x, q.x), y: mix(p.y, q.y), z: mix(p.z!, q.z!), v: mix(p.v!, q.v!) };
  };
}

// ---- on the way: corkscrew moons ----
const MOONS = { n: 3, turns: 5.5, amp: 27, dot: 3.8, tail: 0.2, size: 1.2 };
/** How far along the path the moons are at flight time `u`. */
const along = (u: number) => ease((u - 0.08) / 0.84);
/** Where moon `m` is at flight time `u`: swirl out of the sender, corkscrew round the path, swirl into the receiver. */
function moonAt(path: Path, u: number, m: number): Dp {
  const h = MOONS, v = along(u), p = path(v);
  const phase = (m * TAU) / h.n + u * TAU * h.turns;
  // The swirl: a widening, then closing, spiral at both ends.
  const s0 = swell(u / 0.3), s1 = swell((u - 0.7) / 0.3), S = (s0 + s1) * 46 * h.size;
  const g = (u < 0.5 ? u : u - 1) * TAU * 6 + (m * TAU) / h.n;
  const A = h.amp * h.size * clamp(u * 7) * clamp((1 - u) * 7);
  const q = beside(path, clamp(v), Math.cos(phase) * A);
  return { x: q.x + Math.cos(g) * S, y: q.y + Math.sin(g) * S * 0.75, z: Math.sin(phase) * 0.5 + (p.z ?? 0) * 0.35 + Math.sin(g) * (s0 + s1) * 0.25, v: p.v ?? 1 };
}
function moons(ctx: any, path: Path, k: number, c: string) {
  const h = MOONS, fade = clamp(k * 14);
  ctx.lineCap = "round";
  const all = Array.from({ length: h.n }, (_, m) => ({ m, p: moonAt(path, k, m) })).sort((a, b) => a.p.z! - b.p.z!);
  for (const { m, p } of all) {
    let last = p;
    for (let i = 1; i <= 36; i++) {
      const u = k - (h.tail * i) / 36;
      if (u < 0) break;
      const q = moonAt(path, u, m), f = 1 - i / 36;
      ctx.strokeStyle = rgba(c, 0.9 * fade * f ** 1.5 * (0.65 + 0.35 * q.z!) * (q.v ?? 1)); ctx.lineWidth = (0.5 + 2.3 * f) * (1 + 0.4 * q.z!);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      last = q;
    }
    const s = h.dot * h.size * (1 + 0.5 * p.z!), al = fade * (0.75 + 0.25 * p.z!) * (p.v ?? 1);
    dot(ctx, p, s, c, al); dot(ctx, p, s * 0.45, "255,255,255", al);
  }
}
// ---- arrival: dust swells out and is drawn back in ----
function dust(ctx: any, b: P, c: string, k: number) {
  const size = 1.3, glowing = 0.8;
  for (let i = 0; i < 110; i++) {
    const life = 0.55 + 0.45 * rnd(i + 3), f = k / life;
    if (f >= 1) continue;
    const g = rnd(i) * TAU;
    const dist = b.r * 0.6 + 90 * size * (0.15 + 0.85 * Math.sqrt(rnd(i + 1))) * Math.sin(Math.PI * f ** 0.6);
    const p = { x: b.x + Math.cos(g) * dist, y: b.y + Math.sin(g) * dist };
    const al = glowing * (1 - f) ** 1.2 * clamp(k * 15) * (0.7 + 0.3 * Math.sin(k * 30 + i * 2));
    const r = (0.7 + 1.5 * rnd(i + 2) ** 2) * size * (1 - 0.5 * f);
    ctx.fillStyle = rgba(i % 6 ? c : "255,255,255", al); ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    if (i % 5 === 0) glow(ctx, p.x, p.y, r * 5, c, 0.5 * al);
  }
}
// ---- a message has arrived: a short flash and one ring at the lead ----
function flash(ctx: any, b: P, c: string, k: number) {
  const fade = (1 - k) ** 2;
  glow(ctx, b.x, b.y, b.r + 26, c, 0.75 * fade);
  glow(ctx, b.x, b.y, b.r, "255,255,255", 0.5 * fade);
  ctx.strokeStyle = rgba(c, 0.9 * (1 - k)); ctx.lineWidth = 0.5 + 2 * (1 - k);
  ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.6 + 34 * out3(k), 0, TAU); ctx.stroke();
}
// ---- the tether: one line, grown behind the moons ----
/** The line from the lead (0) up to `to`, and one slow light on it. */
function tether(ctx: any, path: Path, c: string, t: number, to: number) {
  ctx.lineWidth = 1; ctx.lineCap = "butt";
  const steps = Math.ceil(150 * to);
  let p = path(0);
  for (let i = 1; i <= steps; i++) {
    const q = path((to * i) / steps);
    ctx.strokeStyle = rgba(c, 0.3 * (q.v ?? 1)); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    p = q;
  }
  const u = (t * 0.14) % 1;
  if (u < to) { const q = path(u); dot(ctx, q, 1.7 * 1.2, c, 0.8 * swell(u) * (q.v ?? 1)); }
}
// ---- answered: the tether dissolves from the director to the lead ----
function dissolve(ctx: any, line: Path, c: string, k: number) {
  const SIZE = 1.2;
  const path: Path = (u) => line(1 - u); // the tether runs lead to director; dissolve the other way
  const front = k * 1.7; // runs from the director to the asker
  ctx.lineWidth = 1; ctx.lineCap = "butt";
  for (let i = 0; i < 150; i++) {
    const u = i / 150, v = (i + 1) / 150;
    if (u < front) continue;
    const p = path(u), q = path(v);
    ctx.strokeStyle = rgba(c, 0.4 * (q.v ?? 1)); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
  }
  for (let i = 0; i < 220; i++) {
    const u = i / 220, age = (front - u - rnd(i) * 0.05) / 0.62;
    if (age < 0 || age >= 1) continue;
    const p = path(u), d = (8 + 34 * rnd(i + 1)) * SIZE * out3(age), g = rnd(i + 2) * TAU + age * 6;
    dot(ctx, { x: p.x + Math.cos(g) * d, y: p.y + Math.sin(g) * d - 26 * age * age }, (0.6 + 1.5 * rnd(i + 3)) * SIZE * (1 - 0.6 * age), i % 5 ? c : "255,255,255", (1 - age) * (p.v ?? 1));
  }
  if (front < 1) { const p = path(front); glow(ctx, p.x, p.y, 22 * SIZE, c, 0.8 * (p.v ?? 1)); dot(ctx, p, 2.2 * SIZE, "255,255,255", (p.v ?? 1)); }
}
/** Where a session is drawn, and how far its body reaches. */
export type Body = P;

export function drawMail(ctx: any, shows: Shows, bodies: ReadonlyMap<string, Body>, middle: Pt, shorter: number, now: number, turns: Turns = new Map(), clear = 0) {
  least = clear;
  robot = { x: middle.x, y: middle.y, r: shorter * 0.11 };
  const path = (from: string, to: string) => {
    const a = bodies.get(from);
    const b = bodies.get(to);
    return a && b ? around(a, b, turns, `${from} ${to}`, now) : null;
  };
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const { lead, director, color, age } of shows.tethers) {
    const line = path(lead, director);
    // While the moons fly, the line reaches as far as they have come.
    if (line) tether(ctx, line, color, now / 1000, age < TRAVEL_MS ? along(age / TRAVEL_MS) : 1);
  }
  for (const { from, to, color, age, message } of shows.flights) {
    const line = path(from, to);
    if (!line) continue;
    ctx.save();
    if (age < TRAVEL_MS) moons(ctx, line, age / TRAVEL_MS, color);
    else {
      dust(ctx, bodies.get(to)!, color, (age - TRAVEL_MS) / ARRIVE_MS);
      if (message && age - TRAVEL_MS < FLASH_MS) flash(ctx, bodies.get(to)!, color, (age - TRAVEL_MS) / FLASH_MS);
    }
    ctx.restore();
  }
  for (const { lead, director, color, k } of shows.dissolves) {
    const line = path(lead, director);
    if (!line) continue;
    ctx.save();
    dissolve(ctx, line, color, k);
    ctx.restore();
  }
  // A path no longer shown is chosen afresh the next time.
  const used = new Set([
    ...[...shows.tethers, ...shows.dissolves].map((l) => `${l.lead} ${l.director}`),
    ...shows.flights.map((f) => `${f.from} ${f.to}`),
  ]);
  for (const key of turns.keys()) if (!used.has(key)) turns.delete(key);
  ctx.restore();
}
