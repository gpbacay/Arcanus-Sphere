// The one bar of an artifact that has a field of its own (the search engine, the world map, the Graph Engine, the Planner).
// There the chat's message box is drawn in the place of that field and does the work of both: it finds what the artifact
// holds as you type, and asks Arcanus, whose answer comes under it (chat/Answer.tsx). It is all of the chat that is there:
// the conversation is in the chat's own tab. The artifact says where its field is and what it can find (offerBar); the chat
// draws the bar there (chat/ChatPanel.tsx). An artifact that offers none (a page you edited before this) keeps its own field.
import { barFor, pane } from "./pane";
import { Store } from "./store";

export type BarIcon = "search" | "web" | "place" | "file" | "folder" | "thought" | "project" | "thing" | "add";
/** One thing found for the letters typed. `far`: how far away it is. `data`: the artifact's own, handed back to `go`. */
export type BarHit = { id: string; label: string; detail?: string; far?: string; icon: BarIcon; data?: unknown };

/** What an artifact can do with the words in the bar. */
export type Finder = {
  /** What the letters typed may be, at once; `paused`: you stopped typing, so slower places can be asked too. */
  hits?: (text: string, paused: boolean) => BarHit[] | Promise<BarHit[]>;
  /** The row that looks for your own words, for an artifact that can. Without it only a hit can be gone to. */
  /** `first`: Enter takes it even for words that read as a request; only a question goes to Arcanus. */
  own?: (text: string) => { detail: string; icon: BarIcon; first?: boolean } | null;
  /** The words so far, for an artifact that shows what it finds itself. */
  typed?: (text: string) => void;
  go: (text: string, hit?: BarHit) => void;
  /** The × in the bar: what was found is let go. */
  clear: () => void;
};

export type Rect = { x: number; y: number; width: number; height: number };
/** `anchor`: what the field's place is measured from; `at`: the field inside it (a sealed page's own coordinates), or null
 *  when the anchor is the field. `text`: what the field shows at rest; `filled`: there is something for × to clear. */
/** `column`: where the artifact's results start and how wide they are (same frame as `at`), so the answer lines up with them.
 *  `y` and `height`: the part of the page they scroll in, of one that has the answer scroll with them (pageScroll). */
/** `hint`: what the empty bar says, of one that isn't for searching. */
export type Bar = { finder: Finder; anchor: () => HTMLElement | null; at: Rect | null; hint?: string; text: string; filled: boolean; column?: { x: number; width: number; y?: number; height?: number } | null };

/** Each artifact's bar, by its id. Kept when the artifact goes, so the bar is in place at once when it comes back. */
export const bars = new Store<Record<string, Bar | undefined>>({});

export const offerBar = (artifact: string, bar: Bar) => bars.set({ [artifact]: bar });
export const dropBar = (artifact: string) => bars.set({ [artifact]: undefined });
/** What the field shows now. */
export function showInBar(artifact: string, now: Partial<Pick<Bar, "text" | "filled">>) {
  const bar = bars.state[artifact];
  if (bar) offerBar(artifact, { ...bar, ...now });
}

/** How far under the bar the answer to what you asked reaches, in px, so the artifact puts its own things under that. */
export const below = new Store({ px: 0 });

/** A page that has the answer among its results (the search engine) scrolls as one with it, whichever of the two you scroll.
 *  What the page says: how far down it is, null when the answer took it there, and how far down it goes. */
export const pageScroll = new Store<{ top: number | null; max: number }>({ top: null, max: 0 });
/** What the answer says: how far down you scrolled it, null when it is the page's to say. */
export const answerScroll = new Store<{ top: number | null }>({ top: null });

/** The chat's bar stands in for this artifact's own search field. */
export const standsIn = (artifact: string) => barFor(pane.state) === artifact && !!bars.state[artifact];

export const COMPOSER_ID = "arcanus-composer";
/** Put the cursor in the bar, for an artifact whose own field would take it. Never out of a field you are typing in, or
 *  away from what the keyboard is on. */
export function focusBar() {
  const now = document.activeElement;
  if (now?.matches("input, textarea, [contenteditable=true], :not(iframe):focus-visible")) return;
  document.getElementById(COMPOSER_ID)?.focus();
}
