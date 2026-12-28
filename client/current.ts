// Which sessions are on screen. A marker sits in each chat on hosts that have the plugin and names
// the exact session; the app's address names the workspace on every host.
declare const window: any;

const markers = new Map<any, string>();

export function mark(element: any, key: string): () => void {
  markers.set(element, key);
  return () => markers.delete(element);
}

/** Tabs stay mounted when hidden, so only rendered markers count. */
export function onScreen(): Set<string> {
  const keys = new Set<string>();
  for (const [element, key] of markers)
    if (element.checkVisibility?.({ checkVisibilityCSS: true }) ?? element.getClientRects().length)
      keys.add(key);
  const route = /\/h\/([^/]+)\/workspace\/([^/?#]+)/.exec(window.location?.pathname ?? "");
  if (route) keys.add(`${decodeURIComponent(route[1]!)}:${decodeURIComponent(route[2]!)}`);
  return keys;
}
