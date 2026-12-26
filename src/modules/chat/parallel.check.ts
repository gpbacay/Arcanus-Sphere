// Conversations run side by side, on the real conversation.ts and chat store with the models and tools faked: one
// being written never holds another up, Stop ends only its own, and only the one on screen is spoken.
// Run: node src/modules/chat/parallel.check.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const out = mkdtempSync(join(tmpdir(), "arcanus-chat-"));
const built: Record<string, string> = { "@/shared/store": "store", "./store": "chats", "./swarm": "swarm", "./contract": "contract", "./contract.ts": "contract", "./boot": "boot", "@/shared/net": "net", "./net": "net", "@/shared/thought": "thought" };
for (const [from, to] of [["./conversation.ts", "conversation"], ["./store.ts", "chats"], ["./swarm.ts", "swarm"], ["./contract.ts", "contract"], ["../../shared/store.ts", "store"], ["../../shared/boot.ts", "boot"], ["../../shared/net.ts", "net"], ["../../shared/thought.ts", "thought"], ["../planner/automations.ts", "automations"]]) {
  const js = ts.transpileModule(readFileSync(new URL(from, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  writeFileSync(join(out, `${to}.mjs`), js.replace(/\bfrom\s+["']([^"']+)["']/g, (_, spec) => `from "./${built[spec] ?? "stubs"}.mjs"`));
}

// Everything else either module imports, in one file. A reply the model writes stays open until the check ends it.
writeFileSync(
  join(out, "stubs.mjs"),
  `
import { Store } from "./store.mjs";
export { closed, goesWith, printOf, ranBefore, taskKey } from "./automations.mjs";
export const readAutomations = async () => {}, momentOf = (d) => d.toISOString(), sayRule = () => "today at 7:44 PM";
export const asked = [], spoken = [];
const nothing = () => null, no = () => false, same = (x) => x, later = async () => "", list = async () => [];
export const useSyncExternalStore = nothing;
// brain
export const think = async (text) => (/^open calculator/.test(text) ? (question.waits = true) : (question.waits = false), { route: "chat", trace: [{ label: "Read the message" }, { label: "Hippocampus" }], ...(/time/.test(text) ? { reply: "noon" } : /^open calculator/.test(text) ? { reply: "Shall I open Calculator?" } : /^(?:yes|no)$/.test(text) ? { reply: text === "yes" ? "Opened." : "Left closed." } : {}) });
export const almanac = nothing, pastAsked = nothing, followUp = nothing, nameIn = nothing, unknownOfYours = nothing;
// What each search finds, by its words: set by the check.
export const web = { on: false, sites: {} }, lookedUp = [];
const looks = (query) => { lookedUp.push(query); const said = new Map(Object.entries(web.sites[query] ?? {})); return { said, evidence: [...said].map(([s, t]) => s + ": " + t), links: [...said.keys()].map((s) => ({ url: "https://" + s, title: s })) }; };
export const research = async (query) => (web.on ? { ...looks(query), step: { label: "Checked the web" } } : null);
export const lookUpEach = async (asked) => asked.map((a) => ({ what: a.what, ...looks(a.query) }));
export const asksForFact = no, asksName = no, newTopic = no, asksForExact = no, halfAsked = no, worldly = no, fresh = no;
export const recallAbout = () => [], recallNotes = () => [], factsIn = () => [], meantOf = () => [], routeNames = () => [], unbacked = () => [];
export const recalled = [];
export const clipFile = same, readTurns = (turns) => ({ turns, cuts: [] });
export const recallOlder = () => () => "", recallPast = (_, chats) => (recalled.push(chats.map((c) => c.title)), () => ""), recallPassages = list;
export const coreOf = () => "", toThem = same, keepTurns = same, lookupQuery = same, grounding = () => ({ score: 1, unsupported: [] });
export const nextNote = nothing, teach = later, enter = () => {};
// harness
export const addressed = nothing, presence = nothing, aboutOpen = no, needsReasoning = no, answersCall = nothing, missedName = nothing;
// Several tasks in one message, by the message: set by the check. Letters are counted for real in brain/tools.check.ts.
export const tasksOfMessage = {}, tasksIn = (text) => tasksOfMessage[text] ?? null, recounted = (t) => t.replace("5 R's", "3 R's"), spelledOut = () => "", touches = no, pointsAtHand = no, pageWords = same;
export const unlooped = (t) => (t.endsWith("round round round") ? t.slice(0, -12) : t), asYou = same, asSelf = same, toYours = same, unnarrated = same, notByMyName = same, keepPronouns = same, keepYears = same, courteous = same;
export const assemble = () => ({ sections: [], report: [], used: 0 }), chatTurns = (content) => [{ role: "user", content }], liveTurns = nothing, liveFrom = () => 0, LIVE_TURN = 160;
export const deskSections = () => [], earlier = () => "", factsBlock = () => "", greeting = () => "hi", slug = same, titleFor = () => "";
export const EARLIER = "", CALL_TURNS = [], NOT_ORDERS = "", ONLY_ASKED = "";
// device, mind, location, web
export const question = { waits: false };
export const deviceCommand = (text) => (question.waits && /^(?:yes|no)$/.test(text) ? { kind: "answer", yes: text === "yes" } : null), movedOn = () => {}, permitted = nothing, plainText = same, sentTooSoon = no, writeNote = later;
export const graph = [], thought = (operation, content, o = {}) => (graph.push({ id: "t" + graph.length, operation, content, parents: o.parents ?? [] }), graph.at(-1).id);
export const settle = () => {}, revise = () => {}, interrupted = () => {};
export const MAP = "map.html", mapContext = () => "", savedCard = nothing, asLinks = () => undefined, go = later, SEARCH = "", siteOf = (url) => new URL(url).hostname;
// planner
export const claimsPlanWork = no, draftSentTooSoon = no, planNote = () => "", plannerCommand = nothing, plannerAsked = nothing, plannerChat = {}, savedPlanCard = nothing, team = new Store({ agents: [] }), automations = new Store({ all: [], ready: true }), session = new Store({ id: "", open: null }), writing = new Store({ now: null });
export const putAutomation = (a) => automations.set({ all: automations.state.all.some((x) => x.id === a.id) ? automations.state.all.map((x) => (x.id === a.id ? a : x)) : [a, ...automations.state.all] });
export const dropAutomations = (ids) => { const gone = automations.state.all.filter((a) => !ids || ids.includes(a.id)); automations.set({ all: automations.state.all.filter((a) => !gone.includes(a)) }); return gone; };
export const putBack = (gone) => automations.set({ all: [...automations.state.all, ...gone] });
export const AGENTS_FILE = "AGENTS.md", PLANNER = "planner.html", shownInPlanner = [], showPlanner = (view, at = {}) => { shownInPlanner.push([view, at.id]); }, swarmAuto = () => true, boards = [];
export const runs = [], learned = [], LINES = { "not-found": "Each item the task names is looked up by itself." }, CODED = new Set(["not-found", "cut", "echo"]);
export const learnFrom = async (run) => (runs.push(run), []), lessonBook = async () => ({}), toldTo = (_, role) => learned.filter((l) => l.role === role);
export const undos = [];
export const plans = { undoable: (label, back) => undos.push([label, back]), addBoard: async (title, steps) => (boards.push([title, steps]), { id: "b", title }), boardPath: (id) => id };
// studio
export const claimsStudioWork = no, studioCommand = nothing, savedStudioCard = nothing;
// workspace
export const claimsFileWork = no, lastMade = () => "", madeSentTooSoon = no, makeCommand = nothing, runAsked = later, saved = [], saveCode = async (_, what, text) => (saved.push(text), null), FILE_COMMANDS = [], HOME = ".arcanus";
export const writeFile = later, createSkill = later, fileCommand = nothing, guardrails = later, instructions = later, linkedNotes = list, memories = list;
export const plainLinks = same, readFile = later, remember = later, saveArtifact = later, shortPath = same, whereItSits = later;
export const ide = { state: { tabs: [], focus: false, active: "", activeRight: "" } };
export const workspace = { state: { skills: [], agents: [{ name: "planner", description: "", body: "" }], brief: "" } };
// vision
export const seenAt = [], mediaKind = (path) => (/\\.jpg$/.test(path) ? "picture" : null), savedShown = same, wordless = () => "What is in this picture?";
export const aboutShown = (text, just) => /photo/.test(text) || (just !== null && /the cat/.test(text)), maybeShown = (text) => /what is it/.test(text), describe = async (path) => "seen: " + path;
export const lookAt = async (paths, question) => (seenAt.push([paths, question]), { text: "Two cats.", steps: [], shown: paths.map((path) => ({ path, kind: "picture", width: 1, height: 1, moments: [] })) });
// voice, listen
export const voice = {
  state: new Store({ off: false, speaking: false, analyser: null, caption: "" }),
  say: (text) => spoken.push(text), warm() {}, cancel() {}, unlock() {}, chime() {}, duck() {}, setEnabled() {},
};
export const listen = { state: new Store({ on: false, state: {} }), cancel() {}, converse: async () => {} };
export const isEcho = no, isStop = (t) => /^stop$/i.test(t), spokenLine = same, wholeSentences = same;
export const takeSentences = (t) => (t.endsWith("\\n") ? { sentences: [t.trim()], rest: "" } : { sentences: [], rest: t });
// llm
export const model = { size: "small" };
export const cloudOn = () => !!model.cloud, writerLabel = () => "Model", MODELS = { small: { label: "Model" }, qwen: { label: "Model" } };
export const llm = {
  state: new Store({ status: "ready" }), size: () => model.size, standIn: () => "", stop() {}, occupied: false,
  generate: (turns, onToken, opts) => new Promise((resolve) => asked.push({ turns, opts, end: (text) => { onToken(text); resolve({ text, tokens: 3, firstMs: 1, perSecond: 1 }); } })),
};
// app
export const account = { state: { user: null } }, scopedKey = same, kept = async () => undefined, timed = same;
export const power = { state: { on: true }, subscribe: () => () => {} }, setPower = () => {}, markBooted = () => {};
export const EDITOR = "editor", chatLine = {}, openArtifact = () => {}, openPane = () => {}, pin = () => {}, runningArtifact = () => "", showWork = () => {}, pane = { state: { pinned: null } };
export const stageShown = no, whenShown = () => () => {};
`,
);

Object.defineProperties(globalThis, {
  window: { value: globalThis, configurable: true },
  navigator: { value: { onLine: true }, configurable: true },
  localStorage: { value: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, configurable: true },
});

const load = (name: string) => import(pathToFileURL(join(out, `${name}.mjs`)).href);
const { attach, send, stop, retry, queued, discard } = await load("conversation");
const { NAME_MAX, chatStore, listed, newChat, select, titleOf, togglePin, undo } = await load("chats");
const { asked, seenAt, spoken, graph, boards, model, automations, session, writing, undos, shownInPlanner, workspace, web, lookedUp, runs, learned, recalled, saved, plannerChat } = await load("stubs");
type Auto = { id: string; task: string; from: string; own?: true; state: string; parts: { id: string; role: string; by?: string; chat?: string; stage: number; state: string; now?: string }[] };
const autos = () => automations.state.all as Auto[];
const working = () => autos().filter((x) => x.state === "working");
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));
const replies = (id: string) => chatStore.state.chats.find((c: { id: string }) => c.id === id).messages.filter((m: { role: string; kind?: string }) => m.role === "assistant").map((m: { text: string }) => m.text);

const a = newChat();
assert.equal(newChat(), a, "a conversation nothing was said in is used again, not piled up");
assert.deepEqual(listed(chatStore.state.chats), [], "and isn't listed until something is");
send("tell me a story");
await tick();
assert.equal(asked.length, 1);

const b = newChat();
send("what time is it");
await tick();
assert.deepEqual(replies(b), ["noon"], "another conversation is answered while the first is still being written");
const order = () => listed(chatStore.state.chats).map((c: { id: string }) => c.id);
assert.deepEqual(order(), [b, a]);
togglePin(a);
assert.deepEqual(order(), [a, b], "a pinned conversation stays at the top");
togglePin(a);
assert.deepEqual(order(), [b, a]);
send("and a poem");
await tick();
assert.equal(asked.length, 2, "its reply from the model is started, not held behind the first conversation's");

select(a);
send("then another");
await tick();
assert.equal(queued.state.items.length, 1, "in the same conversation a message still waits its turn");

select(b);
stop();
await tick();
assert.equal(asked[1].opts.signal.aborted, true);
assert.equal(asked[0].opts.signal.aborted, false, "Stop ends only its own conversation's reply");
assert.deepEqual(replies(b), ["noon", "Stopped."]);
assert.deepEqual(replies(a), []);

asked[0].end("Once upon a time.");
await tick();
assert.deepEqual(replies(a), ["Once upon a time."]);
assert.ok(!spoken.includes("Once upon a time."), "a reply to a conversation you aren't in isn't spoken over this one");
assert.equal(asked.length, 3, "then the message waiting there goes");

select(a);
asked[2].end("The end.");
await tick();
assert.ok(spoken.includes("The end."));

// The team: its conversations take their turns, and the rest of the chat stays usable.
const c = newChat();
send("/agents build it");
await tick();
assert.equal(asked.length, 4);
select(b);
send("what time is it");
await tick();
assert.deepEqual(replies(b), ["noon", "Stopped.", "noon"], "a team at work holds up no other conversation");
select(c);
send("what time is it");
await tick();
assert.equal(queued.state.items.length, 1, "the conversation that asked for the team waits for it");
stop();
await tick();
assert.equal(asked[3].opts.signal.aborted, true, "Stop there ends the team");
assert.deepEqual([working().length, autos()[0].state], [0, "stopped"], "and the Planner shows no one at work");
assert.equal(replies(c).at(-2), "Stopped.", "the reply they were writing ends as any stopped one does");

// Swarm mode: a heavy message is worked on by the agents it needs, those of a stage at once, and what comes of it is the reply.
const chats = () => chatStore.state.chats as { id: string; title: string; role?: string; messages: { role: string; text: string; kind?: string; trace?: { label: string; steps?: { label: string }[] }[]; planner?: { view: string } }[] }[];
const role = (name: string, more = {}) => ({ name, description: `${name} it.`, body: name, path: "AGENTS.md", ...more });
workspace.state.agents = [role("planner", { uses: ["planner"] }), role("researcher", { uses: ["web"], beside: true }), role("coder"), role("writer"), role("reviewer")];
const heavy = "Plan a kite course, research the best kites for beginners, and write a report that says which one to buy";
const d = newChat();
send(heavy);
await tick();
assert.equal(chats().some((x) => x.role === "researcher"), false, "not by itself on the smallest model");
asked.at(-1).end("One reply.");
await tick();
model.size = "qwen";
send("write a poem about kites");
await tick();
assert.equal(asked.at(-1).turns.at(-1).content, "write a poem about kites", "nor for what one reply can hold");
asked.at(-1).end("Kites fly.");
await tick();
const n = asked.length, thoughts = graph.length;
send(heavy);
await tick();
assert.equal(asked.length, n + 2, "the planner and the researcher write at the same time");
assert.equal(chatStore.state.currentId, d, "while you stay in your conversation");
assert.deepEqual(working()[0].parts.map((p) => `${p.stage} ${p.role} ${p.state}`), ["1 planner working", "1 researcher working", "2 writer waiting", "3 reviewer waiting"]);
asked[n].end("1. Look\n2. Choose");
await tick();
assert.equal(asked.length, n + 2, "the writer waits for both");
asked[n + 1].end("The Delta is easiest.");
await tick();
const given = asked[n + 2].turns.at(-1).content;
assert.ok(given.includes("Notes from the planner:\n1. Look") && given.includes("Notes from the researcher:\nThe Delta"), "and is handed what both wrote");
assert.deepEqual(boards, [["Plan a kite course, research the best kites for", ["Look", "Choose"]]], "the planner's steps are on a board");
asked[n + 2].end("Buy the Delta.");
await tick();
asked[n + 3].end("It is right.");
await tick();
await tick();
const reply = chats().find((x) => x.id === d)!.messages.at(-1)!;
assert.ok(reply.text.startsWith("Buy the Delta.") && reply.text.includes("board in the Planner"), "what was asked for comes first, not the notes it was made from");
assert.ok(!/Planner\n|Researcher|Reviewer|It is right/.test(reply.text), "nor a review with nothing to change");
assert.equal(runs.length, 1, "and the team learns from it, once the reply is out");
assert.deepEqual([runs[0].score, runs[0].gaps], [1, []]);
assert.equal(reply.kind, undefined, "it is a reply, which can be read back, copied and tried again");
assert.deepEqual(reply.trace!.map((s) => s.label), ["Read the message", "Swarm mode", "Shared the work among 4 agents", "2 agents at the same time", "Writer", "Reviewer", "Put their work together"]);
assert.deepEqual(reply.trace![3].steps!.map((s) => s.label), ["Planner", "Researcher"], "those who worked at once share a fork");
assert.equal(reply.planner!.view, "automations");
assert.deepEqual([working().length, autos()[0].state, autos()[0].from, autos()[0].own], [0, "done", d, undefined], "and stays in the Planner, with the conversation its reply is in");
// The Graph of Thought: it forks for the two, joins at the writer, and the reply comes from the last.
const mine = graph.slice(thoughts) as { id: string; operation: string; content: string; parents: string[] }[];
const at = (start: string) => mine.find((t) => t.content.startsWith(start))!;
const lead = at("Sharing the work out");
assert.deepEqual([at("Planner:").parents, at("Researcher:").parents], [[lead.id], [lead.id]]);
assert.deepEqual(at("Writer:").parents, [at("Planner:").id, at("Researcher:").id]);
assert.deepEqual(at("Put their work together").parents, [at("Reviewer:").id]);
assert.ok(mine.some((t) => t.operation === "generate" && t.parents[0] === at("Researcher:").id || t.parents.includes(at("Researcher:").id)), "an agent's own thoughts grow from its part");

// Stopped halfway: its steps are what was done, none of them still at work, and not those that never began.
const halfway = newChat();
send(`${heavy}, again`);
await tick();
stop();
await tick();
type Step = { label: string; status?: string; steps?: Step[] };
const every = (steps: Step[]): Step[] => steps.flatMap((s) => [s, ...every(s.steps ?? [])]);
const cutShort = every(chats().find((x) => x.id === halfway)!.messages.at(-1)!.trace as Step[]);
assert.deepEqual(cutShort.filter((s) => s.status), [], "nothing in a stopped reply is still at work");
assert.deepEqual(cutShort.map((s) => s.label).filter((l) => /^(?:Planner|Researcher|Writer|Reviewer|Stopped)$/.test(l)), ["Planner", "Researcher", "Stopped"]);

// The harness, on this device: what the task names is looked up again by itself when the first search misses it, goes on in
// the sites' own words, and work that leaves it out is put right once, with it in hand.
workspace.state.agents = [role("planner", { uses: ["planner"] }), role("researcher", { uses: ["web"], beside: true }), role("writer"), role("reviewer")];
web.on = true;
const naming = "Compare Notion and Obsidian for note taking, then write a report on them, and review it for mistakes";
const wide = "Notion Obsidian for note taking";
const NOTION = "Notion Plus is $10 a month for each person.", OBSIDIAN = "Obsidian Sync is $4 a month for one person.";
web.sites = { [wide]: { "notion.so": NOTION }, "Obsidian for note taking": { "obsidian.md": OBSIDIAN } };
const last = (id: string) => chats().find((x) => x.id === id)!.messages.at(-1)!;
const e = newChat();
const m = asked.length;
send(naming);
await tick();
assert.deepEqual(lookedUp, [wide, "Obsidian for note taking"], "only what the first search said nothing of is looked up again");
assert.deepEqual(working()[0].parts.map((p) => `${p.id} ${p.role} ${p.state}`), ["1 researcher done", "1.1 researcher done", "2 writer working", "3 reviewer waiting"], "a report from what is found needs no planner, and what is found needs no model");
const toWriter = asked[m].turns.at(-1).content;
assert.ok(toWriter.includes(`Notes from the researcher:\n- ${NOTION} [notion.so]\n- ${OBSIDIAN} [obsidian.md]`), toWriter);
assert.ok(toWriter.endsWith("The finished work must cover Notion; Obsidian.\nWrite only a report on them, whole and ready to use. Open with the answer in one or two sentences, then the details. Say nothing of the task, the notes or how it was made."), toWriter);
assert.equal(asked[m].opts.maxNewTokens, 1024, "who makes it has room for it");
asked[m].end("Notion is a fine place to keep your notes.");
await tick();
const again = asked[m + 1].turns.at(-1).content;
assert.ok(again.startsWith("Task: Compare Notion") && again.includes("Your first try was wrong. It says nothing of Obsidian.") && again.includes("Obsidian Sync is $4"), "sent back once, whole, with what is missing");
assert.match(working()[0].parts[2].now!, /Putting it right: Obsidian/);
asked[m + 1].end("Notion is $10 a month and Obsidian is $4.");
await tick();
assert.match(asked[m + 2].turns.at(-1).content, /write only: Approved/);
asked[m + 2].end("- The comparison was not fully addressed in the report.");
await tick();
await tick();
const BOTH = "Notion is $10 a month and Obsidian is $4. [notion.so](https://notion.so) [obsidian.md](https://obsidian.md)";
assert.equal(last(e).text, BOTH, "each line has the sites that say it, and a review that points at nothing in the work isn't put under it");
assert.match((every(last(e).trace as Step[]).find((s) => s.label === "Reviewer") as Step & { output?: string }).output!, /not fully addressed/, "what it wrote is in the Chain of Thought");
assert.equal(last(e).trace!.at(-1)!.label, "Checked it against the task: all there");
assert.deepEqual(runs.at(-1).gaps.map((g: { role: string; kind: string }) => `${g.role} ${g.kind}`), ["researcher not-found", "writer uncovered", "reviewer echo"]);

// Learned: each is looked up from the start. What no one finds is said to be unknown, to the agents and under the reply.
learned.push({ role: "researcher", kind: "not-found" });
lookedUp.length = 0;
web.sites = { [wide]: { "notion.so": NOTION } };
const g = newChat();
const k = asked.length;
send(`${naming} again`);
await tick();
assert.deepEqual([...lookedUp].sort(), [wide, "Notion for note taking", "Obsidian for note taking"].sort());
assert.ok(asked[k].turns.at(-1).content.includes("Nobody found anything about Obsidian. Say so; don't make it up."));
asked[k].end("Notion Plus is $10 a month.");
await tick();
asked[k + 1].end("Notion is $10 a month, and that is all.");
await tick();
assert.ok(asked[k + 2].turns.at(-1).content.includes("Notion Plus is $10 a month.\n\nYou are"), "one try to put it right, no better: the first stands, and the next one goes on");
asked[k + 2].end("1. The $10 is for Notion Plus: say what the free Notion has.");
await tick();
// The review is for Arcanus: whoever wrote it puts it right, and none of the review is in the reply.
assert.equal(asked.length, k + 4, "what the reviewer found goes back to the writer, once");
const mend = asked[k + 3].turns.at(-1).content;
assert.ok(mend.startsWith("Task: Compare Notion") && mend.includes("A review of your first version found this. Put it right, and say nothing of the review:\n1. The $10 is for Notion Plus"), mend);
assert.match(working()[0].parts.find((p) => p.role === "writer")!.now!, /Putting it right: what the review found/);
asked[k + 3].end("Notion Plus is $10 a month. The free Notion has fewer features.\n\n## Reviewer's notes\n\n1. The price is right now.");
await tick();
await tick();
assert.ok(last(g).text.startsWith("Notion Plus is $10 a month. The free Notion has fewer features. [notion.so](https://notion.so)\n\nNot in it"), last(g).text);
assert.ok(!/review/i.test(last(g).text), last(g).text);
const put = every(last(g).trace as Step[]).find((s) => s.label === "Put right what the review found") as Step & { output?: string };
assert.match(put.output!, /The \$10 is for Notion Plus/, "it is in the Chain of Thought, for who wants to know");
assert.ok(last(g).text.includes("Not in it: Obsidian (nothing was found about it)."), last(g).text);

// A file is saved as the reply has it: after the review, and with the first version of it when the second is no better.
workspace.state.agents = [role("coder", { uses: ["files"] }), role("reviewer")];
learned.length = 0;
const v1 = "```js\nconst total = price + tax;\nshow(total, currency);\n```", v2 = "```js\nconst total = price * (1 + tax);\nshow(total, currency);\n```";
for (const [second, kept, more] of [[v2, v2, ""], ["Done.", v1, " again"]]) {
  saved.length = 0;
  const id = newChat(), from = asked.length;
  send(`use your agents to write a javascript function that shows a total, and review it${more}`);
  await tick();
  asked[from].end(v1);
  await tick();
  assert.deepEqual(saved, [], "not before it was reviewed");
  asked[from + 1].end("- The tax is added to the price: it should be a share of the price, so the total is wrong.");
  await tick();
  asked[from + 2].end(second);
  await tick();
  await tick();
  assert.deepEqual([saved, last(id).text], [[kept], kept]);
}
workspace.state.agents = [role("planner", { uses: ["planner"] }), role("researcher", { uses: ["web"], beside: true }), role("writer"), role("reviewer")];

// With a cloud model it shares the work out, and what the split leaves out is put in. An agent's figure goes on with its
// site or not at all, and work that is whole and approved isn't written all over again.
model.cloud = true;
learned.length = 0;
web.sites = { Notion: { "notion.so": NOTION }, Obsidian: { "obsidian.md": OBSIDIAN } };
const h = newChat();
const q = asked.length;
send(`${naming} again`);
await tick();
assert.equal(asked[q].opts.cloudOnly, true);
asked[q].end("1 researcher: Look up Notion\n2 writer: Write the report\n3 reviewer: Check it");
await tick();
assert.match(asked[q + 1].turns.at(-1).content, /Your part: Look up Notion\. Also cover Obsidian\./);
asked[q + 1].end("Notion Plus is $10 a month.\nNotion is used by 81% of teams.");
await tick();
const cloudy = asked[q + 2].turns.at(-1).content;
assert.ok(cloudy.includes("Notion Plus is $10 a month. [notion.so]") && !cloudy.includes("81%"), `a figure goes on with its site, or not at all: ${cloudy}`);
assert.ok(cloudy.includes(`Also found:\n- obsidian.md: ${OBSIDIAN}`), "what it found and left out goes along");
asked[q + 2].end("Notion is $10 a month and Obsidian is $4.");
await tick();
asked[q + 3].end("Approved.");
await tick();
await tick();
assert.equal(asked.length, q + 4, "no call to write up what is ready");
assert.equal(last(h).text, BOTH);
model.cloud = false;

// What I wrote to an agent, web pages and all, is never taken for something you said, nor for an earlier conversation.
assert.ok(chats().some((x) => x.role === "writer" && x.messages[0].text.startsWith("Task: ")));
assert.ok(plannerChat.said(0).length && plannerChat.said(0).every((s: { text: string }) => !s.text.startsWith("Task: ")));
newChat();
send("tell me a joke");
await tick();
assert.ok(recalled.at(-1).length && !recalled.at(-1).some((title: string) => /^(?:Writer|Reviewer|Researcher|Planner) ·/.test(title)), String(recalled.at(-1)));
asked.at(-1).end("Knock knock.");
await tick();

// Automations started in the Planner: as many at once as you like, each in a session of its own, with the agents you choose.
// Nothing of them is among the chat's conversations, and the one on screen stays.
workspace.state.agents = [role("planner", { uses: ["planner"] }), role("researcher", { uses: ["web"], beside: true }), role("writer"), role("reviewer")];
web.on = true;
web.sites = {};
const here = chatStore.state.currentId, talksBefore = order().length;
const p1 = asked.length;
const one = plannerChat.runTeam("write a haiku about rain", ["writer"]);
const two = plannerChat.runTeam("write a haiku about snow", ["writer", "reviewer"]);
await tick();
assert.deepEqual(working().map((x) => [x.id, x.own, x.parts.map((p) => `${p.role} ${p.state}`).join(", ")]), [[two, true, "writer working, reviewer waiting"], [one, true, "writer working"]], "both are at work, each with the agents chosen for it");
assert.equal(asked.length, p1 + 2);
assert.deepEqual([chatStore.state.currentId, order().length], [here, talksBefore], "none of it in the chat");
send("what time is it");
await tick();
assert.equal(replies(here).at(-1), "noon", "which goes on meanwhile");
// Each session is written to on its own: one that is busy holds it till it is free.
const writer1 = autos().find((x) => x.id === one)!.parts[0].chat!, writer2 = autos().find((x) => x.id === two)!.parts[0].chat!;
plannerChat.watch(writer2);
plannerChat.sendTo(writer2, "make it shorter");
assert.deepEqual([session.state.open.role, session.state.open.busy, session.state.open.messages.length, session.state.open.waiting.map((w: { text: string }) => w.text)], ["writer", true, 1, ["make it shorter"]]);
assert.throws(() => plannerChat.sendTo(writer2, "/clear"), /for the chat/);
assert.throws(() => plannerChat.removeSession(writer2), /still at work/);
// Stopping one leaves the other at work.
plannerChat.stopTeam(two);
await tick();
assert.deepEqual([asked[p1].opts.signal.aborted, asked[p1 + 1].opts.signal.aborted], [false, true]);
assert.deepEqual(autos().slice(0, 2).map((x) => [x.state, x.parts.map((p) => p.state).join()]), [["stopped", "stopped,waiting"], ["working", "working"]]);
assert.equal(asked.at(-1).turns.at(-1).content, "make it shorter", "then what waited there goes, to that agent");
assert.equal(writing.state.now.id, writer2);
asked.at(-1).end("Snow falls.");
await tick();
assert.deepEqual([session.state.open.messages.at(-1).text, session.state.open.busy, writing.state.now], ["Snow falls.", false, null]);
asked[p1].end("Rain on the roof.");
await tick();
await tick();
const first = autos().find((x) => x.id === one)!;
assert.deepEqual([first.state, replies(first.from).at(-1)], ["done", "Rain on the roof."], "one agent's work is the reply, in the automation's own session");
assert.ok(replies(here).at(-1)!.startsWith("My agents are done with “write a haiku about rain”"), "and you are told where you are, away from the Planner");
assert.ok(!spoken.includes("Rain on the roof."), "an automation is read, not spoken");
// Deleted with its sessions, and brought back.
const count = chats().length;
plannerChat.removeAutomation(one);
assert.deepEqual([autos().some((x) => x.id === one), chats().length], [false, count - 2]);
await undos.at(-1)[1]();
assert.deepEqual([autos().some((x) => x.id === one), chats().length, chats().some((x) => x.id === writer1)], [true, count, true]);

// A session you start: its agent answers in it, named by what you say first. The chat only ever points at it.
const mine2 = plannerChat.startAgent("writer");
plannerChat.sendTo(mine2, "write a line about wind");
await tick();
assert.match(asked.at(-1).turns.at(-1).content, /wind/);
asked.at(-1).end("Wind moves the grass.");
await tick();
assert.deepEqual([chats().find((x) => x.id === mine2)!.title, replies(mine2)], ["write a line about wind", ["Wind moves the grass."]]);
assert.ok(plannerChat.open(mine2));
assert.deepEqual([shownInPlanner.at(-1), chatStore.state.currentId], [["automations", mine2], here], "opened in the Planner, not in the chat");
send("/role writer");
assert.equal(chats().find((x) => x.id === here)!.role, undefined);
assert.equal(chats().find((x) => x.id === shownInPlanner.at(-1)[1])!.role, "writer");

// Sub-agents. A writer alone on work made of facts calls on one who can look them up, and writes from what it found.
web.sites = { [wide]: { "notion.so": NOTION, "obsidian.md": OBSIDIAN } };
lookedUp.length = 0;
const p2 = asked.length;
plannerChat.runTeam(naming, ["writer"]);
await tick();
assert.deepEqual(working()[0].parts.map((p) => `${p.id} ${p.role} ${p.by ?? "-"} ${p.state}`), ["1 writer - working", "1.1 researcher 1 done"]);
assert.ok(asked[p2].turns.at(-1).content.includes(`Notes from the researcher:\n- ${NOTION} [notion.so]`), asked[p2].turns.at(-1).content);
asked[p2].end("Notion is $10 a month and Obsidian is $4.");
await tick();
await tick();
assert.equal(autos()[0].state, "done");
type Shown = { label: string; steps?: Shown[] };
const leadTrace = chats().find((x) => x.id === autos()[0].from)!.messages.at(-1)!.trace as Shown[];
assert.ok(leadTrace.find((s) => s.label === "Writer")!.steps!.some((s) => s.label === "Called on the researcher"), "and its Chain of Thought shows who called whom");
// Not for a poem.
plannerChat.runTeam("write a poem on the sea", ["writer"]);
await tick();
assert.deepEqual(working()[0].parts.map((p) => p.id), ["1"]);
asked.at(-1).end("The sea.");
await tick();
await tick();

// A cloud model asks for whom it needs. They work at once, it is handed what they did, and none calls on without end.
model.cloud = true;
web.sites = {};
const p3 = asked.length;
plannerChat.runTeam("write a haiku about hail", ["writer"]);
await tick();
assert.match(asked[p3].turns.at(-1).content, /reply with nothing but one line for each, 3 at most/);
asked[p3].end("@planner: a plan of three lines\n@reviewer: what haikus get wrong");
await tick();
assert.deepEqual(working()[0].parts.map((p) => `${p.id} ${p.role} ${p.state}`), ["1 writer working", "1.1 planner working", "1.2 reviewer working"]);
asked[p3 + 1].end("1. Ice\n2. Roof");
asked[p3 + 2].end("Too many syllables.");
await tick();
const handedBack = asked[p3 + 3].turns.at(-1).content;
assert.ok(handedBack.includes("From the planner (a plan of three lines):\n1. Ice") && handedBack.includes("From the reviewer") && handedBack.endsWith("call on no one else."), handedBack);
asked[p3 + 3].end("Hail taps the tin roof.");
await tick();
await tick();
assert.deepEqual([autos()[0].state, replies(autos()[0].from).at(-1)!.split("\n")[0]], ["done", "Hail taps the tin roof."]);
model.cloud = false;

// A task that was done isn't done over: what came of it is the reply, wherever it is asked for and however it is typed.
model.size = "qwen";
const bikes = "Research electric bikes for commuting, write a report on them, then review it for mistakes";
const [asked1, r1] = [newChat(), asked.length];
web.sites = {};
send(bikes);
await tick();
const ranOnce = autos().length;
// Asked for elsewhere while they are at work on it: they aren't started twice.
const meanwhile = newChat();
send(`Please ${bikes.toLowerCase()}!`);
await tick();
assert.deepEqual([autos().length, asked.length], [ranOnce, r1 + 1], "one run, and one agent writing");
assert.ok(last(meanwhile).text.startsWith("My agents are on that already, since today at 7:44 PM") && last(meanwhile).text.includes("“Research electric bikes"), last(meanwhile).text);
assert.equal((last(meanwhile).planner as { id?: string }).id, autos()[0].id, "with the way to it");
for (let i = r1; i < r1 + 8 && working().length; i++) {
  asked[i]?.end("Buy the light one.");
  await tick();
}
await tick();
assert.equal(autos()[0].state, "done");
const came = last(asked1).text, r2 = asked.length;
assert.ok(came.startsWith("Buy the light one."), came);
const asked2 = newChat();
send(bikes);
await tick();
assert.deepEqual([autos().length, asked.length], [ranOnce, r2], "no agent and no model was asked");
assert.equal(last(asked2).text, `${came}\n\nMy agents did this today at 7:44 PM, so I didn't start them again. Say “do it again” for a new one.`);
assert.deepEqual(last(asked2).trace!.map((s) => s.label), ["Read the message", "My agents did this already"]);
// Right under itself it isn't said over.
select(asked1);
send(bikes);
await tick();
assert.match(last(asked1).text, /^My agents did this already, today at 7:44 PM\. It's right above\./);
assert.equal(last(asked1).planner, undefined, "nor is its card");
send("do it again");
await tick();
assert.deepEqual([autos().length, working()[0].task], [ranOnce + 1, bikes], "and that is what is done again");
stop();
await tick();
// Said of anything else, it isn't for the agents.
send("write a poem about bells");
await tick();
asked.at(-1).end("Bells ring in the square at noon.");
await tick();
send("do it again");
await tick();
assert.deepEqual([autos().length, asked.at(-1).turns.at(-1).content], [ranOnce + 1, "do it again"]);
asked.at(-1).end("Bells ring again.");
await tick();
// Started in Automations it is the one there is, unless it is run again.
const mine3 = plannerChat.runTeam("write a haiku about fog", ["writer"]);
assert.equal(plannerChat.runTeam("Write a haiku about fog.", ["writer"]), mine3, "while it is at work");
await tick();
asked.at(-1).end("Grey hides the harbour.");
await tick();
await tick();
assert.equal(autos().find((x) => x.id === mine3)!.state, "done");
assert.equal(plannerChat.runTeam("write a haiku about fog", ["writer"]), mine3, "and after");
const anew = plannerChat.runTeam("write a haiku about fog", ["writer"], true);
assert.notEqual(anew, mine3);
await tick();
asked.at(-1).end("The pier ends in white.");
await tick();
await tick();
// Asked for again, it is done again: "do it again", "…, again", and Retry.
const before3 = autos().length;
send("do it again");
await tick();
assert.equal(working()[0].task, "write a haiku about fog", "what was said last here is that those are done");
stop();
await tick();
select(asked2);
retry();
await tick();
assert.deepEqual([autos().length, working()[0].from, working()[0].task], [before3 + 2, asked2, bikes]);
stop();
await tick();
send("do it again");
await tick();
assert.deepEqual([autos().length, working()[0].task], [before3 + 3, bikes], "one that was stopped too");
stop();
await tick();
newChat();
send(`${bikes}, again`);
await tick();
assert.deepEqual([autos().length, working()[0].task], [before3 + 4, bikes], "and its name is the task's, so they are runs of one");
stop();
await tick();
// A job of the clock's does its work each time.
working().forEach((x) => plannerChat.stopTeam(x.id)); // it waits for a quiet moment
newChat();
await tick();
void plannerChat.ask("Bikes", bikes);
await tick();
assert.deepEqual([working()[0].task, autos().length], [bikes, before3 + 5]);
plannerChat.stopTeam(working()[0].id);
await tick();
// What came of it is gone: it is done again.
select(asked1);
discard({ kind: "chat", id: asked1 });
const r4 = autos().length;
newChat();
send(bikes);
await tick();
assert.equal(autos().length, r4 + 1);
stop();
await tick();
// Deleted with its runs, and brought back.
const r5 = [autos().length, chats().length];
plannerChat.removeAutomation(anew, true);
assert.deepEqual([autos().some((x) => /fog/i.test(x.task)), autos().length], [false, r5[0] - 3]);
await undos.at(-1)[1]();
assert.deepEqual([autos().length, chats().length], r5);

// Every conversation deleted: the agents' too, and what they were on. One undo brings all of it back.
const all = [chats().length, autos().length];
discard({ kind: "all" });
assert.deepEqual([chats().length, autos().length, listed(chatStore.state.chats).length], [1, 0, 0]);
undo();
assert.deepEqual([chats().length, autos().length], all);
newChat();

// A reply that goes round is stopped there, and what it said once is the reply.
send("tell me about wheels");
await tick();
const spin = asked.at(-1);
spin.end("A wheel is a disc that turns on an axle, and it goes round round round");
await tick();
assert.equal(spin.opts.signal.aborted, true);
assert.equal(chats().find((x) => x.id === chatStore.state.currentId)!.messages.at(-1)!.text, "A wheel is a disc that turns on an axle, and it goes round");

// Pictures: a message that comes with one is answered by looking, with no language model; so is a question about it after
// that, for as long as it is what was talked about last, and one that names it whenever it is asked.
web.on = false;
const pics = newChat();
const written = asked.length;
attach("cats.jpg");
send("");
await tick();
assert.deepEqual(seenAt, [[["cats.jpg"], "What is in this picture?"]], "sent with no words, it is still a question");
assert.deepEqual(replies(pics), ["Two cats."]);
const pic = chatStore.state.chats.find((x: { id: string }) => x.id === pics).messages.at(-1);
assert.deepEqual([pic.seen[0].path, spoken.at(-1)], ["cats.jpg", "Two cats."], "what was seen is kept with the reply, and it is spoken");
send("what is the cat doing?");
await tick();
send("what is it?");
await tick();
assert.deepEqual([seenAt.length, asked.length], [3, written], "sure or not, nothing else answers it");
send("what time is it");
await tick();
assert.deepEqual([replies(pics).at(-1), seenAt.length], ["noon", 3], "what I answer another way is not about the picture");
send("is it cold on the moon?");
await tick();
asked.at(-1).end("Very.");
await tick();
send("what is the cat doing?");
await tick();
assert.deepEqual([seenAt.length, asked.length], [3, written + 2], "nor is what comes after talk of something else");
asked.at(-1).end("Which cat?");
await tick();
send("describe the photo again");
await tick();
assert.deepEqual(seenAt.at(-1), [["cats.jpg"], "describe the photo again"]);
// With a text file beside it, the language model reads both: the picture in words.
attach("cats.jpg");
attach("notes.md");
send("do these agree?");
await tick();
assert.equal(seenAt.length, 4);
assert.match(JSON.stringify(asked.at(-1).turns), /seen: cats\.jpg/);
asked.at(-1).end("They do.");
await tick();

// A conversation is named by the whole of its first message, or up to the last word that fits.
const asks = "create new conversation and answer this question about the moons of Jupiter";
const long = newChat();
send(asks);
await tick();
asked.at(-1).end("Done.");
await tick();
assert.equal(chatStore.state.chats.find((x: { id: string }) => x.id === long).title, asks);
assert.equal(titleOf("word ".repeat(60), NAME_MAX), "word ".repeat(24).trim());
assert.equal(titleOf("---"), "---", "never no name at all");

// Several tasks in one message. "Create a new conversation and answer this there": it is opened, and answered in it.
const tasksOfMessage = (await load("stubs")).tasksOfMessage as Record<string, { text: string; after?: true; apart?: { name: string } }[]>;
const texts = (id: string) => chats().find((x) => x.id === id)!.messages.map((x) => `${x.role === "user" ? "> " : ""}${x.text}`);
const letters = "create new conversation and answer this question there: how many r in strawberry?";
tasksOfMessage[letters] = [{ text: "how many r in strawberry?", apart: { name: "" } }];
const from1 = newChat();
const t1 = asked.length;
send(letters);
await tick();
const there = chatStore.state.currentId;
assert.notEqual(there, from1, "you go along to the new conversation");
assert.deepEqual(texts(from1), [`> ${letters}`, "I started a new conversation for “how many r in strawberry?”."]);
assert.deepEqual(texts(there), ["> how many r in strawberry?"], "only the question is asked in it");
assert.equal(asked.length, t1 + 1);
asked[t1].end("The word strawberry contains 5 R's.");
await tick();
assert.equal(replies(there).at(-1), "The word strawberry contains 3 R's.", "a wrong count is put right before it is said");
assert.ok(spoken.at(-1).includes("3 R's") && !spoken.some((line: string) => line.includes("5 R's")), "and the wrong one is never spoken");
assert.ok((last(there).trace as { label: string }[]).some((s) => s.label === "Corrected: it miscounted the letters"));

// One after another, each with a reply of its own, in the order they were said. What is sent meanwhile waits for all of them.
const both = "what time is it and tell me a joke, then explain it";
tasksOfMessage[both] = [{ text: "what time is it" }, { text: "tell me a joke" }, { text: "explain it", after: true }];
const order1 = newChat();
const t2 = asked.length;
send(both);
await tick();
send("thanks");
await tick();
assert.deepEqual(texts(order1), [`> ${both}`, "noon"], "the first is answered at once, and the next is being written");
assert.equal(asked.length, t2 + 1, "one at a time");
assert.equal(queued.state.items.length, 1);
asked[t2].end("Knock knock.");
await tick();
assert.equal(asked[t2 + 1].turns.at(-1).content, "explain it");
asked[t2 + 1].end("It is about a door.");
await tick();
assert.equal(asked[t2 + 2].turns.at(-1).content, "thanks", "then what waited in line goes");
asked[t2 + 2].end("Any time.");
await tick();
assert.deepEqual(texts(order1), [`> ${both}`, "noon", "Knock knock.", "It is about a door.", "> thanks", "Any time."]);
const steps1 = chats().find((x) => x.id === order1)!.messages.slice(1, 4).map((x) => x.trace![0].label);
assert.deepEqual(steps1, ["Split it into 3 tasks", "Task 2 of 3", "Task 3 of 3"], "and each says which of them it is");

// Stop ends all of them, not only the one being written.
const halted = newChat();
const t3 = asked.length;
send(both);
await tick();
stop();
await tick();
assert.deepEqual([texts(halted).slice(1), asked.length], [["noon", "Stopped."], t3 + 1]);

// A question of mine in the middle holds the rest back until it is answered. A no drops only what was to go on from it.
const ask1 = "open calculator, then type 5 and tell me a joke";
tasksOfMessage[ask1] = [{ text: "open calculator" }, { text: "what time is it", after: true }, { text: "tell me a joke" }];
for (const [word, expected] of [["yes", ["Opened.", "noon", "Ha."]], ["no", ["Left closed.", "Ha."]]] as const) {
  const waits = newChat();
  send(ask1);
  await tick();
  assert.deepEqual(replies(waits), ["Shall I open Calculator? After that I'll go on with the other 2 things."]);
  send(word);
  await tick();
  asked.at(-1).end("Ha.");
  await tick();
  assert.deepEqual(replies(waits).slice(1), expected, word);
}
// Anything else said instead lets the rest go.
const moved = newChat();
send(ask1);
await tick();
send("what time is it");
await tick();
send("yes");
await tick();
asked.at(-1)?.end("Yes?");
await tick();
assert.equal(replies(moved)[1], "noon");
assert.ok(!replies(moved).includes("Ha."));

// A new conversation and nothing to say in it, and one behind you when you have moved on.
tasksOfMessage["new conversation called Recipes"] = [{ text: "", apart: { name: "Recipes" } }];
send("new conversation called Recipes");
await tick();
assert.deepEqual([chats().find((x) => x.id === chatStore.state.currentId)!.title, texts(chatStore.state.currentId)], ["Recipes", []]);
const two2 = "tell me a joke, then create a new conversation and ask what time it is";
tasksOfMessage[two2] = [{ text: "tell me a joke" }, { text: "what time is it", apart: { name: "" } }];
const from2 = newChat();
send(two2);
await tick();
select(moved);
asked.at(-1).end("Ha.");
await tick();
assert.equal(chatStore.state.currentId, moved, "you stay where you went");
assert.deepEqual(replies(from2), ["Ha.", "I started a new conversation for “what time is it”."]);
assert.ok(chats().some((x) => x.messages.length === 2 && x.messages[0].text === "what time is it" && x.messages[1].text === "noon"), "and it is answered there all the same");

rmSync(out, { recursive: true, force: true });
console.log("parallel chats ok");
process.exit(0);
