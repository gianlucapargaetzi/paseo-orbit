// Today's constellation: each task a session finishes while Paseo is open leaves a star.
import type { Node, State } from "./model";

/** How many sessions went from working to idle since the last look, which `before` remembers. */
export function finished(before: Map<string, State>, nodes: readonly Node[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.kind === "session") {
      if (before.get(node.key) === "working" && node.state === "idle") count += 1;
      before.set(node.key, node.state);
    }
    count += finished(before, node.children);
  }
  return count;
}

declare const window: any;
const KEY = "paseo-orbit.stars";
/** Kept outside the view, which goes away while the full screen is open. */
const seen = new Map<string, State>();

/** Adds what has finished since the last call and returns today's number of stars. */
export function starsToday(nodes: readonly Node[], now = new Date()): number {
  const day = now.toDateString();
  let count = 0;
  try {
    const saved = JSON.parse(window.localStorage?.getItem(KEY) ?? "null");
    if (saved?.day === day) count = Number(saved.count) || 0;
  } catch {}
  const more = finished(seen, nodes);
  if (more) window.localStorage?.setItem(KEY, JSON.stringify({ day, count: count + more }));
  return count + more;
}
