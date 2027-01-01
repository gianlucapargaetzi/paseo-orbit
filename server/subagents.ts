// Asks this daemon over its own socket, as the CLI does. Without a password only;
// where that fails, the app falls back to what it reads from the sessions' history.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { createdBy } from "../shared/created";

let connection: Promise<DaemonClient> | null = null;

async function connect(): Promise<DaemonClient> {
  const home = process.env.PASEO_HOME ?? path.join(homedir(), ".paseo");
  const config = JSON.parse(await readFile(path.join(home, "config.json"), "utf8").catch(() => "{}"));
  const listen: string = process.env.PASEO_LISTEN ?? config.daemon?.listen ?? "127.0.0.1:6767";
  const client = new DaemonClient({
    url: `ws://${listen.replace("0.0.0.0", "127.0.0.1")}/ws`,
    clientId: "paseo-orbit",
    clientType: "cli",
    password: process.env.PASEO_PASSWORD,
    webSocketFactory: (url: string) => new (globalThis as any).WebSocket(url),
    reconnect: { enabled: false },
  } as any);
  await client.connect();
  return client;
}

/** What each subagent opened, read again only after it changed. */
const opened = new Map<string, { seen: string; urls: string[] }>();

async function openedBy(client: any, agentId: string, sub: any): Promise<string[]> {
  const key = `${agentId}/${sub.id}`;
  const seen = `${sub.status} ${sub.updatedAt}`;
  const before = opened.get(key);
  if (before?.seen === seen) return before.urls;
  const page = await client.fetchProviderSubagentTimeline(agentId, sub.id, { direction: "tail", limit: 200 }).catch(() => null);
  if (!page) return before?.urls ?? [];
  const urls = [...new Set([...(before?.urls ?? []), ...(page.rows ?? []).flatMap((row: any) => createdBy(row.item))])];
  opened.set(key, { seen, urls });
  return urls;
}

/** What each session ran itself: all of its history once, then only the newest part. */
const own = new Map<string, { urls: Set<string>; whole: boolean; busy: boolean }>();
const MOST_PAGES = 100;

export async function readOwn(client: any, agentId: string): Promise<string[]> {
  let known = own.get(agentId);
  if (!known) own.set(agentId, (known = { urls: new Set(), whole: false, busy: false }));
  if (known.busy) return [...known.urls];
  known.busy = true;
  try {
    let page = await client.fetchAgentTimeline(agentId, { direction: "tail", limit: 200 });
    for (let pages = 1; ; pages += 1) {
      for (const entry of page.entries ?? []) for (const url of createdBy(entry.item)) known.urls.add(url);
      if (known.whole || !page.hasOlder || !page.startCursor || pages >= MOST_PAGES) break;
      page = await client.fetchAgentTimeline(agentId, { direction: "before", cursor: page.startCursor, limit: 500 });
    }
    known.whole = true;
  } catch {
    // Tried again at the next look.
  } finally {
    known.busy = false;
  }
  return [...known.urls];
}

/** Runs `ask` on the connection to this daemon, which is opened again after any failure. */
export async function askDaemon<T>(ask: (client: any) => Promise<T>): Promise<T> {
  connection ??= connect();
  try {
    return await ask(await connection);
  } catch (error) {
    const broken = await connection?.catch(() => null);
    connection = null;
    await broken?.close().catch(() => {});
    throw error;
  }
}

export function listSubagents({ agentIds }: { agentIds: string[] }) {
  return askDaemon(async (client) => {
    const created: Record<string, string[]> = {};
    const agents = Object.fromEntries(
      await Promise.all(
        agentIds.map(async (agentId) => {
          const { subagents } = await client.listProviderSubagents(agentId);
          const urls = [
            ...(await readOwn(client, agentId)),
            ...(await Promise.all(subagents.map((s: any) => openedBy(client, agentId, s)))).flat(),
          ];
          if (urls.length) created[agentId] = urls;
          return [
            agentId,
            subagents.map((s: any) => ({
              id: s.id,
              label: s.description || s.title || "subagent",
              running: s.status === "running",
              // Claude Code reports a workflow run itself as one more subagent.
              workflow: s.title === "Workflow",
            })),
          ] as const;
        }),
      ),
    );
    return { agents, created };
  });
}

export async function closeSubagents() {
  const client = await connection?.catch(() => null);
  connection = null;
  await client?.close();
}
