// The window's layout: three sections, left, center and right, each showing one page (the Artifacts or the File
// System) or none. The Artifacts page is tabbed: `artifact` is the tab it shows, and the chat is one of its tabs, which
// also floats over the AR Engine and the map while it is open (`chat`). Any page fits any section, and any page can be closed: with the center empty, a side's page fills it until the center has one again. A side section can be expanded over the center; the center's page then moves to the other side, and that
// side's own page waits behind it until the side is collapsed. On a phone one page is in front (`front`); the others wait.
// Also the page or file Arcanus reads with every message.
import { useIsMobile } from "./hooks/use-mobile";
import { Store, useStore } from "./store";
import { AR_ENGINE, CHAT, chatClosed, chatFloats, chatInGraph, chatOpened, chatShown, closed, GRAPH, offChat, onlyChat, filesDrawEditor, picked, placed, sectionOf, SETTINGS, settingsClosed, shifted, shownAt, THOUGHTS, toggled, type Docked, type Page, type Section, type Side, type View } from "./sections";

export { AR_ENGINE, CHAT, chatFloats, chatShown, dockInArtifacts, editorInArtifacts, GRAPH, filesDrawEditor, runningArtifact, sectionOf, SECTIONS, SETTINGS, shownAt, THOUGHTS } from "./sections";
export type { Docked, Page, Section, Side } from "./sections";

/** A page that can be closed: every page. */
export type PaneName = Page;
/** A file or web page handed to Arcanus. It goes into the model's context with each message until removed. */
export type Pinned = { label: string; text: string; href?: string };

const ARTIFACT_KEY = "arcanus.artifact";

/** `artifact`: the Artifacts page's open tab, a file's name ("search-engine.html") or a built-in page ("knowledge-graph", "chat", "settings" or "editor"); "" is the AR Engine's.
 *  `artifactBack`: the last tab that isn't the editor, the chat or Settings, so closing the editor's place doesn't land on the first tab.
 *  `dock`: the bottom panel is open (at the foot of the center, sections.ts: dockInArtifacts), `bottom` the tab it shows. */
export type State = View & { pinned: Pinned | null; dock: boolean; bottom: string; arOpen: boolean };

/** The artifacts in the bottom panel, not the top strip: the terminal (a page built into Arcanus: it runs the shell,
 *  which a sealed frame can't). It belongs to the editor: it is drawn only with the editor, never under another artifact. */
export const DOCKED = ["terminal"];

// The Artifacts with the open files (center), the chat over the AR Engine, the terminal under the editor, and the
// File System (right) from the start; a phone shows the chat alone (app/page.tsx).
export const pane = new Store<State>({
  narrow: false, // read below, once there is a window
  left: null,
  chat: true,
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

/** The chat is in the Graph Engine now (sections.ts chatInGraph): it draws the chat, and the chat's own panel doesn't. */
export function useChatInGraph() {
  const narrow = useIsMobile();
  return useStore(pane, (s) => chatInGraph(s, narrow));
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

/** Close the Settings tab: back to where it was opened from. */
export const closeSettings = () => pane.set(settingsClosed(pane.state, phone()));

/** Show the Graph of Thought beside the 3D graph, whole, with the chat under it if that is open. */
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

/** Show the artifact Arcanus answers with, as long as the chat you are reading stays in view: behind it where it floats,
 *  and not at all from its own tab, or over it. The reply's card or links open it there. */
export function showWork(artifact: string) {
  const s = pane.state;
  if (!(phone() ? s.front === CHAT : chatShown(s))) openArtifact(artifact);
  else if (s.artifact !== CHAT && chatFloats(artifact)) pickArtifact(artifact);
}

/** Open the bottom panel on a tab (the one it had, unless told). It goes with the editor: unless the File System is
 *  drawing it or the Artifacts' Editor tab is open, the File System opens expanded to hold both. */
export function openDock(bottom = pane.state.bottom) {
  pane.set({ dock: true, bottom });
  const s = pane.state;
  if (filesDrawEditor(s) || (s.artifact === "editor" && shownAt(s, "artifacts"))) return;
  openPane("files");
  const side = shownAt(pane.state, "files");
  if (side === "left" || side === "right") pane.set({ expanded: side });
}
export const closeDock = () => pane.set({ dock: false });
export const toggleDock = () => (pane.state.dock ? closeDock() : openDock());

/** The tab from the last visit. Called once the page is up: sessionStorage isn't there while the server draws. */
export function restoreArtifactTab() {
  try {
    const saved = sessionStorage.getItem(ARTIFACT_KEY);
    if (saved && !pane.state.artifact) pane.set({ artifact: saved === THOUGHTS ? GRAPH : saved });
  } catch {
    /* private mode */
  }
}

/** Move a page to a section. The page there takes its place, so nothing is closed. */
export const movePane = (page: Docked, to: Section) => pane.set(shifted(pane.state, page, to));

export const toggleExpand = (side: Side) => pane.set({ expanded: pane.state.expanded === side ? null : side });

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

/** How much of the Artifacts' page the chat floating over it covers, in px from each edge (the AR Engine, the map),
 *  so the page keeps its own controls clear of it. `middle`: the width of a chat standing in the middle of the map,
 *  with room on both sides of it. */
export const cover = new Store({ left: 0, right: 0, bottom: 0, middle: 0 });

/** The map's search is offering places. On a phone its list opens where the chat lies over the map, so the chat steps back. */
export const choosing = new Store({ on: false });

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
