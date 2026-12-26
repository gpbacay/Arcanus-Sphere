// Conversations: their state, saving them on this device, and every change to them. Changes apply at once
// (optimistic) and are written to storage in the background; deletes can be undone for a few seconds.
// They are kept in IndexedDB. They used to be in localStorage, which stops at about 5 MB: a few hundred replies with
// their traces. What was saved there is read once, and moved.
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { scopedKey } from "@/modules/account";
import { savedCard, type MapCard } from "@/modules/location";
import { savedPlanCard, type PlanCard } from "@/modules/planner";
import type { FoundRow } from "@/modules/search";
import { savedStudioCard, type StudioCard } from "@/modules/studio";
import { savedShown, type Shown } from "@/modules/vision";
import { asLinks, type Result } from "@/shared/html";
import { kept } from "@/shared/idb";
import { Store } from "@/shared/store";

export interface Msg {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
  replyToId?: string;
  trace?: ThoughtStep[];
  /** How long Arcanus thought before this reply was done, in ms ("Thought 17s"). */
  ms?: number;
  /** "boot": Arcanus's introduction, its trace the boot log. "command": a terminal command or its output, kept out of the model's context. "notice": a reminder or what a scheduled job came to (modules/planner), kept out of it too. */
  kind?: "boot" | "command" | "notice";
  /** Written by me to an agent of mine: a part of a task, with what others wrote and what the web says in it. You never said
   *  it, so nothing about you is read from it. */
  brief?: true;
  /** Full paths of the files that came with it. The names in `text` open those attached with @; pictures and videos show over it. */
  files?: string[];
  /** The world map as this reply used it: a small map under it that opens the real one. */
  map?: MapCard;
  /** What this reply added, moved or looked up in the Planner: a card under it that opens the Planner there. */
  planner?: PlanCard;
  /** What this reply made or changed in the AR Engine: a card under it that opens it there. */
  studio?: StudioCard;
  /** The pictures and videos this reply looked at, with what was found in each: drawn over them in a card under it. */
  seen?: Shown[];
  /** What was found on this computer, as rows under the reply, each opened by its press. */
  listed?: FoundRow[];
  /** The page this reply opened, read or found: a card under it. */
  link?: Result;
  /** The sites it rests on, best first: a chip at its end that lists them. */
  sources?: Result[];
}

export interface Chat {
  id: string;
  title: string;
  messages: Msg[];
  /** The agent this conversation is with: a role from .arcanus/AGENTS.md. None: Arcanus itself. */
  role?: string;
  /** The automation it is part of (planner automations.ts). One with a role or this is a session: it is shown in the
   *  Planner's Automations tab, and never among the conversations here. */
  auto?: string;
  /** Kept at the top of the list. */
  pinned?: boolean;
}

export type Removal = { kind: "message"; id: string } | { kind: "chat"; id: string } | { kind: "all" };
/** `also`: what else to bring back. */
type Undo = { label: string; chats: Chat[]; currentId: string; also?: () => void };
/** What the last save kept: everything, or nothing (storage full or blocked). */
type Saved = "all" | "none";

/** A found list as it was saved: only the rows that are well formed, and no more than a reply shows. */
function savedListed(value: unknown): FoundRow[] | undefined {
  const rows = (Array.isArray(value) ? value : []).flatMap((v): FoundRow[] => {
    const row = v as Partial<FoundRow> | null;
    if (!row || typeof row !== "object" || typeof row.name !== "string" || typeof row.folder !== "string") return [];
    const kind = row.kind === "app" || row.kind === "folder" || row.kind === "file" ? row.kind : "file";
    return [{ kind, name: row.name.slice(0, 200), folder: row.folder.slice(0, 400), path: typeof row.path === "string" ? row.path.slice(0, 1000) : undefined, line: typeof row.line === "number" ? row.line : undefined }];
  });
  return rows.length ? rows.slice(0, 8) : undefined;
}

export const MAX = 2000;
// Each account has its own conversations (account/local.ts): the keys are read when used, once someone is signed in.
const chatsKey = () => scopedKey("chats_v1");
const currentKey = () => scopedKey("current_v1");
const UNDO_MS = 6000;

export const chatStore = new Store({
  chats: [] as Chat[],
  currentId: "",
  /** False until the saved chats are read on the client: the thread shows a skeleton until then. */
  hydrated: false,
  saved: "all" as Saved,
  replyTo: null as Msg | null,
  editingId: null as string | null,
  undo: null as Undo | null,
});

type State = typeof chatStore.state;
export const selectCurrent = (s: State) => s.chats.find((c) => c.id === s.currentId) ?? null;
export const currentChat = () => selectCurrent(chatStore.state);
const ASKED = 120_000; // ms: how long a question of Arcanus's waits for its answer
/** Arcanus has just asked you something ("When?"), so the next words are likely the answer. */
export function awaitsAnswer() {
  const last = currentChat()?.messages.at(-1);
  return !!last && last.role === "assistant" && !last.kind && Date.now() - last.at < ASKED && /\?["”’)]?\s*$/.test(last.text);
}

const UNTITLED = "Untitled";
/** The longest name a conversation has. The chat's header shows the whole of it, on as many lines as it takes. */
export const NAME_MAX = 120;
/** A name for a conversation, or a task's for a board: its first words, never ending in the middle of one. */
export function titleOf(text: string, most = 48): string {
  const said = text.replace(/\s+/g, " ").trim();
  return (said.length > most ? said.slice(0, most + 1).replace(/\s\S*$/, "").slice(0, most) : said).replace(/[\s,;:–—-]+$/, "") || said.slice(0, most);
}
const blankChat = (): Chat => ({ id: crypto.randomUUID(), title: UNTITLED, messages: [] });
/** An agent's conversation, or an automation's. */
export const isSession = (c: Chat) => c.role !== undefined || c.auto !== undefined;
/** The conversations of the chat. */
export const talks = (chats: Chat[]) => chats.filter((c) => !isSession(c));
/** A new conversation: nothing said in it yet, and not named. */
const isBlank = (c: Chat) => !c.messages.length && !isSession(c) && c.title === UNTITLED;
export const chatName = (c: Chat) => (isBlank(c) ? "New conversation" : c.title);
/** The conversations as they are listed: the pinned ones first, and a new one not until something is said in it. */
export const listed = (all: Chat[]) => {
  const chats = talks(all);
  return [...chats.filter((c) => c.pinned), ...chats.filter((c) => !c.pinned && !isBlank(c))];
};

// ------------------------------------------------------------------ saving

const KINDS: unknown[] = ["think", "search", "read", "tool", "write"];

function asTrace(value: unknown): ThoughtStep[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const steps = value.flatMap((step): ThoughtStep[] => {
    if (!step || typeof step !== "object" || typeof step.label !== "string") return [];
    return [
      {
        label: step.label,
        description: typeof step.description === "string" ? step.description : undefined,
        results: Array.isArray(step.results) ? step.results.filter((r: unknown) => typeof r === "string") : undefined,
        steps: asTrace(step.steps),
        kind: KINDS.includes(step.kind) ? step.kind : undefined,
        ms: typeof step.ms === "number" && Number.isFinite(step.ms) ? step.ms : undefined,
        output: typeof step.output === "string" ? step.output.slice(0, 4000) : undefined,
      },
    ];
  });
  return steps.length ? steps : undefined;
}

/** With a conversation to be in: agents' sessions alone leave the chat with none. */
const withTalk = (chats: Chat[]) => (chats.some((c) => !isSession(c)) ? chats : [blankChat(), ...chats]);
/** The conversation to show: `id`, or the first one when that is gone or is a session. */
const currentIn = (chats: Chat[], id: string | null) => (talks(chats).find((c) => c.id === id) ?? talks(chats)[0]).id;

const WAS_MAX = 40;
/** A saved name. Names used to stop at 40 letters, wherever that fell: one that did is made again from the message it is from. */
function savedName(title: unknown, messages: Partial<Msg>[]) {
  if (typeof title !== "string" || !title.trim()) return UNTITLED;
  const first = title.length === WAS_MAX ? messages.find((m) => m?.role === "user")?.text : undefined;
  return typeof first === "string" && first.replace(/\s+/g, " ").trim().startsWith(title) ? titleOf(first, NAME_MAX) : title.slice(0, NAME_MAX);
}

/** The saved conversations, checked field by field: what is in storage may be from an older version, or edited. */
function fromSaved(data: unknown): { chats: Chat[]; currentId: string } {
  try {
    const chats: Chat[] = [];
    for (const item of Array.isArray(data) ? data : []) {
      if (!item || typeof item.id !== "string" || !Array.isArray(item.messages)) continue;
      chats.push({
        id: item.id,
        title: savedName(item.title, item.messages),
        role: typeof item.role === "string" ? item.role : undefined,
        auto: typeof item.auto === "string" ? item.auto : undefined,
        pinned: item.pinned === true || undefined,
        messages: item.messages.flatMap((m: Partial<Msg>): Msg[] => {
          if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.text !== "string" || typeof m.id !== "string") return [];
          const files = Array.isArray(m.files) ? m.files.filter((f): f is string => typeof f === "string").slice(0, 32) : [];
          return [
            {
              id: m.id,
              role: m.role,
              text: m.text.slice(0, MAX * 4),
              at: typeof m.at === "number" ? m.at : Date.now(),
              replyToId: typeof m.replyToId === "string" ? m.replyToId : undefined,
              trace: asTrace(m.trace),
              kind: m.kind === "boot" || m.kind === "command" || m.kind === "notice" ? m.kind : undefined,
              brief: m.brief === true ? true : undefined,
              files: files.length ? files : undefined,
              map: savedCard(m.map),
              planner: savedPlanCard(m.planner),
              studio: savedStudioCard(m.studio),
              seen: savedShown(m.seen),
              listed: savedListed(m.listed),
              link: asLinks([m.link])?.[0],
              sources: asLinks(m.sources),
            },
          ];
        }),
      });
    }
    if (chats.length) {
      const saved = localStorage.getItem(currentKey());
      const own = withTalk(chats);
      return { chats: own, currentId: currentIn(own, saved) };
    }
  } catch {
    /* a bad save starts a fresh chat */
  }
  const chat = blankChat();
  return { chats: [chat], currentId: chat.id };
}

function persist() {
  window.clearTimeout(saveTimer);
  const { chats, currentId } = chatStore.state;
  try {
    localStorage.setItem(currentKey(), currentId);
  } catch {
    /* storage blocked: the first conversation opens next time */
  }
  const settle = (saved: Saved) => saved !== chatStore.state.saved && chatStore.set({ saved });
  kept("readwrite", (store) => store.put(chats, chatsKey())).then(
    () => {
      settle("all");
      localStorage.removeItem(chatsKey()); // the copy from before the move: IndexedDB has it now
    },
    () => settle("none"), // storage full or blocked: this session still works
  );
}

let saveTimer = 0;
/** Apply a change now and save it shortly after, so a burst of changes is written once. */
function commit(patch: Partial<State>) {
  chatStore.set(patch);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persist, 300);
}

let hydrating: Promise<void> | null = null;

/** Read the saved chats. Call on the client; it resolves once they are in the store. Never rejects. */
export function hydrate() {
  hydrating ??= (async () => {
    let data: unknown = await kept<unknown>("readonly", (store) => store.get(chatsKey())).catch(() => undefined);
    try {
      data ??= JSON.parse(localStorage.getItem(chatsKey()) ?? "null"); // saved before the move to IndexedDB
    } catch {
      /* a bad save starts a fresh chat */
    }
    chatStore.set({ ...fromSaved(data), hydrated: true });
    // A change still waiting to be saved is written before the tab goes away. A phone hides a tab without unloading it.
    const flush = () => document.visibilityState === "hidden" && persist();
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", flush);
  })();
  return hydrating;
}

// ------------------------------------------------------------------ changes

// Undo restores the chats as they were before the delete, so any later change to them retires the offer. Not one to a
// session: agents write all the time, so it is made in what undo would bring back too.
const inSession = (edit: (chats: Chat[]) => Chat[]) => {
  const { chats, undo } = chatStore.state;
  commit({ chats: edit(chats), undo: undo && { ...undo, chats: edit(undo.chats) } });
};
export function write(id: string, fn: (chat: Chat) => Chat) {
  const edit = (chats: Chat[]) => chats.map((chat) => (chat.id === id ? fn(chat) : chat));
  const chat = chatStore.state.chats.find((c) => c.id === id);
  if (chat && isSession(chat)) inSession(edit);
  else commit({ chats: edit(chatStore.state.chats), undo: null });
}

export function push(chatId: string, message: Msg) {
  write(chatId, (chat) => ({ ...chat, messages: [...chat.messages, message] }));
}

export function select(id: string) {
  commit({ currentId: id, replyTo: null, editingId: null });
}

/** Start a session: a conversation with an agent, or an automation's own. Nothing on screen changes. Returns its id. */
export function newSession(title: string, of: Pick<Chat, "role" | "auto">) {
  const chat: Chat = { ...blankChat(), title: title.slice(0, 40), ...of };
  inSession((chats) => [chat, ...chats]);
  return chat.id;
}
/** Take sessions out. Returns them, for bringSessions. */
export function dropSessions(ids: string[]): Chat[] {
  const gone = chatStore.state.chats.filter((c) => isSession(c) && ids.includes(c.id));
  if (gone.length) inSession((chats) => chats.filter((c) => !gone.some((g) => g.id === c.id)));
  return gone;
}
export const bringSessions = (gone: Chat[]) => inSession((chats) => [...gone, ...chats]);

/** Start a conversation and open it: the blank one there is, if any. Returns its id. */
export function newChat(title = UNTITLED) {
  const { chats } = chatStore.state;
  const chat: Chat = (title === UNTITLED && chats.find(isBlank)) || { ...blankChat(), title };
  commit({ chats: [chat, ...chats.filter((c) => c !== chat)], currentId: chat.id, replyTo: null, editingId: null, undo: null });
  return chat.id;
}

export function rename(title: string, id = chatStore.state.currentId) {
  write(id,(chat) => ({ ...chat, title: title.trim().slice(0, NAME_MAX) || UNTITLED }));
}

export const togglePin = (id: string) => write(id, (chat) => ({ ...chat, pinned: !chat.pinned || undefined }));

export const setReplyTo = (replyTo: Msg | null) => chatStore.set({ replyTo });
export const setEditing = (editingId: string | null) => chatStore.set({ editingId });

const REMOVED = { message: "Message deleted", chat: "Conversation deleted", all: "Every conversation deleted" };
let undoTimer = 0;

/** Delete at once, with a few seconds to undo, instead of asking first. A message takes everything after it. All of them
 *  takes the agents' sessions too. */
export function remove(what: Removal, also?: () => void) {
  const { chats, currentId } = chatStore.state;
  let next =
    what.kind === "all"
      ? []
      : what.kind === "chat"
        ? chats.filter((c) => c.id !== what.id)
        : chats.map((c) => {
            const index = c.messages.findIndex((m) => m.id === what.id);
            return index < 0 ? c : { ...c, messages: c.messages.slice(0, index) };
          });
  next = withTalk(next);
  commit({ chats: next, currentId: currentIn(next, currentId), replyTo: null, editingId: null, undo: { label: REMOVED[what.kind], chats, currentId, also } });
  window.clearTimeout(undoTimer);
  undoTimer = window.setTimeout(() => chatStore.set({ undo: null }), UNDO_MS);
}

export function undo() {
  const { undo } = chatStore.state;
  if (!undo) return;
  window.clearTimeout(undoTimer);
  commit({ chats: undo.chats, currentId: undo.currentId, undo: null });
  undo.also?.();
}
