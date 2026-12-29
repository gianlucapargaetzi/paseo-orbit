// Reads what Claude Code writes about a workflow run. It is Claude Code's own format and may
// change with an update, so anything unexpected is left out, never an error.
import { readdir, readFile, stat } from "node:fs/promises";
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

/** The pull requests a run's steps report as opened. */
export function readOpened(journal: string): string[] {
  return journal
    .split("\n")
    .map(json)
    .flatMap((line) => (line?.type === "result" && /\/pull\/\d+$/.test(line.result?.url ?? "") ? [String(line.result.url)] : []));
}

/** Of every run of one session. */
export async function readPulls(session: string): Promise<string[]> {
  const root = path.join(session, "subagents", "workflows");
  const names = await readdir(root).catch(() => []);
  const journals = await Promise.all(names.map((run) => readFile(path.join(root, run, "journal.jsonl"), "utf8").catch(() => "")));
  return [...new Set(journals.flatMap(readOpened))];
}

const optional = (file: string) => readFile(file, "utf8").catch(() => null);

/**
 * The steps of every run of one session, given its folder under `.claude/projects`, oldest run
 * first and unended ones last. `cutOff` holds when each run that ended without a summary was cut off.
 */
export async function readSteps(session: string, cutOff: ReadonlyMap<string, number> = new Map()): Promise<Step[]> {
  const root = path.join(session, "subagents", "workflows");
  const names = await readdir(root).catch(() => []);
  const runs = await Promise.all(
    names.map(async (run) => {
      const file = path.join(root, run, "journal.jsonl");
      const journal = await optional(file);
      if (!journal) return { started: 0, steps: [] };
      const info = await stat(file).catch(() => null);
      // A resumed run keeps its folder and the end record of the attempt before. A journal
      // written well after that record means the run goes on.
      const record = path.join(session, "workflows", `${run}.json`);
      const ended = await stat(record).catch(() => null);
      const resumed = !!info && !!ended && info.mtimeMs > ended.mtimeMs + 5000;
      let steps = readRun(journal, resumed ? null : await optional(record), run);
      // Written to since then, so it was resumed.
      if ((info?.mtimeMs ?? 0) <= (cutOff.get(run) ?? -Infinity))
        steps = steps.map((s) => (s.going ? { ...s, going: false, state: s.state === "running" ? "failed" : s.state } : s));
      return { started: info?.birthtimeMs || info?.mtimeMs || 0, steps };
    }),
  );
  const going = (run: { steps: Step[] }) => Number(run.steps.some((s) => s.going));
  // Metadata travels with every update of the session, so it is kept short: the latest stay.
  return runs
    .sort((a, b) => going(a) - going(b) || a.started - b.started)
    .flatMap((run) => run.steps)
    .slice(-30);
}
