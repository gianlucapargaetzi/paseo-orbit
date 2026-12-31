// What is kept on this device about pull requests. Who opened which one: a session's history is
// only read back so far, and not at all once it is closed. And what became of each build's:
// GitHub lists a merged one only so long.
import type { Fate } from "./model";

declare const window: any;
const KEY = "paseo-orbit.opened";
const MOST = 200;

function read(): Record<string, string[]> {
  try {
    return JSON.parse(window.localStorage?.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

let kept: Record<string, string[]> | null = null;

/** Adds what was just seen and returns everything known for the session. */
export function remember(session: string, urls: readonly string[]): string[] {
  if (typeof window === "undefined") return [...new Set(urls)];
  kept ??= read();
  const before = kept[session] ?? [];
  const all = [...new Set([...before, ...urls])];
  if (all.length > before.length) {
    kept[session] = all;
    for (const old of Object.keys(kept).slice(0, -MOST)) delete kept[old];
    window.localStorage?.setItem(KEY, JSON.stringify(kept));
  }
  return all;
}

const FATES_KEY = "paseo-orbit.builds";
let fates: Map<string, Fate> | null = null;

function readFates(): Map<string, Fate> {
  try {
    return new Map(JSON.parse(window.localStorage?.getItem(FATES_KEY) ?? "[]"));
  } catch {
    return new Map();
  }
}

/** Hands over what is known of the builds' pull requests and keeps what `use` changed. */
export function withFates<T>(use: (fates: Map<string, Fate>) => T): T {
  if (typeof window === "undefined") return use((fates ??= new Map()));
  fates ??= readFates();
  const before = JSON.stringify([...fates]);
  const result = use(fates);
  const after = JSON.stringify([...fates]);
  if (after !== before) window.localStorage?.setItem(FATES_KEY, after);
  return result;
}
