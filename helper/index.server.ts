// Runs on the machine whose workflows Orbit should show. It writes the steps of a session's
// workflow runs to the session's metadata, which Orbit reads from any machine.
import type { PluginHookContext, PluginServerContext } from "@getpaseo/plugin/server";
import { homedir } from "node:os";
import path from "node:path";
import { readPulls, readSteps } from "./server/steps.ts";

const POLL_MS = 2500;

export default function contribute(server: PluginServerContext) {
  const watched = new Map<string, { timer: ReturnType<typeof setInterval>; close: () => Promise<void> }>();
  const config = process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude");
  /** Runs that were still going when their session closed. Paseo does not bring them back. */
  const cutOff = new Map<string, number>();

  type Session = { id: string; provider: string; cwd: string; metadata?: Record<string, unknown> };

  // A workflow goes on after its turn ends, so a session is watched until it closes.
  const watch = (agent: Session, paseo: PluginHookContext["paseo"], sessionId?: string) => {
    if (watched.has(agent.id) || agent.provider !== "claude") return;
    const handle = paseo.agents.ref(agent.id);
    const project = path.join(config, "projects", agent.cwd.replace(/[^A-Za-z0-9]/g, "-"));
    let folder = sessionId ? path.join(project, sessionId) : "";
    // What the session already holds: only a change is written, and its pull requests stay.
    let written = JSON.stringify([agent.metadata?.["orbit.steps"] ?? [], agent.metadata?.["orbit.pulls"] ?? []]);
    const held = agent.metadata?.["orbit.pulls"];
    const opened = new Set(Array.isArray(held) ? held : []);
    let failure = "";
    let queue = Promise.resolve();
    const write = async (closing: boolean) => {
      try {
        if (!closing) {
          await handle.refresh();
          const session = handle.runtimeInfo?.sessionId;
          if (session) folder = path.join(project, session);
        }
        if (!folder) return;
        let steps = await readSteps(folder, cutOff);
        if (closing) {
          for (const step of steps) if (step.going) cutOff.set(step.run, Date.now());
          steps = await readSteps(folder, cutOff);
        }
        // Without its files nothing says a run ended or what it opened, so the session keeps what it has.
        if (!steps.length) return;
        for (const url of await readPulls(folder)) opened.add(url);
        const pulls = [...opened];
        const next = JSON.stringify([steps, pulls]);
        if (next === written) return;
        await handle.setMetadata({ "orbit.steps": steps, "orbit.pulls": pulls });
        written = next;
      } catch (error) {
        if (String(error) !== failure) console.error((failure = String(error)));
      }
    };
    let busy = false;
    const poll = () => {
      if (busy) return;
      busy = true;
      queue = write(false).finally(() => (busy = false));
    };
    const timer = setInterval(poll, POLL_MS);
    // The last read waits for one under way, so it is what stays.
    watched.set(agent.id, { timer, close: () => queue.then(() => write(true)) });
    return poll;
  };

  // A run that ends while the plugin is not loaded is never written, and Paseo has no hook on
  // load. So the first time any agent does something, the sessions left with a step still
  // going are watched again.
  let swept = false;
  let unloaded = false;
  const sweep = async (paseo: PluginHookContext["paseo"]) => {
    if (swept) return;
    swept = true;
    try {
      let cursor: string | undefined;
      do {
        const { entries, pageInfo } = await paseo.agents.list({ page: { limit: 100, ...(cursor ? { cursor } : {}) } });
        for (const { agent } of entries) {
          const steps = agent.metadata?.["orbit.steps"];
          const stale = Array.isArray(steps) && steps.some((s: any) => s?.going || s?.state === "running");
          if (!stale || agent.archivedAt || unloaded) continue;
          const first = watch(agent, paseo, agent.runtimeInfo?.sessionId ?? agent.persistence?.sessionId);
          // A closed session runs nothing, so it gets the last read only.
          if (!first) continue;
          if (agent.status === "closed") await stop(agent.id);
          else first();
        }
        cursor = pageInfo.hasMore ? (pageInfo.nextCursor ?? undefined) : undefined;
      } while (cursor);
    } catch (error) {
      swept = false;
      console.error(String(error));
    }
  };

  server.addHook("agent.turn.before", async ({ agent }, { paseo }) => {
    watch(agent, paseo);
    void sweep(paseo);
  });
  server.addHook("agent.turn.after", async (_, { paseo }) => void sweep(paseo));
  const stop = async (id: string) => {
    const session = watched.get(id);
    if (!session) return;
    watched.delete(id);
    clearInterval(session.timer);
    await session.close();
  };
  const ended = async ({ agent }: { agent: Session }, { paseo }: PluginHookContext) => {
    await stop(agent.id);
    void sweep(paseo);
  };
  server.addHook("agent.close.after", ended);
  server.addHook("agent.archive.after", ended);

  return () => {
    unloaded = true;
    for (const { timer } of watched.values()) clearInterval(timer);
    watched.clear();
  };
}
