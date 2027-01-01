import { getPaseoClient, useHosts, usePaseo, useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { mobileRpc } from "../shared/mobile";
import { pullsRpc } from "../shared/pulls";
import { subagentsRpc } from "../shared/subagents";
import { createdBy } from "../shared/created";
import { FRESH_MS, sentBy } from "./mail";
import type { MobileReport } from "./mobile";
import { remember } from "./opened";
import { serviceOf, servicesInUse, type ToolCall } from "./tools";
import { type HostData, workflowSteps, readLabels, type Session } from "./model";

const POLL_MS = 2500;

type Watch = {
  updatedAt: string;
  calls: Map<string, { label: string; running: boolean; recent: boolean }>;
  tools: Map<string, ToolCall>;
  opened: Set<string>;
  /** Messages to other agents, by call, with when they were sent. */
  sent: Map<string, { to: string; at: number }>;
  stop?: () => void;
};

/** `mobile`: what the screen's own host knows of the user's phone. */
export type HostsState = { hosts: HostData[]; unreachable: string[]; mobile?: MobileReport | null };

async function pages<T>(
  list: (page: { limit: number; cursor?: string }) => Promise<{ entries: T[]; pageInfo: any }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const result = await list({ limit: 100, ...(cursor ? { cursor } : {}) });
    all.push(...result.entries);
    cursor = result.pageInfo?.hasMore ? result.pageInfo.nextCursor : undefined;
  } while (cursor);
  return all;
}

/** Workspaces and sessions of every host the app is connected to, with their subagents. */
export function useHostData(screenHost: string): HostsState {
  const paseo = usePaseo();
  const listSubagents = useRpc(subagentsRpc);
  const ask = useRef(listSubagents);
  ask.current = listSubagents;
  const listPulls = useRpc(pullsRpc);
  const askPulls = useRef(listPulls);
  askPulls.current = listPulls;
  const readMobile = useRpc(mobileRpc);
  const askMobile = useRef(readMobile);
  askMobile.current = readMobile;
  const hostList = useHosts();
  const latest = useRef(hostList);
  latest.current = hostList;
  const [state, setState] = useState<HostsState>({ hosts: [], unreachable: [] });

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const watches = new Map<string, Watch>();

    const note = (watch: Watch, item: any, live = false, at = Date.now()) => {
      const message = sentBy(item);
      if (message && !watch.sent.has(message.id) && Date.now() - at < FRESH_MS) watch.sent.set(message.id, { to: message.to, at });
      for (const url of createdBy(item)) watch.opened.add(url);
      const service = item?.type === "tool_call" ? serviceOf(item.name) : null;
      if (service) {
        const running = item.status === "running";
        const before = watch.tools.get(item.callId);
        // What the history says is over already is not lit again.
        const ended = running ? undefined : (before?.ended ?? (live || before?.running ? Date.now() : undefined));
        watch.tools.set(item.callId, { service, running, ended });
        return;
      }
      if (item?.type === "user_message" || item?.name === "agent_message") {
        for (const call of watch.calls.values()) call.recent = false;
        return;
      }
      if (item?.type !== "tool_call" || item.detail?.type !== "sub_agent") return;
      watch.calls.set(item.callId, {
        label: item.detail.description || item.detail.subAgentType || "subagent",
        running: item.status === "running",
        recent: true,
      });
    };

    // A session's history is read once, and again only after it changed; a running one is followed.
    const follow = async (key: string, client: Pick<typeof paseo, "agents">, agent: any) => {
      let watch = watches.get(key);
      if (!watch) {
        watch = { updatedAt: "", calls: new Map(), tools: new Map(), opened: new Set(), sent: new Map() };
        watches.set(key, watch);
      }
      const current = watch;
      const running = agent.status === "running";
      const timeline = client.agents.ref(agent.id).timeline;
      if (running && !current.stop) {
        current.stop = timeline.subscribe((update: any) => {
          if (update.event?.type === "timeline") note(current, update.event.item, true);
        });
      } else if (!running) {
        current.stop?.();
        current.stop = undefined;
        if (current.updatedAt === agent.updatedAt) return;
      } else if (current.updatedAt) return;
      current.updatedAt = agent.updatedAt;
      const page: any = await timeline.refetch({ direction: "tail", limit: 200 });
      for (const entry of page.entries ?? []) note(current, entry.item, false, Date.parse(entry.timestamp) || 0);
    };

    const readHost = async (serverId: string, label: string): Promise<HostData> => {
      const client = serverId === screenHost ? paseo : getPaseoClient(serverId);
      const [agents, workspaces] = await Promise.all([
        pages((page) => client.agents.list({ page })),
        pages((page) => client.workspaces.list({ page })),
      ]);
      // The daemon's own list is complete; only this host's plugin can ask for it.
      const loaded = (agents as any[]).map((e) => e.agent).filter((a) => !a.archivedAt && a.status !== "closed");
      const asked =
        serverId === screenHost
          ? await ask.current({ agentIds: loaded.map((a) => a.id) }).then(
              (result) => result,
              () => null,
            )
          : null;
      const exact = asked?.agents;
      const sessions: Session[] = [];
      for (const { agent: a } of agents as any[]) {
        if (a.archivedAt) continue;
        const key = `${serverId}:${a.id}`;
        // Reading a closed session's history could load it, so it is left alone.
        if (a.status !== "closed") void follow(key, client, a).catch(() => {});
        // Shells and monitors the session left running, which are not subagents.
        const tasks = a.backgroundWork?.count
          ? await client.agents
              .ref(a.id)
              .backgroundWork.list()
              .then(
                (items) =>
                  items.map((item) => ({ id: item.id, label: item.description || item.kind })),
                () => [{ id: "background", label: "background task" }],
              )
          : [];
        sessions.push({
          id: a.id,
          workspaceId: a.workspaceId ?? null,
          title: a.title ?? null,
          status: a.status,
          waiting: a.attentionReason === "permission" || (a.pendingPermissions?.length ?? 0) > 0,
          ...readLabels(a.labels),
          pending: a.pendingPermissions,
          sent: [...(watches.get(key)?.sent ?? [])]
            .filter(([, message]) => Date.now() - message.at < FRESH_MS)
            .map(([id, message]) => ({ id, ...message })),
          tasks,
          // What it ran, what its subagents ran, and what the helper read from its workflows.
          created: remember(key, [
            ...(watches.get(key)?.opened ?? []),
            ...(asked?.created[a.id] ?? []),
            ...(Array.isArray(a.metadata?.["orbit.pulls"]) ? (a.metadata["orbit.pulls"] as string[]) : []),
          ]),
          tools: servicesInUse(watches.get(key)?.tools.values() ?? [], a.status === "running", Date.now()),
          subagents: [
            ...(exact?.[a.id] ??
              [...(watches.get(key)?.calls ?? [])].map(([id, call]) => ({ id, ...call }))),
            ...workflowSteps(a.metadata, a.status),
          ],
          unread: !!a.requiresAttention && a.attentionReason === "finished",
          info: {
            model: a.model,
            contextUsed: a.lastUsage?.contextWindowUsedTokens,
            contextMax: a.lastUsage?.contextWindowMaxTokens,
            cost: a.lastUsage?.totalCostUsd,
            createdAt: a.createdAt,
            lastUserAt: a.lastUserMessageAt,
            updatedAt: a.updatedAt,
          },
        });
      }
      const open = (workspaces as any[]).filter((w) => !w.archivingAt);
      // Only this host's plugin can ask for pull requests.
      const found =
        serverId === screenHost
          ? await askPulls
              .current({
                directories: [...new Set(open.map((w) => w.workspaceDirectory).filter(Boolean))] as string[],
                // Paseo knows at once of a merge made with its own button.
                merged: open.flatMap((w) => (w.githubRuntime?.pullRequest?.isMerged ? [w.githubRuntime.pullRequest.url] : [])),
              })
              .then(
                (result) => result,
                () => null,
              )
          : null;
      return {
        serverId,
        label,
        sessions,
        pulls: found?.pulls,
        ended: found?.ended,
        workspaces: open
          .map((w) => ({
            checkout: found?.checkouts[w.workspaceDirectory],
            id: w.id,
            name: w.title || w.name,
            status: w.status,
            project: w.projectDisplayName,
            generic: !w.title && w.name === w.projectDisplayName,
          })),
      };
    };

    const poll = async () => {
      const known = latest.current;
      const wanted = known.some((h) => h.serverId === screenHost)
        ? known
        : [...known, { serverId: screenHost, label: "this host", status: "online" as const }];
      const unreachable: string[] = [];
      // Only this host's plugin can be asked, and a failure is not a phone.
      const mobile = askMobile.current({}).catch(() => null);
      const hosts = await Promise.all(
        wanted.map(async (h) => {
          try {
            if (h.status === "online" || h.serverId === screenHost)
              return await readHost(h.serverId, h.label);
          } catch {}
          unreachable.push(h.label);
          return null;
        }),
      );
      const phone = await mobile;
      if (stopped) return;
      setState({ hosts: hosts.filter((h): h is HostData => h !== null), unreachable, mobile: phone });
      timer = setTimeout(poll, POLL_MS);
    };
    void poll();

    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const watch of watches.values()) watch.stop?.();
    };
  }, [paseo, screenHost]);

  return state;
}
