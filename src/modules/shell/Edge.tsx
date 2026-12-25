"use client";

// The lines between the sidebar, the side sections and the center, and between the code editor and its chat: drag one (or focus it and use the arrow keys) to resize
// what it borders, double-click it for the width it came with. A width you set is kept on this device. globals.css
// (.app-shell) turns it into the columns, and holds a section to its share of a window made smaller since.
import { useLayoutEffect, useRef, useState } from "react";
import { chatDocks, chatShown, pane, shownAt, type Side } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { Grip } from "@/shared/ui/grip";

type Name = "side" | Side | "chat";

const KEY = "arcanus_widths_v1";
const STEP = 16; // px: an arrow key's
const FOLD = 128; // px: the sidebar dragged narrower than this folds to its icons
const SIDEBAR = { min: 200, max: 400 };
const SECTION = { min: 260, share: 0.6 }; // of the window beside the sidebar: the center keeps the rest
const COLUMN = { min: 300, code: 360 }; // the chat in the code editor, and what it leaves the code

function saved(): Record<Name, number | null> {
  let was: Partial<Record<Name, unknown>> = {};
  try {
    was = JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    /* storage blocked, or no browser yet: the widths it came with */
  }
  const px = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { side: px(was.side), left: px(was.left), right: px(was.right), chat: px(was.chat) };
}
/** The widths you set, in pixels; null is the one it came with. */
const widths = new Store(saved());

function size(name: Name, px: number | null) {
  widths.set({ [name]: px });
  try {
    localStorage.setItem(KEY, JSON.stringify(widths.state));
  } catch {
    /* storage blocked: it lasts until the next visit */
  }
}

/** The line at the edge of the sidebar, a side section or the code editor's chat. `folded` and `fold`: the sidebar's, as icons alone. `at`: the section the chat is in. */
export function Edge({ name, label, at, folded, fold }: { name: Name; label: string; at?: string; folded?: boolean; fold?: (to: boolean) => void }) {
  const set = useStore(widths, (s) => s[name]);
  const line = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState({ px: 0, max: 0 });

  /** Where the sidebar ends: the sections share what is right of it. */
  const start = () => document.querySelector(".app-side")?.getBoundingClientRect().right ?? 0;
  /** The code editor's pane, which the chat shares with the code. */
  const editor = () => document.querySelector(".artifacts-pane")?.getBoundingClientRect();
  /** The width with the line at `x`. */
  const wide = (x: number) => (name === "side" ? x : name === "left" ? x - start() : name === "chat" ? (editor()?.right ?? 0) - x : window.innerWidth - x);
  const min = name === "side" ? SIDEBAR.min : name === "chat" ? COLUMN.min : SECTION.min;
  const max = () => (name === "side" ? SIDEBAR.max : name === "chat" ? Math.round((editor()?.width ?? 0) - COLUMN.code) : Math.round((window.innerWidth - start()) * SECTION.share));
  const held = (px: number) => Math.round(Math.max(min, Math.min(max(), px)));
  const current = () => Math.round(wide(line.current!.getBoundingClientRect().x));

  // On the page itself, before it is painted: a drag moves the columns without drawing every pane again.
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    if (set === null) root.removeProperty(`--${name}-set`);
    else root.setProperty(`--${name}-set`, `${set}px`);
    setNow({ px: current(), max: max() });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two functions only measure the page
  }, [name, set, folded]);

  return (
    <div ref={line} className="edge" data-edge={name} data-at={at}>
      <Grip
        x
        label={label}
        title="Drag to resize, double-click to reset"
        value={now.px}
        min={min}
        max={now.max}
        drag={(x) => {
          const px = wide(x);
          if (fold && px < FOLD !== !!folded) fold(px < FOLD);
          if (!fold || px >= FOLD) size(name, held(px));
        }}
        nudge={(step) => {
          const px = current() + (name === "right" || name === "chat" ? -step : step) * STEP;
          if (folded) return step > 0 && fold?.(false);
          if (fold && px < min) return fold(true);
          size(name, held(px));
        }}
        reset={() => {
          fold?.(false);
          size(name, null);
        }}
      />
    </div>
  );
}

/** The lines of the side sections that have a page in them, and of the chat in the code editor. A section expanded over the center has none: it is as wide as it gets. */
export function SectionEdges() {
  const sides = useStore(pane, (s) => (["left", "right"] as const).filter((side) => s.expanded !== side && (shownAt(s, "artifacts") === side || shownAt(s, "files") === side)).join(" "));
  const chat = useStore(pane, (s) => (!s.narrow && chatDocks(s.artifact) && !s.chatTab && chatShown(s) ? shownAt(s, "artifacts") : null));
  return (
    <>
      {chat ? <Edge name="chat" at={chat} label="Resize the chat" /> : null}
      {sides.includes("left") ? <Edge name="left" label="Resize the left section" /> : null}
      {sides.includes("right") ? <Edge name="right" label="Resize the right section" /> : null}
    </>
  );
}
