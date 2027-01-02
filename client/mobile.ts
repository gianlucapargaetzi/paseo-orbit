// When the phone round the figure shows, where its moon is, and when a push flies to it. No React,
// no DOM.

export const FLIGHT_MS = 1600;
export const LANDED_MS = 900;

export type Push = { id: string; kind: string; reason?: string };
/** What the daemon was seen to know; see `shared/mobile.ts`. */
export type MobileReport = { registered: boolean; afk: boolean | null; pushes: Push[] };
/** The phone as drawn. `waiting`: sessions with an open question or approval. */
export type Mobile = { afk: boolean; waiting: number; pushes: Push[] };

/**
 * A phone only where one is registered, or a push just went to one. Bright while AFK is on;
 * whether the user is away is not known to a plugin, so nothing says so.
 */
export function mobileOf(report: MobileReport | null | undefined, waiting: number): Mobile | undefined {
  if (!report || (!report.registered && !report.pushes.length)) return undefined;
  return { afk: report.afk === true, waiting, pushes: report.pushes };
}

export const pushColor = ({ reason }: Push) =>
  /permission|error|input/.test(reason ?? "") ? "255,77,79" : reason === "finished" ? "74,222,128" : "127,220,255";

/** Follows the pushes frame by frame: each flies once, however often it is reported. */
export function createFlights(): (pushes: readonly Push[], now: number) => { color: string; age: number }[] {
  const seen = new Set<string>();
  let flying: { color: string; t0: number }[] = [];
  return (pushes, now) => {
    for (const push of pushes) {
      if (seen.has(push.id)) continue;
      seen.add(push.id);
      flying.push({ color: pushColor(push), t0: now });
    }
    flying = flying.filter((f) => now - f.t0 < FLIGHT_MS + LANDED_MS);
    return flying.map(({ color, t0 }) => ({ color, age: now - t0 }));
  };
}

const TAU = Math.PI * 2;
/** Once round its ring. */
const ORBIT_MS = 14_000;
/** Where the moon is parked: in front, to the right. */
export const HOME = 0.55;
/** How quickly it returns there, and how quickly AFK fades in and out. */
const RETURN_MS = 350;
const FADE_MS = 260;

/**
 * The phone and its ring round a figure of radius `r`, in pixels: an ellipse `rx` by `ry`, `drop`
 * below the middle. `reach` is how far from the middle the moon gets, sideways.
 */
export function phoneOrbit(r: number, small: boolean) {
  const size = Math.max(small ? 11 : 16, r * 0.33);
  const rx = r * 1.5;
  return { size, rx, ry: r * 0.45, drop: r * 0.15, reach: rx + size / 2 };
}

/** How clearly the moon shows at `angle`: faint while it is behind the figure. */
export const moonShown = (angle: number, { rx }: { rx: number }, r: number) =>
  Math.sin(angle) < 0 && Math.abs(Math.cos(angle) * rx) < r ? 0.12 : 1;

export type Moon = { angle: number; afk: number };

/**
 * Follows the moon frame by frame: it circles while AFK is on, and is parked in front while it is
 * off, something waits or a push is `flying`. `still`: for who wants no motion.
 */
export function createMoon(still = false): (mobile: Mobile, flying: boolean, now: number) => Moon {
  let angle = HOME;
  let afk: number | undefined;
  let last = 0;
  return (mobile, flying, now) => {
    const dt = afk === undefined ? 0 : Math.min(50, now - last);
    last = now;
    const on = mobile.afk ? 1 : 0;
    afk = afk === undefined || still ? on : afk + (on - afk) * Math.min(1, dt / FADE_MS);
    if (still) angle = HOME;
    else if (afk > 0.5 && !mobile.waiting && !flying) angle += (dt / ORBIT_MS) * TAU;
    else angle += Math.atan2(Math.sin(HOME - angle), Math.cos(HOME - angle)) * Math.min(1, dt / RETURN_MS);
    return { angle, afk };
  };
}
