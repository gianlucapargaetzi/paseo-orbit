// Messages and open questions between a director and its project leads: what is one, whom a
// question is for, and when each animation runs. No React, no DOM.

export const TRAVEL_MS = 3960;
export const ARRIVE_MS = 2111;
export const DISSOLVE_MS = 2600;
/** A message read from history older than this was not just sent. */
export const FRESH_MS = 15_000;
/** A longer gap between two frames means the view was not on screen. */
const AWAY_MS = 2000;

/** The mock-up's three, and more for further leads. */
export const LEAD_COLORS = ["64,224,190", "178,140,255", "255,130,185", "120,170,255", "170,230,90", "255,165,90"];

/** What one director has open and has just sent, by the keys of the leads. */
export type Mail = {
  from: string;
  asking: { to: string; color: string }[];
  sent: { id: string; to: string; color: string; at: number }[];
};

/** The agent a timeline item sends a message to. */
export function sentBy(item: any): { id: string; to: string } | null {
  if (item?.type !== "tool_call" || item.status === "failed" || !/send_agent_prompt$/.test(item.name ?? "")) return null;
  const to = item.detail?.input?.agentId;
  return typeof to === "string" && typeof item.callId === "string" ? { id: item.callId, to } : null;
}

/** Where `name` first stands in `text` as a word of its own. */
function mentioned(text: string, name: string): number {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w-])${safe}($|[^\\w-])`, "i").exec(text)?.index ?? -1;
}

/** The lead a question names: in its header, else first in its text. */
export function leadFor<T extends { names: string[] }>(question: { header?: unknown; question?: unknown }, leads: readonly T[]): T | undefined {
  for (const text of [question.header, question.question]) {
    if (typeof text !== "string") continue;
    let best: T | undefined;
    let first = Infinity;
    for (const lead of leads)
      for (const name of lead.names) {
        const at = name.length < 3 ? -1 : mentioned(text, name);
        if (at >= 0 && at < first) {
          best = lead;
          first = at;
        }
      }
    if (best) return best;
  }
  return undefined;
}

/** The directors among `drawn` whose every asking lead is drawn too: each question has its tether. */
export function tethered(mail: readonly Mail[], drawn: ReadonlySet<string>): Set<string> {
  return new Set(mail.filter((m) => drawn.has(m.from) && m.asking.every((a) => drawn.has(a.to))).map((m) => m.from));
}

export function mailOf(nodes: readonly { mail?: Mail; children: any[] }[]): Mail[] {
  return nodes.flatMap((node) => [...(node.mail ? [node.mail] : []), ...mailOf(node.children)]);
}

type Line = { lead: string; director: string; color: string; t0: number };
export type Shows = {
  /** Moons on the way for `TRAVEL_MS`, then dust at `to`. */
  flights: { from: string; to: string; color: string; age: number }[];
  /** One per lead with an open question; it grows until `TRAVEL_MS`. */
  tethers: { lead: string; director: string; color: string; age: number }[];
  dissolves: { lead: string; director: string; color: string; k: number }[];
};

/** Follows the mail frame by frame and says what is to be drawn. */
export function createPost(): (mail: readonly Mail[], now: number) => Shows {
  const seen = new Set<string>();
  const known = new Set<string>();
  const open = new Map<string, Line>();
  const gone = new Map<string, Line>();
  let flying: { from: string; to: string; color: string; t0: number }[] = [];
  let last = -Infinity;
  return (mail, now) => {
    if (now - last > AWAY_MS) {
      known.clear();
      open.clear();
      gone.clear();
      flying = [];
    }
    last = now;
    for (const { from, asking, sent } of mail) {
      for (const { id, to, color } of sent) {
        if (seen.has(id)) continue;
        seen.add(id);
        flying.push({ from, to, color, t0: now });
      }
      const still = new Set<string>();
      for (const { to: lead, color } of asking) {
        const key = `${from} ${lead}`;
        still.add(key);
        if (open.has(key)) continue;
        gone.delete(key);
        // What was open when the director first showed has arrived long ago.
        open.set(key, { lead, director: from, color, t0: known.has(from) ? now : -Infinity });
      }
      for (const [key, line] of open) {
        if (line.director !== from || still.has(key)) continue;
        open.delete(key);
        gone.set(key, { ...line, t0: now });
      }
      known.add(from);
    }
    flying = flying.filter((f) => now - f.t0 < TRAVEL_MS + ARRIVE_MS);
    for (const [key, line] of gone) if (now - line.t0 >= DISSOLVE_MS) gone.delete(key);
    const asked = [...open.values()].map(({ lead, director, color, t0 }) => ({ lead, director, color, age: now - t0 }));
    return {
      flights: [
        ...flying.map(({ from, to, color, t0 }) => ({ from, to, color, age: now - t0 })),
        ...asked.filter((a) => a.age < TRAVEL_MS + ARRIVE_MS).map((a) => ({ from: a.lead, to: a.director, color: a.color, age: a.age })),
      ],
      tethers: asked,
      dissolves: [...gone.values()].map(({ lead, director, color, t0 }) => ({ lead, director, color, k: (now - t0) / DISSOLVE_MS })),
    };
  };
}
