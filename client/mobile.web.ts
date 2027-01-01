// The user's phone beside the figure: a slowly turning wireframe, pushes flying to it and a mark
// for what needs the user. All in CSS pixels; `./mobile` says what shows when.
import { dot, glow } from "./mail.web";
import { FLIGHT_MS, LANDED_MS, type Mobile } from "./mobile";

const TAU = Math.PI * 2;
/** Once round. */
const TURN_MS = 11_000;
const LINE = "127,220,255";

/** A rounded rectangle's corners, `w` by `h`, round the middle. */
function outline(w: number, h: number, r: number): [number, number][] {
  const corners = [[1, -1, -1], [1, 1, 0], [-1, 1, 1], [-1, -1, 2]] as const;
  return corners.flatMap(([sx, sy, quarter]) =>
    Array.from({ length: 5 }, (_, i): [number, number] => {
      const a = (quarter + i / 4) * (Math.PI / 2);
      return [sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r];
    }),
  );
}

/** The phone, `size` high, turned about its long axis. */
function body(ctx: any, x: number, y: number, size: number, angle: number, strength: number) {
  const w = size * 0.52;
  const deep = size * 0.09;
  const at = (px: number, pz: number) => x + px * Math.cos(angle) + pz * Math.sin(angle);
  const face = (points: [number, number][], z: number) => {
    ctx.beginPath();
    for (const [px, py] of points) ctx.lineTo(at(px, z), y + py);
    ctx.closePath();
  };
  // Which side faces us: the screen is drawn on the front only.
  const front = Math.cos(angle) > 0;
  const shell = outline(w, size, size * 0.1);
  ctx.lineWidth = 1.2;
  for (const z of front ? [-deep, deep] : [deep, -deep]) {
    face(shell, z);
    ctx.fillStyle = `rgba(6,10,28,${0.85 * strength})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(${LINE},${(z > 0 === front ? 0.95 : 0.45) * strength})`;
    ctx.stroke();
  }
  ctx.strokeStyle = `rgba(${LINE},${0.6 * strength})`;
  for (let i = 2; i < shell.length; i += 5) {
    const [px, py] = shell[i]!;
    ctx.beginPath();
    ctx.moveTo(at(px, -deep), y + py);
    ctx.lineTo(at(px, deep), y + py);
    ctx.stroke();
  }
  if (front) {
    face(outline(w * 0.74, size * 0.76, size * 0.04), deep);
    ctx.fillStyle = `rgba(${LINE},${0.18 * strength})`;
    ctx.fill();
    ctx.stroke();
  }
}

/** `robot`: the figure's middle and radius. */
export function drawMobile(
  ctx: any,
  mobile: Mobile,
  flights: { color: string; age: number }[],
  robot: { x: number; y: number; r: number },
  least: number,
  now: number,
) {
  const size = Math.max(least, robot.r * 0.8);
  const x = robot.x + robot.r * 1.05 + size * 0.2;
  const y = robot.y + robot.r * 0.45;
  ctx.save();
  // Dim while nothing says that notices go there now.
  const strength = mobile.afk || mobile.waiting || flights.length ? 1 : 0.5;
  glow(ctx, x, y, size, LINE, 0.16 * strength);
  body(ctx, x, y, size, (now / TURN_MS) * TAU, strength);
  if (mobile.afk) {
    // Signal arcs above it: everything goes to the phone.
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 2; i++) {
      ctx.strokeStyle = `rgba(${LINE},${0.35 + 0.5 * Math.max(0, Math.sin(now / 500 - i))})`;
      ctx.beginPath();
      ctx.arc(x, y - size * 0.5, size * (0.18 + 0.14 * i), -Math.PI * 0.75, -Math.PI * 0.25);
      ctx.stroke();
    }
  }
  for (const { color, age } of flights) {
    if (age < FLIGHT_MS) {
      // From the figure's head, over in an arc, into the phone.
      const along = (k: number) => {
        const u = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, k));
        return { x: robot.x + (x - robot.x) * u, y: robot.y - robot.r * 0.5 * (1 - u) + (y - robot.y) * u - Math.sin(Math.PI * u) * robot.r * 0.9 };
      };
      for (let i = 12; i >= 0; i--) dot(ctx, along((age - i * 22) / FLIGHT_MS), Math.max(1.6, size * 0.09) * (1 - i / 16), color, 1 - i / 14);
    } else {
      const k = (age - FLIGHT_MS) / LANDED_MS;
      glow(ctx, x, y, size * (0.8 + k), color, 0.8 * (1 - k));
      ctx.strokeStyle = `rgba(${color},${1 - k})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, size * (0.4 + 0.7 * k), 0, TAU);
      ctx.stroke();
    }
  }
  if (mobile.waiting) {
    const r = Math.max(5.5, size * 0.17);
    const bx = x + size * 0.3;
    const by = y - size * 0.45;
    glow(ctx, bx, by, r * 2.4, "255,77,79", 0.5 + 0.4 * Math.sin(now / 240));
    ctx.fillStyle = "#ff4d4f";
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${r * 1.5}px system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mobile.waiting > 1 ? String(mobile.waiting) : "!", bx, by + 0.5);
  }
  ctx.restore();
}
