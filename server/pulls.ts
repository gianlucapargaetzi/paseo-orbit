// Asks GitHub through the `gh` command line, per repository: so a pull request shows whichever
// machine made it, and also once its branch is left.
import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { RepoPull } from "../shared/pulls";

const run = promisify(execFile);
/** How old a repository's list may get before it is asked again. */
const FRESH_MS = 30_000;
/** The same for a list that is known to be behind. */
const BEHIND_MS = 5_000;

type List = { at: number; value: RepoPull[]; ended: RepoPull[]; asking?: Promise<void> };
const lists = new Map<string, List>();

const git = (directory: string, ...args: string[]) =>
  run("git", ["-C", directory, ...args], { timeout: 10_000 }).then(
    ({ stdout }) => stdout.trim(),
    () => "",
  );

/** `host/owner/name` of a remote address, over SSH or HTTPS. */
export const repoOf = (remote: string): string | null => {
  const match = /^(?:https?:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)([^/:]+)[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(remote);
  return match ? `${match[1]}/${match[2]}` : null;
};

/** The directory itself when it is a repository, else the ones directly under it. */
async function repositories(directory: string) {
  if (await git(directory, "rev-parse", "--git-dir")) return [directory];
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(
    entries
      .filter((e) => e.isDirectory() && !e.name.startsWith("."))
      .map(async (e) => {
        const child = path.join(directory, e.name);
        const inside = await readdir(child).catch(() => [] as string[]);
        return inside.includes(".git") ? child : null;
      }),
  );
  return found.filter((d): d is string => d !== null);
}

export function toPull(repo: string, raw: any): RepoPull {
  const checks: string[] = (raw.statusCheckRollup ?? []).map((c: any) => c.conclusion || c.state || "PENDING");
  const failed = checks.some((c) => ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"].includes(c));
  const pending = checks.some((c) => ["PENDING", "EXPECTED", "IN_PROGRESS", "QUEUED"].includes(c));
  // Only its own repository's: the number of another one's issue says nothing here.
  const own = `https://${repo}/issues/`.toLowerCase();
  const closes: number[] = (raw.closingIssuesReferences ?? []).filter((i: any) => i.url.toLowerCase().startsWith(own)).map((i: any) => i.number);
  return {
    repo,
    number: raw.number,
    title: raw.title,
    state: raw.state === "OPEN" ? (raw.isDraft ? "draft" : "open") : String(raw.state).toLowerCase(),
    checks: failed ? "failure" : pending ? "pending" : checks.length ? "success" : "none",
    url: raw.url,
    branch: raw.headRefName,
    closes: closes.length ? closes : undefined,
    doneAt: Date.parse(raw.mergedAt ?? raw.closedAt ?? "") || undefined,
  };
}

/** Open, or done with since `since`; the app then keeps a done one for as long as its setting says. */
export const current = (raw: any, since: number) =>
  raw.state === "OPEN" || Date.parse(raw.mergedAt ?? raw.closedAt ?? "") >= since;

/** Both answers, each pull request once: one merged between the two questions is in both. */
export const latest = (open: any[], closed: any[]) => [...new Map([...open, ...closed].map((raw) => [raw.number, raw])).values()];

async function ask(repo: string, list: List) {
  const fields = "number,title,state,isDraft,url,headRefName,mergedAt,closedAt,statusCheckRollup,closingIssuesReferences";
  const gh = (json: string, ...more: string[]) =>
    run("gh", ["pr", "list", "-R", repo, "--json", json, ...more], { timeout: 30_000, maxBuffer: 8 << 20 }).then(
      ({ stdout }) => JSON.parse(stdout) as any[],
    );
  try {
    const all = latest(await gh(fields, "--state", "open", "--limit", "100"), await gh(fields, "--state", "closed", "--limit", "15"));
    // One request, without the checks: enough to know what became of a build's pull request.
    const ended = await gh("number,state,url,headRefName,mergedAt,closedAt,closingIssuesReferences", "--state", "closed", "--limit", "100");
    list.ended = ended.map((raw) => toPull(repo, { ...raw, title: "" }));
    const since = Date.now() - 24 * 3_600_000;
    list.value = all.filter((raw) => current(raw, since)).map((raw) => toPull(repo, raw));
  } catch (error) {
    // The last good answer stays: a failed request must not look like no pull requests.
    console.error(`pull requests of ${repo}: ${String(error).split("\n")[0]}`);
  }
  list.at = Date.now();
}

export async function listPulls({ directories, merged = [] }: { directories: string[]; merged?: string[] }) {
  const checkouts: Record<string, { repo: string; branch: string }> = {};
  const repos = new Set<string>();
  for (const directory of directories)
    for (const found of await repositories(directory)) {
      const repo = repoOf(await git(found, "remote", "get-url", "origin"));
      if (!repo) continue;
      repos.add(repo);
      if (found === directory) checkouts[directory] = { repo, branch: await git(found, "branch", "--show-current") };
    }
  const pulls = await Promise.all(
    [...repos].map(async (repo) => {
      let list = lists.get(repo);
      if (!list) lists.set(repo, (list = { at: 0, value: [], ended: [] }));
      const behind = list.value.some((p) => (p.state === "open" || p.state === "draft") && merged.includes(p.url));
      if (Date.now() - list.at > (behind ? BEHIND_MS : FRESH_MS)) list.asking ??= ask(repo, list).finally(() => (list!.asking = undefined));
      // Only the first answer is waited for; later ones arrive with a following request.
      if (!list.at) await list.asking;
      return list;
    }),
  );
  return { pulls: pulls.flatMap((list) => list.value), ended: pulls.flatMap((list) => list.ended), checkouts };
}
