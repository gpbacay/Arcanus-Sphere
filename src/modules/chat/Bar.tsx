"use client";

// The chat's message box as an artifact's search field (shared/bar.ts): where it is drawn, what the letters typed find,
// and the list under it. What Enter does is the list's first row: asks.ts decides which.
import { AppWindow, Box, Boxes, Circle, CornerDownLeft, FileText, Folder, MapPin, Plus, Search, Sparkles, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { Bar, BarHit, BarIcon, Finder } from "@/shared/bar";
import { cover, pane } from "@/shared/pane";
import { asks, lettered, type Row } from "./asks";

/** In the bar while it is empty; and in a short one, on a phone or in a narrow pane. */
export const HINT = "Search or ask Arcanus";
export const SHORT_HINT = "Search or ask";
const SHORT = 320; // px
export const BAR_LIST = "bar-rows";
export const rowId = (i: number) => `bar-row-${i}`;

const ICONS: Record<BarIcon, LucideIcon> = { search: Search, web: AppWindow, place: MapPin, file: FileText, folder: Folder, thought: Circle, project: Boxes, thing: Box, add: Plus };
const LOW = 40; // px: the least height the bar's buttons fit in; a lower field is grown round its middle

/** Keep the bar where the artifact's own search field is, as the page, the panes or the chat change size: --bar-x, -y, -w
 *  and -h on the panel, which globals.css draws it by, and --bar-room, the panel's width. On the element, not in state:
 *  moving it draws nothing again. Returns whether it is a short one. */
export function useBarPlace(panel: RefObject<HTMLElement | null>, bar: Bar | null): boolean {
  const [short, setShort] = useState(false);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !bar) return;
    let frame = 0;
    const sizes = new ResizeObserver(() => put());
    let watched: HTMLElement | null = null;
    const put = () => {
      const anchor = bar.anchor();
      if (!anchor) {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(put); // the artifact is still being drawn
        return;
      }
      if (anchor !== watched) sizes.observe((watched = anchor));
      const [from, box] = [el.getBoundingClientRect(), anchor.getBoundingClientRect()];
      if (!box.width) return;
      const at = bar.at ?? { x: 0, y: 0, width: box.width, height: box.height };
      const height = Math.max(LOW, at.height);
      const px = { x: box.left + at.x - from.left, y: box.top + at.y - (height - at.height) / 2 - from.top, w: at.width, h: height, room: from.width };
      for (const [name, value] of Object.entries(px)) el.style.setProperty(`--bar-${name}`, `${Math.round(value)}px`);
      // The page's results column, when it has one: the answer is laid on it (globals.css, [data-overview]), so they line up.
      const { column } = bar;
      el.style.setProperty("--bar-col-x", column ? `${Math.round(box.left + column.x - from.left)}px` : "");
      el.style.setProperty("--bar-col-w", column ? `${Math.round(column.width)}px` : "");
      // And where they scroll: the answer is in there with them (InPage.tsx).
      const { y, height: tall } = column ?? {};
      el.style.setProperty("--bar-col-y", y === undefined ? "" : `${Math.round(box.top + y - from.top)}px`);
      el.style.setProperty("--bar-col-h", tall === undefined ? "" : `${Math.round(tall)}px`);
      el.toggleAttribute("data-results", y !== undefined && tall !== undefined);
      setShort(px.w < SHORT);
    };
    // A page moved, opened or closed moves the field without resizing it: once it has drawn.
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => (frame = requestAnimationFrame(put)));
    };
    put();
    sizes.observe(el);
    const offs = [pane.subscribe(later), cover.subscribe(later)];
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      offs.forEach((off) => off());
    };
  }, [panel, bar]);
  return short;
}

const NONE: BarHit[] = [];
/** What the artifact finds for the letters typed: at once, and again once you pause. `on`: the list can show. Words said
 *  to Arcanus are looked for nowhere. `still`: the arrow keys are in the list, so it holds as it is. */
export function useHits(finder: Finder | undefined, text: string, on: boolean, still: RefObject<boolean>): BarHit[] {
  const [hits, setHits] = useState(NONE);
  const query = on && !asks(text) && !text.includes("@") ? text.trim() : "";
  useEffect(() => {
    if (!finder?.hits || !query) return setHits(NONE);
    let live = true;
    const look = async (paused: boolean) => {
      const found = await Promise.resolve(finder.hits!(query, paused)).catch(() => null);
      if (live && found && !still.current) setHits(found);
    };
    void look(false);
    const pause = setTimeout(look, 300, true);
    return () => {
      live = false;
      clearTimeout(pause);
    };
  }, [finder, query, still]);
  return hits;
}

/** The rows under the bar: your words looked for or asked, and what they may be the beginning of. */
export function BarList({ rows, active, text, finder, onPoint, onPick }: { rows: Row[]; active: number; text: string; finder: Finder; onPoint: (i: number) => void; onPick: (row: Row) => void }) {
  const said = text.trim();
  return (
    <div className="commands bar-rows" id={BAR_LIST} role="listbox" aria-label="Search or ask">
      {rows.map((row, i) => {
        const hit = row.kind === "hit" ? row.hit : null;
        const own = row.kind === "find" ? finder.own!(said) : null;
        const Icon = hit ? ICONS[hit.icon] : own ? ICONS[own.icon] : Sparkles;
        return (
          <button
            key={hit ? `hit:${hit.id}` : row.kind}
            id={rowId(i)}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            data-kind={row.kind}
            onMouseDown={(e) => e.preventDefault()} // the field keeps the cursor
            onMouseMove={() => i !== active && onPoint(i)} // not on enter: the list opening under a resting pointer picks nothing
            onClick={() => onPick(row)}
          >
            <Icon size={16} aria-hidden />
            <span className="bar-row-words">
              <span className="truncate">{hit ? lettered(hit.label, said).map((part, k) => (part.on ? <b key={k}>{part.text}</b> : part.text)) : said}</span>
              <small className="truncate">{hit ? hit.detail : own ? own.detail : "Ask Arcanus"}</small>
            </span>
            {hit?.far ? <small className="bar-row-far">{hit.far}</small> : null}
            <CornerDownLeft className="bar-row-enter" size={14} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
