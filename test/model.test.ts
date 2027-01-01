import { serviceOf } from "../client/tools.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { details } from "../client/hover.ts";
import { shownMoons } from "../client/layout.ts";
import { DEFAULT_SETTINGS } from "../shared/settings.ts";
import { buildTree, dropFinished, type HostData, dropIdle, lineBetween, looksInside, needingYou, onlyActive, pathTo, readLabels, type Session, viewPath, withNeedingYou } from "../client/model.ts";

const session = (id: string, over: Partial<Session> = {}): Session => ({
  id,
  workspaceId: id,
  title: `title ${id}`,
  status: "idle",
  waiting: false,
  parentId: null,
  parentHost: null,
  role: null,
  subagents: [],
  ...over,
});
const host = (serverId: string, sessions: Session[], names: Record<string, string>): HostData => ({
  serverId,
  label: `host ${serverId}`,
  sessions,
  workspaces: Object.entries(names).map(([id, name]) => ({ id, name, status: "done" })),
});

test("a workspace's only session goes by the workspace name", () => {
  const [node] = buildTree([host("a", [session("s")], { s: "Sidebar name" })], "a");
  assert.equal(node!.name, "Sidebar name");
  assert.equal(node!.kind, "session");
});

test("several sessions group under their workspace and keep their titles", () => {
  const sessions = [session("1", { workspaceId: "w" }), session("2", { workspaceId: "w", status: "running" })];
  const [node] = buildTree([host("a", sessions, { w: "Feature" })], "a");
  assert.equal(node!.kind, "workspace");
  assert.equal(node!.state, "working");
  assert.deepEqual(node!.children.map((c) => c.name), ["title 1", "title 2"]);
});

test("a child on a remote host hangs under its parent", () => {
  const boss = host("a", [session("d", { role: "director" })], { d: "Director" });
  const box = host("b", [session("l", { parentId: "d", parentHost: "a" })], { l: "Lead" });
  const tree = buildTree([boss, box], "a");
  assert.equal(tree.length, 1);
  assert.equal(tree[0]!.children[0]!.name, "Lead");
  assert.equal(tree[0]!.children[0]!.host, "host b");
  assert.deepEqual(pathTo(tree, "b:l").map((n) => n.name), ["Director", "Lead"]);
});

test("a workspace without sessions is still shown", () => {
  const [node] = buildTree([host("a", [], { w: "Quiet" })], "a");
  assert.equal(node!.state, "inactive");
  assert.equal(onlyActive([node!]).length, 0);
});

test("sessions naming each other as parent are not lost", () => {
  const sessions = [session("x", { parentId: "y" }), session("y", { parentId: "x" })];
  assert.equal(buildTree([host("a", sessions, { x: "X", y: "Y" })], "a").length, 2);
});

test("an idle session in a running workspace is working, with its latest subagents", () => {
  const subagents = [
    { id: "old", label: "old", running: false, recent: false },
    { id: "new", label: "new", running: false, recent: true },
  ];
  const data = host("a", [session("s", { subagents })], { s: "S" });
  data.workspaces[0]!.status = "running";
  const [node] = buildTree([data], "a");
  assert.equal(node!.state, "working");
  assert.deepEqual(node!.children.map((c) => c.state), ["inactive", "working"]);
});

test("a folder-named workspace gives way to the session title", () => {
  const data = host("a", [session("s")], { s: "project" });
  data.workspaces[0]!.generic = true;
  assert.equal(buildTree([data], "a")[0]!.name, "title s");
});

test("a permission prompt is listed, and a finished unread answer is kept", () => {
  const sessions = [session("p", { waiting: true }), session("u", { status: "closed", unread: true })];
  const tree = buildTree([host("a", sessions, { p: "Prompt", u: "Unread" })], "a");
  assert.deepEqual(needingYou(tree).map((n) => n.name), ["Prompt"]);
  assert.equal(onlyActive(tree).length, 2);
});

test("only a session alone in its workspace is found by the workspace", () => {
  const alone = buildTree([host("b", [session("s", { workspaceId: "w" })], { w: "W" })], "a")[0]!;
  assert.equal(alone.place, "b:w");
  const two = [session("1", { workspaceId: "w" }), session("2", { workspaceId: "w" })];
  const group = buildTree([host("b", two, { w: "W" })], "a")[0]!;
  assert.equal(group.key, "b:w");
  assert.deepEqual(group.children.map((c) => c.place), [undefined, undefined]);
});

test("the sidebar keeps finished subagents without keeping dead sessions for them", () => {
  const subagents = [{ id: "a", label: "a", running: false }];
  const tree = buildTree(
    [host("a", [session("live", { subagents }), session("dead", { status: "closed", subagents })], { live: "L", dead: "D" })],
    "a",
  );
  const shown = onlyActive(tree, true);
  assert.deepEqual(shown.map((n) => n.name), ["L"]);
  assert.equal(shown[0]!.children.length, 1);
});

test("a background task orbits its session, which counts as working", () => {
  const [node] = buildTree(
    [host("a", [session("s", { tasks: [{ id: "t", label: "Open the pull request" }] })], { s: "S" })],
    "a",
  );
  assert.equal(node!.state, "working");
  assert.deepEqual(node!.children.map((c) => [c.kind, c.state]), [["task", "working"]]);
});

test("hover lines follow the settings", () => {
  const node = {
    info: { model: "claude-opus-5-6", contextUsed: 250_000, contextMax: 1_000_000, createdAt: "2026-01-01T00:00:00Z" },
  } as any;
  const now = Date.parse("2026-01-01T02:05:00Z");
  assert.deepEqual(details(node, DEFAULT_SETTINGS, now), ["opus-5-6", "context 250k · 25%", "started 2 h 5 min ago"]);
  assert.deepEqual(details(node, { ...DEFAULT_SETTINGS, hoverModel: false, hoverAge: false }, now), ["context 250k · 25%"]);
});

test("a session whose started session works elsewhere is waiting for it", () => {
  const session = (id: string, status: string, extra = {}) =>
    ({ id, workspaceId: null, title: id, status, waiting: false, parentId: null, parentHost: null, role: null, subagents: [], ...extra });
  const tree = buildTree(
    [
      { serverId: "a", label: "laptop", workspaces: [], sessions: [session("chat", "idle")] },
      { serverId: "b", label: "box", workspaces: [], sessions: [session("Build", "running", { parentId: "chat", parentHost: "a" })] },
    ],
    "a",
  );
  assert.equal(tree[0]!.state, "working");
  assert.equal(tree[0]!.reason, "waiting for Build");
  assert.deepEqual(tree[0]!.waitingFor, ["Build"]);
});

test("a finished subagent stays a few seconds, one finished before is not shown", () => {
  const node = (key: string, kind: any, state: any, children: any[] = []) =>
    ({ key, name: key, kind, state, role: null, host: null, open: { serverId: "a" }, children });
  const at = (state: string) => [node("s", "session", "idle", [node("s/run", "subagent", state), node("s/old", "subagent", "inactive")])];
  const seen = new Map<string, number>();
  const keys = (now: number, state: string) => dropFinished(at(state) as any, seen, now)[0]!.children.map((c) => c.key);
  assert.deepEqual(keys(0, "working"), ["s/run"]);
  assert.deepEqual(keys(3_999, "inactive"), ["s/run"]);
  assert.deepEqual(keys(4_000, "inactive"), []);
});

test("a project lead carries its title and stays when it is closed", () => {
  const [lead] = buildTree([host("a", [session("p", { role: "project-lead", status: "closed" })], { p: "shop" })], "a");
  assert.equal(lead!.badge, "project lead");
  assert.equal(onlyActive([lead!]).length, 1);
});

test("a long idle session is hidden until it works again", () => {
  const now = Date.parse("2026-01-01T12:00:00Z");
  const old = { info: { updatedAt: "2026-01-01T09:00:00Z" } };
  const names = { a: "Old", b: "Unread", c: "Fresh", d: "Working" };
  const tree = buildTree(
    [
      host("h", [
        session("a", old),
        session("b", { ...old, unread: true }),
        session("c", { info: { updatedAt: "2026-01-01T11:50:00Z" } }),
        session("d", { ...old, status: "running" }),
      ], names),
    ],
    "h",
  );
  assert.deepEqual(dropIdle(tree, 3_600_000, now).map((n) => n.name), ["Unread", "Fresh", "Working"]);
  assert.equal(dropIdle(tree, 0, now).length, 4);
});

test("web search and fetch count as an external service", () => {
  assert.deepEqual(["WebSearch", "WebFetch", "web_search", "Read"].map(serviceOf), ["Web", "Web", "Web", null]);
});

test("a workflow's run is not drawn beside its own steps", () => {
  const run = { id: "call", label: "build an issue", running: true, workflow: true };
  const step = { id: "step:1", label: "plan", running: true, step: true };
  const other = { id: "other", label: "look something up", running: true };
  const names = (subagents: Session["subagents"]) =>
    buildTree([host("a", [session("s", { subagents })], {})], "a")[0]!.children.map((c) => c.name);
  assert.deepEqual(names([run, other, step]), ["look something up", "plan"]);
  // Without the helper there are no steps, and the run is all there is to see.
  assert.deepEqual(names([run]), ["build an issue"]);
});

test("a run without steps is marked, so the drawing can open it into its circle", () => {
  const run = { id: "call", label: "build an issue", running: true, workflow: true };
  const [node] = buildTree([host("a", [session("s", { subagents: [run] })], {})], "a");
  assert.equal(node!.children[0]!.workflow, true);
});

/** The daemon lists the latest active first, so any change there hands the lists over reordered. */
const relisted = (data: HostData[]): HostData[] =>
  [...data].reverse().map((h) => ({ ...h, sessions: [...h.sessions].reverse(), workspaces: [...h.workspaces].reverse() }));
const order = (data: HostData[]) => {
  const keys = (nodes: ReturnType<typeof buildTree>): string[] => nodes.flatMap((n) => [n.key, ...keys(n.children)]);
  return keys(buildTree(data, "a"));
};
const busy = () => [
  host(
    "a",
    [session("d"), session("2", { parentId: "d" }), session("1", { parentId: "d" }), session("y", { workspaceId: "w" }), session("x", { workspaceId: "w" }), session("s")],
    { d: "D", "1": "One", "2": "Two", w: "W", s: "S" },
  ),
  host("b", [session("r")], { r: "R" }),
];

test("sessions keep their order however the hosts list them", () => {
  assert.deepEqual(order(relisted(busy())), order(busy()));
});

test("a session that appears or disappears does not swap the order of the others", () => {
  const before = order(busy());
  for (const gone of ["2", "x", "s"]) {
    // With its own workspace; a shared one stays.
    const data = relisted(busy()).map((h) => ({ ...h, sessions: h.sessions.filter((s) => s.id !== gone), workspaces: h.workspaces.filter((w) => w.id !== gone) }));
    assert.deepEqual(order(data).filter((k) => k !== "a:w"), before.filter((k) => k !== `a:${gone}` && k !== "a:w"), gone);
  }
});

// The views with fixed places draw what circles a body as moons: by machine, and beside steps.
const moons = (closed: string[], max: number) => {
  const status = (id: string) => ({ status: closed.includes(id) ? "closed" : "idle" });
  const child = (id: string) => session(id, { parentId: "d", ...status(id) });
  const inside = (id: string) => session(id, { workspaceId: "w", ...status(id) });
  const tree = buildTree([host("a", [session("d"), child("1"), child("2"), child("3"), inside("x"), inside("y")], { d: "D", w: "W" })], "a");
  return ["a:d", "a:w"].map((key) => shownMoons(tree.find((n) => n.key === key)!, max).map((n) => n.key));
};

test("child sessions and a workspace's sessions keep their order when one closes", () => {
  assert.deepEqual(moons(["1", "x"], 12), moons([], 12));
});

test("with more than fit, the active ones are shown, still in their order", () => {
  const [all] = moons([], 12);
  const [shown] = moons([all![0]!.slice(2)], 2);
  assert.deepEqual(shown, all!.slice(1));
});

test("a session that appears or disappears does not swap the other moons", () => {
  const inD = (ids: string[]) => {
    const sessions = [session("d"), ...ids.map((id) => session(id, { parentId: "d" }))];
    return shownMoons(buildTree([host("a", sessions, {})], "a")[0]!, 12).map((n) => n.key);
  };
  const all = inD(["1", "2", "3"]);
  assert.deepEqual(inD(["1", "3"]), all.filter((key) => key !== "a:2"));
});

test("a build the project lead started is a ring of its issue, other sessions it started are not", () => {
  const lead = session("l", { role: "project-lead" });
  const by = (id: string, title: string) => session(id, { title, parentId: "l", parentHost: "a" });
  const sessions = [by("b1", "Build #25"), by("b2", "Build #7: rings"), by("chat", "About #25"), by("review", "Review PR #3"), by("no", "Build #"), by("more", "Rebuild #4")];
  const tree = buildTree([host("a", [lead], { l: "Lead" }), host("box", sessions, {})], "a");
  assert.deepEqual(
    tree[0]!.children.map((c) => [c.open.agentId, c.issue]).sort(),
    [["b1", 25], ["b2", 7], ["chat", undefined], ["more", undefined], ["no", undefined], ["review", undefined]],
  );
});

test("only a project lead gets rings", () => {
  const sessions = [
    session("d", { role: "director" }),
    session("x", { title: "Build #1", parentId: "d" }),
    session("y", { title: "Build #2" }),
  ];
  const [director, alone] = buildTree([host("a", sessions, { d: "D", x: "X", y: "Y" })], "a");
  assert.equal(director!.children[0]!.issue, undefined);
  assert.equal(alone!.issue, undefined);
});

// A director is a session in the orbit: its leads circle it, not the figure.
const company = (over: { leads?: Partial<Session>[]; others?: Session[] } = {}) => {
  const leads = over.leads ?? [{ id: "l1" }, { id: "l2" }];
  const sessions = [
    session("d", { role: "director", workspaceId: "dw" }),
    ...leads.map((lead) => session(lead.id!, { role: "project-lead", parentId: "d", parentHost: "a", ...lead })),
    ...(over.others ?? [session("o1"), session("o2")]),
  ];
  const names: Record<string, string> = { dw: "Director", o1: "O1", o2: "O2" };
  for (const lead of leads) names[lead.id!] = `L${lead.id!.slice(1)}`;
  return buildTree([host("a", sessions, names)], "a");
};
const director = (tree: ReturnType<typeof buildTree>) => tree.find((n) => n.role === "director")!;
const tied = (tree: ReturnType<typeof buildTree>) =>
  director(tree).children.filter((c) => lineBetween(director(tree), c)).map((c) => c.name).sort();

test("the screen opens on everything, with the director a session that its leads circle", () => {
  const tree = company();
  assert.deepEqual(viewPath(tree, undefined), []);
  assert.deepEqual(tree.map((n) => n.name).sort(), ["Director", "O1", "O2"]);
  assert.deepEqual(director(tree).children.map((c) => c.name).sort(), ["L1", "L2"]);
  assert.deepEqual(tied(tree), ["L1", "L2"]);
});

test("the director is never the figure, so its leads never circle that", () => {
  const tree = company();
  assert.deepEqual(viewPath(tree, director(tree).key), []);
  assert.equal(looksInside(director(tree)), false);
  assert.deepEqual(viewPath(tree, "a:l1").map((n) => n.name), ["Director", "L1"]);
  assert.equal(looksInside(tree.find((n) => n.name === "O1")!), false);
});

test("a lead with builds is looked inside as before, and each build stays under its own lead", () => {
  const tree = company({ others: [session("b1", { parentId: "l1", parentHost: "a" }), session("b2", { parentId: "l2", parentHost: "a" })] });
  const [one, two] = ["L1", "L2"].map((name) => director(tree).children.find((c) => c.name === name));
  assert.deepEqual(one!.children.map((c) => c.key), ["a:b1"]);
  assert.deepEqual(two!.children.map((c) => c.key), ["a:b2"]);
  assert.equal(looksInside(one!), true);
});

test("a director without leads has no line", () => {
  const tree = company({ leads: [] });
  assert.deepEqual(director(tree).children, []);
  assert.deepEqual(tree.map((n) => n.name).sort(), ["Director", "O1", "O2"]);
});

test("a lead that ends loses its line but stays", () => {
  const tree = company({ leads: [{ id: "l1", status: "closed" }, { id: "l2" }] });
  assert.deepEqual(tied(tree), ["L2"]);
  assert.ok(pathTo(tree, "a:l1").length);
});

test("a lead on a host that is not reachable gets no line and no error", () => {
  const data = host("a", [session("d", { role: "director" })], { d: "Director" });
  const lost = session("l9", { role: "project-lead", parentId: "d", parentHost: "c" });
  const tree = buildTree([data, host("b", [lost], { l9: "Lost" })], "a");
  assert.ok(tree.some((n) => n.name === "Lost"), "a lead whose parent host is not listed is shown at the top");
  assert.deepEqual(director(tree).children, []);
});

test("from a director a line goes only to a lead, or to whom it waits for", () => {
  const from = (over: Partial<Session>) => {
    const tree = company({ leads: [{ id: "l1", ...over }] });
    return lineBetween(director(tree), director(tree).children[0]!);
  };
  assert.equal(from({}), "tie");
  assert.equal(from({ status: "running" }), "wait");
  assert.equal(from({ role: null }), null);
});

test("between other sessions the line is as before", () => {
  const tree = company({ others: [session("b1", { parentId: "l1", parentHost: "a" })] });
  const lead = director(tree).children.find((c) => c.name === "L1")!;
  assert.equal(lineBetween(lead, lead.children[0]!), "faint");
});

// Labels as Paseo reports them on a lead that an agent attached to its director.
test("a lead is attached by its orbit.parent labels, and shown unattached without them", () => {
  const boss = session("d", readLabels({ "orbit.role": "director" }));
  const attached = { "orbit.role": "project-lead", "orbit.parent-agent-id": "d", "orbit.parent-server-id": "a" };
  const treeWith = (labels: Record<string, string>) =>
    buildTree([host("a", [boss], { d: "Director" }), host("b", [session("l", readLabels(labels))], { l: "Lead" })], "a");
  const tree = treeWith(attached);
  assert.deepEqual(tied(tree), ["Lead"]);
  const loose = treeWith({ "orbit.role": "project-lead" });
  assert.deepEqual(tied(loose), []);
  assert.deepEqual(loose.map((n) => n.name).sort(), ["Director", "Lead"]);
});

test("Paseo's own parent labels come before the orbit's", () => {
  assert.deepEqual(readLabels({ "paseo.parent-agent-id": "p", "orbit.parent-agent-id": "o" }), { parentId: "p", parentHost: null, role: null });
  assert.deepEqual(readLabels(undefined), { parentId: null, parentHost: null, role: null });
});

const keys = (nodes: ReturnType<typeof buildTree>): string[] => nodes.flatMap((n) => [n.key, ...keys(n.children)]);

test("a waiting or failed build under a lead under the director is in the sidebar once", () => {
  for (const over of [{ waiting: true }, { status: "error" }]) {
    const tree = company({
      leads: [{ id: "l1" }],
      others: [session("b", { role: "issue-lead", parentId: "l1", parentHost: "a", ...over })],
    });
    const bodies = withNeedingYou(tree, tree);
    assert.deepEqual(bodies, tree);
    assert.equal(keys(bodies).filter((key) => key === "a:b").length, 1);
  }
});

test("who needs you and was left out is added to the sidebar, with what is under it once", () => {
  const all = company({
    leads: [{ id: "l1", waiting: true }],
    others: [session("b", { parentId: "l1", parentHost: "a", waiting: true }), session("o1")],
  });
  const bodies = withNeedingYou(all.filter((n) => n.role !== "director"), all);
  assert.deepEqual(bodies.map((n) => n.name), ["O1", "O2", "L1"]);
  assert.equal(keys(bodies).filter((key) => key === "a:b").length, 1);
});
