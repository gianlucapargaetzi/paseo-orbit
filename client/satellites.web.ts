// An external service circles the session that is calling it: a satellite on a curling path, with
// points running along the beam from the session to it. Scene coordinates on a 2D canvas.
import { around } from "./layout";

const TAU = Math.PI * 2;
const INK = "#d9ccff";
/** Unfolding out of the session, and curling back in. */
const MOVE_MS = 600;

type Point = [number, number, number];
type Wire = Point[][];
const circle = (at: (c: number, s: number) => Point, n = 20): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => at(Math.cos((i / n) * TAU), Math.sin((i / n) * TAU)));
function prism(n: number): Wire {
  const end = (y: number): Point[] =>
    Array.from({ length: n }, (_, i) => [0.9 * Math.cos((i / n) * TAU), y, 0.9 * Math.sin((i / n) * TAU)]);
  const a = end(-0.7);
  const b = end(0.7);
  return [[...a, a[0]!], [...b, b[0]!], ...a.map((p, i) => [p, b[i]!])];
}
const GLOBE: Wire = [circle((c, s) => [c, s, 0]), circle((c, s) => [0, c, s]), circle((c, s) => [c, 0, s])];
const rim: Point[] = [[1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]];
const OCTA: Wire = [[...rim, rim[0]!], ...rim.map((p): Point[] => [[0, -1.2, 0], p, [0, 1.2, 0]])];
const SHAPES: Record<string, Wire> = { Browser: GLOBE, Web: GLOBE, "Microsoft 365": prism(4), Notion: prism(3) };

export type Anchor = {
  key: string;
  x: number;
  y: number;
  /** How far out it circles. */
  radius: number;
  services: string[];
  /** Places the first service takes among all that circle this shape, and how many there are. */
  first: number;
  total: number;
  /** The time it takes to go round, as what it shares the circle with. */
  pace: number;
};

/** A service's turning wireframe, in the context's stroke. */
export function drawService(ctx: any, service: string, x: number, y: number, r: number, now: number) {
  const turn = now / 700;
  ctx.beginPath();
  for (const line of SHAPES[service] ?? OCTA)
    line.forEach(([a, b, c], i) => {
      const X = a * Math.cos(turn) - c * Math.sin(turn);
      const Z = a * Math.sin(turn) + c * Math.cos(turn);
      ctx[i ? "lineTo" : "moveTo"](x + X * r, y + (b * Math.cos(0.45) - Z * Math.sin(0.45)) * r);
    });
  ctx.stroke();
}

export function createSatellites() {
  type Sat = { owner: string; service: string; born: number; gone?: number; slot?: number };
  const sats = new Map<string, Sat>();
  return {
    /** `size` is the satellite's radius; without `textSize` no names are written. */
    draw(ctx: any, anchors: readonly Anchor[], middle: { x: number; y: number }, now: number, size: number, textSize?: number) {
      const wanted = new Set<string>();
      for (const anchor of anchors)
        for (const service of anchor.services) {
          const id = `${anchor.key}|${service}`;
          wanted.add(id);
          const sat = sats.get(id);
          if (!sat) sats.set(id, { owner: anchor.key, service, born: now });
          else if (sat.gone !== undefined) sats.set(id, { owner: anchor.key, service, born: now - Math.max(0, MOVE_MS - (now - sat.gone)) });
        }
      const byKey = new Map(anchors.map((a) => [a.key, a]));
      for (const [id, sat] of sats) {
        if (!wanted.has(id)) sat.gone ??= now;
        const anchor = byKey.get(sat.owner);
        const left = sat.gone === undefined ? 1 : 1 - (now - sat.gone) / MOVE_MS;
        const p = Math.max(0, Math.min(1, (now - sat.born) / MOVE_MS, left));
        if (!anchor || left <= 0) {
          sats.delete(id);
          continue;
        }
        // One on its way out keeps the place it had.
        if (sat.gone === undefined) sat.slot = anchor.first + anchor.services.indexOf(sat.service);
        const q = p * p * (3 - 2 * p);
        const x = middle.x + anchor.x;
        const y = middle.y + anchor.y;
        const at = (back: number): [number, number] => {
          const a = around(sat.slot ?? 0, anchor.total, now, anchor.pace) - back + (1 - q) * 3;
          const inside = (value: number, half: number) => Math.max(size + 2, Math.min(half * 2 - size - 2 - (textSize ? textSize * 2 : 0), value));
          return [inside(x + Math.cos(a) * anchor.radius * q, middle.x), inside(y + Math.sin(a) * anchor.radius * q, middle.y)];
        };
        const [sx, sy] = at(0);
        ctx.save();
        ctx.strokeStyle = INK;
        ctx.fillStyle = INK;
        ctx.lineCap = "round";
        ctx.lineWidth = 1.6;
        for (let j = 0; j < 16; j++) {
          ctx.globalAlpha = 0.45 * q * (1 - j / 16);
          ctx.beginPath();
          ctx.moveTo(...at(j * 0.06));
          ctx.lineTo(...at((j + 1) * 0.06));
          ctx.stroke();
        }
        const length = Math.hypot(sx - x, sy - y);
        for (let d = (now / 40) % 9; d < length; d += 9) {
          ctx.globalAlpha = 0.85 * q * Math.min(1, d / 8, (length - d) / 8);
          ctx.beginPath();
          ctx.arc(x + ((sx - x) * d) / length, y + ((sy - y) * d) / length, 1.5, 0, TAU);
          ctx.fill();
        }
        const r = size * q;
        ctx.globalAlpha = q;
        ctx.lineWidth = 1.2;
        drawService(ctx, sat.service, sx, sy, r, now);
        if (textSize) {
          ctx.font = `${textSize}px system-ui`;
          ctx.textAlign = "center";
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#05070d";
          ctx.strokeText(sat.service, sx, sy + size + textSize);
          ctx.fillText(sat.service, sx, sy + size + textSize);
        }
        ctx.restore();
      }
    },
  };
}
