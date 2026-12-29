// Runs on the machine whose workflows Orbit should show. It writes the steps of a session's
// workflow runs to the session's metadata, which Orbit reads from any machine.
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { homedir } from "node:os";
import path from "node:path";
import { readPulls, readSteps } from "./server/steps";

const POLL_MS = 2500;

export default function contribute(server: PluginServerContext) {
  const watched = new Map<string, { timer: ReturnType<typeof setInterval>; close: () => Promise<void> }>();
  const config = process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude");
  /** Runs that were still going when their session closed. Paseo does not bring them back. */
  const cutOff = new Map<string, number>();

  // A workflow goes on after its turn ends, so a session is watched until it closes.
  server.addHook("agent.turn.before", async ({ agent }, { paseo }) => {
    if (watched.has(agent.id) || agent.provider !== "claude") return;
    const handle = paseo.agents.ref(agent.id);
    const project = path.join(config, "projects", agent.cwd.replace(/[^A-Za-z0-9]/g, "-"));
    let folder = "";
    let written = "[[],[]]";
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
        const pulls = await readPulls(folder);
        const next = JSON.stringify([steps, pulls]);
        if (next === written) return;
        await handle.setMetadata({ "orbit.steps": steps, "orbit.pulls": pulls });
        written = next;
      } catch (error) {
        if (String(error) !== failure) console.error((failure = String(error)));
      }
    };
    let busy = false;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      queue = write(false).finally(() => (busy = false));
    }, POLL_MS);
    // The last read waits for one under way, so it is what stays.
    watched.set(agent.id, { timer, close: () => queue.then(() => write(true)) });
  });
  const stop = async (id: string) => {
    const session = watched.get(id);
    if (!session) return;
    watched.delete(id);
    clearInterval(session.timer);
    await session.close();
  };
  server.addHook("agent.close.after", async ({ agent }) => stop(agent.id));
  server.addHook("agent.archive.after", async ({ agent }) => stop(agent.id));

  return () => {
    for (const { timer } of watched.values()) clearInterval(timer);
    watched.clear();
  };
}
