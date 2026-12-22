"use client";

import { Check, type LucideIcon } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";

export type PopItem = { label: string; icon?: LucideIcon; kbd?: string; danger?: boolean; checked?: boolean; disabled?: boolean; run: () => unknown };

/** Put an open popover by its button: under it, or above it near the foot of the window, with that side of both in line.
 *  It would stay behind as the page scrolls, so that closes it; its own list scrolling doesn't. */
export function placeBy(list: HTMLElement, button: HTMLElement, side: "left" | "right" = "right") {
  const at = button.getBoundingClientRect();
  const below = at.bottom + 4 + list.offsetHeight <= window.innerHeight;
  const left = side === "left" ? Math.min(at.left, window.innerWidth - list.offsetWidth - 8) : at.right - list.offsetWidth;
  list.style.top = `${Math.max(4, below ? at.bottom + 4 : at.top - 4 - list.offsetHeight)}px`;
  list.style.left = `${Math.max(4, left)}px`;
  const scrolled = (e: Event) => {
    if (list.contains(e.target as Node)) return;
    list.hidePopover();
    window.removeEventListener("scroll", scrolled, true);
  };
  window.addEventListener("scroll", scrolled, true);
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
        {items.map(({ label: text, icon: Icon, kbd, danger, checked, disabled: off, run }) => (
          <button
            key={text}
            type="button"
            role={checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={checked}
            disabled={off}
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
