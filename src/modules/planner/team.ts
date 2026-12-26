// The team, for the Planner's Automations tab: who is on it (AGENTS.md), the agents' sessions, and the automations they are
// on or were on. The chat runs those (chat/conversation.ts) and imports this module, so this one can't import it: the
// chat keeps the stores up to date. Who is on the team is changed here, for the tab and for "add an agent called …" alike.
import { scopedKey } from "@/modules/account";
import { movedAgent, parseAgents, slug, withAgent, withoutAgent, type AgentDraft } from "@/modules/harness";
import { HOME, readFile, writeFile } from "@/modules/workspace";
import { errorText, Store } from "@/shared/store";
import type { heading, ThoughtStep } from "@/shared/thought";
import type { Result } from "@/shared/html";
import { asAutomations, withAuto, type Automation } from "./automations";
import { asBook, forgotten, learned, noBook, renamedIn, type Book, type Lesson, type RunNote } from "./lessons";
import { undoable } from "./store";

export const AGENTS_FILE = `${HOME}/AGENTS.md`;

/** A session: a conversation with a role. `said`: the last of what it wrote, or is writing (`working`). `auto`: the
 *  automation it is part of; none when you started it. */
export type TeamAgent = { id: string; role: string; auto?: string; title: string; said: string; at: number; working: boolean };

export const team = new Store<{ agents: TeamAgent[]; /** What it learned from its runs (lessons.ts), once read. */ book: Book | null }>({ agents: [], book: null });

// ------------------------------------------------------------------ the session on screen

export type SessionMsg = { id: string; role: "user" | "assistant"; text: string; at: number; /** Written by Arcanus to its agent, not by you. */ brief?: true; ms?: number; trace?: ThoughtStep[]; /** The words over the trace. */ head?: ReturnType<typeof heading>; sources?: Result[] };
/** A session as the tab shows it. `chat`: a conversation of the chat's, of which only the task and its reply are shown. `busy`:
 *  something is being done in it. `waiting`: what you sent meanwhile. */
export type Session = { id: string; title: string; role?: string; auto?: string; chat?: true; messages: SessionMsg[]; busy: boolean; waiting: { id: string; text: string }[] };
/** The one that is open, null when it was deleted. What is being written in it is apart: it changes with every word. */
export const session = new Store<{ id: string; open: Session | null }>({ id: "", open: null });
export const writing = new Store<{ now: { id: string; text: string; trace: ThoughtStep[]; /** The words over the trace. */ doing: string; begun?: number } | null }>({ now: null });

// ------------------------------------------------------------------ the automations

const AUTOS = `${HOME}/planner/automations.json`;
/** What the agents are on, and were on, newest first. `ready`: those of before are read. */
export const automations = new Store<{ all: Automation[]; ready: boolean }>({ all: [], ready: false });

let reading: Promise<void> | null = null;
let ours = true; // its file is one this wrote. One that isn't JSON is yours to mend, and is left as it is
/** Read those of before, once. With no workspace yet it is tried again. */
export const readAutomations = () =>
  (reading ??= readFile(AUTOS).then(
    (text) => {
      let saved: Automation[] = [];
      try {
        saved = text === null ? [] : asAutomations(JSON.parse(text));
      } catch {
        ours = false;
      }
      const here = new Set(automations.state.all.map((a) => a.id)); // begun while this was read
      automations.set({ all: [...automations.state.all, ...saved.filter((a) => !here.has(a.id))], ready: true });
    },
    () => void (reading = null),
  ));

let writingAutos: Promise<unknown> = Promise.resolve();
/** Kept on this device, one write at a time. Never waited for: the agents go on when it can't be. */
function saveAutomations() {
  writingAutos = writingAutos
    .then(readAutomations)
    .then(() => (ours && reading ? writeFile(AUTOS, `${JSON.stringify(automations.state.all, null, 2)}\n`) : undefined))
    .catch((err: unknown) => console.warn("The automations weren't kept:", errorText(err)));
}

/** What of one is worth a write: not each thing an agent is doing. */
const mark = (a: Automation) => JSON.stringify([a.state, a.parts.map((p) => [p.id, p.state, p.chat, p.note])]);
/** Show an automation as it now stands. */
export function putAutomation(auto: Automation) {
  const was = automations.state.all.find((a) => a.id === auto.id);
  if (was && JSON.stringify(was) === JSON.stringify(auto)) return;
  automations.set({ all: withAuto(automations.state.all, auto) });
  if (!was || mark(was) !== mark(auto)) saveAutomations();
}
/** Take some out, all of them without `ids`. Returns them, for putBack. */
export function dropAutomations(ids?: string[]): Automation[] {
  const { all } = automations.state;
  const gone = ids ? all.filter((a) => ids.includes(a.id)) : all;
  if (gone.length) {
    automations.set({ all: all.filter((a) => !gone.includes(a)) });
    saveAutomations();
  }
  return gone;
}
export function putBack(gone: Automation[]) {
  if (!gone.length) return;
  automations.set({ all: [...automations.state.all, ...gone].sort((a, b) => b.at - a.at) });
  saveAutomations();
}

// ------------------------------------------------------------------ when the chat uses it

const OFF = () => scopedKey("swarm_off_v1");
/** Whether the chat puts the team on a heavy task without being asked to. It does until you switch it off. */
export function swarmAuto(): boolean {
  try {
    return localStorage.getItem(OFF()) === null;
  } catch {
    return true; // storage blocked
  }
}
export function setSwarmAuto(on: boolean) {
  if (on) localStorage.removeItem(OFF());
  else localStorage.setItem(OFF(), "1");
  team.set({}); // the tab reads it again
}

// ------------------------------------------------------------------ who is on it

const said = async () => (await readFile(AGENTS_FILE)) ?? "# Agents\n";

/** Change AGENTS.md, with a way back until the next change. */
async function change(label: string, edit: (text: string) => string) {
  const before = await said();
  const after = edit(before);
  if (after === before) return;
  await writeFile(AGENTS_FILE, after);
  undoable(label, async () => {
    if ((await said()) !== after) throw new Error(`${AGENTS_FILE} has changed since, so I left it as it is.`);
    await writeFile(AGENTS_FILE, before);
  });
}

/** A role as its file has it, to edit: [[links]] and all. Null when it isn't on the team. */
export async function readAgent(name: string): Promise<AgentDraft | null> {
  const role = parseAgents(await said()).find((a) => a.name === slug(name));
  if (!role) return null;
  const [first, ...rest] = role.body.split("\n");
  return { name: role.name, description: first.trim(), instructions: rest.join("\n").trim(), beside: role.beside ?? false, uses: role.uses ?? [] };
}

/** Put an agent on the team, or change the one called `was`. Returns its name as the file has it. */
export async function saveAgent(was: string | null, agent: AgentDraft): Promise<string> {
  const name = slug(agent.name);
  await change(was === null ? `Added the ${name}` : `Changed the ${name}`, (text) => withAgent(text, was, agent));
  if (was !== null && was !== name) keepBook((book) => renamedIn(book, was, name));
  return name;
}
export const removeAgent = (name: string) => change(`Took the ${slug(name)} off the team`, (text) => withoutAgent(text, name));
export const moveAgent = (name: string, by: number) => change(`Moved the ${slug(name)}`, (text) => movedAgent(text, name, by));

// ------------------------------------------------------------------ what it learned

const LESSONS = `${HOME}/planner/lessons.json`;

/** What the team learned, from its file: yours to read, edit or delete. A file that can't be read teaches nothing. */
export async function lessonBook(): Promise<Book> {
  let book = noBook();
  try {
    const text = await readFile(LESSONS);
    if (text !== null) book = asBook(JSON.parse(text));
  } catch {
    // Not JSON, or no workspace yet: the team works as it does without.
  }
  if (JSON.stringify(book) !== JSON.stringify(team.state.book)) team.set({ book });
  return book;
}

let bookWrites: Promise<unknown> = Promise.resolve(); // one change at a time: two runs can end together
/** Change what was learned. Never waited for, and nothing fails with it. Returns the lessons it added or settled. */
function keepBook(edit: (book: Book) => Book): Promise<Lesson[]> {
  const job = bookWrites.then(async () => {
    const text = await readFile(LESSONS);
    const was = text === null ? noBook() : asBook(JSON.parse(text)); // throws on a file that isn't JSON, which is left as it is
    const book = edit(was);
    await writeFile(LESSONS, `${JSON.stringify(book, null, 2)}\n`);
    team.set({ book });
    return book.lessons.filter((l) => was.lessons.find((w) => w.role === l.role && w.kind === l.kind)?.state !== l.state);
  });
  bookWrites = job.catch(() => undefined);
  return job.catch((err: unknown) => (console.warn("The team didn't learn from that:", errorText(err)), []));
}
/** Learn from a run, once its reply is out. */
export const learnFrom = (run: RunNote, names: string[]) => keepBook((book) => learned(book, run, names));
export const forgetLesson = (role: string, kind: string) => keepBook((book) => forgotten(book, role, kind));
