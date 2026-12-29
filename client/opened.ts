// Who opened which pull request, kept on this device: a session's history is only read back so
// far, and not at all once it is closed.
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
