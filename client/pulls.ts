// Which shape a pull request belongs to. Pure: no canvas, no DOM.
import type { RepoPull } from "../shared/pulls";
import type { Node } from "./model";

export type Checkout = { repo: string; branch: string };

const nameOf = (repo: string) => repo.slice(repo.lastIndexOf("/") + 1);

/**
 * Hangs each pull request on the shape that stands for it, and lets the others stand alone. In
 * order: the session that opened it; the workspace with its branch checked out, or the
 * `wip/` branch of the same issue; the session or workspace named
 * after it (`PR #12: …`) or after the issue its branch names (`Build #31`, `#31 …`); then the
 * same for an issue it closes; else the project lead whose scope is its repository.
 * `checkouts` is keyed by the workspace's node key. What is `ended` and no longer among `pulls`
 * is only noted on its shape, as `past`.
 */
export function attachPulls(
  tree: readonly Node[],
  pulls: readonly RepoPull[],
  checkouts: ReadonlyMap<string, Checkout>,
  screenHost: string,
  ended: readonly RepoPull[] = [],
): Node[] {
  const nodes: Node[] = [];
  const walk = (node: Node) => {
    if (node.kind === "session" || node.kind === "workspace") nodes.push(node);
    node.children.forEach(walk);
  };
  tree.forEach(walk);
  const own: Node[] = [];
  // A workspace's sessions run for it.
  const busy = (node: Node) => node.building || (node.kind === "workspace" && node.children.some((c) => c.building));
  const holder = (pull: RepoPull) => {
    const project = nameOf(pull.repo);
    const issue = /(?:^|\/)(\d+)-/.exec(pull.branch)?.[1];
    const named = new RegExp(`^(PR #${pull.number}\\b${issue ? `|(Build )?#${issue}\\b` : ""})`);
    const closed = new RegExp(`^(Build )?#(${pull.closes?.join("|")})\\b`);
    // A build works on a fix on `wip/`, next to the branch the pull request is from.
    const wip = pull.branch.replace(/^(feat|fix)\/(?=\d+-)/, "wip/");
    const rules: ((node: Node) => unknown)[] = [
      (node) => node.created?.includes(pull.url),
      (node) => {
        const at = checkouts.get(node.place ?? node.key);
        return at?.repo === pull.repo && [pull.branch, wip].includes(at.branch) && !["main", "master"].includes(at.branch);
      },
      (node) => node.project === project && (named.test(node.name) || String(node.issue) === issue),
      // After the branch's own number: a pull request may close more issues than it was built for.
      (node) => node.project === project && !!pull.closes && (closed.test(node.name) || pull.closes.includes(node.issue!)),
    ];
    let found: Node | undefined;
    for (const rule of rules) found ??= nodes.find(rule);
    // The build may run elsewhere than in the session that holds the pull request.
    const shown = nodes.some((node) => busy(node) && rules.some((rule) => rule(node))) ? { ...pull, building: true } : pull;
    // A workspace with one session is drawn as that session.
    const sessions = found?.kind === "workspace" ? found.children.filter((c) => c.kind === "session") : [];
    return { project, shown, target: sessions.length === 1 ? sessions[0]! : found };
  };
  const listed = new Set(pulls.map((pull) => pull.url));
  for (const pull of ended) {
    const target = listed.has(pull.url) ? undefined : holder(pull).target;
    if (target) target.past = [...(target.past ?? []), pull];
  }
  /** The lead whose scope is the repository: `owner/name`, or the name alone. */
  const leadOf = (repo: string) =>
    nodes.find((node) => node.role === "project-lead" && node.scope && `/${repo}`.toLowerCase().endsWith(`/${node.scope.toLowerCase()}`));
  for (const pull of pulls) {
    const { project, shown, target = leadOf(pull.repo) } = holder(pull);
    if (target) target.pulls = [...(target.pulls ?? []), shown];
    else
      own.push({
        key: `pull:${pull.url}`,
        name: `#${pull.number} ${pull.title}`,
        kind: "pull",
        state: "inactive",
        role: null,
        project,
        pulls: [shown],
        host: null,
        open: { serverId: screenHost },
        children: [],
      });
  }
  return [...tree, ...own];
}

/**
 * Green reads as ready to merge: a draft is grey instead, and one whose issue's workflow still
 * runs is orange, as with running checks. Failed checks stay red.
 */
export function pullColor({ state, checks, building }: { state: string; checks: string; building?: boolean }): string {
  if (state === "merged") return "#a371f7";
  if (state === "closed" || checks === "failure") return "#f85149";
  if (building || checks === "pending") return "#d29922";
  return state === "draft" ? "#8b949e" : "#3fb950";
}

/** How many diamonds a shape shows, unless more than that are open. */
const SHOWN = 4;

/**
 * The pull requests a shape shows, in the order they circle it. Every open one is among them,
 * and merged or closed ones fill what is left; their places go by number, then address, so none moves over when one is merged.
 */
export function placed<T extends { state: string; number?: number; url?: string }>(pulls: readonly T[]): T[] {
  const open = (p: T) => Number(p.state === "open" || p.state === "draft");
  // Two repositories can have the same number.
  const newest = (a: T, b: T) => (b.number ?? 0) - (a.number ?? 0) || (a.url ?? "").localeCompare(b.url ?? "");
  return [...pulls]
    .sort((a, b) => open(b) - open(a) || newest(a, b))
    .slice(0, Math.max(SHOWN, pulls.filter(open).length))
    .sort(newest);
}

/**
 * Whether one that stops being drawn dissolves on its way out. With `instant`, a merged one
 * does not: its burst was its way out.
 */
export const dissolves = (state: string, instant: boolean) => state === "closed" || (state === "merged" && !instant);

/** How long the burst of a merge lasts. */
export const BURST_MS = 1800;

/**
 * Watches pull requests end. `see` says whether to draw one now, and since when its merge bursts.
 * With `instant`, a merged one goes once the burst is over, a closed one right away; what was
 * never seen open does not show at all. The view dissolves whatever stops being drawn.
 * `states` is what each was last seen as; kept on the device, a merge made while nothing was
 * loaded still bursts.
 */
export function watchEnds(states: { get(key: string): string | undefined; set(key: string, state: string): unknown } = new Map()) {
  const ends = new Map<string, { burst: number; until: number }>();
  return function see(pull: { url?: string; number?: number; state: string }, time: number, instant: boolean) {
    const key = pull.url ?? String(pull.number);
    const before = states.get(key);
    const running = pull.state === "open" || pull.state === "draft";
    // A merge is final: an open answer after it is outdated.
    if (!(running && before === "merged")) states.set(key, pull.state);
    if (running) {
      if (before !== "merged") ends.delete(key);
    }
    else if (before && before !== pull.state) {
      const merged = pull.state === "merged";
      ends.set(key, { burst: merged ? time : -Infinity, until: time + (merged ? BURST_MS : 0) });
    }
    const end = ends.get(key);
    return { visible: running || !instant || time <= (end?.until ?? -1), burst: end?.burst ?? -Infinity };
  };
}
