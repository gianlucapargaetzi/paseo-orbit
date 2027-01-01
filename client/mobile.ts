// When the phone beside the figure shows, and when a push flies to it. No React, no DOM.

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
