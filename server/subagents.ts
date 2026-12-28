// Asks this daemon over its own socket, as the CLI does. Without a password only;
// where that fails, the app falls back to what it reads from the sessions' history.
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";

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

export async function listSubagents({ agentIds }: { agentIds: string[] }) {
  connection ??= connect();
  try {
    const client = await connection;
    const agents = Object.fromEntries(
      await Promise.all(
        agentIds.map(async (agentId) => {
          const { subagents } = await client.listProviderSubagents(agentId);
          return [
            agentId,
            subagents.map((s) => ({
              id: s.id,
              label: s.description || s.title || "subagent",
              running: s.status === "running",
            })),
          ] as const;
        }),
      ),
    );
    return { agents };
  } catch (error) {
    const broken = await connection.catch(() => null);
    connection = null;
    await broken?.close().catch(() => {});
    throw error;
  }
}

// Asking the forge is slow and rate limited, so an answer is kept for a minute.
const pulls = new Map<string, { at: number; value: Promise<Pull | null> }>();
type Pull = { number?: number; title: string; checks: string; state: string };

export async function listPulls({ directories }: { directories: string[] }) {
  connection ??= connect();
  const client = await connection.catch((error) => {
    connection = null;
    throw error;
  });
  const found: Record<string, Pull> = {};
  await Promise.all(
    directories.map(async (directory) => {
      let entry = pulls.get(directory);
      if (!entry || Date.now() - entry.at > 60_000) {
        entry = {
          at: Date.now(),
          value: client.checkoutPrStatus(directory).then(
            ({ status }: any) =>
              status && {
                number: status.number,
                title: status.title,
                checks: status.checksStatus ?? "none",
                state: status.isMerged ? "merged" : status.isDraft ? "draft" : String(status.state).toLowerCase(),
              },
            () => null,
          ),
        };
        pulls.set(directory, entry);
      }
      const pull = await entry.value;
      if (pull) found[directory] = pull;
    }),
  );
  return { pulls: found };
}

export async function closeSubagents() {
  const client = await connection?.catch(() => null);
  connection = null;
  await client?.close();
}
