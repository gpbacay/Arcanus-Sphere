"use client";

// A strip of tabs, as in VS Code and Cursor: the Artifacts', the code editor's open files, and the conversations open in its
// chat. Drag a tab to put it somewhere else: a line shows where it lands, and the strip scrolls when you hold it at an edge.
// Ctrl+Shift+Left and Right move the one the keyboard is on; Delete or a middle click closes one that can be. A strip, or the
// room under it (TabDrop), can take a tab of another strip as well: the chat's among the code editor's files.
import { X, type LucideIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, type DragEvent, type HTMLAttributes, type KeyboardEvent } from "react";
import { Store, useStore } from "../store";

/** One tab. `note`: said quietly after its name, to tell two of the same name apart. `title`: its tooltip. `panel`: the id of
 *  what it shows. `live`: work goes on in it. `close`: for one that can be closed. */
export type StripTab = { key: string; label: string; icon: LucideIcon; note?: string; title?: string; panel?: string; dirty?: boolean; live?: boolean; close?: () => void };

/** The id of a tab's button, in the strip called `strip`. */
export const tabId = (strip: string, key: string) => `${strip}-tab-${key.replace(/\s/g, "_")}`;

/** The tab in hand, whichever strip it is from; and the strip or the room it is over, with where it lands there: before that
 *  tab, last (null), or it stays (false). One store for them all, so however a drag ends, no mark of it is left anywhere. */
export type HeldTab = { strip: string; key: string };
type Landing = string | null | false;
const hand = new Store<{ tab: HeldTab | null; over: string; to: Landing }>({ tab: null, over: "", to: false });
const letGo = () => hand.set({ tab: null, over: "", to: false });
const point = (over: string, to: Landing) => (hand.state.over !== over || hand.state.to !== to) && hand.set({ over, to });
const leave = (e: DragEvent, id: string) => hand.state.over === id && !e.currentTarget.contains(e.relatedTarget as Node | null) && point("", false);
/** What letting go of a tab from another strip does: putting it just before the tab `before`, or last when that is null.
 *  Nothing for one that has no place here. */
export type Take = (tab: HeldTab) => ((before: string | null) => void) | undefined;

const EDGE = 40; // px: held this near an end of the strip, a tab scrolls it
const SCROLL = 14; // px: by this much each time the drag reports

type Props<T> = {
  /** The strip's own name, for its tabs' ids. */
  name: string;
  label: string;
  /** A strip inside an artifact: lower, and the open tab takes the tone of what it shows, not a bar. */
  small?: boolean;
  tabs: T[];
  active?: T;
  /** Changes when the pane comes to the front: the open tab is brought into view again. */
  front?: boolean;
  choose: (tab: T) => void;
  /** Put the tab `key` just before the tab `before`, or last when that is null. */
  move: (key: string, before: string | null) => void;
  take?: Take;
};

export function TabStrip<T extends StripTab>({ name, label: about, small, tabs, active, front, choose, move, take }: Props<T>) {
  const strip = useRef<HTMLDivElement>(null);
  const held = useStore(hand, (s) => (s.tab?.strip === name ? s.tab.key : null)); // the tab in hand, when it is one of these
  const id = useId();
  const drop = useStore(hand, (s) => (s.over === id ? s.to : false)); // where it lands, over this strip
  const last = tabs.at(-1)?.key;
  const places = tabs.map((t) => t.key).join("\n");

  // The tabs keep their names while there is room for them all; short of it, all but the open one are their icons (a small
  // strip's keep them, and scroll). And the open tab is in view, its close button too: one opened just now is at the far end.
  useLayoutEffect(() => {
    const el = strip.current!;
    const fit = () => {
      if (!small) {
        el.removeAttribute("data-icons");
        el.toggleAttribute("data-icons", el.scrollWidth > el.clientWidth);
      }
      el.querySelector(".art-slot[data-on]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    fit();
    const size = new ResizeObserver(fit);
    size.observe(el);
    return () => size.disconnect();
  }, [small, active?.key, front, places]);

  /** The focus follows the tab: moving it in the page, or drawing the one it goes to, would lose it. */
  const focus = (key: string) => requestAnimationFrame(() => document.getElementById(tabId(name, key))?.focus());

  function keys(e: KeyboardEvent) {
    const on = tabs.find((t) => tabId(name, t.key) === document.activeElement?.id);
    if (e.key === "Delete" && on?.close) {
      e.preventDefault();
      on.close();
      requestAnimationFrame(() => strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
      return;
    }
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step || !active) return;
    if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
      e.preventDefault();
      const tab = on ?? active;
      const at = tabs.indexOf(tab);
      if (tabs[at + step]) move(tab.key, step < 0 ? tabs[at - 1].key : (tabs[at + 2]?.key ?? null));
      return focus(tab.key);
    }
    const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    choose(next);
    focus(next.key); // after the artifact has mounted: one that takes the focus as it opens would end the arrowing there
  }

  /** What letting go of the tab in hand here does. Nothing: something else is being dragged, or a tab with no place here. */
  const putting = () => {
    const { tab } = hand.state;
    if (!tab) return undefined;
    return tab.strip === name ? (before: string | null) => move(tab.key, before) : take?.(tab);
  };
  /** Where the tab in hand would land, with the pointer over `key`: before it from its left half, after it from its right. */
  function landing(e: DragEvent, key: string): Landing {
    const box = e.currentTarget.getBoundingClientRect();
    const at = tabs.findIndex((t) => t.key === key) + (e.clientX > box.left + box.width / 2 ? 1 : 0);
    const from = tabs.findIndex((t) => t.key === held);
    return from >= 0 && (at === from || at === from + 1) ? false : (tabs[at]?.key ?? null); // beside itself: it stays
  }
  const over = (e: DragEvent, to: Landing) => {
    if (!putting()) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    point(id, to);
    const el = strip.current!;
    const box = el.getBoundingClientRect();
    if (e.clientX < box.left + EDGE) el.scrollLeft -= SCROLL;
    else if (e.clientX > box.right - EDGE) el.scrollLeft += SCROLL;
  };
  const land = (e: DragEvent, to: Landing) => {
    const put = putting();
    if (!put) return;
    e.preventDefault();
    e.stopPropagation();
    letGo(); // here, not only as the drag ends: a tab that leaves its strip is not there to hear that
    if (to !== false) put(to);
  };
  const past = held === last ? false : null; // the room after the last tab

  return (
    <div
      ref={strip}
      className="art-tabs"
      role="tablist"
      aria-label={about}
      data-small={small || undefined}
      data-moving={held !== null || undefined}
      onKeyDown={keys}
      onWheel={(e) => {
        if (!e.deltaX && !e.shiftKey) e.currentTarget.scrollLeft += e.deltaY; // a plain wheel, when there are more tabs than room
      }}
      onDragOver={(e) => over(e, past)}
      onDrop={(e) => land(e, past)}
      onDragLeave={(e) => leave(e, id)}
    >
      {tabs.map((tab) => {
        const { key, label, note, title, panel, dirty, live, close, icon: Icon } = tab;
        const on = tab === active;
        return (
          <div
            key={key}
            className="art-slot"
            role="presentation"
            draggable
            data-on={on || undefined}
            data-dragging={held === key || undefined}
            data-drop={drop === key ? "before" : drop === null && key === last ? "after" : undefined}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("application/x-arcanus-tab", "1"); // no text: dropped in a field or a file, it types nothing
              hand.set({ tab: { strip: name, key } });
            }}
            onDragEnd={letGo}
            onDragOver={(e) => over(e, landing(e, key))}
            onDrop={(e) => land(e, landing(e, key))}
            onMouseDown={(e) => e.button === 1 && close && e.preventDefault()} // no autoscroll: a middle click closes it
            onAuxClick={(e) => e.button === 1 && close?.()}
          >
            <button
              type="button"
              role="tab"
              id={tabId(name, key)}
              className={small ? "sub-tab" : "art-tab"}
              aria-selected={on}
              aria-controls={panel}
              aria-label={dirty ? `${label}, unsaved changes` : live ? `${label}, answering` : label}
              aria-keyshortcuts="Control+Shift+ArrowLeft Control+Shift+ArrowRight"
              title={`${title ?? label}\nDrag to move`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(tab)}
            >
              {live ? <i className="tab-live" aria-hidden /> : <Icon size={small ? 14 : 15} aria-hidden />}
              <span>{label}</span>
              {note ? <small>{note}</small> : null}
              {dirty ? <i className="tab-dirty" aria-hidden /> : null}
            </button>
            {close ? (
              <button type="button" className="art-close" aria-label={`Close ${label}`} title="Close" onClick={close}>
                <X size={12} />
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
/** The room under a strip, where a tab of another can be dropped as well as on the strip. Whatever the tab in hand is, what is
 *  in the room never hears of it: the code editor moves its text caret under anything dragged over it, and draws the file
 *  again at each step. */
export function TabDrop({ take, children, ...rest }: HTMLAttributes<HTMLDivElement> & { take?: Take }) {
  const id = useId();
  const over = useStore(hand, (s) => s.over === id);
  const hear = (e: DragEvent, drop = false) => {
    const { tab } = hand.state;
    if (!tab) return;
    e.stopPropagation();
    const put = take?.(tab);
    if (!put) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (!drop) return point(id, null);
    letGo();
    put(null);
  };
  return (
    <div {...rest} data-take={over || undefined} onDragEnterCapture={hear} onDragOverCapture={hear} onDropCapture={(e) => hear(e, true)} onDragLeave={(e) => leave(e, id)}>
      {children}
    </div>
  );
}
