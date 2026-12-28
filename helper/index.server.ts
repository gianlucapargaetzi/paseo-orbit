// Runs on the machine whose workflows Orbit should show. It writes the steps of a session's
// workflow runs to the session's metadata, which Orbit reads from any machine.
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { homedir } from "node:os";
import path from "node:path";
import { readSteps } from "./server/steps";

const POLL_MS = 2500;

export default function contribute(server: PluginServerContext) {
  const timers = new Map<string, ReturnType<typeof setInterval>>();
  const config = process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude");
  const stop = (id: string) => {
    clearInterval(timers.get(id));
    timers.delete(id);
  };

  // A workflow goes on after its turn ends, so a session is watched until it closes.
  server.addHook("agent.turn.before", async ({ agent }, { paseo }) => {
    if (timers.has(agent.id) || agent.provider !== "claude") return;
    const handle = paseo.agents.ref(agent.id);
    const project = path.join(config, "projects", agent.cwd.replace(/[^A-Za-z0-9]/g, "-"));
    let written = "[]";
    let failure = "";
    let busy = false;
    timers.set(
      agent.id,
      setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
          await handle.refresh();
          const session = handle.runtimeInfo?.sessionId;
          if (!session) return;
          const steps = await readSteps(path.join(project, session));
          const next = JSON.stringify(steps);
          if (next === written) return;
          await handle.setMetadata({ "orbit.steps": steps });
          written = next;
        } catch (error) {
          if (String(error) !== failure) console.error((failure = String(error)));
        } finally {
          busy = false;
        }
      }, POLL_MS),
    );
  });
  server.addHook("agent.close.after", async ({ agent }) => stop(agent.id));
  server.addHook("agent.archive.after", async ({ agent }) => stop(agent.id));

  return () => [...timers.keys()].forEach(stop);
}
