// Which shape a pull request belongs to. Pure: no canvas, no DOM.
import type { RepoPull } from "../shared/pulls";
import type { Node } from "./model";

export type Checkout = { repo: string; branch: string };

const nameOf = (repo: string) => repo.slice(repo.lastIndexOf("/") + 1);

/**
 * Hangs each pull request on the shape that stands for it, and lets the others stand alone. In
 * order: the session that opened it; the workspace with its branch checked out; the session or workspace named
 * after it (`PR #12: …`) or after the issue its branch names (`Build #31`, `#31 …`).
 * `checkouts` is keyed by the workspace's node key.
 */
export function attachPulls(
  tree: readonly Node[],
  pulls: readonly RepoPull[],
  checkouts: ReadonlyMap<string, Checkout>,
  screenHost: string,
): Node[] {
  const nodes: Node[] = [];
  const walk = (node: Node) => {
    if (node.kind === "session" || node.kind === "workspace") nodes.push(node);
    node.children.forEach(walk);
  };
  tree.forEach(walk);
  const own: Node[] = [];
  for (const pull of pulls) {
    const project = nameOf(pull.repo);
    const issue = /(?:^|\/)(\d+)-/.exec(pull.branch)?.[1];
    const named = new RegExp(`^(PR #${pull.number}\\b${issue ? `|(Build )?#${issue}\\b` : ""})`);
    const found =
      nodes.find((node) => node.created?.includes(pull.url)) ??
      nodes.find((node) => {
        const at = checkouts.get(node.place ?? node.key);
        return at?.repo === pull.repo && at.branch === pull.branch && !["main", "master"].includes(at.branch);
      }) ?? nodes.find((node) => node.project === project && named.test(node.name));
    // A workspace with one session is drawn as that session.
    const sessions = found?.kind === "workspace" ? found.children.filter((c) => c.kind === "session") : [];
    const target = sessions.length === 1 ? sessions[0]! : found;
    if (target) target.pulls = [...(target.pulls ?? []), pull];
    else
      own.push({
        key: `pull:${pull.url}`,
        name: `#${pull.number} ${pull.title}`,
        kind: "pull",
        state: "inactive",
        role: null,
        project,
        pulls: [pull],
        host: null,
        open: { serverId: screenHost },
        children: [],
      });
  }
  return [...tree, ...own];
}
