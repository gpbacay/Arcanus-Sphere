// The conversations open as tabs in the chat, for the strips that aren't the chat's: moved into the main section, the chat is
// one of the code editor's tabs among the files (pane.chatTab). The chat hands its tabs over here (chat/ChatTabs.tsx), so the
// editor draws them without importing the chat. The chat itself is one element and never leaves its place in the page, so what
// you were typing outlives the move: the editor keeps the room for it, and it is drawn there (placeChat).
import type { ReactNode } from "react";
import { CHAT, pane } from "./pane";
import { Store } from "./store";
import type { HeldTab, StripTab } from "./ui/tab-strip";

type ChatStrip = {
  tabs: StripTab[];
  /** The key of the conversation in use. */
  current: string;
  choose: (key: string) => void;
  move: (key: string, before: string | null) => void;
  /** What to do with the chat, for the end of the strip. */
  tools: ReactNode;
};

export const chatStrip = new Store<ChatStrip>({ tabs: [], current: "", choose: () => {}, move: () => {}, tools: null });

export const isChat = (key: string) => chatStrip.state.tabs.some((t) => t.key === key);
/** The conversation a tab in hand stands for: itself, or the one in use for the chat's own tab in the Artifacts' strip. */
export const chatInHand = (tab: HeldTab) => (isChat(tab.key) ? tab.key : tab.strip === "artifact" && tab.key === CHAT ? chatStrip.state.current : "");

/** Keep the chat over `spot`, the room the code editor has for it, as the window or a pane changes size: --spot-x, -y, -w and
 *  -h on the chat, which globals.css draws it by. On the element, not in state: moving it draws nothing again. */
export function placeChat(spot: HTMLElement): () => void {
  let frame = 0;
  const put = () => {
    const box = spot.getBoundingClientRect();
    const chat = document.getElementById("chat-panel");
    if (!chat || !box.width) return;
    for (const [name, px] of Object.entries({ x: box.left, y: box.top, w: box.width, h: box.height })) chat.style.setProperty(`--spot-${name}`, `${px}px`);
  };
  // A page moved from one side to another can move the room without resizing it: once it has drawn.
  const later = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(put)));
  };
  put();
  const size = new ResizeObserver(put);
  size.observe(spot);
  const off = pane.subscribe(later);
  return () => {
    cancelAnimationFrame(frame);
    size.disconnect();
    off();
  };
}
