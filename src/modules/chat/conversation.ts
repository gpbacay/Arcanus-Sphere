// Answering a message: brain decides, the language model writes, the voice speaks it once it is written and checked.
// The user's message and a "thinking" reply appear the moment they send (optimistic); tokens stream into a store of
// their own, so only the reply being written re-renders. When a model is missing, Arcanus answers what it still can.
import { almanac, pastAsked, recallAbout, recallOlder, recallPast, type Recalled, asksForFact, coreOf, asksName, nameIn, toThem, factsIn, followUp, fresh, keepTurns, meantOf, newTopic, enter, unknownOfYours, asksForExact, halfAsked, grounding, nextNote, lookupQuery, recallNotes, recallPassages, research, routeNames, unbacked, worldly, teach, think, type Known, type Plan, type Researched } from "@/modules/brain";
import { account } from "@/modules/account";
import { aboutOpen, addressed, answersCall, asSelf, asYou, notByMyName, presence, toYours, unnarrated, assemble, deskSections, earlier, EARLIER, keepPronouns, missedName, keepYears, CALL_TURNS, chatTurns, factsBlock, greeting, liveTurns, needsReasoning, NOT_ORDERS, ONLY_ASKED, slug, courteous, titleFor, type DeskArtifact, type DeskFile } from "@/modules/harness";
import { deviceCommand, movedOn, permitted, plainText, sentTooSoon, writeNote } from "@/modules/device";
import { listen } from "@/modules/listen";
import { cloudOn, llm, MODELS, writerLabel, type Turn } from "@/modules/llm";
import { interrupted, revise, settle, thought, type Operation } from "@/modules/mind";
import { MAP, mapContext } from "@/modules/location";
import { claimsPlanWork, draftSentTooSoon, planNote, plannerChat, plannerCommand } from "@/modules/planner";
import { go, SEARCH } from "@/modules/web";
import { asLinks } from "@/shared/html";
import { online } from "@/shared/net";
import { isEcho, isStop, spokenLine, takeSentences, voice, wholeSentences } from "@/modules/voice";
import { claimsFileWork, lastMade, madeSentTooSoon, makeCommand, runAsked, saveCode, FILE_COMMANDS, HOME, writeFile, createSkill, fileCommand, guardrails, ide, instructions, linkedNotes, memories, plainLinks, readFile, remember, saveArtifact, shortPath, whereItSits, workspace, type Made, type Skill } from "@/modules/workspace";
import { chatLine, openArtifact, openPane, pane, pin, runningArtifact } from "@/shared/pane";
import { markBooted, power, setPower } from "@/shared/power";
import { stageShown, whenShown } from "@/shared/stage";
import { Store, bootInTurn, engineSettled, errorText, loadingText, useStore, type Engine } from "@/shared/store";
import { timed } from "@/shared/thought";
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { MAX, chatStore, currentChat, newChat, push, remove, select, write, type Chat, type Msg, type Removal } from "./store";

export type Live = { chatId: string; /** Aborted when this reply is stopped or replaced. */ run: AbortController; /** The message being answered: its reply goes right under it. */ to: string; trace: ThoughtStep[]; text: string; /** When the reply began: "Thought 17s" is counted from here. */ begun?: number; /** When each step first showed, by its place in `trace`: a step's time runs to the next one's. */ times?: number[] };

/** Note now as the moment every step of `trace` not yet seen first showed. */
const stamp = (times: number[], trace: ThoughtStep[]) => {
  for (let i = times.length; i < trace.length; i++) times[i] = Date.now();
};

/** The replies being written now, by conversation: each is its own, stopped and replaced on its own. */
export const live = new Store<{ replies: Record<string, Live> }>({ replies: {} });
const replyIn = (chatId: string): Live | undefined => live.state.replies[chatId];
function setReply(chatId: string, reply: Live | null) {
  const replies = { ...live.state.replies };
  if (reply) replies[chatId] = reply;
  else delete replies[chatId];
  live.set({ replies });
}
/** Arcanus is at work in any conversation: what its body and the status bar show. */
export const useBusy = () => useStore(live, (s) => Object.keys(s.replies).length > 0);
/** It is writing in the conversation on screen, or a team it asked for is at work. */
export function useBusyHere() {
  const id = useStore(chatStore, (s) => s.currentId);
  return useStore(live, (s) => id in s.replies || teams.has(id));
}
/** Conversations held by a team at work (/agents): between two agents nothing is being written, but their line still waits. */
const teams = new Map<string, AbortController>();
function release(run: AbortController) {
  for (const [id, held] of teams) if (held === run) teams.delete(id);
  live.set({}); // what is busy is read again (useBusyHere)
}
// While Arcanus is switched off it takes nothing in: the same "no" as while a reply is being written.
const busy = (chatId: string) => replyIn(chatId) !== undefined || teams.has(chatId) || !power.state.on;

// ------------------------------------------------------------------ the line
// You can send at any time. A message sent while a reply is being written waits here and is answered next, in order.
// Each conversation has its own line: a reply being written in one holds up nothing in another.
// Not saved: a reload drops what is waiting.
type Waiting = { id: string; chatId: string; text: string; run: (chat: Chat) => void };
export const queued = new Store({ items: [] as Waiting[] });
const wait = (chatId: string, text: string, run: Waiting["run"]) => queued.set({ items: [...queued.state.items, { id: crypto.randomUUID(), chatId, text, run }] });
export const unqueue = (id: string) => queued.set({ items: queued.state.items.filter((w) => w.id !== id) });

/** Answer the next message of a conversation that is free, once you aren't in the middle of saying something. */
function next() {
  const first = queued.state.items.find((w) => !busy(w.chatId));
  const mic = listen.state.state;
  if (!first || mic.hearing || mic.writing) return;
  unqueue(first.id);
  const chat = chatStore.state.chats.find((c) => c.id === first.chatId);
  if (chat) first.run(chat); // not there: its conversation was deleted
  soon(); // one that wrote no reply doesn't hold up the line
}
// A microtask later: what ended the reply (stop, a command) finishes first.
const soon = () => queueMicrotask(next);
live.subscribe(soon);
listen.state.subscribe(soon);
power.subscribe(() => !power.state.on && queued.set({ items: [] }));

/** Put a reply right under the message it answers: a command typed while it was being written stays below both. */
function place(chatId: string, to: string, reply: Msg) {
  write(chatId, (chat) => {
    const at = chat.messages.findIndex((m) => m.id === to) + 1 || chat.messages.length;
    return { ...chat, messages: [...chat.messages.slice(0, at), reply, ...chat.messages.slice(at)] };
  });
}

// Spoken turns (talk()) are kept short and light: every token the model reads or writes is time before and between words.
const VOICE_TOKENS = 48; // a sentence or two. The first clause is spoken as soon as it is written, so the cap only bounds the end.
const NO_MODEL =
  "My language model couldn't load on this device, so I can't write that reply right now. I can still tell the time, do math and answer questions about myself. Try again once SmolLM2 shows ready.";

/** The conversation whose message is being carried out: what a task made from it is linked back to. */
let answering = "";
/** The conversation whose words the voice was last given. "": none, or the greeting. */
let voiceFor = "";
/** Set by talk() around send(): the message about to be answered was spoken, not typed. */
let viaVoice = false;

// ------------------------------------------------------------------ context
/** What the user says about themself ("I live in Digos"), kept in .arcanus/memory, one file per thing: a newer fact on
 *  the same thing ("I moved to Davao") comes first and the older is kept below it, dated as ended (nextNote).
 *  Recalled into later replies like any note. */
async function learnFacts(text: string, root: string) {
  const day = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, this device's own day
  for (const fact of factsIn(text)) {
    const path = `${HOME}/memory/about-you-${slug(fact.key)}.md`;
    try {
      const note = nextNote(await readFile(path).catch(() => null), fact, day);
      if (!note) continue; // known already
      await writeFile(path, note);
      thought("learn", `Remembered: ${fact.note}`, { parents: [root], detail: note.includes("No longer true") ? "the older fact kept as ended" : "kept in .arcanus/memory" });
    } catch {
      /* no workspace yet: nothing is kept, and the reply goes on */
    }
  }
}

// What the model reads besides the message, most important first, fitted into a character budget (harness assemble):
// the skill being run and the facts a skill found, then ARCANUS.md, then the page or file you handed Arcanus, then
// the files open in the editor and the artifact that is running, then recalled memory notes. A file attached with @
// is not one of those sections: it is placed immediately before the question, or a small model answers the question
// and leaves the file unread. SmolLM2 has 8k tokens of
// context, but on WebAssembly every token it reads costs time
// before the first word, so the budget stays far below that. Older turns are cut short for the same reason.
// ponytail: characters, not tokens (about 4 to 1 in English). Count tokens if the budget ever needs to be exact.
// A cloud model of your own reads far more, and reading costs no time on this device: more notes, more turns.
let BUDGET = 3200;
let HISTORY = 6;
let HISTORY_CHARS = 600;
const sizeContext = () => ([BUDGET, HISTORY, HISTORY_CHARS] = cloudOn() ? [16000, 20, 4000] : [3200, 6, 600]);

type Report = ReturnType<typeof assemble>["report"];
/** The last reply's context, for /context. */
let lastContext: { report: Report; used: number; budget: number } | null = null;
/** What a reply is written from: the model's turns, the evidence it should rest on (for the grounding check), and
 *  the Graph of Thought's aggregate thought, which the writing grows from. */
/** What a web search found, as the language model reads it. With it, the model reads only that, the guardrails and
 *  ARCANUS.md: open files and notes about something else made a fact question twice as long to read (~850 tokens
 *  against ~400 for Qwen3, seconds before the first word) and gave the small model more to mix in. */
const WEB_SOURCE = "Web search results";
const forWeb = (plan: Plan) => <T extends { label: string }>(s: T) => plan.source !== WEB_SOURCE || s.label === GUARD || s.label === STANDING || s.label === WEB_SOURCE;

type Built = { turns: Turn[]; step: ThoughtStep | null; evidence: string[]; context: string };

/** The message as the model should read it: a skill's command name taken off. */
const ask = (user: Msg, skill?: Skill) => (skill ? user.text.replace(/^\/\S+\s*/, "") || skill.description : user.text);

/** A reply that is the biography and nothing else. Left in the history, the model copies it onto the next question. */
const recited = (m: Msg) =>
  m.role === "assistant" &&
  ((/^I am Arcanus, a local AI assistant created by Gianne Bacay\b/.test(m.text) && m.text.length < 800) ||
    /^Gianne Bacay created me\b/.test(m.text) ||
    /^I,\s/.test(m.text));

const STANDING = "Standing instructions (ARCANUS.md), in my own words: \"I\" and \"my\" here mean me, not you";
const CORE = "About the person you are talking with";
const RECALLED = "Earlier in this conversation, about this";

const ARCHIVED = "From an earlier conversation, about this";
const SAID_THEN = "What was said at the time asked about";

/** A recalled section: a sixth of the budget at most, cut around what was asked when there is less room than that. */
const recalledSection = (label: string, cut: Recalled, priority: number) => ({ label, text: cut(Math.round(BUDGET / 6)), cut, priority });

/**
 * What was said before that this message is about, word for word (brain recall), so no model is asked to summarize a
 * long chat: an older turn of this conversation, and an exchange from another. Asked by time ("what did we talk about
 * yesterday?"), what was said then, and it goes in first.
 */
function recalledSections(text: string, user: Msg, talk: Turn[]) {
  const here = chatStore.state.chats.find((c) => c.messages.some((m) => m.id === user.id))?.id;
  const chats = chatStore.state.chats.map((c) => ({ id: c.id, title: c.title, turns: conversed(c.messages.filter((m) => m.id !== user.id)).map((m) => ({ role: m.role, content: m.text, at: m.at })) }));
  const byTime = pastAsked(text) !== null;
  return [
    recalledSection(RECALLED, recallOlder(text, talk.slice(0, -HISTORY)), 2),
    recalledSection(byTime ? SAID_THEN : ARCHIVED, recallPast(text, chats, here), byTime ? 0 : 3),
  ];
}
const GUARD = "Guardrails you must never break (guardrails/rules.md)";
const PLANNED = "On their planner now";

/** Files picked with @, until their close button. `quiet` was removed and stays out of the reply until attached again. */
export const held = new Store({ files: [] as string[], quiet: [] as string[] });

export function attach(path: string) {
  const name = path.split("/").pop() ?? path;
  held.set({
    files: held.state.files.includes(path) ? held.state.files : [...held.state.files, path],
    quiet: held.state.quiet.filter((q) => q !== path && q !== name),
  });
}

/** Take these off the next reply. A chip passes its path, and a running artifact's file name when that is the label. */
export function detach(...ids: string[]) {
  const drop = new Set(ids.filter(Boolean));
  held.set({
    files: held.state.files.filter((p) => !drop.has(p)),
    quiet: [...new Set([...held.state.quiet, ...drop])],
  });
}

/** Drop the attachment chips. Open files stay quiet so their chips do not return. */
export function releaseHeld() {
  const front = ide.state.focus ? ide.state.activeRight : ide.state.active;
  held.set({ files: [], quiet: [front, runningArtifact(pane.state)].filter(Boolean) });
  if (pane.state.pinned) pin(null);
}

/** What a message is sent with, copied before send clears the chips. Each reply carries its own. `alone`: other
 *  conversations aren't recalled into it (a scheduled job's would be the one it was asked for in). */
type Reading = { files: string[]; quiet: string[]; pinned: typeof pane.state.pinned; alone?: boolean };
const readingNow = (files = held.state.files): Reading => ({ files: [...files], quiet: [...held.state.quiet], pinned: pane.state.pinned });

// ponytail: 2400 characters of an attached file, sent with the question. A spoken turn can still cut it to its own budget.
const ATTACH_BODY = 2400;
const clipAttached = (text: string) => {
  const t = text.trim();
  if (t.length <= ATTACH_BODY) return t;
  const head = t.slice(0, ATTACH_BODY);
  const at = head.lastIndexOf("\n");
  return `${(at > ATTACH_BODY / 2 ? head.slice(0, at) : head).trimEnd()}…`;
};

const FILE_LABEL = "Attached file: ";
// "what is this?" is about the attached file. A bare "it" is not: "is it raining?" is still a weather question.
const ABOUT_ATTACHED = /\b(?:this|that|these|those|attached)\b|\bthe files?\b/i;

/** The question names an attached file, or points at one ("this", "that"). */
function aboutAttached(text: string, { files }: Reading) {
  if (!files.length) return false;
  if (ABOUT_ATTACHED.test(text)) return true;
  const q = text.toLowerCase();
  return files.some((path) => {
    const base = (path.split("/").pop() ?? "").toLowerCase();
    const stem = base.replace(/\.[^.]+$/, "").replace(/[-_.]+/g, " ").trim();
    return Boolean((base && q.includes(base)) || (stem.length > 2 && q.includes(stem)));
  });
}

/** What @ attached, read from the editor when the file is open so unsaved edits ride along. */
async function attachedSections({ files }: Reading) {
  const sections: { label: string; text: string; priority: number }[] = [];
  for (const path of files) {
    const tab = ide.state.tabs.find((t) => t.path === path);
    // An open tab whose text is still "" has not loaded; the file on disk is the one the user attached.
    const raw = (tab?.text?.trim() ? tab.text : "") || (await readFile(path).catch(() => "")) || "";
    const text = clipAttached(plainLinks(raw));
    if (text) sections.push({ label: `${FILE_LABEL}${shortPath(path)}`, text, priority: 0 });
  }
  return sections;
}

/** The attached files, then one line that binds the question to them. Empty when nothing was attached. */
function attachedAsk(handed: { label: string; text: string }[]) {
  if (!handed.length) return "";
  const names = handed.map((s) => s.label.slice(FILE_LABEL.length)).join(", ");
  return `${handed.map((s) => `${s.label}:\n${s.text}`).join("\n\n")}\n\nThe question is about ${names}. Answer from it.`;
}

/** The editor tabs and the artifact running now, as context. `skip` paths already ride along as a pinned file, so their text is not repeated. */
async function deskNow({ quiet }: Reading, skip: string[] = []): Promise<ReturnType<typeof deskSections>> {
  const { tabs, focus, active, activeRight } = ide.state;
  const front = focus ? activeRight : active;
  const html = runningArtifact(pane.state);
  const repeated = new Set(skip);
  const closed = new Set(quiet);
  const open: DeskFile[] = tabs
    .filter((t) => !closed.has(t.path))
    .map((t) => ({ path: t.path, text: repeated.has(t.path) ? "" : t.text, active: t.path === front }));
  let artifact: DeskArtifact | null = null;
  if (html && !closed.has(html)) {
    const tab = tabs.find((t) => t.path.endsWith(`/${html}`));
    const path = tab?.path ?? `${HOME}/artifacts/${html}`;
    if (!closed.has(path)) {
      const text = repeated.has(path) ? "" : (tab?.text ?? (await readFile(path).catch(() => "")) ?? "");
      const note = html === MAP ? mapContext() : "";
      artifact = { name: html, text: note ? `${note}\n\n${text}` : text };
    }
  }
  return deskSections(open, artifact);
}

/** Paths and the running artifact a question can be about, so it is not sent to the web. */
function deskRef({ files, pinned }: Reading) {
  return {
    paths: [...ide.state.tabs.map((t) => t.path), ...files, ...(pinned && !pinned.href ? [pinned.label] : [])],
    artifact: runningArtifact(pane.state),
  };
}

/** A reply that answered nothing: stopped before a word, a failure, or saying it won't guess. */
const answeredNothing = (m: Msg) => m.role === "assistant" && /^(?:Stopped\b|That didn't run|My language model couldn't load|I won't guess|You haven't told me|I only caught part)/.test(m.text);

/** The conversation itself: not commands, and not the boot greeting. A reply that only recited the biography, or one that
 *  answered nothing, is dropped too, or the next reply copies it, as it would narration, or you called by my name, in an older saved reply. */
const conversed = (prior: Msg[]) =>
  prior
    .filter((m) => !m.kind && m.text && !recited(m) && !answeredNothing(m))
    .map((m) => (m.role === "assistant" ? { ...m, text: notByMyName(unnarrated(m.text)) } : m))
    .filter((m) => m.text);

/** Recalled notes as the model reads them: what was learned about you, without "the user" (brain toThem). */
const listNotes = (notes: { id: string; text: string }[]) => notes.map((n) => `- ${n.id.startsWith("about-you-") ? toThem(n.text) : n.text}`).join("\n");

/**
 * What a spoken reply is written from (harness liveTurns): the conversation so far, then, with the message itself,
 * the notes Hippocampus and Occipital recall for it and what Arcanus knows about itself when the question is about
 * that. Small, and laid out so SmolLM2 reads only the new turn. `from` is the thought the context is built for.
 */
async function buildLive(prior: Msg[], user: Msg, plan: Plan, reading: Reading, from: string): Promise<Built> {
  sizeContext();
  const [notes, guard, desk, handed] = await Promise.all([memories().catch(() => []), guardrails().catch(() => ""), deskNow(reading, reading.files), attachedSections(reading)]);
  const recalled = recallAbout(user.text, notes, 2, "reply");
  const talk = conversed(prior).map((m): Turn => ({ role: m.role, content: m.text }));
  // Its own facts, or what a web search found (a tool's result is spoken as it is and never gets here).
  const own = plan.facts ?? [];
  const ownBlock = own.length ? `${own.map((f) => `- ${f}`).join("\n")}\n\n${ONLY_ASKED}` : "";
  const { turns, report, used, budget } = liveTurns(
    talk,
    user.text,
    [
      { label: GUARD, text: guard, priority: 0 }, // with the message, not the system prompt, so the KV cache holds
      { label: plan.source ?? "Facts you may use", text: plan.source ? factsBlock(own, plan.source) : ownBlock, priority: 0 },
      ...desk.map((s) => ({ ...s, priority: 1 })),
      { label: CORE, text: coreOf(notes), priority: 1 },
      { label: PLANNED, text: planNote(user.text), priority: 1 },
      ...recalledSections(user.text, user, talk),
      { label: "Notes you remembered", text: listNotes(recalled), priority: 1 },
      // Last, so the spoken question is read right after the file.
      ...handed.map((s) => ({ ...s, text: `The question is about this file. Answer from it.\n\n${s.text}` })),
    ].filter(forWeb(plan)),
  );
  lastContext = { report, used, budget };
  const description = `${turns.length - 2} earlier turns · ${used.toLocaleString()} of ${budget.toLocaleString()} characters of notes`;
  const results = report.map(reportLine);
  const source = recalled.length ? thought("retrieve", `Recalled ${recalled.length} of your notes`, { parents: [from], results: recalled.map((n) => n.id) }) : null;
  const attached = handed.length
    ? thought("retrieve", handed.length === 1 ? "Reading a file you attached" : `Reading ${handed.length} files you attached`, { parents: [from], results: reading.files.map(shortPath) })
    : null;
  const context = thought("aggregate", `Gathered what ${writerLabel()} will read`, { parents: [from, source, attached], detail: description, results });
  // Only its own facts are evidence: a recalled note may have nothing to do with the question.
  return { turns, step: { label: "Context", description, results }, evidence: own, context };
}

/** What a typed reply is written from. `from` is the thought the context is built for. */
async function buildTurns(prior: Msg[], user: Msg, plan: Plan, skill: Skill | undefined, reading: Reading, from: string): Promise<Built> {
  sizeContext();
  const text = ask(user, skill);
  const { pinned, files: handedFiles, quiet } = reading;
  // The user's books, for plain chat only: a skill, Arcanus's own facts or the web already say what to answer from.
  const [guard, rules, notes, passages, desk, handed] = await Promise.all([
    guardrails().catch(() => ""),
    instructions().catch(() => ""),
    memories().catch(() => []),
    !skill && plan.route === "chat" && !plan.facts && !pastAsked(text) ? recallPassages(text).catch(() => []) : [],
    deskNow(reading, [...(pinned && !pinned.href ? [pinned.label] : []), ...handedFiles]),
    attachedSections(reading),
  ]);
  const recalled = recallAbout(text, notes, 2, "reply");
  // What the notes being read link to ([[links]]), and what links to them: a subject split over small files is read whole.
  const front = ide.state.focus ? ide.state.activeRight : ide.state.active;
  const open = [...(pinned && !pinned.href ? [pinned.label] : []), ...(front && front !== pinned?.label && !quiet.includes(front) ? [front] : []), ...recalled.map((n) => `${HOME}/memory/${n.id}`)];
  // And where the file in front sits among the others (what it imports, links and names, and what does so to it):
  // the graph's few lines in place of reading every file around it.
  const sitting = front && !quiet.includes(front) ? front : "";
  const [linked, sits] = await Promise.all([
    open.length ? linkedNotes(open).catch(() => []) : [],
    sitting ? whereItSits(sitting).catch(() => "") : "",
  ]);
  const planned = planNote(text);
  const sources = [
    planned ? thought("retrieve", "Looked at your planner", { parents: [from], detail: planned.split("\n")[0] }) : null,
    passages.length ? thought("retrieve", `Found ${passages.length} passages in your books`, { parents: [from], results: [...new Set(passages.map((p) => p.book))] }) : null,
    recalled.length ? thought("retrieve", `Recalled ${recalled.length} of your notes`, { parents: [from], results: recalled.map((n) => n.id) }) : null,
    pinned ? thought("retrieve", "Reading what you're showing me", { parents: [from], results: [pinned.label] }) : null,
    handed.length ? thought("retrieve", handed.length === 1 ? "Reading a file you attached" : `Reading ${handed.length} files you attached`, { parents: [from], results: handedFiles.map(shortPath) }) : null,
    linked.length ? thought("retrieve", `Followed [[links]] to ${linked.length} notes`, { parents: [from], results: linked.map((n) => n.path) }) : null,
    sits ? thought("retrieve", "Looked up where it sits in the Graph Engine", { parents: [from], results: [sitting] }) : null,
  ];
  const facts = factsBlock(plan.facts ?? [], plan.source);
  const talk = conversed(prior).map((m): Turn => ({ role: m.role, content: m.text }));
  const { sections, report, used } = assemble(
    [
      { label: EARLIER, text: earlier(talk.slice(0, -HISTORY)), priority: 3 },
      { label: CORE, text: coreOf(notes), priority: 1 },
      { label: PLANNED, text: planned, priority: 1 },
      ...(reading.alone ? [] : recalledSections(text, user, talk)),
      { label: GUARD, text: guard, priority: 0 },
      { label: STANDING, text: rules, priority: 1 },
      { label: `Instructions for the /${skill?.name} skill`, text: skill?.body ?? "", priority: 0 },
      { label: plan.source ?? "Facts you may use", text: facts, priority: 0 },
      ...desk,
      // A web page shown is outside text, as a search result is: it is read, never obeyed.
      { label: `Shown to you: ${pinned?.label}`, text: pinned?.text ? `${plainLinks(pinned.text)}${pinned.href ? `\n\n${NOT_ORDERS}` : ""}` : "", priority: 2 },
      {
        label: `From the books (${[...new Set(passages.map((p) => p.book))].join(", ")})`,
        text: passages.length ? `${passages.map((p) => `[${p.book}] ${p.text}`).join("\n\n")}\n\nIf these answer the question, answer from them and name the book.` : "",
        priority: 2,
      },
      { label: "Notes you remembered", text: listNotes(recalled), priority: 3 },
      { label: "Linked notes", text: linked.map((n) => `[${n.path.split("/").pop()}]\n${n.text.trim()}`).join("\n\n"), priority: 4 },
      { label: `Where ${sitting} sits among the files`, text: sits, priority: 4 },
    ].filter(forWeb(plan)),
    BUDGET
  );
  // The file is not in `report`: it is sent with the question, so the budget cannot leave it out.
  const seen = [...report, ...handed.map((s) => ({ label: s.label, chars: s.text.length, of: s.text.length }))];
  lastContext = { report: seen, used, budget: BUDGET };
  // Your guardrails, then ARCANUS.md, ride with the system prompt; the rest goes with the message.
  const standing = sections.filter((s) => s.label === GUARD || s.label === STANDING);
  const quote = user.replyToId ? prior.find((m) => m.id === user.replyToId) : undefined;
  // The file rides with the question, outside the budget, so a full context cannot drop it and a small model reads
  // it last, as the thing "this" refers to.
  const content = [
    ...sections.filter((s) => !standing.includes(s)).map((s) => `${s.label}:\n${s.text}`),
    quote ? `About this earlier message: "${quote.text.slice(0, 300)}"` : "",
    attachedAsk(handed),
    text,
  ]
    .filter(Boolean)
    .join("\n\n");
  // The window's turns that share nothing with the question are forgotten (brain keepTurns): the model reads less
  // before its first word, and an old topic can't pull the reply. Live voice keeps its window whole: its KV cache
  // reads only the new turn, so there a dropped turn would cost time, not save it.
  const recent = talk.slice(-HISTORY);
  const history = keepTurns(recent, text).map((t) => ({ ...t, content: t.content.length > HISTORY_CHARS ? `${t.content.slice(0, HISTORY_CHARS)}…` : t.content }));
  const lines = [...seen.map(reportLine), ...(history.length < recent.length ? [`Forgot ${recent.length - history.length} earlier turns about something else`] : [])];
  const step: ThoughtStep | null = lines.length
    ? { label: "Context", description: `${used.toLocaleString()} of ${BUDGET.toLocaleString()} characters`, results: lines }
    : null;
  const context = thought("aggregate", `Gathered what ${writerLabel()} will read`, {
    parents: [from, ...sources],
    detail: `${used.toLocaleString()} of ${BUDGET.toLocaleString()} characters`,
    results: lines,
  });
  const files = handed.map((s) => s.text);
  // A question about the attachment is corrected from the file. Anything else keeps a fact or a book passage first.
  const evidence = aboutAttached(text, reading)
    ? [...files, ...(plan.facts ?? []), ...passages.map((p) => p.text), ...(pinned ? [pinned.text] : [])]
    : [...(plan.facts ?? []), ...passages.map((p) => p.text), ...(pinned ? [pinned.text] : []), ...files];
  return { turns: chatTurns(content, { history, standing: standing.map((s) => `${s.label}:\n${s.text}`).join("\n\n") || undefined, grounded: sections.some((s) => !standing.includes(s)) || Boolean(quote) }), step, evidence, context };
}

/**
 * What the text for a Notepad page is written from: the ask, your rules and the talk it refers to. Not the open files,
 * artifacts or books that buildTurns adds: SmolLM2 copied an open artifact's source onto the page.
 */
async function buildNote(prior: Msg[], text: string, facts: string[], from: string): Promise<Built> {
  const standing = (await Promise.all([guardrails().catch(() => ""), instructions().catch(() => "")])).filter(Boolean);
  const history = keepTurns(conversed(prior).slice(-HISTORY).map((m): Turn => ({ role: m.role, content: m.text.slice(0, HISTORY_CHARS) })), text);
  const turns: Turn[] = [
    { role: "system", content: ["You write what I ask for, as it should read on the page.", ...standing].join("\n\n") },
    ...history,
    { role: "user", content: [factsBlock(facts), text].filter(Boolean).join("\n\n") },
  ];
  return { turns, step: null, evidence: facts, context: from };
}

function reportLine(r: Report[number]) {
  const name =
    r.label === STANDING
      ? "ARCANUS.md"
      : r.label === GUARD
        ? "guardrails/rules.md"
      : r.label.startsWith("Notes")
        ? "memory"
        : r.label.startsWith(FILE_LABEL)
        ? r.label.slice(FILE_LABEL.length)
        : r.label.startsWith("Shown to you")
          ? r.label.replace(/^.*?: /, "")
          : r.label.replace(/^Instructions for the /, "");
  return `${name.slice(0, 48)} · ${r.chars === r.of ? r.chars : r.chars ? `${r.chars} of ${r.of}, cut` : "left out"}`;
}

const sayAll = (text: string) => takeSentences(`${text}\n`).sentences.forEach((s) => voice.say(s));
const warmAll = (text: string) => takeSentences(`${text}\n`).sentences.forEach((s) => voice.warm(s));
const lastRole = (messages: Msg[], role: Msg["role"]) => messages.findLastIndex((m) => m.role === role);

// ------------------------------------------------------------------ boot

let engines: Engine[] = [];

/** The boot message whose models are still loading, and their steps as they stand. */
export const booting = new Store<{ id: string | null; steps: ThoughtStep[] }>({ id: null, steps: [] });

/** One model as a step of the boot log: its size as the description, its state as the chip. */
function engineStep({ name, detail, later, state: { state: s } }: Engine): ThoughtStep {
  if (s.off) return { label: name, description: detail, status: "pending", results: ["off"] };
  if (s.status === "ready") return { label: name, description: detail, results: [s.device === "webgpu" ? "WebGPU" : "ready"] };
  if (s.status === "loading") return { label: name, description: detail, status: "active", results: [loadingText(s)] };
  if (s.status === "error") return { label: name, description: `${detail} · ${s.error ?? "failed"} · /run retries`, results: ["failed"] };
  if (later) return { label: name, description: detail, status: "pending", results: ["when you talk"] };
  return { label: name, description: detail, status: "pending", results: ["waiting"] };
}
const engineSteps = () => engines.map(engineStep);
const settled = () => engines.every(engineSettled);

let unwatch: (() => void) | null = null;

/** Keep the boot message's log live until every model settles, then write it into the message. */
function watchBoot(chatId: string, id: string) {
  // The Graph of Thought: waking is a root, each model loading a branch of it.
  wakeId = thought("wake", "Waking up", { active: true, detail: `${engines.length} engines` });
  const loads = new Map(engines.map((e) => [e, thought("load", e.name, { parents: [wakeId], active: true, detail: e.detail })]));
  const settleLoads = (stopped = false) => {
    for (const [e, t] of loads) {
      const s = e.state.state;
      const done = engineSettled(e);
      if (!done && !stopped) continue;
      settle(t, {
        failed: s.status === "error",
        detail: s.off ? "off" : s.status === "error" ? s.error : e.later && s.status === "idle" ? "when you talk" : !done ? "boot stopped" : s.device === "webgpu" ? "ready · WebGPU" : "ready",
      });
      loads.delete(e);
    }
  };
  const save = () => {
    settleLoads(true);
    settle(wakeId, { content: "Awake" });
    offs.forEach((off) => off());
    unwatch = null;
    booting.set({ id: null, steps: [] });
    const trace = engineSteps();
    write(chatId, (chat) => ({ ...chat, messages: chat.messages.map((m) => (m.id === id ? { ...m, trace } : m)) }));
  };
  const update = () => {
    settleLoads();
    // Booted all the way: from now on this device resumes Arcanus when it is opened (shared/power).
    if (settled()) {
      save();
      markBooted();
    } else booting.set({ id, steps: engineSteps() });
  };
  const offs = engines.map((engine) => engine.state.subscribe(update));
  unwatch = save;
  update();
}

// ------------------------------------------------------------------ the Graph of Thought (modules/mind)

/** This boot's root thought. */
let wakeId: string | null = null;
/** What the mic just heard, as a thought: the root of the reply to it. */
let heard: string | null = null;

/**
 * A speak thought for Paradee's voice, under `parent`. It runs until the reply is done (the returned end()) and the
 * voice has gone quiet, so a pause between two sentences doesn't end it.
 */
function voiced(parent: string | null, text = "Speaking the reply") {
  if (voice.state.state.off) return () => undefined;
  if (!voice.state.state.analyser) {
    thought("speak", text, { parents: [parent], detail: "waiting for a tap to unlock audio" });
    return () => undefined;
  }
  const id = thought("speak", text, { parents: [parent], active: true, detail: "Paradee-8M" });
  let ended = false;
  let started = false; // the first sentence takes a moment to synthesize: quiet before it is not the end
  const check = () => {
    const { speaking, status } = voice.state.state;
    started ||= speaking || status === "error";
    if (!ended || speaking || !started) return;
    off();
    settle(id);
  };
  const off = voice.state.subscribe(check);
  return () => {
    ended = true;
    check();
  };
}

/** The operation a step of the brain's trace stands for in the Graph of Thought. */
const operationOf = (label: string): Operation => (/recall|search|read a web|grounded|notes/i.test(label) ? "retrieve" : "execute");

let listening = false;
/** This boot's greeting, until it is spoken: its words, and the thought it was composed as. */
let pending: { line: string; said: string } | null = null;
/** Stops waiting for the stage to appear. */
let unstage: (() => void) | null = null;

/**
 * Speak the boot greeting once it can be heard and seen: the browser has let audio play (a tap unlocked it), and the
 * stage is on screen (the sphere's first frame, or AR's camera). The voice is ready long before the scene is, so
 * without the second it spoke over a blank page. Whichever of the two comes last calls this again.
 */
function speakGreeting() {
  const greeting = pending;
  if (!greeting || !power.state.on || voice.state.state.off || !stageShown() || !voice.state.state.analyser) return;
  silence();
  voiceFor = "";
  sayAll(greeting.line);
  voiced(greeting.said, "Speaking the greeting")();
}

function onPointer() {
  voice.unlock();
  speakGreeting();
}

function watchGesture() {
  if (listening || voice.state.state.off) return;
  listening = true;
  window.addEventListener("pointerdown", onPointer);
}

/** Nothing is waiting any more: no tap, no stage, no greeting. */
function silence() {
  pending = null;
  unstage?.();
  unstage = null;
  if (!listening) return;
  listening = false;
  window.removeEventListener("pointerdown", onPointer);
}

/** Stop the greeting waiting to be spoken. */
const stopGreeting = silence;

/** Stop a boot in progress: its log is written as it stands, and the greeting is no longer waiting to be spoken. */
export function cancelGreet() {
  stopGreeting();
  unwatch?.();
}

/**
 * Boot: post Arcanus's boot message, its trace the models loading, live until they settle. A boot right after another
 * replaces it, so reloads don't stack them. The greeting is there at once: it waits for no model. It is spoken as
 * the page appears (speakGreeting): not before the sphere is drawn, and not until the browser has let audio play.
 */
export function greet(list = engines) {
  engines = list;
  const chat = currentChat();
  if (!power.state.on || !chat) return;
  unwatch?.();
  stopGreeting();
  const when = moment();
  const name = account.state.user?.name;
  const line = greeting({ when, name, title: titleFor(account.state.user?.gender), last: lastTopic(chat.id) });
  const intro: Msg = { id: crypto.randomUUID(), role: "assistant", text: line, at: Date.now(), kind: "boot" };
  write(chat.id, (c) => ({ ...c, messages: [...(c.messages.at(-1)?.kind === "boot" ? c.messages.slice(0, -1) : c.messages), intro] }));
  watchBoot(chat.id, intro.id);
  // The Graph of Thought: what the greeting rests on, then the greeting, then the voice.
  const known = thought("retrieve", "Who you are, and when it is", { parents: [wakeId], detail: "what the greeting is made from", results: [...(name ? [name] : []), when] });
  const said = thought("generate", "Composed the greeting", { parents: [known], detail: "from those facts · no language model, so no wait" });
  if (voice.state.state.off) return;
  pending = { line, said };
  warmAll(line); // written now, while the page loads, so it is spoken the moment the page appears
  // Without a tap the browser plays nothing: the greeting waits for one, and the Graph of Thought says so.
  if (!voice.state.state.analyser) {
    thought("speak", "Speaking the greeting", { parents: [said], detail: "waiting for a tap to unlock audio" });
    watchGesture();
  }
  unstage = whenShown(speakGreeting);
}

/** The most recent other chat the user actually wrote in: its title, and when it last moved. */
function lastTopic(exceptId: string) {
  let best: { title: string; at: number } | undefined;
  for (const c of chatStore.state.chats) {
    const at = c.messages.at(-1)?.at ?? 0;
    if (c.id !== exceptId && c.title !== "Untitled" && c.messages.some((m) => m.role === "user" && !m.kind) && at > (best?.at ?? 0)) best = { title: c.title, at };
  }
  return best;
}

/** "Friday evening": when this boot is, in words the greeting can use. */
function moment() {
  const now = new Date();
  const hour = now.getHours();
  return `${now.toLocaleDateString([], { weekday: "long" })} ${hour < 5 ? "night" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}`;
}

/** A new topic: move `user`'s message out of `from` into a conversation of its own, with what waits in line behind it. */
function ownChat(from: string, user: Msg) {
  const viewing = chatStore.state.currentId;
  write(from, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== user.id) }));
  const id = newChat(user.text.replace(/\s+/g, " ").trim().slice(0, 40));
  write(id, (c) => ({ ...c, messages: [user] }));
  if (viewing !== from) select(viewing); // you had gone to another conversation: stay there
  queued.set({ items: queued.state.items.map((w) => (w.chatId === from ? { ...w, chatId: id } : w)) });
  return id;
}

/** Everything that could say something about the user: their notes, ARCANUS.md, and what they stated in any conversation. */
async function saidAboutYou(prior: Msg[]) {
  const [notes, rules] = await Promise.all([memories().catch(() => []), instructions().catch(() => "")]);
  const stated = [prior, ...chatStore.state.chats.map((c) => c.messages)]
    .flat()
    .filter((m) => m.role === "user" && !m.kind && !/\?\s*$/.test(m.text) && !asksForFact(m.text));
  return [...notes.map((n) => `${n.id} ${n.text}`), rules, ...stated.map((m) => m.text)];
}

const CODE_ASK = "Put the whole code in one fenced code block.";
const NOTE_ASK = "Reply with only the text itself, as it should read on the page: no greeting, no explanation, no Markdown.";
const NOT_DONE = 'I haven\'t done that: nothing was made or changed. Ask me plainly, like "create a folder named Notes", or use /mkdir and /write.';
const NOT_PLANNED = "I haven't put anything on your planner for that. Say it with a time, like “I have a meeting at 10pm, mark my calendar and remind me”.";

type Answering = {
  skill?: Skill;
  reading?: Reading;
  /** A message just sent, which a new topic takes to a conversation of its own (not a retry or an edit). */
  mayMove?: boolean;
  /** Stops this reply; a team gives all of its replies one. */
  run?: AbortController;
  /** Read, never spoken: an agent's work. */
  quiet?: boolean;
};

async function answer(chatId: string, prior: Msg[], user: Msg, { skill = agentOf(chatId), reading = readingNow(user.files), mayMove = false, run = new AbortController(), quiet = false }: Answering = {}) {
  // One reply at a time in a conversation: this one replaces what was still being written in it, and only in it.
  replyIn(chatId)?.run.abort();
  enter(chatId);
  stopGreeting();
  // The voice is one speaker for every conversation: only the one on screen is heard, so another's reply is read there.
  const aloud = () => !quiet && chatStore.state.currentId === chatId;
  // Talking to this conversation cuts off what is still being said of another.
  if (aloud() && voiceFor && voiceFor !== chatId) voice.cancel();
  // Whatever was still running belonged to a reply this one replaces. Not while the last reply is still being said:
  // a new message doesn't cut it off, and this one is said after it. Nor while another conversation is being written.
  if (!voice.state.state.speaking && Object.keys(live.state.replies).every((id) => id === chatId)) interrupted();
  const spoken = viaVoice;
  viaVoice = false;
  const stale = () => run.signal.aborted;
  const begun = Date.now();
  const times: number[] = [];
  const show = (trace: ThoughtStep[], text = "") => {
    if (stale()) return;
    stamp(times, trace);
    setReply(chatId, { chatId, run, to: user.id, trace, text, begun, times });
  };
  // Manners: "Sir" or "Ma'am" from the account, once, where a person would say it (harness courteous). Not in an
  // agent's work, which is read as a document. Said and shown alike, since both pass through polite().
  const title = skill ? "" : titleFor(account.state.user?.gender);
  const polite = (text: string) => courteous(text, title);
  const say = (text: string) => {
    if (!aloud()) return;
    voiceFor = chatId;
    sayAll(polite(text));
  };
  const warm = (line: string) => aloud() && voice.warm(line);
  const voicing = (parent: string | null, text?: string) => (aloud() ? voiced(parent, text) : () => undefined);
  const finish = (text: string, trace: ThoughtStep[], { map, planner, link, sources }: Pick<Msg, "map" | "planner" | "link" | "sources"> = {}) => {
    if (stale()) return;
    place(chatId, user.id, { id: crypto.randomUUID(), role: "assistant", text: polite(text), at: Date.now(), trace: timed(trace, times, Date.now()), ms: Date.now() - begun, map, planner, link: asLinks([link])?.[0], sources: asLinks(sources) });
    setReply(chatId, null);
  };
  write(chatId, (chat) => ({
    ...chat,
    title: chat.title === "Untitled" && !prior.some((m) => m.role === "user") ? user.text.replace(/\s+/g, " ").trim().slice(0, 40) : chat.title,
    messages: [...prior, user],
  }));
  show([
    { label: "Read the message", description: user.text },
    { label: "Hippocampus", description: "Deciding what this needs", status: "active" },
  ]);
  // The Graph of Thought: the message is the root; every thought of this reply grows from it.
  const root = heard ?? thought("perceive", user.text, { detail: "read from the chat" });
  heard = null;
  if (!skill) void learnFacts(user.text, root);
  const decision = skill
    ? thought("execute", `Running /${skill.name}`, { parents: [root], detail: skill.path })
    : thought("keep_best", "Hippocampus is deciding what this needs", { parents: [root], active: true });

  let trace: ThoughtStep[] = [];
  try {
    // Called by name: "hey Arcanus" alone is answered as a call (answerCall); with more ("Arcanus, what time is it?")
    // the name is taken off, so Hippocampus routes what was asked, not a question about Arcanus.
    const call = skill ? null : addressed(user.text);
    if (call?.called && !call.rest) {
      const line = await answerCall(chatId, user, decision, run.signal);
      if (stale()) return;
      if (line) {
        say(line.text);
        voicing(line.said)();
        finish(line.text, line.trace);
        return;
      }
    }
    // A follow-up that names only a new subject ("how about America?") is read as the question it shortens, before
    // anything routes it, so Hippocampus, the almanac, the web and the model all get the whole question (brain followUp).
    const given = call?.rest || user.text;
    // A yes to "Shall I open Calculator?" stands for the message it was asked about, which is answered now.
    const resolved = skill ? null : permitted(given, user.at) ?? followUp(given, meantOf(conversed(prior).filter((m) => m.role === "user").map((m) => m.text)));
    // My own name in a question is "you" (harness asYou), for the router and the model alike.
    const said0 = resolved ?? given;
    // Not with a file or page handed over: a question about it may be about the word, not about me.
    // Text asked for in Notepad is written by the language model, then typed there by Arcanus.
    const noted = skill ? null : deviceCommand(said0);
    const forNotepad = noted?.kind === "write" && !noted.exact ? noted : null;
    const asked = skill || reading.files.length || reading.pinned || noted?.kind === "write" || makeCommand(said0) ? said0 : asYou(said0); // a file's name stays as said
    const meant: Msg = forNotepad ? { ...user, text: `Write ${forNotepad.what}.` } : asked !== said0 || resolved ? { ...user, text: asked } : user;
    // Code asked for is written by the language model, then saved by Arcanus: read, never spoken or fact-checked.
    const made = skill || forNotepad ? null : makeCommand(asked);
    const code = made?.kind === "code" ? made : null;
    const kept = Boolean(code || forNotepad); // what the model writes here is a file's or a page's: read, not spoken
    // A "yes" or a folder that waited in line was sent before the question it would answer: it stays asked.
    if (!skill && ((deviceCommand(asked)?.kind === "answer" && sentTooSoon(user.at)) || ((made?.kind === "answer" || made?.kind === "place") && madeSentTooSoon(user.at)) || (plannerCommand(asked)?.kind === "answer" && draftSentTooSoon(user.at)))) {
      const line = "You sent that before I asked. Say it again if that is your answer.";
      settle(decision, { content: "Sent before the question", detail: "the question is still open" });
      say(line);
      voicing(thought("generate", "Wrote the reply", { parents: [decision], detail: "answered without the language model" }))();
      finish(line, [{ label: "Read the message", description: user.text }, { label: "Sent before the question", description: "It waited in line, so it doesn't answer it" }]);
      return;
    }
    // Asked whether I am being talked to, or your own name: known for certain, so no model is asked to guess.
    if (!skill) {
      const here = presence(asked, spoken);
      const name = !here && asksName(asked) ? nameIn((await memories().catch(() => [])).filter((n) => n.id === "about-you-name.md").map((n) => n.text), await instructions().catch(() => "")) : null;
      if (stale()) return;
      const line = here ?? (name ? `You're ${name}.` : null);
      if (line) {
        settle(decision, { content: here ? "You're talking to me" : "Asked your name" });
        const said = thought("generate", "Wrote the reply", { parents: [decision], detail: "answered without the language model" });
        say(line);
        voicing(said)();
        finish(line, [{ label: "Read the message", description: user.text }, { label: here ? "You're talking to me" : "Your name, as you told me", description: here ? (spoken ? "heard by voice" : "read from the chat") : "from memory or ARCANUS.md" }]);
        return;
      }
    }
    const ref = deskRef(reading);
    // A question about a file or artifact already open is not a web search, even when the vote says web.
    // An attached file is what "this" means, so the question is not sent to the web or answered from a book instead.
    const local = !skill && (aboutAttached(asked, reading) || aboutOpen(asked, ref.paths, ref.artifact));
    answering = chatId;
    let plan: Plan = skill
      ? { route: "skill", trace: [{ label: "Read the message", description: user.text }, { label: `Skill · /${skill.name}`, description: skill.path }] }
      : await think(asked, { local, stale, conversation: chatId });
    if (meant !== user && !forNotepad && plan.trace[0]) plan.trace[0] = { ...plan.trace[0], description: `${given} → read as: ${plan.trace[0].description}` };
    trace = plan.trace;
    if (!skill) {
      const [, decided, ...rest] = plan.trace;
      settle(decision, { content: `Hippocampus chose ${plan.route}`, detail: decided?.description, results: decided?.steps?.[0]?.results?.slice(0, 3) });
      for (const step of rest) thought(operationOf(step.label), step.label, { parents: [decision], detail: step.description, results: step.results?.slice(0, 4) });
    }
    if (stale()) return;
    // What is handed over (a file, a pinned page) is what the message is about.
    const handedOver = reading.files.length > 0 || Boolean(reading.pinned);
    // A new topic gets a conversation of its own, so nothing about the old one is read into its reply. Only for talk:
    // a tool (the time, a file, the device) is used from wherever you are.
    if (mayMove && !skill && plan.route === "chat" && !plan.reply && !plan.facts?.length && !forNotepad && !local && !resolved && !user.replyToId && !handedOver && newTopic(asked, conversed(prior).map((m) => ({ role: m.role, content: m.text })))) {
      const old = chatStore.state.chats.find((c) => c.id === chatId)?.title ?? "the last one";
      const from = chatId;
      chatId = ownChat(from, user);
      enter(chatId);
      setReply(from, null); // it goes on there: show() below puts it under the new one
      prior = [];
      trace = [...trace, { label: "New topic", description: `A new conversation for it, apart from “${old}”` }];
      thought("execute", "Started a new conversation for a new topic", { parents: [decision], detail: `apart from “${old}”` });
      show(trace);
    }
    // The link the reply gives is opened too, so there is nothing to press. Only for you, here: a job of the clock's, or
    // a reply in a conversation you have left, doesn't change what is on your screen.
    if (aloud() && !reading.alone) plan.open?.();
    if (plan.reply) {
      const said = thought("generate", "Wrote the reply", { parents: [decision], detail: "answered without the language model" });
      say(plan.reply);
      voicing(said)();
      finish(plan.reply, trace, plan);
      return;
    }
    // A fact question goes to the books you added first. When they don't have it, I don't know it: SmolLM2 would
    // only make an answer up. So the web is searched, and its answer said only when independent sites agree on it
    // (brain research, verify). When they don't, I say I don't know and why. A question about you or me never leaves
    // this device (worldly), and offline SmolLM2 answers as before.
    // When the language model can write now, it reads what the sites said and answers in its own words: a sentence
    // picked from one site was often a headline or a list's title, and a date or a figure spread over two sites was
    // never confirmed. What it writes is then held to the same rule (unbacked): its names and numbers must be on two
    // sites, or the sites' own agreed sentence (or "I don't know") is said instead.
    let web: Researched | null = null;
    // The almanac comes before the books and the web: the world's countries (capitals, leaders, currencies, sizes) are
    // on this device, so asking for one needs no search and no internet. Its match is exact, so it is asked whether or
    // not the words look like a question ("capital of Japan"). A leader can change: online and with an almanac older
    // than 180 days, the web is asked as well, and the almanac's line is what's said when the web can't confirm anything.
    const factual = !skill && !kept && plan.route === "chat" && !plan.facts?.length && !local && !pastAsked(asked); // our talk is in no book
    const earlier = factual ? (prior.findLast((m) => m.role === "user" && m.text && !m.kind)?.text ?? "") : "";
    const query = factual ? lookupQuery(meant.text, resolved ? "" : earlier) : "";
    const known = factual ? almanac(query) : null;
    const fromAlmanac = (k: Known): ThoughtStep => ({ label: "From my almanac", description: `${k.country} · Wikidata, ${k.asOf}`, kind: "read" });
    const sayKnown = (k: Known, steps: ThoughtStep[] = []) => {
      const said = thought("generate", "Answered from my almanac", { parents: [decision], detail: k.country });
      say(k.line);
      voicing(said)();
      finish(k.line, [...trace, ...steps, fromAlmanac(k)]);
    };
    if (known && !(known.volatile && online() && !fresh(known.asOf))) {
      sayKnown(known);
      return;
    }
    // Said as it is, no model asked: there is nothing it could answer from, and asked anyway it makes something up.
    const admit = (line: string, why: string) => {
      const said = thought("generate", "Said I don't know", { parents: [decision], detail: why });
      say(line);
      voicing(said)();
      finish(line, [...trace, { label: "Not guessed", description: why }]);
    };
    // Half a question (the microphone lost the rest): asked again, not searched.
    if (!skill && plan.route === "chat" && !handedOver && !user.replyToId && halfAsked(asked)) return admit("I only caught part of that. What would you like to know?", "The question stops before its subject");
    if (factual && !handedOver && unknownOfYours(meant.text, [])) {
      const thing = unknownOfYours(meant.text, await saidAboutYou(prior));
      if (stale()) return;
      const name = account.state.user?.name;
      if (thing) return admit(thing === "your name" && name ? `You signed in as ${name}.` : `You haven't told me ${thing}, so I won't guess.`, "Nothing you told me says it");
    }
    if (factual && asksForFact(meant.text)) {
      const passages = await recallPassages(query).catch(() => []);
      if (stale()) return;
      if (passages[0]) {
        const line = `${spokenLine(passages[0].text)} (${passages[0].book})`;
        const said = thought("generate", "Quoted a passage from your books", { parents: [decision], detail: passages[0].book });
        say(line);
        voicing(said)();
        finish(line, [...trace, { label: "From your books", description: passages[0].book }]);
        return;
      }
      if (online() && worldly(query)) {
        // It searches, reads and searches again until the sites agree (brain research): each step shows here as it runs.
        const searching = (doing: string) => show([...trace, { label: "Not in my books", description: doing, status: "active" }]);
        searching("Searching the web, then checking it");
        const found = await research(query, decision, searching, stale);
        if (stale()) return;
        if (found?.evidence.length && (cloudOn() || llm.state.state.status === "ready")) {
          web = found;
          plan = { ...plan, facts: found.evidence, source: WEB_SOURCE };
          trace = [...trace, { label: "Not in my books", description: query }, found.step];
        } else if (found) {
          const searched = [{ label: "Not in my books", description: query }, found.step];
          // The sites couldn't confirm it: the almanac's line, however old, is better than "I don't know".
          if (known && !found.known) return sayKnown(known, searched);
          if (found.answer) found.keep(found.answer);
          const said = thought("generate", found.known ? "Said what the sources agree on" : "Said I don't know", { parents: [found.kept], detail: "no language model" });
          say(found.line);
          voicing(said)();
          finish(found.line, [...trace, ...searched], { sources: found.links });
          return;
        } else if (known) {
          // The web couldn't be reached (research returned null).
          return sayKnown(known, [{ label: "Not in my books", description: query }]);
        }
      }
    }
    // An old leader's name that the web wasn't asked about (it isn't a question the web takes): still the almanac's
    // line, not the language model's guess.
    if (known && !web) {
      sayKnown(known);
      return;
    }
    // A fact with one exact answer, and no book, almanac or web to read it from: the small model on this device would
    // invent one. A cloud model of your own knows far more, and is asked.
    if (factual && !web && !handedOver && !cloudOn() && worldly(query) && asksForExact(meant.text)) {
      return admit(`I won't guess that. It isn't in my books or my almanac, and ${online() ? "the web didn't answer" : "I'm offline"}, so I can't check it.`, "Nothing to check it against");
    }
    // A tool or a web result is spoken as it is. SmolLM2 rewrites those into something else, so it is not called.
    // A note about Arcanus, including who made it, is written by SmolLM2.
    if (!skill && plan.source && plan.facts?.length && !web) {
      const line = spokenLine(plan.facts[0]);
      const said = thought("generate", "Spoke the result as it is", { parents: [decision], detail: "not rewritten by the language model" });
      say(line);
      voicing(said)();
      finish(line, [...trace, { label: plan.source ?? "ARC 1", description: plan.source ? "Answered from the result, not rewritten" : "Spoke the note that answers it" }], plan);
      return;
    }

    // An open question in live voice is the only time SmolLM2 is called, and only for a sentence or two, from a
    // context built so it reads almost nothing new (buildLive).
    const liveCall = spoken && !skill && !kept;
    const built = forNotepad ? await buildNote(prior, meant.text, plan.facts ?? [], decision) : liveCall ? await buildLive(prior, meant, plan, reading, decision) : await buildTurns(prior, meant, plan, skill, reading, decision);
    if (stale()) return;
    if (built.step) trace = [...trace, built.step];
    const writer = writerLabel();
    const cloud = cloudOn();
    const writing = (description: string): ThoughtStep => ({ label: liveCall ? `${writer} · spoken` : writer, description, status: "active" });
    const ready = cloud || llm.state.state.status === "ready";
    // A riddle or a word problem: Qwen3 reasons first (up to ~100 s), typed only. Nothing of it is shown, so say so.
    const reasons = !spoken && !skill && !cloud && !plan.facts?.length && llm.size() === "qwen" && needsReasoning(meant.text);
    const standIn = cloud ? "" : llm.standIn();
    const where = cloud ? "Writing in the cloud" : reasons ? "Thinking it through, then writing on this device" : `Writing on this device${standIn ? ` · standing in: ${standIn}` : ""}`;
    const behind = !cloud && llm.occupied; // one model here: it finishes the other conversation's reply first
    show([...trace, writing(!ready ? "Waiting for the model to load on this device" : behind ? "Waiting its turn: writing in another conversation first" : where)]);
    const generating = thought("generate", "Writing the reply", {
      parents: [built.context],
      active: true,
      detail: ready ? `${writer} is writing` : `waiting for ${writer} to load`,
    });
    // A reply grounded in its own notes is about itself, so it is said by itself (asSelf), whatever the model slipped into.
    // Every reply with facts keeps their years and pronouns: "2015" and "she" from notes that say 2025 and he are put back.
    const strict = Boolean(plan.facts?.length && !plan.source);
    const own = (s: string) => {
      const kept = keepPronouns(keepYears(strict ? asSelf(s) : s, built.evidence), built.evidence);
      return skill ? kept : notByMyName(toYours(kept, asked)); // an agent's work is a document: its "my" is left as written
    };
    // About itself, a sentence after the first that its notes don't back is the model inventing a life ("I was trained
    // for two years before she left"): it is not said, and the reply ends there.
    let strayed = false;
    const strays = (line: string) => strict && said.length > 0 && (strayed || grounding(line, built.evidence).unsupported.length > 0);
    let titled = !title;
    // `raw` is what the model wrote; `shown` is it without any reasoning (harness unnarrated), and only that is
    // displayed and spoken.
    let raw = "";
    let shown = "";
    let unspoken = "";
    let spoke = false;
    // Every piece the voice will say, in order. Nothing is said while Arcanus is still thinking: the reply is checked
    // below (the sites, the name asked for, its notes) and may be replaced, so it is said once, after, never twice.
    const said: string[] = [];
    let result;
    // This reply's own stop: the conversation's Stop, or its straying from its notes.
    const job = new AbortController();
    run.signal.addEventListener("abort", () => job.abort());
    try {
      result = await llm.generate(
        kept ? built.turns.map((t, i) => (i === built.turns.length - 1 ? { ...t, content: `${t.content}\n\n${code ? CODE_ASK : NOTE_ASK}` } : t)) : built.turns,
        (piece) => {
          if (stale() || strayed) return;
          // Until the first words are spoken, a clause ending in a comma is enough to start: the voice begins sooner.
          raw += piece;
          const clean = unnarrated(raw, asked, false);
          const added = clean.slice(shown.length);
          shown = clean;
          if (kept) return show([...trace, writing(where)], shown);
          const { sentences, rest } = takeSentences(unspoken + added, spoke ? 80 : 24);
          unspoken = rest;
          spoke ||= sentences.length > 0;
          for (const s of sentences) {
            // The title goes into the first whole sentence spoken; a clause before it ("Yes, I am here,") waits.
            const line = titled ? own(s) : polite(own(s));
            titled ||= line !== own(s) || /\b(?:sir|ma['’]am)\b/i.test(line);
            if (strays(line)) {
              strayed = true;
              job.abort();
              break;
            }
            said.push(line);
            warm(line); // written ahead, not played: it plays the moment the reply passes its checks
          }
          show([...trace, writing(where)], strayed ? said.join(" ") : own(shown));
        },
        { maxNewTokens: spoken && !kept ? VOICE_TOKENS : undefined, reason: reasons, signal: job.signal }
      );
    } catch (err) {
      settle(generating, { failed: true, detail: errorText(err) });
      if (stale()) return;
      // Without SmolLM2, recalled notes are still an answer; anything else gets an honest "not now".
      // Arcanus's own notes are short enough to read out; a web page or search results are not.
      const notes = plan.source ? undefined : plan.facts?.join(" ");
      say(notes ?? NO_MODEL);
      finish(notes ?? NO_MODEL, [
        ...trace,
        { label: `${writer} unavailable`, description: errorText(err) },
        ...(notes ? [{ label: "Answered from memory", description: "The recalled notes, read as they are" }] : []),
      ]);
      return;
    }
    if (stale()) return settle(generating, { detail: "stopped" });
    // A spoken reply that hit its token cap ends mid-sentence: don't say, or keep, the broken end.
    const cutOff = spoken && !kept && !result.cloud && result.tokens >= VOICE_TOKENS; // a cloud reply is not capped by tokens
    // What was held back as possible narration, and wasn't.
    const clean = unnarrated(raw, asked);
    unspoken += clean.slice(shown.length);
    shown = clean;
    if (unspoken.trim() && !cutOff && !strayed) {
      if (strays(own(unspoken))) strayed = true;
      else {
        const line = titled ? own(unspoken) : polite(own(unspoken));
        said.push(line);
        warm(line);
      }
    }
    const device = result.local === "qwen" ? "WebGPU" : "WebAssembly";
    // A reply that was nothing but reasoning says so, rather than showing it.
    const lost = !clean.trim() && raw.trim() && !strayed ? "I lost my thread there. Ask me again?" : "";
    if (lost) {
      said.push(lost);
      warm(lost);
    }
    const plain = lost || unnarrated(result.text, asked) || shown.trim() || "…";
    const written = kept ? plain : own(plain); // code and a page's text are kept as written
    // Cut off at the cap, or where it strayed from its notes: keep exactly what was spoken (a clause may have been
    // said past the last full stop).
    // A reply cut after a clause ("I am online,") ends on a full stop, not the comma.
    let text = cutOff || strayed ? said.join(" ").replace(/[\s,;:–—-]+$/, ".") || wholeSentences(written) : written;
    const wrote = result.cached
      ? { label: "Recalled an earlier reply", description: "Same prompt as before, and the model writes the same words for it, so it didn't run again" }
      : {
          label: `${result.cloud ?? MODELS[result.local ?? llm.size()].label} wrote this`,
          description: result.cloud
            ? `First word in ${(result.firstMs / 1000).toFixed(1)} s · about ${result.tokens} tokens · in the cloud`
            : `${result.standIn ? `Standing in: ${result.standIn} · ` : ""}First word in ${(result.firstMs / 1000).toFixed(1)} s${result.reused ? ` (read ${result.prompted! - result.reused} new of ${result.prompted} tokens)` : ""} · ${result.tokens} tokens at ${result.perSecond.toFixed(1)} tok/s · ${device}${result.fellBack ? ` · the cloud model couldn't (${result.fellBack.slice(0, 120)})` : ""}`,
        };
    const grounded = built.evidence.length && !kept ? grounding(text, built.evidence) : null;
    const inFile = code ? await saveCode(code, asked, text).catch((err: unknown): Made => ({ label: "Not saved", reply: `I couldn't save it: ${errorText(err)}` })) : null;
    // The page is typed only when the model wrote something: not its "I lost my thread".
    const draft = forNotepad && !lost && plain !== "…" ? plainText(text) : "";
    const stillWanted = () => {
      if (stale()) throw new Error("Stopped before it ran");
    };
    // "… and run it": in the terminal, now that it is a file.
    const ran = inFile?.run && !stale() ? await runAsked(inFile.run, stillWanted).catch((err: unknown): Made => ({ label: "Not run", reply: `I couldn't run it: ${errorText(err)}` })) : null;
    const saved = inFile && ran ? { ...inFile, reply: `${inFile.reply} ${ran.reply}` } : inFile;
    const put = draft ? await writeNote(draft, stillWanted).catch((err: unknown) => ({ label: "Not written", reply: `I couldn't write it: ${errorText(err)}` })) : null;
    if (stale()) return settle(generating, { detail: "stopped" });
    // The reply as written, said now that it has passed every check.
    const sayWritten = () => {
      if (!said.length || !aloud()) return;
      voiceFor = chatId;
      said.forEach((line) => voice.say(line));
      voiced(generating)();
    };
    // Grounded is not answered: "Arcanus" is in its notes, but it is not the name of its creator.
    const named = strict && !kept ? missedName(asked, text, built.evidence) : null;
    const weak = web ? unbacked(asked, text, web.said) : [];
    if (web && (weak.length || (grounded && grounded.score < 0.5))) {
      // Not what the sites say: their own agreed sentence, or (when they agreed on none) the almanac's, or that I don't know.
      text = !web.answer && known ? known.line : web.line;
      if (web.answer) web.keep(web.answer);
      say(text);
      voicing(generating, "Speaking what the sources say instead")();
    } else if (web && !result.cached && text.trim()) {
      web.keep(text, web.evidence.map((e) => e.split(":")[0]));
      sayWritten();
    } else if (named) {
      text = named;
      say(text);
      voicing(generating, "Speaking the corrected reply")();
    } else if (grounded && grounded.score < 0.5) {
      // Not backed by its notes: the replacement is said instead, so the chat and the voice agree.
      text = spokenLine(built.evidence[0]);
      say(text);
      voicing(generating, "Speaking the corrected reply")();
    } else if (code) {
      // The path is said, not the code. With no code block there is nothing saved, and the reply is read as it is.
      say(saved?.reply ?? text);
      voicing(generating)();
      if (saved) text = `${text}\n\n${saved.reply}`;
    } else if (put) {
      // Where it went is said, not the page. Shown first, so "Sir" lands there and not in what was written.
      say(put.reply);
      voicing(generating)();
      text = `${put.reply}\n\n${draft}`;
    } else if (!skill && claimsFileWork(text) && !(lastMade() && text.includes(lastMade().split("/").pop()!))) {
      text = NOT_DONE; // the language model can't touch a file: what it says it did, it didn't
      say(text);
      voicing(generating, "Speaking what really happened")();
    } else if (!skill && claimsPlanWork(text)) {
      text = NOT_PLANNED; // nor the planner
      say(text);
      voicing(generating, "Speaking what really happened")();
    } else sayWritten();
    settle(generating, { content: "Wrote the reply", detail: result.cached ? "an earlier reply, recalled" : wrote.description });
    const checked = grounded
      ? {
          label: `Checked against its sources: ${Math.round(grounded.score * 100)}% grounded`,
          description: `${grounded.supported} of ${grounded.sentences} sentences backed by the evidence`,
          kind: "think" as const,
          results: grounded.unsupported.slice(0, 3).map((u) => `not in the sources: ${u.slice(0, 70)}`),
        }
      : null;
    if (checked) thought("refine", checked.label, { parents: [generating, built.context], detail: checked.description, results: checked.results });
    finish(text, [
      ...trace,
      wrote,
      ...(saved ? [{ label: saved.label, description: "Saved by Arcanus, not the language model", results: saved.results }] : []),
      ...(ran ? [{ label: ran.label, description: "My terminal, not the language model", results: ran.results }] : []),
      ...(put ? [{ label: put.label, description: "Typed by Arcanus, not the language model" }] : []),
      ...(checked ? [checked] : []),
      ...(named ? [{ label: "Corrected: it missed the name you asked for", description: "Said from my notes instead", kind: "think" as const }] : []),
      ...(web ? [weak.length ? { label: "Not backed by the sites, so not said", description: `${weak.slice(0, 3).join(", ")} on fewer than two sites`, kind: "think" as const } : { label: "Backed by the sites", description: "Every name and number it wrote is on two or more of them", kind: "think" as const }] : []),
      ...(known && text === known.line ? [fromAlmanac(known)] : []),
      ...(strayed ? [{ label: "Stopped where it strayed", description: "The next sentence wasn't in my notes, so it wasn't said", kind: "think" as const }] : []),
      ...(voice.state.state.off || !aloud() ? [] : [{ label: "Paradee-8M spoke it", description: "Once it was written and checked" }]),
    ], web && text !== known?.line ? { sources: web.links } : {});
  } catch (err) {
    if (stale()) return;
    // Whatever broke, the reply ends here, so Arcanus is never left stuck thinking.
    if (Object.keys(live.state.replies).every((id) => id === chatId)) interrupted();
    thought("execute", "Something failed", { parents: [root], detail: errorText(err) });
    finish("That didn't run. Try it once more.", [...trace, { label: "Something failed", description: errorText(err) }]);
  }
}

/**
 * Answer a bare call of my name, in SmolLM2's own words: it is asked what the call means (harness CALL_TURNS), with
 * sampling on so the answer isn't the same every time, and a draft that doesn't say I'm here is written again.
 * Null (it fell through to an ordinary reply) when no draft answers the call, or the model can't write now.
 */
async function answerCall(chatId: string, user: Msg, decision: string, signal: AbortSignal) {
  settle(decision, { content: "Heard my name", detail: "a call for my attention, not a question" });
  const trace: ThoughtStep[] = [
    { label: "Read the message", description: user.text },
    { label: "Called by name", description: 'A call for attention, read as "Are you there? Are you listening?"' },
  ];
  const writing: ThoughtStep[] = [...trace, { label: writerLabel(), description: "Writing on this device", status: "active" }];
  const reply = replyIn(chatId)!; // show() put it there just before this
  if (reply.times) stamp(reply.times, writing); // the same array `show` keeps, so these steps are timed too
  setReply(chatId, { ...reply, to: user.id, trace: writing, text: "" });
  const said = thought("generate", "Answering my name", { parents: [decision], active: true, detail: `${writerLabel()}, sampled` });
  const drafts: string[] = [];
  try {
    // ponytail: up to 4 drafts. Measured: 12 of 12 calls were answered within 3.
    for (let i = 0; i < 4; i++) {
      const written = await llm.generate(CALL_TURNS, () => undefined, { maxNewTokens: 16, sample: true, signal });
      if (signal.aborted) break;
      const text = answersCall(written.text);
      if (text) {
        settle(said, { content: "Answered my name", detail: drafts.length ? `${drafts.length + 1} drafts` : "first draft" });
        return { text, said, trace: [...trace, { label: `${MODELS[written.local ?? llm.size()].label} wrote this`, description: `${written.standIn ? `Standing in: ${written.standIn} · ` : ""}Sampled, so the words differ from call to call${drafts.length ? ` · ${drafts.length} drafts set aside` : ""}` }] };
      }
      drafts.push(written.text);
    }
  } catch (err) {
    drafts.push(errorText(err));
  }
  settle(said, { failed: true, detail: "no draft said I'm here · answered as a message", results: drafts.slice(0, 3).map((d) => d.slice(0, 60)) });
  return null;
}

// ------------------------------------------------------------------ agents
// Every conversation is an agent. One with a role (AGENTS.md) answers as that role, with SKILL.md's brief before it;
// one without is Arcanus itself. /agents <task> makes a conversation per role and runs them in order, each handed the
// work of the one before, then reports back in the conversation that asked.

/** The agent a conversation is, as a skill: its role's instructions after the brief every agent reads. */
function agentOf(chatId: string): Skill | undefined {
  const name = chatStore.state.chats.find((c) => c.id === chatId)?.role;
  const role = name ? workspace.state.agents.find((a) => a.name === name) : undefined;
  return role && { ...role, body: [workspace.state.brief, role.body].filter(Boolean).join("\n\n") };
}

/** How much of an agent's work the next one is handed: a message stays well inside the model's context budget. */
const HANDOFF = 1200;
const roleTitle = (role: string, task: string) => `${role[0].toUpperCase()}${role.slice(1)} · ${task}`.replace(/\s+/g, " ").slice(0, 40);

function roster() {
  const { agents } = workspace.state;
  const working = chatStore.state.chats.filter((c) => c.role);
  return [
    agents.length
      ? `Roles in ${HOME}/AGENTS.md. /agents <task> puts them to work in this order, /role <name> makes this conversation one:\n${agents.map((a) => `${a.name.padEnd(10)} ${a.description}`).join("\n")}`
      : `There are no roles in ${HOME}/AGENTS.md. Add a "## name" section for each.`,
    working.length ? `Agents:\n${working.map((c) => `${c.title} (${c.role}${agents.some((a) => a.name === c.role) ? "" : ", not in AGENTS.md"})`).join("\n")}` : "No conversation has a role yet.",
  ].join("\n\n");
}

/**
 * Put every role in AGENTS.md to work on `task`: a new conversation each, opened while it works, each handed the task
 * and the work of the agent before it. Returns the report for the conversation that asked. Stop (or /stop) ends the
 * run there; a message sent while they work waits for them to finish.
 * ponytail: one language model on this device, so the agents take turns. A model per worker would let them run at once.
 */
async function orchestrate(fromId: string, task: string) {
  const team = workspace.state.agents;
  if (!team.length) return roster();
  const run = new AbortController(); // one for the whole team: Stop in any of its conversations ends it
  teams.set(fromId, run);
  const done: { role: string; title: string; text: string }[] = [];
  let watching = fromId; // the conversation the team last opened: once you've gone elsewhere, you are left there
  try {
    for (const role of team) {
      const title = roleTitle(role.name, task);
      const viewing = chatStore.state.currentId;
      const id = newChat(title, role.name);
      if (viewing === watching) watching = id;
      else select(viewing);
      teams.set(id, run);
      const handed = done.at(-1);
      const text = `Task: ${task}${handed ? `\n\nFrom the ${handed.role}:\n${handed.text.slice(0, HANDOFF)}` : ""}`.slice(0, MAX);
      // Their work is read, not heard: saying a plan and its code aloud takes longer than writing it.
      await answer(id, [], { id: crypto.randomUUID(), role: "user", text, at: Date.now() }, { run, quiet: true });
      if (run.signal.aborted) break;
      const reply = chatStore.state.chats.find((c) => c.id === id)?.messages.findLast((m) => m.role === "assistant");
      done.push({ role: role.name, title, text: reply?.text ?? "" });
    }
  } finally {
    release(run);
    if (chatStore.state.currentId === watching && chatStore.state.chats.some((c) => c.id === fromId)) select(fromId);
    setTimeout(next); // after the report is in the chat
  }
  const report = done.map((d) => `${d.title}\n${d.text.replace(/\s+/g, " ").slice(0, 240)}`).join("\n\n");
  const last = done.at(-1);
  return [
    `${done.length} of ${team.length} agents worked on "${task}", one conversation each${done.length < team.length ? " (stopped early)" : ""}:`,
    report,
    last ? `The ${last.role} handed back:\n${last.text}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Stop what is being written in one conversation (a team's: all of its). Every other one goes on. */
function halt(chatId: string) {
  const run = teams.get(chatId) ?? replyIn(chatId)?.run;
  // The voice is one for all of them: stopping a reply here doesn't cut off another conversation's words.
  if (!run || !voiceFor || voiceFor === chatId) voice.cancel();
  if (!run) return;
  run.abort();
  release(run);
  Object.values(live.state.replies).filter((reply) => reply.run === run).forEach(cut);
  if (!Object.keys(live.state.replies).length) interrupted();
}

/** Stop the conversation on screen. */
export const stop = () => halt(chatStore.state.currentId);

/** Stop every conversation: Arcanus is switched off. */
export function stopAll() {
  for (const id of [...Object.keys(live.state.replies), ...teams.keys()]) halt(id);
  voice.cancel();
}

/** End a stopped reply where it got to. */
function cut(reply: Live) {
  setReply(reply.chatId, null);
  const partial = reply.text.trim();
  place(reply.chatId, reply.to, {
    id: crypto.randomUUID(),
    role: "assistant",
    text: partial ? `${partial} …` : "Stopped.",
    at: Date.now(),
    ms: reply.begun ? Date.now() - reply.begun : undefined,
    trace: timed([...reply.trace.map((s) => ({ ...s, status: undefined })), { label: "Stopped", description: "You stopped Arcanus before it finished." }], reply.times ?? [], Date.now()),
  });
}

// ------------------------------------------------------------------ terminal

export const COMMANDS = [
  { name: "/run", hint: "Switch Arcanus on, or retry a model that failed" },
  { name: "/shutdown", hint: "Switch Arcanus off" },
  { name: "/stop", hint: "Stop this conversation's reply, or the voice" },
  { name: "/clear", hint: "Start a new conversation" },
  { name: "/browse", hint: "Open a page or search the web: /browse <address or words>" },
  { name: "/files", hint: "Open the File System: its files (.arcanus), editor, git and terminal" },
  { name: "/remember", hint: "Keep a note in .arcanus/memory: /remember <note>" },
  { name: "/teach", hint: "Teach Arcanus what your last message needed: /teach <route>" },
  { name: "/skill", hint: "Make a skill: /skill <name> <instructions>" },
  { name: "/save", hint: "Save the last reply to .arcanus/saved" },
  { name: "/context", hint: "Show what the last reply read" },
  { name: "/agents", hint: "Put a team of agents to work, a conversation each: /agents <task>. Alone, lists them" },
  { name: "/role", hint: "Make this conversation an agent from AGENTS.md: /role <name>, /role none" },
  ...FILE_COMMANDS, // after the older commands, so /re still completes to /remember and /s to /shutdown
  { name: "/help", hint: "List these commands" },
];

/** Whether a command has Arcanus write a reply (a skill, /agents <task>): those wait their turn like any message. */
function writes(input: string) {
  const [name, ...rest] = input.split(/\s+/);
  const lower = name.toLowerCase();
  if (lower === "/agents") return rest.join("") !== "";
  return !COMMANDS.some((c) => c.name === lower) && workspace.state.skills.some((s) => `/${s.name}` === lower);
}

/** Run a terminal command. It runs beside a reply being written (only /stop and /shutdown end it), and works
 *  while Arcanus is off. */
function command(chatId: string, input: string) {
  const name = input.split(/\s+/)[0].toLowerCase();
  const arg = input.slice(name.length).trim();
  if (name === "/stop") return halt(chatId);
  if (name === "/shutdown") {
    queued.set({ items: [] });
    stopAll();
  }
  chatStore.set({ replyTo: null, editingId: null });
  if (name === "/clear") {
    newChat();
    releaseHeld();
    return;
  }
  // A skill from .arcanus/skills runs as a message: Arcanus answers it with the skill's instructions in context.
  const skill = COMMANDS.some((c) => c.name === name) ? undefined : workspace.state.skills.find((s) => `/${s.name}` === name);
  if (skill && power.state.on) {
    voice.unlock();
    const chat = chatStore.state.chats.find((c) => c.id === chatId); // a skill that waited: you may have moved on
    if (chat) void answer(chatId, chat.messages, { id: crypto.randomUUID(), role: "user", text: input, at: Date.now() }, { skill });
    return;
  }
  // A command in the Graph of Thought: what you typed, then Arcanus carrying it out (learning, for /teach and /remember).
  const doing = thought(/^\/(teach|remember)$/.test(name) ? "learn" : "execute", input, {
    parents: [thought("perceive", input, { detail: "a command" })],
    active: true,
  });
  const out = (text: string, trace?: ThoughtStep[]) => {
    settle(doing, { detail: text.split("\n")[0].slice(0, 120) });
    push(chatId, { id: crypto.randomUUID(), role: "assistant", text, at: Date.now(), kind: "command", trace });
  };
  const later = (run: () => Promise<string>) => void run().then(out, (err: unknown) => out(`That didn't work: ${errorText(err)}`));
  push(chatId, { id: crypto.randomUUID(), role: "user", text: input, at: Date.now(), kind: "command" });

  if (skill) return out("Arcanus is off. /run starts it.");
  if (name === "/help") {
    const skills = workspace.state.skills.map((s) => ({ name: `/${s.name}`, hint: `Skill · ${s.description}` }));
    return out([...COMMANDS, ...skills].map((c) => `${c.name.padEnd(10)} ${c.hint}`).join("\n"));
  }
  if (name === "/files") {
    openPane("files");
    return out(`The File System is open. Arcanus keeps its own in ${HOME}/, in ${workspace.state.name || "its home"}.`);
  }
  // Its own files, source and git (workspace/terminal.ts).
  const file = fileCommand(name, arg);
  if (file) return later(file);
  if (name === "/browse") {
    if (!arg) {
      openArtifact(SEARCH);
      return out("The search engine is open. /browse <address or words> goes straight to the web.");
    }
    return later(async () => {
      const view = await go(arg, { tab: "agent" }); // Arcanus's own tab: it never replaces a page of yours
      return view.kind === "page" ? `Opened ${view.page.title}.` : `${view.results.length} results from ${view.engine}.`;
    });
  }
  if (name === "/remember") {
    if (!arg) return out("/remember <note> keeps a note. Arcanus recalls it when a message is about it.");
    // The notes most like this one are linked from it: recalling either brings the other into a reply's context.
    return later(async () => `Remembered. Saved to ${await remember(arg, recallNotes(arg, await memories().catch(() => [])).map((n) => n.id))}.`);
  }
  if (name === "/teach") {
    // A correction for Hippocampus: the last thing you asked should have gone to <route>. Kept in .arcanus/routing.json.
    const routes = routeNames().join(", ");
    if (!arg) return out(`/teach <route> teaches Arcanus what your last message needed. Routes: ${routes}.`);
    const last = currentChat()?.messages.findLast((m) => m.role === "user" && !m.kind);
    if (!last) return out("There's no message of yours to teach from yet.");
    const route = arg.toLowerCase();
    return later(async () =>
      (await teach(last.text, route))
        ? `Learned: "${last.text.slice(0, 80)}" needs ${route}. Kept in ${HOME}/routing.json.`
        : `There's no route called ${route}. Routes: ${routes}.`
    );
  }
  if (name === "/skill") {
    const [skillName, ...words] = arg.split(/\s+/);
    if (!skillName || !words.length) return out("/skill <name> <instructions> makes a skill. Run it with /<name> <message>.");
    return later(async () => {
      const made = await createSkill(skillName, words.join(" "));
      return `Made /${made.name}. Its instructions are in ${made.path}: edit them in the File System.`;
    });
  }
  if (name === "/save") {
    const chat = currentChat();
    const last = chat?.messages.findLast((m) => m.role === "assistant" && !m.kind);
    if (!chat || !last) return out("There's no reply to save yet.");
    return later(async () => `Saved to ${await saveArtifact(arg || chat.title, `${last.text}\n`)}.`);
  }
  if (name === "/agents") {
    if (!arg) return out(roster());
    if (!power.state.on) return out("Arcanus is off. /run starts it.");
    voice.unlock();
    return later(() => orchestrate(chatId, arg));
  }
  if (name === "/role") {
    const now = chatStore.state.chats.find((c) => c.id === chatId)?.role;
    if (!arg) return out(now ? `This conversation is the ${now} agent. /role none makes it Arcanus again.` : roster());
    if (/^(none|off|arcanus)$/i.test(arg)) {
      write(chatId, (c) => ({ ...c, role: undefined }));
      return out("This conversation is Arcanus itself again.");
    }
    const role = workspace.state.agents.find((a) => a.name === slug(arg));
    if (!role) return out(`There's no ${arg} in ${HOME}/AGENTS.md.\n\n${roster()}`);
    write(chatId, (c) => ({ ...c, role: role.name }));
    return out(`This conversation is now the ${role.name} agent: ${role.description}`);
  }
  if (name === "/context") {
    const where = `Workspace: ${workspace.state.name || "not ready"} · ${workspace.state.skills.length} skills in ${HOME}/skills`;
    if (!lastContext) return out(`${where}\nNo reply has read any context yet.`);
    return out(`${where}\nThe last reply read ${lastContext.used} of ${lastContext.budget} characters of context:\n${lastContext.report.map(reportLine).join("\n")}`);
  }
  if (name === "/shutdown") {
    if (!power.state.on) return out("Already off. /run starts Arcanus.");
    setPower(false);
    return out("Shut down. The models stay in memory, so /run boots again at once.");
  }
  if (name === "/run") {
    if (!power.state.on) return setPower(true); // the boot message that follows is the answer
    const failed = engines.filter((e) => !e.state.state.off && e.state.state.status === "error");
    void bootInTurn(failed);
    return out(failed.length ? `Already running. Retrying ${failed.map((e) => e.name).join(", ")}.` : "Already running.", engineSteps());
  }
  out(`Unknown command ${name}. /help lists them.`);
}

/** Send a message from the composer, at any time: while its conversation is being answered it waits in line (queued).
 *  Returns false only when there is nothing to send. */
export function send(text: string) {
  const current = currentChat();
  const trimmed = text.trim().slice(0, MAX);
  if (!current || !trimmed) return false;
  if (/^\/\w/.test(trimmed)) {
    const run = (chat: Chat) => command(chat.id, trimmed);
    if (power.state.on && busy(current.id) && writes(trimmed)) wait(current.id, trimmed, run);
    else run(current);
    return true;
  }
  // "stop" is obeyed at once, as in live voice: never queued or answered. When Arcanus waits for a yes or no, it's a no.
  if ((replyIn(current.id) || teams.has(current.id) || voice.state.state.speaking) && isStop(trimmed) && deviceCommand(trimmed)?.kind !== "answer") {
    movedOn();
    stop();
    return true;
  }
  const files = held.state.files.length ? [...held.state.files] : undefined;
  if (!power.state.on) {
    push(current.id, { id: crypto.randomUUID(), role: "user", text: trimmed, at: Date.now(), kind: "command", files });
    push(current.id, { id: crypto.randomUUID(), role: "assistant", text: "Arcanus is off. /run starts it.", at: Date.now(), kind: "command" });
    releaseHeld();
    return true;
  }
  voice.unlock(); // inside the click/keypress, so the browser lets the voice play
  const { replyTo } = chatStore.state;
  chatStore.set({ replyTo: null, editingId: null });
  const message: Msg = { id: crypto.randomUUID(), role: "user", text: trimmed, at: Date.now(), replyToId: replyTo?.id, files };
  const reading = readingNow(files); // a message that waits is answered with what it was sent with
  const spoken = viaVoice;
  viaVoice = false;
  const run = (chat: Chat) => {
    viaVoice = spoken;
    void answer(chat.id, chat.messages, message, { reading, mayMove: true });
  };
  if (busy(current.id)) wait(current.id, trimmed, run);
  else run(current);
  releaseHeld();
  return true;
}

chatLine.send = send; // the File System's terminal and Run menu hand lines to the chat through this

// ------------------------------------------------------------------ the planner's clock (modules/planner)

/** Something the clock says: under what is on screen, kept out of what the model reads, and aloud after what is being said. */
plannerChat.tell = (text, from, card) => {
  const chat = currentChat();
  if (!chat || chat.id === from) return; // you are looking at the conversation it was answered in
  push(chat.id, { id: crypto.randomUUID(), role: "assistant", text, at: Date.now(), kind: "notice", planner: card });
  if (!power.state.on) return;
  voiceFor = chat.id;
  sayAll(text);
};

plannerChat.here = () => answering || chatStore.state.currentId;

plannerChat.open = (id) => {
  if (!chatStore.state.chats.some((c) => c.id === id)) return false;
  select(id);
  openPane("chat");
  return true;
};

/** What you said, commands aside: something you have to do in it can be suggested in the Planner (planner/ideas.ts). */
plannerChat.said = (since) =>
  chatStore.state.chats.flatMap((chat) => chat.messages.filter((m) => m.role === "user" && !m.kind && m.at > since && !m.text.startsWith("/")).map((m) => ({ text: m.text, at: m.at, chat: chat.id })));

const QUIET = 20_000;
/** Nothing is being written or said, and you have sent nothing for a while: a job of the clock's can take its turn. */
const idle = () => {
  const mic = listen.state.state;
  return !Object.keys(live.state.replies).length && !teams.size && !queued.state.items.length && !mic.hearing && !mic.writing && Date.now() - (currentChat()?.messages.findLast((m) => m.role === "user")?.at ?? 0) > QUIET;
};

/** A message Arcanus sends itself on a schedule, answered like one of yours in a conversation of the job's own. */
plannerChat.ask = async (title, text, into) => {
  for (let i = 0; i < 300 && !idle(); i++) await new Promise((resolve) => setTimeout(resolve, 2000)); // ten minutes at most: then it takes its turn anyway
  if (!power.state.on) throw new Error("I was switched off before it ran.");
  let id = chatStore.state.chats.find((c) => c.id === into)?.id;
  if (!id) {
    const { currentId, replyTo, editingId } = chatStore.state;
    id = newChat(title.slice(0, 40));
    select(currentId); // you stay where you are, in the middle of what you were writing
    chatStore.set({ replyTo, editingId });
  }
  const message: Msg = { id: crypto.randomUUID(), role: "user", text: text.slice(0, MAX), at: Date.now() };
  // What is open on screen when it runs is not what it is about, and neither is the chat it was asked for in.
  const quiet = [...ide.state.tabs.map((tab) => tab.path), runningArtifact(pane.state)].filter(Boolean);
  // ponytail: a job's conversation keeps its last 40 messages, or one that runs every hour would grow for good.
  await answer(id, chatStore.state.chats.find((c) => c.id === id)!.messages.slice(-40), message, { reading: { files: [], quiet, pinned: null, alone: true } });
  const messages = chatStore.state.chats.find((c) => c.id === id)?.messages ?? [];
  const reply = messages.slice(messages.findIndex((m) => m.id === message.id) + 1).find((m) => m.role === "assistant")?.text ?? "";
  return { chat: id, reply: reply === "Stopped." ? "" : reply };
};

/** Replace a user message with `text` and answer it again; everything after it is dropped. */
export function resend(id: string, text: string) {
  const current = currentChat();
  const trimmed = text.trim().slice(0, MAX);
  const index = current?.messages.findIndex((m) => m.id === id) ?? -1;
  if (!current || !trimmed || busy(current.id) || index < 0 || current.messages[index].role !== "user") return;
  voice.unlock();
  voice.cancel(); // what is being said of the reply this replaces
  chatStore.set({ replyTo: null, editingId: null });
  void answer(current.id, current.messages.slice(0, index), { ...current.messages[index], text: trimmed, at: Date.now() });
}

export function retry() {
  const current = currentChat();
  if (!current || busy(current.id)) return;
  const kept = current.messages.slice(0, lastRole(current.messages, "assistant"));
  const lastUser = lastRole(kept, "user");
  if (lastUser < 0) return;
  voice.unlock();
  voice.cancel();
  void answer(current.id, kept.slice(0, lastUser), kept[lastUser]);
}

/** Delete at once (undo is offered), stopping the reply first if it was being written into what goes. */
export function discard(what: Removal) {
  if (what.kind === "all") stopAll();
  else if (what.kind === "chat" && (replyIn(what.id) || teams.has(what.id))) halt(what.id);
  remove(what);
  if (what.kind !== "message") releaseHeld();
}

/**
 * Talk hands-free, full duplex: one tap opens the mic until the next. The mic stays open while Arcanus speaks.
 * Talking over it stops it at once, then the pause sends what you said. Call from a click: it unlocks audio and asks for the mic.
 */
export function talk() {
  voice.unlock();
  if (listen.state.state.on) return listen.cancel();
  if (!power.state.on) return;
  // Opening the mic is asking for the floor. Talked over the greeting, the browser's echo cancellation took your first
  // words out along with it: in 3 of 7 runs of `npm run e2e -- --voice` they were lost or cut, and in none since.
  stopGreeting();
  voice.cancel();
  // Arcanus keeps talking (and thinking) while the mic listens. Real words stop it; noise and its own echo do not.
  let over = false; // Arcanus was talking while this was said, so it may be its own echo
  let hearing: string | null = null; // the Graph of Thought's thought for what is being heard right now
  // A sentence said in two breaths is one message. The microphone says when speech began right after the last thing
  // said ended (listen's `resumed`); the two are then joined, whichever way their words arrive.
  const resumed: boolean[] = []; // one per thing said and not yet written down, oldest first
  let carried = ""; // the first half, when its words arrived while you were already saying the rest
  let sent: string | null = null; // the last spoken message's id
  let tail = false; // the last thing heard is that message, or led straight on from it
  // With the sentence playing now: it can be an earlier reply's, still being said after a newer one was written.
  const said = () => `${voice.state.state.caption} ${replyIn(chatStore.state.currentId)?.text || lastAssistant()}`;
  const interrupt = () => {
    cancelGreet();
    voice.cancel();
    if (replyIn(chatStore.state.currentId)) stop(); // what you said now wins over the reply being written here
  };
  void listen.converse({
    strict: () => voice.state.state.speaking,
    onSpeech: (_cut, again) => {
      // Duck, but do not stop. The mic hears Arcanus's own first sentence; stopping here saved that sentence and a "…".
      // Real words still interrupt, as soon as they are written and are not an echo (onPartial, onText).
      over = voice.state.state.speaking;
      if (over) voice.duck(true);
      resumed.push(again);
      hearing ??= thought("perceive", "Hearing you…", { active: true, detail: "microphone" });
    },
    onPartial: (text) => {
      revise(hearing, { content: text });
      // Two words or more, and not Arcanus's own: you are talking over it. It stops now, not when you finish. "Stop" is enough.
      const talkingOver = voice.state.state.speaking || replyIn(chatStore.state.currentId) !== undefined;
      if (!talkingOver || (!isStop(text) && (text.split(/\s+/).length < 2 || isEcho(text, said())))) return;
      over = false; // these words were checked: the rest of what you say is yours too
      interrupt();
    },
    onText: (text, seconds) => {
      const echo = (over || voice.state.state.speaking) && isEcho(text, said());
      over = false;
      const id = hearing;
      hearing = null;
      const mine = echo ? "" : text;
      const sound = `${seconds.toFixed(1)} s of sound`;
      settle(
        id,
        mine
          ? { content: mine, detail: `heard through the microphone · ${sound}, written in ${listen.took} ms${listen.ended ? ` · ${listen.ended}` : ""}` }
          : { content: echo ? "Only my own voice, echoing back" : "Only noise", detail: `ignored · ${sound}` },
      );
      // This carries your last message on: said right after it, or right after what led on from it.
      const joins = (resumed.shift() ?? false) && tail;
      tail = joins;
      const whole = `${carried} ${mine}`.trim();
      if (!whole) return voice.duck(false);
      // You went straight on talking: that was the first half of a sentence. It waits for the rest.
      if (resumed[0]) return void (carried = whole);
      carried = "";
      interrupt();
      // "Stop" is done, not answered, and it takes back what led up to it ("what's the… never mind"). While Arcanus
      // waits for a yes or no it is a no, which is answered.
      if (isStop(mine) && deviceCommand(mine)?.kind !== "answer") {
        movedOn();
        return void (tail = false);
      }
      const chat = currentChat();
      const first = joins && chat ? chat.messages.findIndex((m) => m.id === sent) : -1;
      heard = id; // the reply's root: the message is answered at once, so it takes this
      viaVoice = true;
      if (chat && first >= 0 && power.state.on) {
        // The rest of your last message: answer the two together, in place of the reply to the first half.
        const message = chat.messages[first];
        tail = true;
        void answer(chat.id, chat.messages.slice(0, first), { ...message, text: `${message.text} ${whole}`.slice(0, MAX), at: Date.now() }, { mayMove: true });
      } else if (send(whole) && !teams.has(chatStore.state.currentId)) {
        sent = currentChat()?.messages.findLast((m) => m.role === "user")?.id ?? null;
        tail = true;
      }
      viaVoice = false; // send() may have refused it (busy), so the next typed message isn't taken for speech
      heard = null;
    },
  });
}

// The live chat's chime: up as the mic opens, down as it closes, however it closed (the button, an error, power off).
let wasLive = false;
listen.state.subscribe(() => {
  const on = listen.state.state.on;
  if (on !== wasLive) voice.chime((wasLive = on));
});

const lastAssistant = () => currentChat()?.messages.findLast((m) => m.role === "assistant")?.text ?? "";

/** Read a reply aloud, turning the voice on if it was off. */
export function speak(text: string) {
  voice.unlock();
  voice.cancel();
  if (voice.state.state.off) voice.setEnabled(true);
  voiceFor = chatStore.state.currentId;
  sayAll(text);
}
