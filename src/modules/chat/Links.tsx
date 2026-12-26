"use client";

// The web in a reply, when it used the search engine: the sites an answer rests on, as a chip at its end that opens
// their list; and a page it opened, read or found, as a card. Each opens in the search engine (openLink). They are real
// links, so a Ctrl, middle or right click still does what it does to any link, in your own browser.
import { Globe, Maximize2 } from "lucide-react";
import { useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { openLink, siteOf } from "@/modules/web";
import type { Result } from "@/shared/html";
import { placeBy } from "@/shared/ui/pop-menu";

/** A picture from the site it is of; `none` when the site won't give it, or with no connection. */
function Picture({ src, className, none = null }: { src?: string; className: string; none?: ReactNode }) {
  const [failed, setFailed] = useState("");
  if (!src || failed === src) return none;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" draggable={false} onError={() => setFailed(src)} />;
}

/** The site's own icon and its address: the address, not a name the page gives itself, says who it is. */
function Site({ url }: { url: string }) {
  return (
    <>
      <Picture className="site-icon" src={`https://${new URL(url).host}/favicon.ico`} none={<Globe className="site-icon" aria-hidden />} />
      <span className="site-name">{siteOf(url)}</span>
    </>
  );
}

const day = (date: string) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date));

/** What makes an <a> open in the search engine on a plain click. */
const link = (url: string) => ({
  href: url,
  target: "_blank",
  rel: "noopener noreferrer",
  onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
    openLink(url);
  },
});

/** The sites behind an answer: the first by name, the rest counted. Pointed at, it opens their list; pressed, the list stays. */
export function Sources({ links }: { links: Result[] }) {
  const id = useId();
  const chip = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const kept = useRef(false); // pressed: it stays when the mouse leaves
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  // A finger has no hover: its press opens the list. The wait lets the mouse pass over the chip, and cross to the list.
  const hover = (over: boolean) => (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (over) list.current?.showPopover();
      else if (!kept.current) list.current?.hidePopover();
    }, over ? 120 : 220);
  };
  const more = links.length - 1;
  return (
    <span onPointerEnter={hover(true)} onPointerLeave={hover(false)}>
      <button
        ref={chip}
        type="button"
        className="source-chip"
        data-open={open || undefined}
        aria-label={`Sources: ${siteOf(links[0].url)}${more ? ` and ${more} more` : ""}`}
        popoverTarget={id}
        popoverTargetAction="show"
        onClick={(e) => {
          clearTimeout(timer.current);
          if (!kept.current) return void (kept.current = true);
          e.preventDefault(); // pressed again: closed, not shown again
          list.current?.hidePopover();
        }}
      >
        <Site url={links[0].url} />
        {more ? <span className="source-more">+{more}</span> : null}
      </button>
      {/* Drawn outside the paragraph the chip ends: a list can't be inside one. */}
      {createPortal(
        <div
          ref={list}
          id={id}
          popover="auto"
          role="dialog"
          aria-label="Sources"
          className="menu source-list"
          onToggle={(e) => {
            setOpen(e.newState === "open");
            if (e.newState !== "open") kept.current = false;
            else if (chip.current) placeBy(e.currentTarget, chip.current, "left");
          }}
        >
          {links.map((r) => (
            <a key={r.url} className="source" {...link(r.url)}>
              <span className="source-words">
                <span className="site">
                  <Site url={r.url} />
                </span>
                <span className="source-title">{r.title}</span>
                {r.date || r.snippet ? <span className="source-note">{[r.date && day(r.date), r.snippet].filter(Boolean).join(" · ")}</span> : null}
              </span>
              <Picture className="source-picture" src={r.image ?? r.cover} />
            </a>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}

/** The sites a longer answer rests on, side by side under it: whose page, and what it is called. */
export function SourceCards({ links }: { links: Result[] }) {
  return (
    <ul className="source-cards" aria-label="Sources">
      {links.map((r) => (
        <li key={r.url}>
          <a className="source-card" title={r.title} {...link(r.url)}>
            <span className="site">
              <Site url={r.url} />
            </span>
            <span className="source-title">{r.title}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** One page: its picture, what it is and where. Pressed, it opens in the search engine. */
export function LinkCard({ page }: { page: Result }) {
  return (
    <a className="chat-card" {...link(page.url)}>
      {/* Some sites (Facebook) keep their full picture from other pages: then the small one the search gave. */}
      <Picture className="link-card-picture" src={page.cover} none={<Picture className="link-card-picture" src={page.image} />} />
      <span className="chat-card-foot">
        <span className="chat-card-words">
          <span className="link-card-title">{page.title}</span>
          {page.snippet ? <span className="link-card-note">{page.snippet}</span> : null}
          <span className="site">
            <Site url={page.url} />
          </span>
        </span>
        <Maximize2 size={16} aria-hidden />
      </span>
    </a>
  );
}
