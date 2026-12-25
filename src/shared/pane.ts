// The window's layout: three sections, left, center and right, each showing one page (the Artifacts or the File
// System) or none. The Artifacts page is tabbed: `artifact` is the tab it shows, and the chat is one of its tabs, which
// is also behind the bar of the artifacts that have one (shared/bar.ts), and is in the code editor while it is open (`chat`): a column at its right, or a tab among its files (`chatTab`). Any page fits any section, and any page can be closed: with the center empty, a side's page fills it until the center has one again. A side section can be expanded over the center; the center's page then moves to the other side, and that
// side's own page waits behind it until the side is collapsed. On a phone one page is in front (`front`); the others wait.
// Also the page or file Arcanus reads with every message.
import { Store, useStore } from "./store";
import { AR_ENGINE, CHAT, chatClosed, chatMoved, chatOpened, chatShown, chatTabbed, closed, EDITOR, editorInArtifacts, GRAPH, hasBar, hasChat, offChat, onlyChat, picked, placed, sectionOf, SETTINGS, settingsClosed, shifted, shownAt, THOUGHTS, toggled, type Docked, type Page, type Section, type Side, type View } from "./sections";

export { AR_ENGINE, barFor, CHAT, chatBuiltIn, chatDocks, chatInTabs, chatShown, EDITOR, editorInArtifacts, GRAPH, runningArtifact, sectionOf, SECTIONS, SETTINGS, shownAt, THOUGHTS } from "./sections";
export type { Docked, Page, Section, Side } from "./sections";

/** A page that can be closed: every page. */
export type PaneName = Page;
/** A file or web page handed to Arcanus. It goes into the model's context with each message until removed. */
export type Pinned = { label: string; text: string; href?: string };

const ARTIFACT_KEY = "arcanus.artifact";
const CHAT_TAB_KEY = "arcanus.chat-tab";

/** `artifact`: the Artifacts page's open tab, a file's name ("search-engine.html") or a built-in page ("knowledge-graph", "chat", "settings" or "editor"); "" is the AR Engine's.
 *  `artifactBack`: the last tab that isn't the editor, the chat or Settings, so closing the editor's place doesn't land on the first tab.
 *  `dock`: the bottom panel is open (at the foot of the code editor), `bottom` the tab it shows. */
export type State = View & { pinned: Pinned | null; dock: boolean; bottom: string; arOpen: boolean };

/** The artifacts in the bottom panel, not the top strip: the terminal (a page built into Arcanus: it runs the shell,
 *  which a sealed frame can't). It belongs to the editor: it is drawn only with the editor, never under another artifact. */
export const DOCKED = ["terminal"];

// The Artifacts with the open files (center), the AR Engine first among them, the terminal under the editor, and the
// File System (right) from the start; a phone shows the chat alone (app/Arcanus.tsx).
export const pane = new Store<State>({
  narrow: false, // read below, once there is a window
  left: null,
  chat: true,
  chatTab: false,
  chatFront: true,
  center: "artifacts",
  right: "files",
  expanded: null,
  pinned: null,
  artifact: "",
  artifactBack: "",
  front: "chat",
  settings: null,
  dock: true,
  bottom: "terminal",
  arOpen: false, // View in AR, open beside the AR Engine
  thoughts: true,
  thoughtsMin: false,
});

/** Where a page sits and shows: `home` its section, `at` where it is drawn (null: closed or covered), `wide` expanded, `front` the phone's top page. */
export function usePlace(page: Page) {
  const home = useStore(pane, (s) => sectionOf(s, page));
  const at = useStore(pane, (s) => shownAt(s, page));
  const wide = useStore(pane, (s) => !!s.expanded && s.expanded === sectionOf(s, page));
  const front = useStore(pane, (s) => s.front === page);
  return { home, at, wide, front };
}

const PHONE = "(max-width: 767px)";
const phone = () => globalThis.matchMedia?.(PHONE).matches ?? false;

/** Show a page: where it is if it is open, otherwise in its home section, in place of what was there. */
export const openPane = (page: Page) => pane.set(page === CHAT ? chatOpened(pane.state, phone()) : placed(phone() ? offChat(pane.state) : pane.state, page));

export const closePane = (page: Page) => pane.set(page === CHAT ? chatClosed(pane.state, phone()) : closed(pane.state, page));

/** Open a page, or on a phone bring it to the front if it is open behind another. A second press there closes it. */
export const togglePane = (page: Page) => pane.set(toggled(pane.state, page, phone()));

/** Remember which artifact tab is open. The editor doesn't replace the tab the user was on. On a phone the chat's tab is its page. */
export const pickArtifact = (id: string) => (id === CHAT && phone() ? openPane(CHAT) : pane.set(picked(pane.state, id)));

/** The chat's tab in the strip, pressed: a chat closed beside the artifact in use comes back beside it. */
export const pressChatTab = () => (phone() ? openPane(CHAT) : pane.set(chatTabbed(pane.state)));

/** Put the chat among the code editor's tabs, or back in the column at their right. Where it is, is kept on this device. */
export function moveChat(toTabs: boolean) {
  pane.set(chatMoved(pane.state, toTabs));
  try {
    localStorage.setItem(CHAT_TAB_KEY, toTabs ? "1" : "");
  } catch {
    /* storage blocked: it lasts until the next visit */
  }
}

/** Close the Settings tab: back to where it was opened from. */
export const closeSettings = () => pane.set(settingsClosed(pane.state, phone()));

/** Show the Graph of Thought beside the 3D graph, whole. */
export const showThoughts = () => pane.set({ thoughts: true, thoughtsMin: false });

/** Show one artifact: its tab, with the Artifacts page opened if it was closed. A docked one opens the bottom panel. */
export function openArtifact(artifact: string) {
  if (DOCKED.includes(artifact)) return openDock(artifact);
  if (artifact === "ar") return showAr(true); // View in AR is part of the AR Engine now
  if (artifact === THOUGHTS) {
    showThoughts();
    artifact = GRAPH;
  }
  pickArtifact(artifact);
  openPane("artifacts");
}

/** Show the artifact Arcanus answers with, as long as the reply you are reading stays in view: with the chat where it is
 *  drawn there too, or with the reply under its bar (hasBar), and not at all from the chat's own tab, or over it. The reply's card or
 *  links open it there. */
export function showWork(artifact: string) {
  const s = pane.state;
  if (!(phone() ? s.front === CHAT : chatShown(s))) openArtifact(artifact);
  else if (s.artifact !== CHAT && (hasChat(artifact, phone()) || (!phone() && hasBar(artifact)))) pickArtifact(artifact);
}

/** Open the bottom panel on a tab (the one it had, unless told). It goes with the code editor, which is shown for it. */
export function openDock(bottom = pane.state.bottom) {
  pane.set({ dock: true, bottom });
  if (editorInArtifacts(pane.state)) openArtifact(EDITOR);
}
export const closeDock = () => pane.set({ dock: false });
/** It is on screen: open, and the code editor is there to have it. */
export const dockShown = (s: State) => s.dock && (!editorInArtifacts(s) || (s.artifact === EDITOR && !!shownAt(s, "artifacts") && (!s.narrow || s.front === "artifacts")));

/** The tab from the last visit, and the chat's place in the code editor. Called once the page is up: sessionStorage isn't there while the server draws. */
export function restoreArtifactTab() {
  try {
    const saved = sessionStorage.getItem(ARTIFACT_KEY);
    if (saved && !pane.state.artifact) pane.set({ artifact: saved === THOUGHTS ? GRAPH : saved });
    if (localStorage.getItem(CHAT_TAB_KEY)) pane.set({ chatTab: true });
  } catch {
    /* private mode */
  }
}

/** Move a page to a section. The page there takes its place, so nothing is closed. */
export const movePane = (page: Docked, to: Section) => pane.set(shifted(pane.state, page, to));

/** The artifact shown in the code editor's place while the expanded File System draws the editor; null when it wasn't open. */
let inItsPlace: string | null = null;
/** Expand a side over the center, or put it back. The code editor open before it is open again after, with the file you
 *  were on, unless you chose another artifact meanwhile. */
export function toggleExpand(side: Side) {
  const s = pane.state;
  if (s.expanded !== side) {
    if (editorInArtifacts(s)) inItsPlace = s.artifact === EDITOR ? s.artifactBack || AR_ENGINE : null;
    return pane.set({ expanded: side });
  }
  pane.set({ expanded: null });
  if (inItsPlace !== null && pane.state.artifact === inItsPlace && editorInArtifacts(pane.state)) pickArtifact(EDITOR);
  inItsPlace = null;
}

/** A phone: the chat in front with the orb (the AR Engine) open behind it, which the phone shows above the chat.
 *  Every other page is put away: there a page takes the whole screen. */
export function phoneLayout() {
  pane.set(onlyChat(pane.state));
  openArtifact(AR_ENGINE);
  pane.set({ front: "chat" });
}

if (typeof window !== "undefined") {
  pane.set({ narrow: phone() });
  window.matchMedia?.(PHONE).addEventListener("change", (e) => pane.set({ narrow: e.matches }));
  // Not Settings: a reload (signing out is one) comes back to the tab under it.
  pane.subscribe(() => {
    try {
      if (pane.state.artifact && pane.state.artifact !== SETTINGS) sessionStorage.setItem(ARTIFACT_KEY, pane.state.artifact);
    } catch {
      /* private mode */
    }
  });
}

/** How much of an artifact's page the chat over it covers, in px from each edge, so the page keeps what is its own clear of
 *  it: on a phone, whose chat has the AR Engine behind it. */
export const cover = new Store({ left: 0, right: 0, bottom: 0, /** Over the AR Engine, where it floats in the middle: how far down its header reaches, and how far up from the foot its messages and message box do. */ head: 0, foot: 0 });

/** What says where the chat's column stands: its message box. None while that is an artifact's search field (shared/bar.ts):
 *  there is no column then. */
export const chatEdge = () => document.querySelector<HTMLElement>(".panel[data-at]:not([data-bar]) > .composer");

/** What the world map must credit for what it draws (its tiles' makers), as text and links in a row. */
export type Credit = { text: string; href?: string };
export const credits = new Store<{ row: Credit[] }>({ row: [] });
/** Put the map's credits in the status bar. False on a phone, which has no such bar: the map keeps them on itself. */
export function creditMap(row: Credit[]) {
  credits.set({ row });
  return !phone();
}

export const pin = (pinned: Pinned | null) => pane.set({ pinned });
/** Send a line to the chat as if typed there; false when it wasn't taken. The chat module fills it in (conversation.ts),
 *  so the File System can run a skill without importing the chat. */
export const chatLine: { send: (line: string) => boolean } = { send: () => false };

export function showAr(open: boolean) {
  pane.set({ arOpen: open });
  if (open) openArtifact(AR_ENGINE);
}
