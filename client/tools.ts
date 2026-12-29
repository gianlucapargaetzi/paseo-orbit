// The external services (MCP servers and the web) a session is calling. Pure: no canvas, no DOM.

/** How long a service stays after its last call, so that a short one is seen. */
export const TOOL_LINGER_MS = 6_000;

/** One tool call seen in a session's history; `ended` only for one that was watched ending. */
export type ToolCall = { service: string; running: boolean; ended?: number };

const NAMES: Record<string, string> = { playwright: "Browser" };

/** `mcp__server__tool` gives the service's name. Paseo's own tools are not external. */
export function serviceOf(tool: unknown): string | null {
  if (typeof tool !== "string") return null;
  // The agent's own web search and fetch, under whatever spelling its provider uses.
  if (/^web_?(search|fetch)$/i.test(tool)) return "Web";
  const server = /^mcp__(.+?)__./.exec(tool)?.[1];
  if (!server || server === "paseo") return null;
  // Connectors come as claude_ai_<name>, plugin servers as plugin_<plugin>_<server>.
  const bare = server.replace(/^claude_ai_/, "").replace(/^plugin_[^_]+_/, "");
  return NAMES[bare] ?? bare.replaceAll("_", " ");
}

/** A running call counts only while its session runs: a cut off turn never ends it. */
export function servicesInUse(calls: Iterable<ToolCall>, sessionRunning: boolean, now: number): string[] {
  const used = new Set<string>();
  for (const call of calls)
    if ((call.running && sessionRunning) || now - (call.ended ?? -Infinity) < TOOL_LINGER_MS) used.add(call.service);
  return [...used].sort();
}
