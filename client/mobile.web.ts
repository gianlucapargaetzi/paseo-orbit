// The user's phone as a tiny moon on a ring round the figure, design "C Moon" of the mock-up the
// user chose (issue #66). All in CSS pixels; `./mobile` says what shows when and where.
import { dot, glow } from "./mail.web.ts";
import { FLIGHT_MS, LANDED_MS, type Mobile, type Moon, moonShown, phoneOrbit } from "./mobile.ts";

const ICE = "150,172,220";
const CYAN = "127,220,255";
const RED = "255,77,79";
/** The trail behind the moon while it circles: pieces, and the angle of each. */
const TRAIL = { pieces: 40, turn: 0.06 };
const rgba = (c: string, a: number) => `rgba(${c},${Math.max(0, Math.min(1, a))})`;
const mix = (a: string, b: string, k: number) => {
  const to = b.split(",");
  return a.split(",").map((v, i) => Math.round(+v + (+to[i]! - +v) * k)).join(",");
};

type Pt = [number, number];

function line(ctx: any, points: Pt[], color: string, alpha: number, width = 1, close = false) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width;
  ctx.stroke();
}

/** The phone, `h` high: a wireframe solid with chamfered corners, turned by `yaw`. */
function slab(ctx: any, x: number, y: number, h: number, yaw: number, ink: string, alpha: number, screen: number) {
  const w = h * 0.54;
  const deep = h * 0.07;
  const c = h * 0.11;
  const flat: Pt[] = [[-w / 2 + c, -h / 2], [w / 2 - c, -h / 2], [w / 2, -h / 2 + c], [w / 2, h / 2 - c], [w / 2 - c, h / 2], [-w / 2 + c, h / 2], [-w / 2, h / 2 - c], [-w / 2, -h / 2 + c]];
  const roll = 0.08;
  const at = ([px, py]: Pt, z: number): Pt => {
    const rx = px * Math.cos(yaw) + z * Math.sin(yaw);
    const near = 1 + (-px * Math.sin(yaw) + z * Math.cos(yaw)) / (h * 6);
    const qx = rx * near;
    const qy = py * near;
    return [x + qx * Math.cos(roll) - qy * Math.sin(roll), y + qx * Math.sin(roll) + qy * Math.cos(roll)];
  };
  const back = flat.map((p) => at(p, -deep));
  const front = flat.map((p) => at(p, deep));
  const path = (points: Pt[]) => {
    ctx.beginPath();
    points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
  };
  path(front);
  ctx.fillStyle = rgba("8,13,34", 0.55 * Math.min(1, alpha * 2));
  ctx.fill();
  line(ctx, back, ink, alpha * 0.4, 1, true);
  flat.forEach((_, i) => line(ctx, [back[i]!, front[i]!], ink, alpha * 0.45));
  line(ctx, front, ink, alpha, 1.1, true);
  if (screen > 0.01) {
    const iw = w * 0.34;
    const ih = h * 0.36;
    const face = ([[-iw, -ih], [iw, -ih], [iw, ih], [-iw, ih]] as Pt[]).map((p) => at(p, deep));
    path(face);
    ctx.fillStyle = rgba(ink, 0.09 * screen);
    ctx.fill();
    line(ctx, face, ink, 0.3 * screen, 0.8, true);
  }
}

/** A push on its way from the figure's head into the phone at `to`, in an arc. */
function comet(ctx: any, robot: { x: number; y: number; r: number }, to: { x: number; y: number }, age: number, color: string, size: number) {
  const along = (k: number) => {
    const u = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, k)));
    const sx = robot.x + robot.r * 0.3;
    const sy = robot.y - robot.r * 0.55;
    return { x: sx + (to.x - sx) * u, y: sy + (to.y - sy) * u - Math.sin(Math.PI * u) * robot.r * 0.7 };
  };
  const head = age / FLIGHT_MS;
  let last = along(head);
  for (let i = 1; i <= 22; i++) {
    const p = along(head - i * 0.011);
    const f = 1 - i / 22;
    line(ctx, [[last.x, last.y], [p.x, p.y]], color, 0.85 * f * f, 0.4 + size * f);
    last = p;
  }
  dot(ctx, along(head), size, color, 1);
}

/** `robot`: the figure's middle and radius. `still`: nothing spins or breathes. */
export function drawMobile(
  ctx: any,
  mobile: Mobile,
  flights: { color: string; age: number }[],
  robot: { x: number; y: number; r: number },
  small: boolean,
  { angle, afk }: Moon,
  now: number,
  still = false,
) {
  const orbit = phoneOrbit(robot.r, small);
  const h = orbit.size;
  const where = (a: number) => ({ x: robot.x + Math.cos(a) * orbit.rx, y: robot.y + orbit.drop + Math.sin(a) * orbit.ry });
  const shown = (a: number) => moonShown(a, orbit, robot.r);
  const at = where(angle);
  const breathe = still ? 1 : 0.5 + 0.5 * Math.sin(now / 420);
  const ink = mobile.waiting ? RED : mix(ICE, CYAN, afk);
  const alpha = (mobile.waiting ? 0.9 : 0.34 + 0.5 * afk) * shown(angle);
  ctx.save();
  if (afk > 0.02)
    for (let i = 0; i < TRAIL.pieces; i++) {
      const a = angle - i * TRAIL.turn;
      const p = where(a);
      const q = where(a - TRAIL.turn);
      line(ctx, [[p.x, p.y], [q.x, q.y]], ink, 0.38 * afk * (1 - i / TRAIL.pieces) * shown(a));
    }
  if (mobile.waiting) glow(ctx, at.x, at.y, h * 1.5, RED, 0.2 + 0.3 * breathe);
  // A push that has landed lends the phone its colour for a moment.
  const hit = flights.find((f) => f.age >= FLIGHT_MS);
  if (hit) glow(ctx, at.x, at.y, h * 1.6, hit.color, 0.7 * (1 - (hit.age - FLIGHT_MS) / LANDED_MS));
  slab(ctx, at.x, at.y, h, still ? -0.4 : now / 2200, hit ? hit.color : ink, hit ? 1 : alpha, afk);
  for (const f of flights) if (f.age < FLIGHT_MS) comet(ctx, robot, at, f.age, f.color, small ? 1.3 : 2);
  if (mobile.waiting > 1) {
    ctx.fillStyle = rgba(RED, 0.95 * shown(angle));
    ctx.font = `600 ${small ? 9 : 12}px system-ui`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(String(mobile.waiting), at.x + h * 0.45, at.y - h * 0.3);
  }
  ctx.restore();
}
