// The tree the orbit shows, built from what each Paseo host reports. No React, no DOM.
//
//   all -> director
//       -> project lead -> the sessions of its project, builds, child sessions and subagents
//       -> workspace group (or its only session) -> child sessions (any host) and subagents
//
// Whatever node is in focus is the figure in the middle; its children orbit it.

import type { RepoPull } from "../shared/pulls";
import { attachPulls, type Checkout } from "./pulls.ts";
import { questionsOf } from "./permission.ts";
import { LEAD_COLORS, leadFor, type Mail } from "./mail.ts";

export const PARENT_LABEL = "paseo.parent-agent-id";
export const PARENT_HOST_LABEL = "paseo.parent-server-id";
/** The same for the view only: Paseo refuses its own parent labels from an agent. */
export const LINK_LABEL = "orbit.parent-agent-id";
export const LINK_HOST_LABEL = "orbit.parent-server-id";
/** Set on an agent to place it in the company: director, project-lead, issue-lead, engineer. */
export const ROLE_LABEL = "orbit.role";

/** Where a session hangs in the tree and what it is there, read from its labels. */
export function readLabels(labels: Record<string, string> | null | undefined): Pick<Session, "parentId" | "parentHost" | "role" | "scope"> {
  return {
    ...(labels?.[SCOPE_LABEL] ? { scope: labels[SCOPE_LABEL] } : {}),
    parentId: labels?.[PARENT_LABEL] ?? labels?.[LINK_LABEL] ?? null,
    parentHost: labels?.[PARENT_HOST_LABEL] ?? labels?.[LINK_HOST_LABEL] ?? null,
    role: labels?.[ROLE_LABEL] ?? null,
  };
}
/** The repository a lead looks after. */
export const SCOPE_LABEL = "lead.scope";
/** Roles whose title is always written over their session, with or without sessions under it. */
const ROLE_TITLE: Record<string, string> = { director: "director", "project-lead": "project lead" };

export type State = "waiting" | "error" | "working" | "idle" | "inactive";
/** Most urgent first: a group shows the most urgent state inside it. */
const URGENCY: readonly State[] = ["waiting", "error", "working", "idle", "inactive"];

export type Session = {
  id: string;
  workspaceId: string | null;
  title: string | null;
  status: string;
  waiting: boolean;
  parentId: string | null;
  parentHost: string | null;
  role: string | null;
  scope?: string | null;
  /** Permission requests not answered yet. */
  pending?: { kind?: string; input?: unknown }[];
  /** Messages it just sent to other agents, `to` by agent id. */
  sent?: { id: string; to: string; at: number }[];
  /** `recent`: started since the last message to the session. */
  subagents: { id: string; label: string; running: boolean; recent?: boolean; failed?: boolean; step?: boolean; going?: boolean; run?: string; workflow?: boolean }[];
  /** Shells and monitors still running after the turn. */
  tasks?: { id: string; label: string }[];
  /** External services it is calling right now, by name. */
  tools?: string[];
  /** Addresses of the pull requests it opened. */
  created?: string[];
  /** Paseo marks it finished and not yet looked at. */
  unread?: boolean;
  info?: Info;
};
/** What the hover card can tell about a session. */
export type Info = {
  model?: string | null;
  contextUsed?: number;
  contextMax?: number;
  cost?: number;
  createdAt?: string;
  lastUserAt?: string | null;
  /** Changes whenever the session does something. */
  updatedAt?: string;
};
/** The workflow steps the helper plugin on the session's machine wrote to its metadata. */
export function workflowSteps(metadata: unknown, status: string): Session["subagents"] {
  const steps = (metadata as Record<string, unknown> | null | undefined)?.["orbit.steps"];
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((step) =>
    typeof step?.id === "string" && typeof step.label === "string"
      ? [
          {
            id: `step:${step.id}`,
            // Some workflows name a step after its whole task.
            label: step.label.length > 24 ? `${step.label.slice(0, 23).trimEnd()}…` : step.label,
            // A closed or failed session runs nothing, whatever was written last.
            running: step.state === "running" && status !== "closed" && status !== "error",
            failed: step.state === "failed",
            step: true,
            run: typeof step.run === "string" ? step.run : "",
            going: step.going === true && status !== "closed",
          },
        ]
      : [],
  );
}
/** `building`: a workflow for it still runs. */
export type Pull = { number?: number; title: string; checks: string; state: string; url?: string; doneAt?: number; building?: boolean };
/** `generic`: the name is only the project folder's, so a session title says more. */
export type Workspace = { id: string; name: string; status: string; generic?: boolean; project?: string; checkout?: Checkout };
export type HostData = {
  serverId: string;
  label: string;
  workspaces: Workspace[];
  sessions: Session[];
  /** Only the screen's own host asks for them. */
  pulls?: RepoPull[];
  /** The latest merged and closed ones, further back than `pulls` and never drawn. */
  ended?: RepoPull[];
};

export type Target = { serverId: string; agentId?: string; workspaceId?: string };
export type Node = {
  key: string;
  info?: Info;
  pulls?: Pull[];
  /** Merged and closed pull requests of its own that are not drawn any more. */
  past?: Pull[];
  /** A build whose pull request is open: it stays however quiet it is. */
  held?: boolean;
  created?: string[];
  /** A session with a workflow run that has not ended. */
  building?: boolean;
  /** The name of the host it runs on, the screen's own included. */
  machine?: string;
  name: string;
  /** `pull`: a pull request with no session or workspace of its own. */
  kind: "workspace" | "session" | "subagent" | "task" | "pull";
  state: State;
  role: string | null;
  /** The repository a project lead looks after, as its label says it: `owner/name`. */
  scope?: string | null;
  /** Set on a build its project lead started: it is that lead's ring of this issue, not a shape. */
  issue?: number;
  /** A session with workflow steps, shown or long over, or a run still without them. */
  stepped?: boolean;
  /** A working plain build: the one session of its issue, without steps. A shard, not a ring. */
  shard?: boolean;
  /** The Paseo project it belongs to. */
  project?: string;
  /** A subagent that is a step of a workflow. */
  step?: boolean;
  /** A subagent that is a whole workflow run. */
  workflow?: boolean;
  /** A step that is shown, finished or not, while its run goes on. */
  going?: boolean;
  /** The workflow run of a step. */
  run?: string;
  /** Why it needs the user, when `state` is waiting. */
  reason?: string;
  unread?: boolean;
  /** A director's: the messages and open questions between it and its leads. */
  mail?: Mail;
  /** Its state without the open questions of its leads, which a view that draws them can show instead. */
  hushed?: State;
  /** External services it is calling right now, by name. */
  tools?: string[];
  /** The sessions it started that are still at work, by name. */
  waitingFor?: string[];
  /** The role title of a lead; such a session is shown also while inactive. */
  badge?: string;
  /** The workspace a session has to itself: being there means being in that chat. */
  place?: string;
  /** Set when the node lives on another host than the one showing the screen. */
  host: string | null;
  open: Target;
  children: Node[];
};

const keyOf = (serverId: string, id: string) => `${serverId}:${id}`;

const mostUrgent = (states: State[], fallback: State): State =>
  URGENCY.find((s) => states.includes(s)) ?? fallback;

function sessionState(s: Session): State {
  if (s.waiting) return "waiting";
  if (s.status === "running" || s.status === "initializing") return "working";
  if (s.status === "error") return "error";
  return s.status === "closed" ? "inactive" : "idle";
}

function workspaceState(status: string): State {
  if (status === "needs_input") return "waiting";
  if (status === "failed") return "error";
  if (status === "running") return "working";
  return status === "done" ? "inactive" : "idle";
}

/**
 * The daemon lists the latest active first, and a place in the orbit follows the place in the
 * tree: so all are taken by id, which never changes, and nobody swaps seats with another.
 */
const byId = <T>(list: readonly T[], id: (item: T) => string): T[] => [...list].sort((a, b) => id(a).localeCompare(id(b)));

export function buildTree(given: readonly HostData[], screenHost: string): Node[] {
  const hosts = byId(given, (h) => h.serverId).map((h) => ({
    ...h,
    sessions: byId(h.sessions, (s) => s.id),
    workspaces: byId(h.workspaces, (w) => w.id),
  }));
  const sessions = new Map<string, Entry>();
  const workspaceNames = new Map<string, string>();
  const tabs = new Map<string, number>();
  const statuses = new Map<string, string>();
  const generic = new Set<string>();
  for (const host of hosts) {
    for (const w of host.workspaces) {
      workspaceNames.set(keyOf(host.serverId, w.id), w.name);
      statuses.set(keyOf(host.serverId, w.id), w.status);
      if (w.generic) generic.add(keyOf(host.serverId, w.id));
    }
    for (const s of host.sessions) {
      if (!s.workspaceId) continue;
      const key = keyOf(host.serverId, s.workspaceId);
      tabs.set(key, (tabs.get(key) ?? 0) + 1);
    }
  }
  const projects = new Map<string, string>();
  for (const host of hosts)
    for (const w of host.workspaces) if (w.project) projects.set(keyOf(host.serverId, w.id), w.project);
  const hostName = (host: HostData) => (host.serverId === screenHost ? null : host.label);

  for (const host of hosts) {
    for (const s of host.sessions) {
      const workspace = s.workspaceId ? keyOf(host.serverId, s.workspaceId) : null;
      // Paseo's sidebar lists workspaces, so a workspace's only session goes by its name.
      const only = workspace && tabs.get(workspace) === 1;
      const name =
        (only && !generic.has(workspace) ? workspaceNames.get(workspace) : null) ||
        s.title ||
        (workspace && workspaceNames.get(workspace)) ||
        "Untitled session";
      const key = keyOf(host.serverId, s.id);
      // A turn can end with work still running. Paseo then keeps the workspace "running", but
      // the history calls background subagents completed, so the latest ones are taken as live.
      let state = sessionState(s);
      const background =
        state === "idle" &&
        ((s.tasks?.length ?? 0) > 0 ||
          s.subagents.some((sub) => sub.running) ||
          (only && statuses.get(workspace) === "running"));
      if (background) state = "working";
      const reason = s.waiting ? "waiting for your permission" : undefined;
      sessions.set(key, {
        session: s,
        host,
        node: {
          key,
          name,
          kind: "session",
          state,
          reason,
          unread: s.unread,
          tools: s.tools,
          info: s.info,
          created: s.created,
          // A failed or closed session runs nothing, whatever was written last.
          building: s.status !== "error" && s.status !== "closed" && s.subagents.some((sub) => sub.going || (sub.workflow && sub.running)),
          machine: host.label,
          stepped: s.subagents.some((sub) => sub.step || sub.workflow) || undefined,
          place: only ? workspace : undefined,
          role: s.role,
          scope: s.scope,
          project: workspace ? projects.get(workspace) : undefined,
          badge: ROLE_TITLE[s.role ?? ""],
          host: hostName(host),
          open: { serverId: host.serverId, agentId: s.id },
          children: [
            // First, so they keep a place among the moons however many subagents there are.
            ...(s.tasks ?? []).map((task) => ({ ...task, kind: "task" as const, live: true })),
            // Where a run's steps are shown, the run itself would be a stray beside them.
            ...s.subagents.filter((sub) => !(sub.workflow && s.subagents.some((other) => other.step))).map((sub) => ({
              ...sub,
              kind: "subagent" as const,
              live: sub.running || (background && sub.recent),
            })),
          ].map((part) => ({
            key: `${key}/${part.id}`,
            name: part.label,
            kind: part.kind,
            state: "failed" in part && part.failed ? "error" : part.live ? "working" : "inactive",
            role: null,
            step: "step" in part && part.step,
            /** A workflow run whose steps are not shown yet. */
            workflow: "workflow" in part && part.workflow,
            going: "going" in part && part.going,
            run: "run" in part ? part.run : undefined,
            host: hostName(host),
            open: { serverId: host.serverId, agentId: s.id },
            children: [],
          })),
        },
      });
    }
  }

  const replaced = successors(sessions, projects);
  deliver([...sessions.values()].filter((e) => !replaced.has(e.node.key)), projects);

  // Hang child sessions under their parents, which may be on another host.
  const labelled = ({ session, host }: Entry) =>
    session.parentId ? keyOf(session.parentHost ?? host.serverId, session.parentId) : null;
  // What hung under a replaced lead hangs under the one replacing it.
  const parentKey = (entry: Entry) => {
    const up = labelled(entry);
    // The old lead may have started the new one, which then stands on its own.
    const seen = new Set<string>();
    for (let at = up; at && !seen.has(at); at = sessions.has(at) ? labelled(sessions.get(at)!) : null) {
      if (replaced.get(at) === entry.node.key) return null;
      seen.add(at);
    }
    return up && (replaced.get(up) ?? up);
  };
  const roots: Entry[] = [];
  /** What a director started: it waits for them, but none of them hangs under it. */
  const startedBy = new Map<Node, Node[]>();
  for (const entry of sessions.values()) {
    // A replaced lead is placed below, round the one replacing it.
    if (replaced.has(entry.node.key)) continue;
    const seen = new Set([entry.node.key]);
    let up = parentKey(entry);
    while (up && sessions.has(up) && !seen.has(up)) {
      seen.add(up);
      up = parentKey(sessions.get(up)!);
    }
    const above = sessions.get(parentKey(entry) ?? "");
    const looped = !!up && seen.has(up);
    // Nothing circles a director, whatever the labels say. Its project leads are on their own.
    const directed = above?.session.role === "director";
    if (directed && !looped && entry.session.role !== "project-lead")
      startedBy.set(above.node, [...(startedBy.get(above.node) ?? []), entry.node]);
    const parent = directed ? undefined : above;
    // A parent that is gone, or a loop of parents, leaves the session at the top.
    if (parent && !looped) {
      parent.node.children.unshift(entry.node);
      // Builds are started by their lead under this title.
      const issue = parent.session.role === "project-lead" && /^Build #(\d+)\b/.exec(entry.session.title ?? "");
      if (issue) entry.node.issue = Number(issue[1]);
    } else roots.push(entry);
  }
  // A review of an issue being built is a further step of it.
  for (const lead of sessions.values())
    for (const child of lead.node.children) {
      const issue = /^Review #(\d+)\b/.exec(sessions.get(child.key)?.session.title ?? "");
      if (issue && lead.node.children.some((other) => other.issue === Number(issue[1]))) child.issue = Number(issue[1]);
    }

  // Whoever started a session that is still at work is waiting for it, not idle. Bottom up,
  // so a wait carries through the levels.
  const settle = (node: Node) => {
    const started = [...node.children.filter((c) => c.kind === "session"), ...(startedBy.get(node) ?? [])];
    started.forEach(settle);
    const live = started.filter((c) => c.state === "working" || c.state === "waiting");
    if (!live.length) return;
    node.waitingFor = live.map((c) => c.name);
    if (node.state === "idle" || node.state === "inactive") {
      node.state = "working";
      node.reason = `waiting for ${node.waitingFor.join(", ")}`;
    }
  };
  for (const r of roots) settle(r.node);

  const checkouts = new Map<string, Checkout>();
  for (const host of hosts)
    for (const w of host.workspaces) if (w.checkout) checkouts.set(keyOf(host.serverId, w.id), w.checkout);

  // After the waiting is settled: a lead did not start these, so it does not wait for them.
  const adopted = adopt(roots, projects);
  // A replaced lead is an ordinary session of the new one, and a closed one is gone unless it needs you.
  for (const [key, winner] of replaced) {
    const { session, host, node } = sessions.get(key)!;
    if (session.status === "closed" && !session.waiting && !session.unread) continue;
    node.role = null;
    node.badge = undefined;
    adopted.set(node, { lead: sessions.get(winner)!.node, workspace: keyOf(host.serverId, session.workspaceId ?? "") });
  }
  for (const [node, { lead, workspace }] of adopted) {
    lead.children.push(node);
    // Its workspace may not be a node any more, so a pull request of its branch finds it here.
    const checkout = checkouts.get(workspace);
    if (checkout && !node.place) checkouts.set(node.key, checkout);
  }
  const free = roots.filter((r) => !adopted.has(r.node));
  /** A director and a project lead stand on their own, never in their workspace's group. */
  const alone = (r: { session: Session }) => r.session.role === "director" || r.session.role === "project-lead";

  const top: Node[] = [];
  for (const host of hosts) {
    for (const w of host.workspaces) {
      const here = free.filter((r) => r.host === host && r.session.workspaceId === w.id);
      top.push(...here.filter(alone).map((r) => r.node));
      const inside = here.filter((r) => !alone(r));
      if (inside.length === 1 && tabs.get(keyOf(host.serverId, w.id)) === 1) {
        top.push(inside[0]!.node);
        continue;
      }
      // Its sessions are all shown elsewhere.
      if (!inside.length && tabs.has(keyOf(host.serverId, w.id))) continue;
      const children = inside.map((r) => r.node);
      const state = mostUrgent(
        children.map((c) => c.state),
        workspaceState(w.status),
      );
      top.push({
        key: keyOf(host.serverId, w.id),
        name: w.name,
        kind: "workspace",
        project: w.project,
        state,
        role: null,
        unread: children.some((c) => c.unread),
        machine: host.label,
        host: hostName(host),
        open: { serverId: host.serverId, workspaceId: w.id },
        children,
      });
    }
  }
  // Sessions whose workspace the host did not list.
  const listed = new Set(
    hosts.flatMap((h) => h.workspaces.map((w) => keyOf(h.serverId, w.id))),
  );
  for (const r of free) {
    const id = r.session.workspaceId;
    if (!id || !listed.has(keyOf(r.host.serverId, id))) top.push(r.node);
  }
  return attachPulls(top, hosts.flatMap((h) => h.pulls ?? []), checkouts, screenHost, hosts.flatMap((h) => h.ended ?? []));
}

type Entry = { session: Session; host: HostData; node: Node };

const projectNames = (projects: Map<string, string>) => new Map([...projects.values()].map((name) => [name.toLowerCase(), name]));
/** The repository a lead's scope names, without its owner. */
const repoOf = (session: Session) => session.scope?.split("/").pop()!.toLowerCase();
const started = (node: Node) => Date.parse(node.info?.createdAt ?? "") || 0;

/**
 * The leads that are not the one of their project, each with the key of the one that is: a live one
 * before a closed one, then the newest, across all hosts. Decided here, so that there is never a
 * second lead while the old one waits to be relabelled or archived.
 */
function successors(sessions: Map<string, Entry>, projects: Map<string, string>): Map<string, string> {
  const names = projectNames(projects);
  const closed = (e: Entry) => Number(e.session.status === "closed");
  const winners = new Map<string, string>();
  const replaced = new Map<string, string>();
  const leads = [...sessions.values()]
    .filter((e) => e.session.role === "project-lead")
    .sort((a, b) => closed(a) - closed(b) || started(b.node) - started(a.node));
  for (const { session, host, node } of leads) {
    const repo = repoOf(session);
    // A scope of a project nobody has open still tells its leads apart.
    const project = (names.get(repo ?? "") ?? repo ?? projects.get(keyOf(host.serverId, session.workspaceId ?? "")))?.toLowerCase();
    if (!project) continue;
    const winner = winners.get(project);
    if (winner) replaced.set(node.key, winner);
    else winners.set(project, node.key);
  }
  return replaced;
}

/**
 * The sessions nobody started, by the lead of their project. A lead looks after the project its
 * scope names, which need not be the one it sits in, else after that of its workspace.
 */
function adopt(roots: readonly Entry[], projects: Map<string, string>) {
  const names = projectNames(projects);
  const leads = roots
    .filter((r) => r.session.role === "project-lead")
    // A running one before a closed one, then the newest.
    .sort((a, b) => Number(a.node.state === "inactive") - Number(b.node.state === "inactive") || started(b.node) - started(a.node))
    .map(({ session, host, node }) => ({
      host,
      node,
      project:
        names.get(repoOf(session) ?? "") ?? projects.get(keyOf(host.serverId, session.workspaceId ?? "")),
    }));
  const adopted = new Map<Node, { lead: Node; workspace: string }>();
  for (const { session, host, node } of roots) {
    if (session.role === "director" || session.role === "project-lead" || !session.workspaceId) continue;
    const workspace = keyOf(host.serverId, session.workspaceId);
    const project = projects.get(workspace);
    const theirs = project ? leads.filter((lead) => lead.project === project) : [];
    const lead = theirs.find((l) => l.host === host) ?? theirs[0];
    if (lead) adopted.set(node, { lead: lead.node, workspace });
  }
  return adopted;
}

/** Gives every director its mail with the project leads. */
function deliver(all: Entry[], projects: Map<string, string>) {
  const leads = all
    .filter((e) => e.session.role === "project-lead")
    .map(({ session, host, node }) => {
      const project = session.workspaceId ? projects.get(keyOf(host.serverId, session.workspaceId)) : undefined;
      const title = session.title?.replace(/^lead\s+|\s+lead$/gi, "");
      const names = [session.scope, project, title].flatMap((name) => (name ? [name.split("/").pop()!] : []));
      return { id: session.id, key: node.key, names };
    })
    // Colours follow the project names, so a restart does not deal them anew.
    .sort((a, b) => (a.names[0] ?? a.key).localeCompare(b.names[0] ?? b.key))
    .map((lead, i) => ({ ...lead, color: LEAD_COLORS[i % LEAD_COLORS.length]! }));
  for (const { session, node } of all) {
    if (session.role !== "director") continue;
    const pending = session.pending ?? [];
    const questions = pending.flatMap((request) => (request.kind === "question" ? questionsOf(request.input) : []));
    const named = questions.map((question) => leadFor(question, leads));
    const asking = [...new Set(named.flatMap((lead) => (lead ? [lead] : [])))];
    node.mail = {
      from: node.key,
      asking: asking.map((lead) => ({ to: lead.key, color: lead.color })),
      sent: (session.sent ?? []).flatMap(({ id, to, at }) => {
        const lead = leads.find((l) => l.id === to);
        return lead ? [{ id, to: lead.key, color: lead.color, at }] : [];
      }),
    };
    // Anything else it waits for still needs you.
    if (session.waiting && questions.length && named.every(Boolean) && pending.every((r) => r.kind === "question"))
      node.hushed = sessionState({ ...session, waiting: false });
  }
}

/**
 * The sessions of each workspace group as bodies of their own, for a view that cannot keep them
 * together round an empty point. The group's pull requests go to its first session.
 */
export function ungroup(nodes: readonly Node[], groups: Map<string, string>): Node[] {
  return nodes.flatMap((node) => {
    if (node.kind !== "workspace" || !node.children.length) return [node];
    for (const child of node.children) groups.set(child.key, node.key);
    const [first, ...rest] = node.children;
    const pulls = [...(first!.pulls ?? []), ...(node.pulls ?? [])];
    return [{ ...first!, ...(pulls.length ? { pulls } : {}) }, ...rest];
  });
}

/** Whether workflow steps hang under a node, at any depth. */
export function hasSteps(node: Node): boolean {
  return node.children.some((child) => child.step || hasSteps(child));
}

/** Whether issue builds hang under a node, at any depth. */
export function hasBuilds(node: Node): boolean {
  return node.children.some((child) => (child.issue !== undefined && !child.shard) || hasBuilds(child));
}

/** The way from the top to a node, the node last; empty when it is not there. */
export function pathTo(nodes: readonly Node[], key: string | null): Node[] {
  for (const node of nodes) {
    if (node.key === key) return [node];
    const below = pathTo(node.children, key);
    if (below.length) return [node, ...below];
  }
  return [];
}

/** Whether a node has anything to look inside. */
export const looksInside = (node: Node) => node.children.length > 0 && !node.shard;

/** A session at work, which whoever started it waits for. */
export const atWork = (node: Node) => node.kind === "session" && (node.state === "working" || node.state === "waiting");

/** Takes off the pull requests merged or closed longer than `ms` ago, with their own shapes. */
export function dropDonePulls(nodes: readonly Node[], ms: number, now: number): Node[] {
  return nodes.flatMap((node) => {
    const kept = node.pulls?.filter((pull) => pull.doneAt === undefined || now - pull.doneAt < ms);
    if (node.kind === "pull" && !kept?.length) return [];
    return [{ ...node, pulls: kept?.length ? kept : undefined, children: dropDonePulls(node.children, ms, now) }];
  });
}

/** What the pull request of a build was last seen as. */
export type Fate = "open" | "merged";
/** How many builds are remembered. */
const FATES = 200;

/** How long a ring stays once its merge is seen, so that the burst is over before it goes. */
export const PARTING_MS = 4_000;
/** Shared by the views: the rings on their way out, since when in sight (null: not yet). */
const partingRings = new Map<string, number | null>();

/**
 * A plain build, the one session of its issue and without workflow steps, is a shard while it
 * works or needs you. Done, only its pull request is left, round its lead; without one it keeps
 * its ring.
 */
function plainBuilds(nodes: readonly Node[]): Node[] {
  return nodes.map((node) => {
    const children = plainBuilds(node.children);
    const landed: Pull[] = [];
    const kept = children.flatMap((child) => {
      if (child.issue === undefined || child.stepped || children.some((c) => c !== child && c.issue === child.issue)) return [child];
      // Its pull requests circle the lead from the start, and stay there once it is done.
      landed.push(...(child.pulls ?? []));
      if (child.state !== "idle" && child.state !== "inactive") return [{ ...child, pulls: undefined, shard: true }];
      if (!child.pulls) return [child];
      // What it started itself stays a shape.
      return child.children.filter((c) => c.kind === "session");
    });
    return { ...node, children: kept, ...(landed.length ? { pulls: [...(node.pulls ?? []), ...landed] } : {}) };
  });
}

/**
 * The lifetime of the rings. The builds of an issue share one: an open pull request of theirs
 * holds them all, a merged one takes away those that are finished and were there when it was
 * merged. `fates` is kept by the caller, so that a ring does not go because GitHub does not
 * answer, nor come back once GitHub stops listing its merge. One that was open until now stays
 * for `PARTING_MS`, counted from when the app is `hidden` no longer. A merge older than `keep`
 * milliseconds has no diamond left, so its rings are not waited for.
 */
export function dropMerged(nodes: readonly Node[], fates: Map<string, Fate>, options: Parameters<typeof endRings>[2] = {}): Node[] {
  // After the merges: what a build's pull request became is remembered while it is still its own.
  return plainBuilds(endRings(nodes, fates, options));
}

function endRings(
  nodes: readonly Node[],
  fates: Map<string, Fate>,
  { now = Date.now(), keep = Infinity, parting = partingRings, hidden = (globalThis as any).document?.visibilityState === "hidden" } = {},
): Node[] {
  const issues = new Map<number, Node[]>();
  for (const node of nodes) if (node.issue !== undefined) issues.set(node.issue, [...(issues.get(node.issue) ?? []), node]);
  const held = new Set<Node>();
  for (const attempts of issues.values()) {
    const pulls = attempts.flatMap((node) => [...(node.pulls ?? []), ...(node.past ?? [])]);
    const merged = pulls.filter((p) => p.state === "merged");
    const merges = new Set(merged.map((p) => p.url));
    // An answer older than the merge may still call it open.
    const open = pulls.some((p) => (p.state === "open" || p.state === "draft") && !merges.has(p.url));
    const until = Math.max(...merged.map((p) => p.doneAt ?? Infinity));
    // Only a merge with a diamond left to burst is waited for.
    const bursts = attempts.some((node) => node.pulls?.some((p) => p.state === "merged" && (p.doneAt === undefined || now - p.doneAt < keep)));
    for (const node of attempts) {
      if (open) {
        fates.set(node.key, "open");
        parting.delete(node.key);
      } else if (merged.length) {
        if (Date.parse(node.info?.createdAt ?? "") > until) continue;
        if (!bursts) parting.delete(node.key);
        else if (fates.get(node.key) === "open") parting.set(node.key, null);
        fates.set(node.key, "merged");
      } else if (pulls.some((p) => p.state === "closed") && fates.get(node.key) === "open") fates.delete(node.key);
    }
    if (attempts.some((node) => fates.get(node.key) === "open")) attempts.forEach((node) => held.add(node));
  }
  for (const key of [...fates.keys()].slice(0, -FATES)) fates.delete(key);
  return nodes.flatMap((node) => {
    const children = endRings(node.children, fates, { now, keep, parting, hidden });
    const finished = node.state === "idle" || node.state === "inactive";
    // What a build started itself is a shape of its own, and stays one.
    if (parting.get(node.key) === null && !hidden) parting.set(node.key, now);
    const since = parting.get(node.key);
    const staying = since === null || (since !== undefined && now - since < PARTING_MS);
    // A plain build with its diamond left is taken by `plainBuilds`, which hands that to the lead.
    const plain = !node.stepped && issues.get(node.issue!)?.length === 1;
    if (node.issue !== undefined && finished && !staying && fates.get(node.key) === "merged" && !(plain && node.pulls))
      return children.filter((child) => child.kind === "session");
    return [{ ...node, held: held.has(node) || undefined, children }];
  });
}

/** How long a subagent stays after it was last seen working. */
export const LINGER_MS = 4_000;

/**
 * Takes finished subagents out, after a short stay. One that was never seen working goes at
 * once: it finished before the view was opened. `seen` is kept between calls by the caller.
 */
export function dropFinished(nodes: readonly Node[], seen: Map<string, number>, now: number): Node[] {
  return nodes.flatMap((node) => {
    if (node.kind === "subagent") {
      if (node.going || (node.state !== "inactive" && node.state !== "error")) seen.set(node.key, now);
      else if (now - (seen.get(node.key) ?? -Infinity) >= LINGER_MS) return [];
    }
    return [{ ...node, children: dropFinished(node.children, seen, now) }];
  });
}

/** Shared by the views, so a subagent leaves both together. */
export const seenWorking = new Map<string, number>();

/**
 * Keeps a node only when it, or something under it, is not inactive. With `subagents`,
 * a node that stays keeps its finished subagents too.
 */
export function onlyActive(nodes: readonly Node[], subagents = false): Node[] {
  const kept = (node: Node) => subagents && node.kind === "subagent";
  return nodes
    .map((node) => ({ ...node, children: onlyActive(node.children, subagents) }))
    .filter(
      (node) =>
        kept(node) ||
        node.state !== "inactive" ||
        node.badge ||
        node.going ||
        node.unread ||
        node.pulls ||
        node.held ||
        node.children.some((child) => !kept(child)),
    );
}

/** When a session last did anything or was written to. */
const lastActive = (node: Node) =>
  Math.max(Date.parse(node.info?.updatedAt ?? "") || 0, Date.parse(node.info?.lastUserAt ?? "") || 0);

/**
 * Takes out what has been idle for longer than `ms` (0: nothing). It comes back once it works
 * again, as after your next message. What needs you, holds an unread answer, has a role title or
 * has something shown under it stays.
 */
export function dropIdle(nodes: readonly Node[], ms: number, now: number): Node[] {
  if (!ms) return [...nodes];
  return nodes.flatMap((node) => {
    if (node.kind !== "session" && node.kind !== "workspace") return [node];
    const children = dropIdle(node.children, ms, now);
    const resting = (node.state === "idle" || node.state === "inactive") && !node.unread && !node.badge && !node.pulls && !node.held;
    // A workspace says nothing about its age, so an idle one without sessions goes at once.
    const old = node.kind === "workspace" || now - lastActive(node) >= ms;
    if (resting && old && !children.some((c) => c.kind === "session" || c.state === "working")) return [];
    return [{ ...node, children }];
  });
}

export function countStates(nodes: readonly Node[]): Record<State, number> {
  const counts: Record<State, number> = { waiting: 0, error: 0, working: 0, idle: 0, inactive: 0 };
  const walk = (list: readonly Node[]) => {
    for (const node of list) {
      if (node.kind === "session") counts[node.state] += 1;
      walk(node.children);
    }
  };
  walk(nodes);
  return counts;
}

/** Every session that waits for the user or failed. */
export function needingYou(nodes: readonly Node[]): Node[] {
  return nodes.flatMap((node) => [
    ...(node.kind === "session" && (node.state === "waiting" || node.state === "error")
      ? [node]
      : []),
    ...needingYou(node.children),
  ]);
}

/**
 * What the sidebar draws: what is active now, and whoever needs the user but was left out of it.
 * `all` is the whole tree; `keepMerged` and `hideIdle` are in milliseconds.
 */
export function sidebarShapes(all: readonly Node[], keepMerged: number, hideIdle: number, now: number) {
  const tree = dropIdle(onlyActive(dropDonePulls(all, keepMerged, now), true), hideIdle, now);
  return { bodies: withNeedingYou(tree, all), center: null };
}

/** `tree`, and whoever needs the user but was left out of it. */
export function withNeedingYou(tree: readonly Node[], all: readonly Node[]): Node[] {
  const seen = new Set<string>();
  // Sessions and build rings are drawn at any depth, so all under a body counts as there.
  const see = (node: Node) => {
    seen.add(node.key);
    node.children.forEach(see);
  };
  tree.forEach(see);
  // An extra shape draws all under it too, so it leaves out the rings drawn already. What
  // such a build started is a shape of its own, and stays.
  const once = (node: Node): Node => ({
    ...node,
    children: node.children.flatMap((child) => {
      if (child.issue === undefined) return [once(child)];
      if (seen.has(child.key)) return child.children.filter((c) => c.kind === "session").map(once);
      seen.add(child.key);
      return [once(child)];
    }),
  });
  const bodies = [...tree];
  // One after the other: each may bring along the ring of one that follows.
  for (const node of needingYou(all)) {
    if (seen.has(node.key)) continue;
    const shape = once(node);
    bodies.push(shape);
    see(shape);
  }
  return bodies;
}
