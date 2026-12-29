// Which pull requests a session opened, read from what it ran. Pure.

// Also behind settings for the one command, as in `GH_HOST=github.com gh pr create`.
const COMMAND = /(^|[;&|(]|\n)\s*(\w+=[^\s;&|]*\s+)*gh\s+pr\s+create\b/;
/** `gh pr create` prints the new address on a line of its own. */
const ADDRESS = /^https:\/\/[^\s/]+\/[^\s/]+\/[^\s/]+\/pull\/\d+$/gm;

/** The addresses a timeline item shows it opened. A mention in a text is no proof and not counted. */
export function createdBy(item: any): string[] {
  if (item?.type !== "tool_call") return [];
  if (typeof item.name === "string" && /create_pull_request$/.test(item.name))
    return JSON.stringify(item.detail ?? {}).match(/https:\/\/[^\s"\\]+\/pull\/\d+/g)?.slice(0, 1) ?? [];
  if (item.detail?.type !== "shell" || !COMMAND.test(String(item.detail.command ?? ""))) return [];
  return String(item.detail.output ?? "").match(ADDRESS) ?? [];
}
