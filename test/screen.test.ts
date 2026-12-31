import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/** Enough of React to run one screen: state, refs and effects, rendered again on demand. */
const REACT = `
let slots = [], at = 0, effects = [];
export const render = (component, props) => {
  at = 0; effects = [];
  const tree = component(props);
  effects.forEach((effect) => effect());
  return tree;
};
export const useState = (first) => {
  const i = at++;
  if (!(i in slots)) slots[i] = first;
  return [slots[i], (next) => (slots[i] = typeof next === "function" ? next(slots[i]) : next)];
};
export const useRef = (first) => (slots[at++] ??= { current: first });
export const useMemo = (make) => make();
export const useEffect = (effect) => effects.push(effect);
export const useCallback = (callback) => callback;
`;
const STUBS: Record<string, string> = {
  react: REACT,
  "react/jsx-runtime": `export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx; export const Fragment = "Fragment";`,
  "react-native": `export const Platform = { OS: "web" }; export const Pressable = "Pressable", Text = "Text", View = "View";`,
  "@getpaseo/plugin/client": `export const openExternalUrl = () => {};`,
  "./agent-card": `export const AgentCard = "AgentCard", EmptyCard = "EmptyCard";`,
  "./engine.web": `export const createEngine = () => ({ set() {}, destroy() {} });`,
  "./orbit-frame": `export const OrbitFrame = "OrbitFrame";`,
  "./phone": `export const useBottomGap = () => ({ gap: 0, measure() {} });`,
  "./settings": `export const useOrbitSettings = () => ({ hideIdle: "0", keepMerged: "2" });`,
  "./useHostData": `
    const session = (id, parentId, role) => ({ id, workspaceId: id, title: id, status: "idle", waiting: false, parentId, parentHost: null, role, subagents: [] });
    const sessions = [session("director", null, "director"), session("lead", "director", "project-lead"), session("build", "lead", null)];
    const data = { unreachable: [], hosts: [{ serverId: "a", label: "a", sessions, workspaces: sessions.map(({ id }) => ({ id, name: id, status: "done" })) }] };
    export const useHostData = () => data;
  `,
};

const out = await build({
  stdin: {
    contents: `export { OrbitScreen } from "./client/orbit-screen.tsx"; export { render } from "react";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
  },
  bundle: true,
  format: "esm",
  jsx: "automatic",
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
const { OrbitScreen, render } = await import(`data:text/javascript,${encodeURIComponent(out.outputFiles[0]!.text)}`);

/** The chips of the path bar, by their title. */
function chips(element: any, found = new Map<string, any>()) {
  if (Array.isArray(element)) element.forEach((child) => chips(child, found));
  else if (element?.props) {
    if (typeof element.type === "function" && element.props.title) found.set(element.props.title, element.props);
    chips(element.props.children, found);
  }
  return found;
}

test("inside a lead, the director in the path opens its chat and the view stays", () => {
  const opened: string[] = [];
  const screen = OrbitScreen({
    navigation: { openAgent: ({ agentId }: { agentId: string }) => opened.push(agentId), openWorkspace: () => {} },
    host: { id: "a" },
    params: { focus: "a:lead" },
    theme: {},
    layout: { compact: false },
  });
  const draw = () => chips(render(screen.type, screen.props));
  draw();
  const inside = draw();
  assert.ok(inside.get("lead").active);
  inside.get("director").onPress();
  const after = draw();
  assert.deepEqual(opened, ["director"]);
  assert.ok(after.get("lead").active, "still inside the lead");
  assert.ok(!after.get("All").active);
});
