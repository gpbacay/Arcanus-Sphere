// Where each page sits. Pure, so sections are checked from Node (sections.check.ts) without the React store.
/** A page that sits in a section. The chat doesn't: it is a tab of the Artifacts (CHAT), or part of one of them. */
export type Docked = "artifacts" | "files";
export type Page = "chat" | Docked;
export type Section = "left" | "center" | "right";
export type Side = "left" | "right";
export const SECTIONS: Section[] = ["left", "center", "right"];

export type Layout = Record<Section, Docked | null>;
/** The part of the window the layout functions read and write. */
export type View = Layout & { /** a phone: one page at a time, each the whole window */ narrow: boolean; /** the chat is open beside the code editor, and on a phone */ chat: boolean; /** in the code editor it is a tab among the files, not the column at the right */ chatTab: boolean; /** and that tab is the one shown there */ chatFront: boolean; /** the Graph of Thought is open beside the Graph Engine's 3D graph */ thoughts: boolean; /** and minimized to its bar */ thoughtsMin: boolean; expanded: Side | null; artifact: string; artifactBack: string; front: Page | null; /** Settings has a tab: the tab and the front page it was opened over. Null: it is closed */ settings: { tab: string; front: Page | null } | null };

// The workbench: the chat and the artifacts are the center's tabs, the code editor one of them, the File System is on the right.
const HOME: Record<Docked, Section> = { artifacts: "center", files: "right" };

/** The AR Engine (sphere.html) holds View in AR: opening it shows that artifact with View in AR beside it. */
export const AR_ENGINE = "sphere.html";
/** The Graph Engine: the files as a 3D graph with the thoughts round them, and the Graph of Thought beside it: the same
 *  thoughts as a list, drawn by a file of its own. They are one artifact, so the file has no tab. */
export const GRAPH = "knowledge-graph";
export const THOUGHTS = "graph-of-thought.html";
/** The chat's own tab in the Artifacts' strip. */
export const CHAT = "chat";
/** Settings, a tab only while it is open: a page built into Arcanus (it takes passwords and keys, which a sealed file must not see). */
export const SETTINGS = "settings";
/** The code editor: the open files as tabs of its own, the terminal under them and the chat beside them. */
export const EDITOR = "editor";
const MAP = "world-map.html";
const SEARCH = "search-engine.html";
/** The code editor has the chat while it is open, as in Cursor: as a column of its own at its right, or as one of its tabs. */
export const chatDocks = (artifact: string) => artifact === EDITOR;
/** The code editor has the chat as one of its tabs, among the files. */
export const chatInTabs = (s: View) => !s.narrow && chatDocks(s.artifact) && s.chat && s.chatTab;
/** The AR Engine is Arcanus's body, and the chat is part of it: always there, minimized at most, never closed. "" is the tab
 *  shown at the start, the same one. */
export const chatBuiltIn = (artifact: string) => ["", AR_ENGINE].includes(artifact);
/** The artifacts the whole chat is drawn with: floating over the AR Engine, docked beside the code editor. A phone has no room beside. */
export const hasChat = (artifact: string, narrow = false) => chatBuiltIn(artifact) || (!narrow && chatDocks(artifact));
/** The ones with a search field of their own. Of the chat they have only its message box, in that field's place, with the
 *  answer under it (shared/bar.ts); the conversation is in the chat's own tab. */
export const hasBar = (artifact: string) => [SEARCH, MAP, GRAPH].includes(artifact);

/** The section a page is in, or null when it is closed. The chat's is the Artifacts'. */
export function sectionOf(s: View, page: Page): Section | null {
  if (page === "chat") return s.chat || s.artifact === CHAT || chatBuiltIn(s.artifact) ? (sectionOf(s, "artifacts") ?? "center") : null;
  return SECTIONS.find((k) => s[k] === page) ?? null;
}

/** The page that takes the center while no page is in it, so the middle of the window is never empty: the one that is
 *  open or, with one on each side, the Artifacts, unless a side is expanded over the center. A phone has no middle: there
 *  a file still opens as a page of its own, not squeezed in with the folders. */
function fills(s: View): Docked | null {
  if (s.center || s.narrow) return null;
  if (s.left && s.right) return s.expanded ? null : "artifacts";
  return s.left ?? s.right;
}

/** Where a page is drawn: its section, the center when it fills that, or the other side when it is the center's and a side
 *  is expanded over it. Null when it is closed, or waiting behind the center's page. Its own section stays the one it
 *  was put in, so it goes back there when the center has a page again. */
export function shownAt(s: View, page: Page): Section | null {
  const home = sectionOf(s, page);
  if (page === "chat") return home && (shownAt(s, "artifacts") ?? "center");
  if (page === fills(s)) return "center";
  if (!home || !s.expanded) return home;
  const other: Side = s.expanded === "left" ? "right" : "left";
  if (home === "center") return other;
  if (home === other) return s.center ? null : other;
  return home;
}

/** A wide window shows the chat: its tab is the one in use, or the AR Engine, or it is open over the artifact that is. Among
 *  the code editor's tabs, it is behind the file while that is the one shown. */
export const chatShown = (s: View) => !!shownAt(s, "artifacts") && (s.artifact === CHAT || chatBuiltIn(s.artifact) || (s.chat && hasChat(s.artifact) && (!chatInTabs(s) || s.chatFront)));

/** The artifact on screen whose own search field the chat's message box stands in for (hasBar), or "". On a phone the
 *  Artifacts are in front: the chat there is a page of its own. */
export const barFor = (s: View): string => (hasBar(s.artifact) && shownAt(s, "artifacts") && (!s.narrow || s.front === "artifacts") ? s.artifact : "");

/** The File System is drawing the editor itself: that section is expanded, or the File System sits in the center. */
export const filesDrawEditor = (s: View) => (s.expanded !== null && s[s.expanded] === "files") || shownAt(s, "files") === "center";
/** The code editor is an artifact, with a tab whether or not a file is open, while the File System isn't drawing it. The
 *  bottom panel (the terminal) goes with it, to the foot of whichever draws it. */
export const editorInArtifacts = (s: View) => !filesDrawEditor(s);

const openPage = (s: Layout & { chat: boolean }): Page | null => (s.chat ? CHAT : (SECTIONS.map((k) => s[k]).find((p) => !!p) ?? null));

function finish(s: View, next: Layout, page?: Docked): View {
  const merged = { ...s, ...next };
  const expanded = merged.expanded && next[merged.expanded] && (!page || shownAt(merged, page)) ? merged.expanded : null;
  return { ...merged, expanded, ...(page ? { front: page } : {}) };
}

/** Show a page in its home section, in place of what was there, and bring it to the front. */
export function placed(s: View, page: Docked): View {
  if (sectionOf(s, page)) return { ...s, expanded: shownAt(s, page) ? s.expanded : null, front: page };
  const next: Layout = { left: s.left, center: s.center, right: s.right };
  next[HOME[page]] = page;
  return finish(s, next, page);
}

/** Close a page. The front page, once closed, is the next one that is still open. */
export function closed(s: View, page: Docked): View {
  const from = sectionOf(s, page);
  if (!from) return s;
  const next: Layout = { ...{ left: s.left, center: s.center, right: s.right }, [from]: null };
  const laid = finish(s, next);
  return s.front === page ? { ...laid, front: openPage(laid) } : laid;
}

/** The artifact shown when the chat's tab isn't: the last one before it. A phone has no use for that tab. */
export const offChat = (s: View): View => (s.artifact === CHAT ? { ...s, artifact: s.artifactBack } : s);

/** Show the chat: with the artifact in use when it is drawn there, otherwise in its tab. On a phone it is a page of its own. */
export function chatOpened(s: View, narrow: boolean): View {
  if (narrow) return { ...offChat(s), chat: true, front: CHAT };
  const over = !!shownAt(s, "artifacts") && hasChat(s.artifact);
  return { ...placed(s, "artifacts"), ...(over ? { chat: true, chatFront: true } : picked(s, CHAT)), front: CHAT };
}

/** Put the chat in the code editor among the files' tabs, or in the column at the right of them, and show it there. */
export const chatMoved = (s: View, chatTab: boolean): View => ({ ...placed(s, "artifacts"), ...picked(s, EDITOR), chat: true, chatTab, chatFront: true, front: CHAT });

/** The chat's tab pressed. Closed in the code editor, or behind a file there, it opens there again; otherwise its tab does. */
export const chatTabbed = (s: View): View => (chatDocks(s.artifact) && !chatShown(s) ? chatOpened(s, false) : { ...s, ...picked(s, CHAT) });

/** Put the chat away: from its tab, back to the artifact before it. */
export function chatClosed(s: View, narrow: boolean): View {
  if (!narrow && s.artifact === CHAT) return { ...offChat(s), chat: false };
  const next = { ...s, chat: false };
  return s.front === CHAT ? { ...next, front: openPage(next) } : next;
}

/** Open a page, or on a phone bring an open one to the front. A second press there closes it. The AR Engine's own chat isn't
 *  closed: from there the chat's tab opens. */
export function toggled(s: View, page: Page, narrow: boolean): View {
  if (page === CHAT && !narrow && shownAt(s, "artifacts") && chatBuiltIn(s.artifact)) return { ...s, ...picked(s, CHAT), front: CHAT };
  if (page === CHAT) return (narrow ? s.front === CHAT : chatShown(s)) ? chatClosed(s, narrow) : chatOpened(s, narrow);
  if (!sectionOf(s, page)) return placed(s, page);
  if (narrow && s.front !== page) return { ...s, front: page };
  return closed(s, page);
}

/** Move a page. The page in the destination takes its place, so nothing is closed. */
export function shifted(s: View, page: Docked, to: Section): View {
  const next: Layout = { left: s.left, center: s.center, right: s.right };
  const from = sectionOf(s, page);
  if (!from || from === to) return s;
  next[from] = next[to];
  next[to] = page;
  return { ...s, ...next, expanded: null, front: page };
}

/** Every page but the chat put away. */
export function onlyChat(s: View): View {
  return { ...offChat(s), left: null, center: null, right: null, chat: true, expanded: null, front: CHAT };
}

/** The artifact read with a message: the HTML one on screen, or behind the chat's tab the one you came from. Never the AR Engine, which is Arcanus's own body and on
 *  screen by default: nobody attached it, and a small model copied its source into unrelated replies. @ attaches it. */
export function runningArtifact(s: View): string {
  const id = shownAt(s, "artifacts") ? offChat(s).artifact : "";
  return /\.html?$/i.test(id) && id !== AR_ENGINE ? id : "";
}

/** Close Settings: back to the tab it was opened over, and on a phone to the page. From another tab, only its tab goes. */
export function settingsClosed(s: View, narrow: boolean): View {
  const from = s.settings;
  if (!from || s.artifact !== SETTINGS) return { ...s, settings: null };
  const next = { ...s, artifact: from.tab, settings: null };
  return { ...next, front: narrow && from.front && sectionOf(next, from.front) ? from.front : s.front };
}

/** The editor, the chat and Settings don't replace the artifact tab the user was on. Choosing the chat's tab opens the
 *  chat: it is beside the code editor again, where it may have been closed. Choosing Settings' opens it. */
export function picked(s: Pick<View, "artifact" | "artifactBack" | "front">, id: string) {
  const passing = (tab: string) => tab === EDITOR || tab === CHAT || tab === SETTINGS;
  const artifactBack = !passing(id) ? id : s.artifactBack || (passing(s.artifact) ? "" : s.artifact);
  const opened = id === SETTINGS && s.artifact !== SETTINGS ? { settings: { tab: s.artifact, front: s.front } } : {};
  return { artifact: id, artifactBack, ...(id === CHAT ? { chat: true } : {}), ...opened };
}
