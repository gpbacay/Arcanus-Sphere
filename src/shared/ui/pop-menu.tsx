"use client";

import { Check, type LucideIcon } from "lucide-react";
import { useId, useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

/** `title`: shown on hover, such as why a disabled item can't be used. */
export type PopItem = { label: string; title?: string; icon?: LucideIcon; kbd?: string; danger?: boolean; checked?: boolean; disabled?: boolean; run: () => unknown };

const GAP = 4; // between a button and its list
const EDGE = 8; // between a list and the window's edge
const BESIDE = 280; // the least width worth opening beside something

/** Put an open popover by its button, all of it inside the window: under the button, or above it where there is more
 *  room, with that side of both in line until an edge is in the way. A list taller than the room scrolls. It is placed
 *  again as the window is resized; it would stay behind when what holds the button scrolls, so that closes it.
 *  "beside": level with the button instead, on the side with more room (a card about a row), where there is enough of it. */
export function placeBy(list: HTMLElement, button: HTMLElement, side: "left" | "right" | "beside" = "right") {
  const put = () => {
    const at = button.getBoundingClientRect();
    list.style.maxHeight = list.style.maxWidth = list.style.overflowY = "";
    const [before, after] = [at.left - GAP - EDGE, window.innerWidth - at.right - GAP - EDGE];
    if (side === "beside" && Math.max(before, after) >= BESIDE) {
      list.style.maxWidth = `${Math.max(before, after)}px`;
      list.style.maxHeight = `${window.innerHeight - 2 * EDGE}px`;
      list.style.overflowY = "auto";
      list.style.left = `${before > after ? at.left - GAP - list.offsetWidth : at.right + GAP}px`;
      list.style.top = `${Math.max(EDGE, Math.min(at.top, window.innerHeight - list.offsetHeight - EDGE))}px`;
      return;
    }
    const [under, over] = [window.innerHeight - at.bottom - GAP - EDGE, at.top - GAP - EDGE];
    const below = list.offsetHeight <= under || under >= over;
    const room = below ? under : over;
    if (list.offsetHeight > room) {
      list.style.maxHeight = `${room}px`;
      list.style.overflowY = "auto";
    }
    const left = side === "right" ? at.right - list.offsetWidth : at.left;
    list.style.top = `${below ? at.bottom + GAP : at.top - GAP - list.offsetHeight}px`;
    list.style.left = `${Math.max(EDGE, Math.min(left, window.innerWidth - list.offsetWidth - EDGE))}px`;
  };
  put();
  const open = new AbortController();
  const { signal } = open;
  const close = () => {
    open.abort();
    if (list.isConnected) list.hidePopover();
  };
  window.addEventListener("scroll", (e) => (e.target as Node).contains(button) && close(), { capture: true, signal });
  window.addEventListener("resize", () => (list.isConnected && button.checkVisibility() ? put() : close()), { signal });
  list.addEventListener("toggle", (e) => (e as ToggleEvent).newState === "closed" && open.abort(), { signal });
}

/**
 * A menu that is drawn only while it is open, by whoever holds its button (a menu bar, a menu with a search field): a
 * popover from the start, placed by `anchor(list)`, so no pane and no edge of the window cuts it. `onClose`: it closed
 * by itself, as what it hung from scrolled away.
 */
export function OpenMenu({ anchor, side, onClose, ...rest }: HTMLAttributes<HTMLDivElement> & { anchor: (list: HTMLElement) => HTMLElement | null; side?: "left" | "right"; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current!;
    el.showPopover();
    const by = anchor(el);
    if (by) placeBy(el, by, side);
    return () => el.hidePopover();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- placed once, as it opens
  }, []);
  return <div ref={list} popover="manual" role="menu" className="menu open-menu" onToggle={(e) => e.target === e.currentTarget && e.newState === "closed" && onClose()} {...rest} />;
}

/**
 * A small menu behind an icon button. The list is a popover: it opens in the top layer, so no pane's scrolling or
 * glass can clip it, closes on a click elsewhere or Esc, and sits under the button (above it near the foot of the window).
 */
export function PopMenu({ label, title, trigger, className = "", disabled, items }: { label: string; title?: string; trigger: ReactNode; className?: string; disabled?: boolean; items: PopItem[] }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);

  function place(e: React.ToggleEvent<HTMLDivElement>) {
    if (e.newState === "open" && button.current) placeBy(e.currentTarget, button.current);
  }

  return (
    <>
      <button ref={button} type="button" className={`icon-btn ${className}`} aria-label={label} title={title ?? label} disabled={disabled} popoverTarget={id} popoverTargetAction="toggle">
        {trigger}
      </button>
      <div id={id} popover="auto" role="menu" aria-label={label} className="menu pop-menu" onToggle={place}>
        {items.map(({ label: text, title: tip, icon: Icon, kbd, danger, checked, disabled: off, run }) => (
          <button
            key={text}
            type="button"
            role={checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={checked}
            disabled={off}
            title={tip}
            className={danger ? "menu-item danger" : "menu-item"}
            onClick={(e) => {
              e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
              void run();
            }}
          >
            {Icon ? <Icon size={14} aria-hidden /> : null}
            <span>{text}</span>
            {checked ? <Check size={14} aria-hidden /> : kbd ? <kbd>{kbd}</kbd> : null}
          </button>
        ))}
      </div>
    </>
  );
}
