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
const built: Record<string, string> = { "@/shared/store": "store", "./store": "chats", "./boot": "boot", "@/shared/net": "net", "./net": "net" };
for (const [from, to] of [["./conversation.ts", "conversation"], ["./store.ts", "chats"], ["../../shared/store.ts", "store"], ["../../shared/boot.ts", "boot"], ["../../shared/net.ts", "net"]]) {
  const js = ts.transpileModule(readFileSync(new URL(from, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  writeFileSync(join(out, `${to}.mjs`), js.replace(/\bfrom\s+["']([^"']+)["']/g, (_, spec) => `from "./${built[spec] ?? "stubs"}.mjs"`));
}

// Everything else either module imports, in one file. A reply the model writes stays open until the check ends it.
writeFileSync(
  join(out, "stubs.mjs"),
  `
import { Store } from "./store.mjs";
export const asked = [], spoken = [];
const nothing = () => null, no = () => false, same = (x) => x, later = async () => "", list = async () => [];
export const useSyncExternalStore = nothing;
// brain
export const think = async (text) => ({ route: "chat", trace: [{ label: "Read the message" }, { label: "Hippocampus" }], ...(/time/.test(text) ? { reply: "noon" } : {}) });
export const almanac = nothing, pastAsked = nothing, followUp = nothing, nameIn = nothing, unknownOfYours = nothing, research = async () => null;
export const asksForFact = no, asksName = no, newTopic = no, asksForExact = no, halfAsked = no, worldly = no, fresh = no;
export const recallAbout = () => [], recallNotes = () => [], factsIn = () => [], meantOf = () => [], routeNames = () => [], unbacked = () => [];
export const recallOlder = () => () => "", recallPast = () => () => "", recallPassages = list;
export const coreOf = () => "", toThem = same, keepTurns = same, lookupQuery = same, grounding = () => ({ score: 1, unsupported: [] });
export const nextNote = nothing, teach = later, enter = () => {};
// harness
export const addressed = nothing, presence = nothing, aboutOpen = no, needsReasoning = no, answersCall = nothing, missedName = nothing;
export const asYou = same, asSelf = same, toYours = same, unnarrated = same, notByMyName = same, keepPronouns = same, keepYears = same, courteous = same;
export const assemble = () => ({ sections: [], report: [], used: 0 }), chatTurns = (content) => [{ role: "user", content }], liveTurns = nothing;
export const deskSections = () => [], earlier = () => "", factsBlock = () => "", greeting = () => "hi", slug = same, titleFor = () => "";
export const EARLIER = "", CALL_TURNS = [], NOT_ORDERS = "", ONLY_ASKED = "";
// device, mind, location, web
export const deviceCommand = nothing, movedOn = () => {}, permitted = nothing, plainText = same, sentTooSoon = no, writeNote = later;
export const thought = () => "t", settle = () => {}, revise = () => {}, interrupted = () => {};
export const MAP = "map.html", mapContext = () => "", savedCard = nothing, asLinks = () => undefined, go = later, SEARCH = "";
// planner
export const claimsPlanWork = no, draftSentTooSoon = no, planNote = () => "", plannerCommand = nothing, plannerChat = {}, savedPlanCard = nothing;
// workspace
export const claimsFileWork = no, lastMade = () => "", madeSentTooSoon = no, makeCommand = nothing, runAsked = later, saveCode = later, FILE_COMMANDS = [], HOME = ".arcanus";
export const writeFile = later, createSkill = later, fileCommand = nothing, guardrails = later, instructions = later, linkedNotes = list, memories = list;
export const plainLinks = same, readFile = later, remember = later, saveArtifact = later, shortPath = same, whereItSits = later;
export const ide = { state: { tabs: [], focus: false, active: "", activeRight: "" } };
export const workspace = { state: { skills: [], agents: [{ name: "planner", description: "", body: "" }], brief: "" } };
// voice, listen
export const voice = {
  state: new Store({ off: false, speaking: false, analyser: null, caption: "" }),
  say: (text) => spoken.push(text), warm() {}, cancel() {}, unlock() {}, chime() {}, duck() {}, setEnabled() {},
};
export const listen = { state: new Store({ on: false, state: {} }), cancel() {}, converse: async () => {} };
export const isEcho = no, isStop = (t) => /^stop$/i.test(t), spokenLine = same, wholeSentences = same;
export const takeSentences = (t) => (t.endsWith("\\n") ? { sentences: [t.trim()], rest: "" } : { sentences: [], rest: t });
// llm
export const cloudOn = no, writerLabel = () => "Model", MODELS = { small: { label: "Model" } };
export const llm = {
  state: new Store({ status: "ready" }), size: () => "small", standIn: () => "", stop() {}, occupied: false,
  generate: (turns, onToken, opts) => new Promise((resolve) => asked.push({ opts, end: (text) => { onToken(text); resolve({ text, tokens: 3, firstMs: 1, perSecond: 1 }); } })),
};
// app
export const account = { state: { user: null } }, scopedKey = same, kept = async () => undefined, timed = same;
export const power = { state: { on: true }, subscribe: () => () => {} }, setPower = () => {}, markBooted = () => {};
export const chatLine = {}, openArtifact = () => {}, openPane = () => {}, pin = () => {}, runningArtifact = () => "", pane = { state: { pinned: null } };
export const stageShown = no, whenShown = () => () => {};
`,
);

Object.defineProperties(globalThis, {
  window: { value: globalThis, configurable: true },
  navigator: { value: { onLine: true }, configurable: true },
  localStorage: { value: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, configurable: true },
});

const load = (name: string) => import(pathToFileURL(join(out, `${name}.mjs`)).href);
const { send, stop, queued } = await load("conversation");
const { chatStore, listed, newChat, select, togglePin } = await load("chats");
const { asked, spoken } = await load("stubs");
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

rmSync(out, { recursive: true, force: true });
console.log("parallel chats ok");
process.exit(0);
