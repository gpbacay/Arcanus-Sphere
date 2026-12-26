"use client";

// What the File System has open: the folder being browsed, the files open in the editor as tabs, and which panels are
// open beside them. Kept outside React so the chat's commands (/open, /source) and Arcanus's own skills can open a
// file in the editor, and so open tabs survive closing the pane.
import { COMPOSER_ID } from "@/shared/bar";
import { chatStrip } from "@/shared/chat-strip";
import { closeDock, EDITOR, editorInArtifacts, moveChat, openArtifact, openDock, openPane, pane } from "@/shared/pane";
import { fileKind } from "@/shared/file-kind";
import { Store } from "@/shared/store";
import { read, readBlob, remove, SOURCE, write } from "./fs";
import { splitInto } from "./split";
import { joinedGraph, keptGraph, openedGraph, shiftTabs } from "./tabs";

/** The editor groups side by side, VS Code's split: 0 on the left (always there), 1 on the right (while it has a tab). */
export type Group = 0 | 1;
/** An open file. One per path, shared by the groups it is open in (`in`), so an edit in one shows in the other. */
export type Tab = { path: string; text: string; saved: string; in: Group[]; /** shown as it reads, not as source: markdown, SVG, a PDF's pages, a Word file */ preview?: boolean; /** shown as bytes: no text to edit */ bytes?: boolean; /** bumped when the file's bytes change under its view */ rev?: number };
/** One line of a terminal: what was typed ("in", with the prompt it was typed at), or what came back ("out", or "err"). */
export type Line = { kind: "in"; text: string; at: string } | { kind: "out" | "err"; text: string };
/** A terminal: what was typed and answered, the line being typed, the folder it is in, and whether a command is running.
 *  `group`: the terminals split side by side share one (split.ts); a terminal opened with + starts its own. */
export type Term = { id: number; group: number; log: Line[]; line: string; cwd: string; busy: boolean };
const blank = (id: number, cwd = ""): Term => ({ id, group: id, log: [{ kind: "out", text: "Arcanus terminal\nType help for the commands.\n" }], line: "", cwd, busy: false });

/** What the File System shows: the files, or git (what changed, over the commit graph). */
export type OsView = "files" | "changes";

export const ide = new Store({
  view: "files" as OsView,
  dir: "",
  tabs: [] as Tab[],
  /** The path of the tab being edited, or "" with none open. */
  active: "",
  /** The tab shown in the right group, and the group a file opened from the explorer or the chat goes into. */
  activeRight: "",
  focus: 0 as Group,
  /** The group the chat is a tab of, while it is one (pane.chatTab), and that strip as you laid it: files and conversations. */
  chatIn: 0 as Group,
  laid: [] as string[],
  /** graphOpen stays closed: the knowledge graph is an artifact, not an editor tab. */
  graphOpen: false,
  graphAt: 0,
  /** The Git Graph's height under Changes, in pixels, dragged by an edge. */
  gitGraphH: 240,
  /** The explorer: the folders open in its tree, the row last picked, and the folder a new file or folder goes in. */
  expanded: [] as string[],
  selected: "",
  into: "",
  /** The terminals open at once (one to start), the id of the one shown, the next id (an id is only a key:
   *  a terminal is named by its place in the list), and the bottom panel's share of its pane's height. Whether that
   *  panel is open is the pane's (shared/pane.ts: dock), since the Graph of Thought is in it too. */
  terms: [blank(1)] as Term[],
  term: 1,
  nextTerm: 2,
  termH: 1 / 3,
  /** Folders to go Back and Forward to, the nearest last. */
  back: [] as string[],
  forward: [] as string[],
});

// Every change of `dir`, from a click, a menu or a chat command, is a visit Back returns from. Watching the store
// catches all of them in one place; a step Back or Forward moves along the history instead of adding to it.
let seen = "";
let travelling = false;
ide.subscribe(() => {
  const { dir, back } = ide.state;
  if (dir === seen) return;
  const from = seen;
  seen = dir;
  if (!travelling) ide.set({ back: [...back, from].slice(-50), forward: [] });
});

/** Bring the center into view: the code editor's tab, unless the File System is drawing it. */
export const showCenter = () => editorInArtifacts(pane.state) && openArtifact(EDITOR);

/** Go Back (-1) or Forward (1) a folder. Narrow, the folder list comes back over the editor. */
export function travel(step: -1 | 1) {
  const { dir, back, forward } = ide.state;
  const to = (step < 0 ? back : forward).at(-1);
  if (to === undefined) return;
  travelling = true;
  ide.set({
    dir: to,
    back: step < 0 ? back.slice(0, -1) : [...back, dir],
    forward: step < 0 ? [...forward, dir] : forward.slice(0, -1),
  });
  travelling = false;
}

/** The program each terminal is running in the shell, if any: aborting it is Ctrl+C. */
export const running = new Map<number, AbortController>();

export const patchTerm = (id: number, change: (t: Term) => Partial<Term>) =>
  ide.set({ terms: ide.state.terms.map((t) => (t.id === id ? { ...t, ...change(t) } : t)) });

/** Show the terminal panel (with one terminal in it, if none is open), with `line` typed in the terminal being used. */
export function showTerminal(line?: string) {
  if (ide.state.terms.length) openDock("terminal");
  else newTerminal();
  if (line !== undefined) patchTerm(ide.state.term, () => ({ line }));
}

export function newTerminal() {
  const { terms, nextTerm } = ide.state;
  ide.set({ terms: [...terms, blank(nextTerm)], term: nextTerm, nextTerm: nextTerm + 1 });
  openDock("terminal");
}

/** Split the terminal in use: a new one beside it, in the same folder, shown side by side with it (Ctrl+Shift+5). */
export function splitTerminal() {
  const { terms, term, nextTerm } = ide.state;
  const from = terms.find((t) => t.id === term);
  if (!from) return newTerminal();
  ide.set({ terms: splitInto(terms, term, blank(nextTerm, from.cwd)), term: nextTerm, nextTerm: nextTerm + 1 });
  openDock("terminal");
}

/** Kill a terminal; the one next to it is shown. The last one going closes the bottom panel. */
export function closeTerminal(id: number) {
  const { terms, term } = ide.state;
  const at = terms.findIndex((t) => t.id === id);
  if (at < 0) return;
  running.get(id)?.abort();
  const rest = terms.filter((t) => t.id !== id);
  ide.set({ terms: rest, term: term === id ? (rest[Math.min(at, rest.length - 1)]?.id ?? 0) : term });
  if (!rest.length) closeDock();
}

const tidy = (path: string) => path.split("/").filter(Boolean).join("/");
/** The tabs, with each group still showing its tab if it has it, else its last one. A group left empty gives up the focus. */
function settle(tabs: Tab[]) {
  const { active, activeRight, focus, chatIn, tabs: prev, graphAt } = ide.state;
  const pick = (g: Group, now: string) => (tabs.some((t) => t.path === now && t.in.includes(g)) ? now : (tabs.filter((t) => t.in.includes(g)).at(-1)?.path ?? ""));
  const right = pick(1, activeRight);
  ide.set({ tabs, active: pick(0, active), activeRight: right, focus: right ? focus : 0, chatIn: tabs.length ? chatIn : 0, graphAt: keptGraph(prev, tabs, graphAt) });
}
/** Show a tab in a group. `behind`: not in front of the chat, when that is the tab shown there. */
export function show(g: Group, path: string, behind = false) {
  ide.set(g ? { activeRight: path, focus: 1 } : { active: path, focus: 0 });
  if (!behind && g === ide.state.chatIn && pane.state.chatFront) pane.set({ chatFront: false });
}
/** Put the chat among a group's tabs, open on the conversation `id`, just before the file `before` or last, ready to type in. */
export function chatTo(g: Group, id: string, before: string | null = null) {
  const files = ide.state.tabs.filter((t) => t.in.includes(g)).map((t) => t.path);
  const at = before === null ? files.length : Math.max(0, files.indexOf(before));
  ide.set({ chatIn: g, focus: g, laid: [...files.slice(0, at), ...chatStrip.state.tabs.map((t) => t.key), ...files.slice(at)] });
  chatStrip.state.choose(id);
  moveChat(true);
  requestAnimationFrame(() => document.getElementById(COMPOSER_ID)?.focus()); // once it has drawn there
}
/** Open a tab in a group as well (the Split button: the file shown on the left opens on the right too). */
export function openIn(g: Group, path: string, behind = false) {
  const tab = ide.state.tabs.find((t) => t.path === path);
  if (tab && !tab.in.includes(g)) {
    ide.set({
      tabs: ide.state.tabs.map((t) => (t === tab ? { ...t, in: [...t.in, g] } : t)),
      ...(g === 0 ? { graphAt: joinedGraph(ide.state.tabs, path, ide.state.graphAt) } : {}),
    });
  }
  show(g, path, behind);
}
/** Drag a tab to just before `before` in its group, or to the end. `id` is a path, or the knowledge graph. */
export function moveTab(g: Group, id: string, before: string | null) {
  const { tabs, graphAt, graphOpen } = ide.state;
  const next = shiftTabs(tabs, g, graphAt, graphOpen && g === 0, id, before);
  if (next.tabs !== tabs || next.graphAt !== graphAt) ide.set(next);
}

const patch = (path: string, change: Partial<Tab>) => ide.set({ tabs: ide.state.tabs.map((t) => (t.path === path ? { ...t, ...change } : t)) });

/** What a tab holds of a file: its text, or none for a file shown some other way. */
async function load(path: string): Promise<{ text: string; bytes: boolean }> {
  const kind = fileKind(path);
  const there = async () => {
    if (!(await readBlob(path))) throw new Error(`${path} isn't a file I can open.`);
  };
  if (kind === "picture" || kind === "video" || kind === "audio" || kind === "binary") {
    await there();
    return { text: "", bytes: kind === "binary" };
  }
  try {
    const text = await read(path);
    if (text === null) throw new Error(`${path} isn't a file I can open.`);
    return { text, bytes: false };
  } catch (err) {
    await there();
    // A file that is there but has no text to give: not text after all, too large, damaged or locked. A PDF's pages
    // may still show; anything else shows its bytes.
    console.warn(err);
    return { text: "", bytes: kind !== "pdf" };
  }
}

/**
 * Open a file in the editor, in the File System, in the group last used. A tab with unsaved edits keeps them;
 * otherwise it shows the file as it is now. `behind`: a file Arcanus made while it answers doesn't cover the answer.
 */
export async function openFile(at: string, behind = false) {
  const path = tidy(at);
  const { text, bytes } = await load(path);
  const g = ide.state.focus;
  const open = ide.state.tabs.find((t) => t.path === path);
  const kind = fileKind(path);
  if (!open) ide.set({ tabs: [...ide.state.tabs, { path, text, saved: text, bytes, preview: kind === "pdf" || (kind === "docx" && !!text.trim()), in: [g] }], graphAt: openedGraph(ide.state.tabs, g, ide.state.graphAt) });
  else if (open.text === open.saved) patch(path, { text, saved: text, bytes });
  openIn(g, path, behind);
  ide.set({ dir: path.split("/").slice(0, -1).join("/") });
  openPane("files");
  showCenter();
}

/** The file's bytes changed under its view (a PDF's pages): read it again. */
export async function refreshTab(path: string) {
  const { text, bytes } = await load(path);
  patch(path, { text, saved: text, bytes, rev: (ide.state.tabs.find((t) => t.path === path)?.rev ?? 0) + 1 });
}

/** Hand a copy of a file to the browser to save. */
export async function download(path: string) {
  const blob = await readBlob(path);
  if (!blob) throw new Error(`${path} isn't a file I can download.`);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = path.split("/").pop() ?? "file";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

/** Select a file in the File System and open it. A missing file still shows its folder. */
export function showFile(at: string) {
  const path = tidy(at);
  const folder = path.split("/").slice(0, -1).join("/");
  ide.set({ selected: path, into: folder });
  void openFile(path).catch(() => openDir(folder));
}

/** Show a folder in the File System. The code editor keeps the file it shows. */
export function openDir(dir: string) {
  ide.set({ dir: tidy(dir), view: "files" });
  openPane("files");
}

export const editTab = (path: string, text: string) => patch(path, { text });
export const togglePreview = (path: string) => patch(path, { preview: !ide.state.tabs.find((t) => t.path === path)?.preview });

export async function saveTab(path: string) {
  const tab = ide.state.tabs.find((t) => t.path === path);
  if (!tab || tab.text === tab.saved) return;
  await write(path, tab.text);
  patch(path, { saved: tab.text });
}

/** Close a file's tab in a group. Its last tab going, it asks first when the file has unsaved edits. */
export function closeFile(path: string, g: Group = 0) {
  const tab = ide.state.tabs.find((t) => t.path === path);
  if (tab && tab.in.some((other) => other !== g)) return settle(ide.state.tabs.map((t) => (t === tab ? { ...t, in: t.in.filter((x) => x !== g) } : t)));
  if (tab && tab.text !== tab.saved && !window.confirm(`Close ${path.split("/").pop()} without saving your changes?`)) return;
  closeTab(path);
}

/** Delete a file or folder, once confirmed, and close its tabs. (Arcanus's source is in git, so that can be undone.) */
export async function discard(path: string) {
  if (!window.confirm(`Delete ${path}?${path.startsWith(`${SOURCE}/`) ? "" : " This can't be undone."}`)) return;
  await remove(path);
  closeTab(path);
}

/** Close a tab, and any tab inside it when it is a folder that was removed or renamed. */
export function closeTab(path: string) {
  settle(ide.state.tabs.filter((t) => t.path !== path && !t.path.startsWith(`${path}/`)));
}
