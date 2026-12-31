import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import contribute from "../helper/index.server.ts";

const config = await mkdtemp(path.join(tmpdir(), "orbit-watch-"));
process.env.CLAUDE_CONFIG_DIR = config;
after(() => rm(config, { recursive: true }));

/** A session's folder with one run: its `build` step ended, `review` as given. */
async function run(session: string, { ended }: { ended: boolean }) {
  const root = path.join(config, "projects", "-work", session);
  const journal = path.join(root, "subagents", "workflows", "wf_1", "journal.jsonl");
  await mkdir(path.dirname(journal), { recursive: true });
  const started = (id: string, label: string) => JSON.stringify({ type: "started", key: label, agentId: id, label, phase: "P" });
  const result = (id: string) => JSON.stringify({ type: "result", agentId: id });
  const lines = [started("1", "build"), result("1"), started("2", "review"), ...(ended ? [result("2")] : [])];
  await writeFile(journal, lines.join("\n"));
  const end = async () => {
    await mkdir(path.join(root, "workflows"), { recursive: true });
    const workflowProgress = ["1", "2"].map((agentId) => ({ type: "workflow_agent", agentId, state: "done" }));
    await writeFile(path.join(root, "workflows", "wf_1.json"), JSON.stringify({ workflowProgress }));
  };
  if (ended) await end();
  return end;
}

/** What a plugin that stopped before the run ended has left on a session. */
const stale = () => ({
  "orbit.steps": [
    { id: "1", run: "wf_1", label: "build", phase: "P", state: "done", going: true },
    { id: "2", run: "wf_1", label: "review", phase: "P", state: "running", going: true },
  ],
  "orbit.pulls": [],
});

const agent = (id: string, more: object = {}) => ({
  id,
  provider: "claude",
  cwd: "/work",
  status: "idle",
  runtimeInfo: { sessionId: `session-${id}` },
  metadata: stale() as Record<string, any>,
  ...more,
});

/** The plugin as just loaded, on a Paseo that holds these agents. */
function load(agents: ReturnType<typeof agent>[]) {
  const hooks = new Map<string, (payload: any, context: any) => unknown>();
  const writes: string[] = [];
  let lists = 0;
  const paseo = {
    agents: {
      list: async () => (lists++, { entries: agents.map((a) => ({ agent: a })), pageInfo: { hasMore: false } }),
      ref: (id: string) => {
        const found = agents.find((a) => a.id === id);
        return {
          refresh: async () => {},
          runtimeInfo: found?.runtimeInfo,
          setMetadata: async (metadata: object) => {
            writes.push(id);
            Object.assign(found!.metadata, metadata);
          },
        };
      },
    },
  };
  after(contribute({ addHook: (name: string, handler: any) => hooks.set(name, handler) } as any) as () => void);
  const fire = async (name: string, of: object) => void (await hooks.get(name)!({ agent: of }, { paseo }));
  return { fire, writes, lists: () => lists };
}

/** Another session of the daemon, with nothing of its own to show. */
const other = { id: "other", provider: "codex", cwd: "/work", metadata: {} };

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((done) => setTimeout(done, 25));
  assert.ok(check());
}
const review = (a: ReturnType<typeof agent>) => {
  const step = a.metadata["orbit.steps"].find((s: any) => s.label === "review");
  return [step?.state, step?.going];
};

test("after a reload, the next turn of any agent writes the end of a run that was missed", async () => {
  await run("session-a", { ended: true });
  const a = agent("a");
  const plugin = load([a]);
  await plugin.fire("agent.turn.before", other);
  await until(() => plugin.writes.length > 0);
  assert.deepEqual(review(a), ["done", false]);
  assert.ok(a.metadata["orbit.steps"].every((s: any) => s.state !== "running" && !s.going));
});

test("a run that still goes on stays running, and its end is written later", async () => {
  const end = await run("session-b", { ended: false });
  const b = agent("b");
  const plugin = load([b]);
  await plugin.fire("agent.turn.after", other);
  await new Promise((done) => setTimeout(done, 200));
  assert.deepEqual(review(b), ["running", true]);
  await end();
  await until(() => review(b)[1] === false);
  assert.deepEqual(review(b), ["done", false]);
});

test("a closed session runs nothing, though its run left no end", async () => {
  await run("session-c", { ended: false });
  const c = agent("c", { status: "closed", runtimeInfo: undefined, persistence: { sessionId: "session-c" } });
  const plugin = load([c]);
  await plugin.fire("agent.close.after", c);
  await until(() => plugin.writes.length > 0);
  assert.deepEqual(review(c), ["failed", false]);
});

test("a session whose folder holds no workflow runs keeps what it has, and nothing is written", async () => {
  const held = { ...stale(), "orbit.pulls": ["https://github.com/o/r/pull/1"] };
  const d = agent("d", { metadata: structuredClone(held) });
  const plugin = load([d]);
  await plugin.fire("agent.turn.before", other);
  await new Promise((done) => setTimeout(done, 200));
  // Its own turn and close read the folder once more.
  await plugin.fire("agent.turn.before", d);
  await plugin.fire("agent.close.after", d);
  assert.deepEqual(plugin.writes, []);
  assert.deepEqual(d.metadata, held);
});

test("pull requests a session holds stay beside those its runs report, each once", async () => {
  const pull = (n: number) => `https://github.com/o/r/pull/${n}`;
  await run("session-f", { ended: true });
  const journal = path.join(config, "projects", "-work", "session-f", "subagents", "workflows", "wf_1", "journal.jsonl");
  const opened = (n: number) => JSON.stringify({ type: "result", agentId: "1", result: { url: pull(n) } });
  await appendFile(journal, `\n${opened(2)}\n${opened(3)}`);
  const f = agent("f", { metadata: { ...stale(), "orbit.pulls": [pull(1), pull(2)] } });
  const plugin = load([f]);
  await plugin.fire("agent.turn.before", other);
  await until(() => plugin.writes.length > 0);
  assert.deepEqual(f.metadata["orbit.pulls"], [pull(1), pull(2), pull(3)]);
  assert.deepEqual(review(f), ["done", false]);
});

test("sessions are looked through once, and those with nothing stale are not written", async () => {
  await run("session-e", { ended: true });
  const e = agent("e", { metadata: {} });
  const plugin = load([e]);
  await plugin.fire("agent.turn.before", other);
  await plugin.fire("agent.turn.after", other);
  await new Promise((done) => setTimeout(done, 200));
  assert.equal(plugin.lists(), 1);
  assert.deepEqual(plugin.writes, []);
});
