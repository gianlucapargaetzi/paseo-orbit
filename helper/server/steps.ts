// Reads what Claude Code writes about a workflow run. It is Claude Code's own format and may
// change with an update, so anything unexpected is left out, never an error.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export type Step = {
  id: string;
  /** The workflow run it belongs to. */
  run: string;
  label: string;
  phase: string;
  state: "running" | "done" | "failed";
  /** Its run has not ended. */
  going: boolean;
};

function json(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * The steps of one run. `journal` grows while it runs; `summary` is written when it ends
 * and says how each step ended.
 */
export function readRun(journal: string, summary: string | null, run = ""): Step[] {
  const lines = journal.split("\n").map(json).filter(Boolean);
  const finished = new Set(lines.filter((l) => l.type === "result").map((l) => l.agentId));
  const broken = new Set(lines.filter((l) => l.type === "failed").map((l) => l.agentId));
  const end = summary ? json(summary) : null;
  const ended = new Map<string, string>();
  for (const p of Array.isArray(end?.workflowProgress) ? end.workflowProgress : [])
    if (p?.type === "workflow_agent") ended.set(p.agentId, p.state);
  // By key, so a retried step replaces the attempt before it.
  const steps = new Map<string, Step>();
  for (const l of lines) {
    if (l.type !== "started" || typeof l.agentId !== "string" || typeof l.label !== "string") continue;
    const failed =
      broken.has(l.agentId) ||
      (end && (ended.has(l.agentId) ? ended.get(l.agentId) !== "done" : !finished.has(l.agentId)));
    steps.set(l.key ?? l.agentId, {
      id: l.agentId,
      run,
      label: l.label,
      phase: typeof l.phase === "string" ? l.phase : "",
      state: failed ? "failed" : finished.has(l.agentId) || end ? "done" : "running",
      going: !end,
    });
  }
  return [...steps.values()];
}

const optional = (file: string) => readFile(file, "utf8").catch(() => null);

/** The steps of every run of one session, given its folder under `.claude/projects`. */
export async function readSteps(session: string): Promise<Step[]> {
  const root = path.join(session, "subagents", "workflows");
  const runs = await readdir(root).catch(() => []);
  const steps = await Promise.all(
    runs.map(async (run) => {
      const journal = await optional(path.join(root, run, "journal.jsonl"));
      return journal ? readRun(journal, await optional(path.join(session, "workflows", `${run}.json`)), run) : [];
    }),
  );
  // Metadata travels with every update of the session, so it is kept short.
  return steps.flat().slice(-30);
}
