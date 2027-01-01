// Issue #38: from what the daemon reports to the animation, through the real `useHostData`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createPost, mailOf } from "../client/mail.ts";
import { buildTree } from "../client/model.ts";

const REACT = `
let slots = [], at = 0, effects = [], cleanup = null;
// The one effect is the poll: started once, and stopped by \`unmount\`.
export const render = (hook) => { at = 0; effects = []; const value = hook(); cleanup ??= effects[0](); return value; };
export const unmount = () => cleanup();
export const useState = (first) => { const i = at++; if (!(i in slots)) slots[i] = first; return [slots[i], (next) => (slots[i] = next)]; };
export const useRef = (first) => (slots[at++] ??= { current: first });
export const useEffect = (effect) => effects.push(effect);
`;
const STUBS: Record<string, string> = {
  react: REACT,
  "@getpaseo/plugin/client": `
    export const usePaseo = () => globalThis.paseo;
    export const getPaseoClient = usePaseo;
    export const useHosts = () => [];
    export const useRpc = () => async () => null;
  `,
  "../shared/pulls": `export const pullsRpc = {};`,
  "../shared/subagents": `export const subagentsRpc = {};`,
  "./opened": `export const remember = (key, urls) => urls;`,
};

const out = await build({
  stdin: {
    contents: `export { useHostData } from "./client/useHostData.ts"; export { render, unmount } from "react";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "stubs",
      setup(bundler) {
        bundler.onResolve({ filter: /.*/ }, ({ path }) => (path in STUBS ? { path, namespace: "stub" } : null));
        bundler.onLoad({ filter: /.*/, namespace: "stub" }, ({ path }) => ({ contents: STUBS[path]!, loader: "js" }));
      },
    },
  ],
});
const { useHostData, render, unmount } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0]!.text)}`);

const agent = (id: string, title: string, labels: object, over: object = {}) => ({
  agent: { id, title, labels, status: "idle", workspaceId: id, pendingPermissions: [], ...over },
});
const sendCall = (callId: string) => ({
  type: "tool_call",
  callId,
  name: "mcp__paseo__send_agent_prompt",
  mcp: { server: "paseo", tool: "send_agent_prompt" },
  detail: { type: "unknown", input: { agentId: "lead", prompt: "Director: go." }, output: null },
  status: "completed",
  error: null,
});

test("a pending question and a message in the director's timeline reach the orbit", async (t) => {
  const director = agent("director", "Director", { "orbit.role": "director" }, {
    status: "running",
    attentionReason: "permission",
    pendingPermissions: [
      {
        id: "permission-1",
        name: "AskUserQuestion",
        kind: "question",
        input: { questions: [{ question: "paseo-orbit: close issue #26?", header: "orbit #26", multiSelect: false, options: [] }] },
      },
    ],
  });
  const lead = agent("lead", "Lead paseo-orbit", { "orbit.role": "project-lead", "lead.scope": "gianlucapargaetzi/paseo-orbit" });
  const timeline = {
    subscribe: () => () => {},
    refetch: async () => ({
      entries: [
        { timestamp: new Date(Date.now() - 3_600_000).toISOString(), item: sendCall("old") },
        { timestamp: new Date().toISOString(), item: sendCall("new") },
      ],
    }),
  };
  (globalThis as any).paseo = {
    agents: {
      list: async () => ({ entries: [director, lead], pageInfo: {} }),
      ref: (id: string) => ({ timeline: id === "director" ? timeline : { ...timeline, refetch: async () => ({ entries: [] }) } }),
    },
    workspaces: { list: async () => ({ entries: [], pageInfo: {} }) },
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
  };
  render(() => useHostData("h"));
  await settle();
  // The history is read beside the first poll, so the next one has it.
  t.mock.timers.tick(3000);
  await settle();
  const { hosts } = render(() => useHostData("h"));
  unmount();

  const shows = createPost()(mailOf(buildTree(hosts, "h")), 0);
  assert.deepEqual(shows.flights.map((f) => [f.from, f.to]), [["h:director", "h:lead"]]);
  assert.deepEqual(shows.tethers.map((line) => [line.lead, line.director]), [["h:lead", "h:director"]]);
});
