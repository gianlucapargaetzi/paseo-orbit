// Issue #38, with the shapes the daemon reported for a live director and its two leads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ARRIVE_MS, createPost, DISSOLVE_MS, FLASH_MS, FRESH_MS, mailOf, sentBy, TRAVEL_MS } from "../client/mail.ts";
import { drawMail } from "../client/mail.web.ts";
import { buildTree, pathTo, type Session } from "../client/model.ts";

const call = (over: object = {}) => ({
  type: "tool_call",
  callId: "toolu_01",
  name: "mcp__paseo__send_agent_prompt",
  detail: { type: "unknown", input: { agentId: "orbit", prompt: "Director. The user ordered: build it." }, output: null },
  status: "completed",
  ...over,
});
const question = (header: string, text: string) => ({ header, question: text, options: [] });
const asking = (...questions: object[]) => [{ kind: "question", input: { questions } }];
const session = (id: string, role: string | null, over: Partial<Session> = {}): Session => ({
  id,
  workspaceId: id,
  title: id,
  status: "idle",
  waiting: false,
  parentId: null,
  parentHost: null,
  role,
  subagents: [],
  ...over,
});
const leads = [
  session("skills", "project-lead", { title: "Lead skills", scope: "gianlucapargaetzi/skills" }),
  session("orbit", "project-lead", { title: "Lead paseo-orbit", scope: "gianlucapargaetzi/paseo-orbit" }),
];
const tree = (director: Partial<Session>) =>
  buildTree([{ serverId: "h", label: "h", workspaces: [], sessions: [session("director", "director", director), ...leads] }], "h");
const waiting = (...questions: object[]) => tree({ status: "running", waiting: true, pending: asking(...questions) });
const directorOf = (nodes: ReturnType<typeof tree>) => pathTo(nodes, "h:director").pop()!;
const askedOf = (nodes: ReturnType<typeof tree>) => mailOf(nodes)[0]!.asking.map((a) => a.to);

test("a send_agent_prompt call is a message to that agent", () => {
  assert.deepEqual(sentBy(call()), { id: "toolu_01", to: "orbit" });
  assert.deepEqual(sentBy(call({ status: "running" })), { id: "toolu_01", to: "orbit" });
  assert.equal(sentBy(call({ status: "failed" })), null);
  assert.equal(sentBy({ type: "tool_call", name: "Bash", detail: { type: "shell" } }), null);
  assert.equal(sentBy({ type: "user_message", text: "send_agent_prompt" }), null);
});

test("only a message from the director to a lead is shown", () => {
  const nodes = tree({ sent: [{ id: "1", to: "orbit", at: 5 }, { id: "2", to: "somebody", at: 5 }] });
  const [mail] = mailOf(nodes);
  assert.equal(mail!.from, "h:director");
  assert.deepEqual(mail!.sent.map((s) => [s.id, s.to]), [["1", "h:orbit"]]);
});

test("a question is for the lead its header or text names, and the director is not red for it", () => {
  const nodes = waiting(question("orbit #26", "paseo-orbit: close issue #26?"), question("orbit #25/29", "paseo-orbit: close #25?"));
  assert.deepEqual(askedOf(nodes), ["h:orbit"]);
  assert.equal(directorOf(nodes).state, "waiting");
  assert.equal(directorOf(nodes).hushed, "working");
  // Named first is whom it is about.
  assert.deepEqual(askedOf(waiting(question("skills #85", "skills, pull request #85: merge it?"))), ["h:skills"]);
  assert.deepEqual(askedOf(waiting(question("Merge", "paseo-orbit #37 passed. Then skills follows."))), ["h:orbit"]);
});

test("a request that is not a lead's question keeps the director red", () => {
  const own = waiting(question("Explosion", "Where should it happen?"));
  assert.deepEqual(askedOf(own), []);
  assert.equal(directorOf(own).hushed, undefined);
  const mixed = waiting(question("skills #85", "Merge?"), question("Explosion", "Where?"));
  assert.deepEqual(askedOf(mixed), ["h:skills"]);
  assert.equal(directorOf(mixed).hushed, undefined);
  const permission = tree({ waiting: true, pending: [...asking(question("skills", "Merge?")), { kind: "tool", input: {} }] });
  assert.equal(directorOf(permission).hushed, undefined);
});

test("each lead has a colour of its own, the same in both directions", () => {
  const [mail] = mailOf(tree({ sent: [{ id: "1", to: "orbit", at: 0 }], pending: asking(question("paseo-orbit", "?"), question("skills", "?")) }));
  const colors = new Map(mail!.asking.map((a) => [a.to, a.color]));
  assert.notEqual(colors.get("h:orbit"), colors.get("h:skills"));
  assert.equal(mail!.sent[0]!.color, colors.get("h:orbit"));
});

const mail = (asked: string[], sent: string[] = []) => [
  { from: "d", asking: asked.map((to) => ({ to, color: "1,2,3" })), sent: sent.map((id) => ({ id, to: "a", color: "1,2,3", at: 0 })) },
];
/** Called as the engine does, every frame. */
const clock = () => {
  const post = createPost();
  let now = 0;
  return (given: ReturnType<typeof mail>, to: number) => {
    while (now + 500 < to) post(given, (now += 500));
    return post(given, (now = to));
  };
};

// Issue #61: half as long as they first were (3960, 2111, 900 and 2600 ms).
test("the director's and leads' animations run twice as fast", () => {
  assert.deepEqual([TRAVEL_MS, ARRIVE_MS, FLASH_MS, DISSOLVE_MS], [1980, 1056, 450, 1300]);
  assert.equal(FRESH_MS, 15_000);
});

test("a message flies once and is gone after the dust", () => {
  const at = clock();
  at(mail([]), 0);
  assert.deepEqual(at(mail([], ["1"]), 100).flights.map((f) => [f.from, f.to, f.age]), [["d", "a", 0]]);
  assert.equal(at(mail([], ["1"]), 1100).flights[0]!.age, 1000);
  assert.equal(at(mail([], ["1"]), 1100).tethers.length, 0);
  assert.equal(at(mail([], ["1"]), 101 + TRAVEL_MS + ARRIVE_MS).flights.length, 0);
});

test("a question flies to the director, its tether stays, and dissolves once answered", () => {
  const at = clock();
  at(mail([]), 0);
  const first = at(mail(["a"]), 100);
  assert.deepEqual(first.flights.map((f) => [f.from, f.to, f.age]), [["a", "d", 0]]);
  assert.deepEqual(first.tethers.map((t) => [t.lead, t.director, t.age]), [["a", "d", 0]]);
  const open = at(mail(["a"]), 60_000);
  assert.equal(open.flights.length, 0);
  assert.equal(open.tethers.length, 1);
  const answered = at(mail([]), 60_100);
  assert.equal(answered.tethers.length, 0);
  assert.equal(answered.flights.length, 0);
  assert.deepEqual(answered.dissolves.map((d) => [d.lead, d.director, d.k]), [["a", "d", 0]]);
  assert.equal(at(mail([]), 60_100 + DISSOLVE_MS / 2).dissolves[0]!.k, 0.5);
  assert.equal(at(mail([]), 60_100 + DISSOLVE_MS).dissolves.length, 0);
});

test("a new question from a lead cuts off its old dissolve", () => {
  const at = clock();
  at(mail([]), 0);
  at(mail(["a"]), 100);
  at(mail([]), 200);
  const again = at(mail(["a"]), 300);
  assert.equal(again.dissolves.length, 0);
  assert.equal(again.tethers.length, 1);
});

test("what is open when the view opens, or opens again, is simply there", () => {
  const post = createPost();
  const first = post(mail(["a"]), 0);
  assert.equal(first.flights.length, 0);
  assert.equal(first.tethers.length, 1);
  // Answered while the view was closed: no dissolve on coming back.
  const back = post(mail([]), 60_000);
  assert.equal(back.tethers.length, 0);
  assert.equal(back.dissolves.length, 0);
});

// Issue from the user: the director passes the answer on to the lead, which flew as moons.
const to = (asked: string[], ...sent: [string, string][]) => [
  { from: "d", asking: asked.map((lead) => ({ to: lead, color: "1,2,3" })), sent: sent.map(([id, lead]) => ({ id, to: lead, color: "1,2,3", at: 0 })) },
];

test("the director passing an answer on to the lead sends nothing back", () => {
  const at = clock();
  at(to([]), 0);
  at(to(["a"]), 100);
  at(to([]), 60_000);
  at(to([]), 89_900);
  const passed = at(to([], ["1", "a"], ["2", "b"]), 90_000);
  assert.deepEqual(passed.flights.map((f) => f.to), ["b"]);
  // The next message to that lead is one of its own again.
  at(to([], ["1", "a"], ["2", "b"]), 99_900);
  assert.deepEqual(at(to([], ["1", "a"], ["2", "b"], ["3", "a"]), 100_000).flights.map((f) => f.to), ["a"]);
});

test("an answer passed on before the question is seen to close sends nothing back", () => {
  const at = clock();
  at(to([]), 0);
  at(to(["a"]), 100);
  at(to(["a"]), 59_900);
  assert.equal(at(to(["a"], ["1", "a"]), 60_000).flights.length, 0);
  assert.equal(at(to([], ["1", "a"]), 60_100).flights.length, 0);
  assert.equal(at(to([], ["1", "a"], ["2", "a"]), 60_200).flights.length, 1);
});

test("a message long after an answer flies, and so does one sent just before a question", () => {
  const at = clock();
  at(to([]), 0);
  assert.equal(at(to(["a"], ["1", "a"]), 100).flights.filter((f) => f.to === "a").length, 1);
  at(to([]), 60_000);
  at(to([]), 60_000 + 6 * 60_000 - 100);
  assert.equal(at(to([], ["2", "a"]), 60_000 + 6 * 60_000).flights.length, 1);
});

test("an answer given while the view was away sends nothing back", () => {
  const post = createPost();
  post(to(["a"]), 0);
  assert.equal(post(to([], ["1", "a"]), 10_000).flights.length, 0);
});

/** The rings drawn: circles that are stroked. */
function rings(age: number, message: boolean) {
  const drawn: { x: number; y: number }[] = [];
  let arc: { x: number; y: number } | null = null;
  const ctx: any = new Proxy(
    {
      createRadialGradient: () => ({ addColorStop() {} }),
      beginPath: () => (arc = null),
      arc: (x: number, y: number) => (arc = { x, y }),
      stroke: () => arc && drawn.push(arc),
    } as any,
    { get: (own, key) => own[key] ?? (() => {}) },
  );
  const bodies = new Map([["d", { x: 100, y: 100, r: 20 }], ["l", { x: 300, y: 200, r: 20 }]]);
  const flights = [{ from: "d", to: "l", color: "1,2,3", age, message }];
  drawMail(ctx, { flights, tethers: [], dissolves: [] }, bodies, { x: 200, y: 150 }, 600, 0);
  return drawn;
}

test("a message flashes a ring at the lead as it arrives, and only then", () => {
  assert.deepEqual(rings(TRAVEL_MS + 100, true), [{ x: 300, y: 200 }]);
  assert.deepEqual(rings(TRAVEL_MS - 100, true), []);
  assert.deepEqual(rings(TRAVEL_MS + ARRIVE_MS - 100, true), []);
  // A question on its way to the director arrives without one.
  assert.deepEqual(rings(TRAVEL_MS + 100, false), []);
});

test("only the director's message is marked as one, not a question", () => {
  const mail = { from: "d", asking: [{ to: "l", color: "c" }], sent: [] };
  const post = createPost();
  post([{ from: "d", asking: [], sent: [] }], 0);
  assert.deepEqual(post([mail], 100).flights.map((f) => !!f.message), [false]);
  const other = createPost();
  assert.deepEqual(other([{ from: "d", asking: [], sent: [{ id: "1", to: "l", color: "c", at: 0 }] }], 0).flights.map((f) => f.message), [true]);
});
