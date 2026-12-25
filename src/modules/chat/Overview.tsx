"use client";

// What the answer on the search engine's page is, under its head (Answer.tsx). On the left what was asked and said, and under
// it a box to go on from it: what you ask there is answered under what is already said, in the same conversation. On the right
// what was found, as tall as the left is, which scrolls. The left never does by itself: it scrolls with the page (InPage.tsx).
// Where there is more at the right than that shows, a bar under both is dragged to make them taller, until all of it does.
import { ChevronDown, ChevronUp } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Store, useStore } from "@/shared/store";
import { Grip } from "@/shared/ui/grip";
import { FoundActions, FoundList } from "./FoundList";
import type { Msg } from "./store";
import { LiveReply, Said } from "./Thread";

const FOLD = 168; // px: a long answer is folded to this (globals.css, .overview-turns). One not much longer is shown whole.
const SPARE = 48;
const GAP = 16; // px: over the box (globals.css, .overview-main)
const LESS = 24; // px: less than this hidden at the right is nothing to drag for
const STEP = 24; // px: an arrow key's
const LINE = 7; // px: how far under the answer the bar's line is (globals.css, .overview-size)

const KEY = "arcanus_answer_height_v1";
function saved() {
  try {
    return Number(localStorage.getItem(KEY)) || 0;
  } catch {
    return 0; // storage blocked, or no browser yet
  }
}
/** How tall you made it, in px, kept on this device as the widths of the sections are (shell/Edge.tsx). 0: as tall as the left is. */
const tall = new Store({ px: saved() });
function makeTall(px: number) {
  tall.set({ px });
  try {
    if (px) localStorage.setItem(KEY, String(px));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: it lasts until the next visit */
  }
}

/** How tall it can be made: `least`, what the left takes, to `most`, what the right would to show all it has. */
function useRoom(box: React.RefObject<HTMLElement | null>, found: string | undefined) {
  const [room, setRoom] = useState({ least: 0, most: 0 });
  useLayoutEffect(() => {
    const [main, side] = [box.current?.querySelector(".overview-main"), box.current?.querySelector(".found[data-side]")];
    const [follow, cards] = [main?.lastElementChild, side?.querySelector(".found-rows")];
    if (!main || !side || !follow?.previousElementSibling || !cards?.lastElementChild) return;
    const measure = () => {
      const least = Math.ceil(follow.previousElementSibling!.getBoundingClientRect().bottom - main.getBoundingClientRect().top + GAP + follow.getBoundingClientRect().height);
      const list = cards.lastElementChild!.getBoundingClientRect().bottom - cards.firstElementChild!.getBoundingClientRect().top;
      const most = Math.ceil(cards.getBoundingClientRect().top - side.getBoundingClientRect().top + list);
      setRoom((was) => (was.least === least && was.most === most ? was : { least, most }));
    };
    const sizes = new ResizeObserver(measure);
    for (const el of [box.current!, ...main.children, ...cards.children]) sizes.observe(el);
    return () => sizes.disconnect();
  }, [box, found]);
  return room;
}

/** `messages`: from the first question on, which the header over this says. `reply`: the message being answered. `children`: the box. */
export function Overview({ chatId, messages, reply, over, children }: { chatId: string; messages: Msg[]; reply: string | null; over: string; children: ReactNode }) {
  const [open, setOpen] = useState(false); // the reasoning, as it is written
  const [more, setMore] = useState(false);
  const [long, setLong] = useState(false);
  const words = useRef<HTMLDivElement>(null);

  const first = messages.find((m) => m.role === "user");
  const found = messages.findLast((m) => m.listed?.length); // what "open the first one" is about
  const goesOn = messages.some((m) => m.role === "user" && m !== first);
  const folded = long && !more && !goesOn;

  const box = useRef<HTMLDivElement>(null);
  const { least, most } = useRoom(box, found?.id);
  const set = useStore(tall, (s) => s.px);
  const held = (px: number) => Math.round(Math.max(least, Math.min(most, px)));
  const grows = !!found && most - least > LESS;
  const height = grows ? held(set) : least;

  useEffect(() => {
    const inner = words.current!;
    const sizes = new ResizeObserver(() => setLong(inner.offsetHeight > FOLD + SPARE));
    sizes.observe(inner);
    return () => sizes.disconnect();
  }, []);

  return (
    <>
      <div ref={box} className="overview" data-beside={found ? "" : undefined} style={{ "--tall": `${height}px` } as CSSProperties}>
        <div className="overview-main">
          <div className="overview-turns" data-folded={folded || undefined} aria-live="polite">
            <div ref={words}>
              {messages.map((message) => (
                <Fragment key={message.id}>
                  {message === first ? null : (
                    <article className="msg" data-role={message.role} data-kind={message.kind}>
                      <Said message={message} over={over} />
                      {message === found ? <FoundActions rows={message.listed!} /> : null}
                    </article>
                  )}
                  {message.id === reply ? <LiveReply chatId={chatId} open={open} onOpenChange={setOpen} /> : null}
                </Fragment>
              ))}
            </div>
          </div>
          {long && !goesOn ? (
            <button type="button" className="overview-more" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? "Show less" : "Show more"}
              {more ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
            </button>
          ) : null}
          {children}
        </div>
        {found ? <FoundList key={found.id} rows={found.listed!} side whole={height >= most} /> : null}
      </div>
      {grows ? (
        <div className="overview-size">
          <Grip
            label="Resize the AI answer"
            title="Drag to resize, double-click to reset"
            value={height}
            min={least}
            max={most}
            drag={(_, y) => makeTall(held(y - LINE - box.current!.getBoundingClientRect().top))}
            nudge={(step) => makeTall(held(height + step * STEP))}
            reset={() => makeTall(0)}
          />
        </div>
      ) : null}
    </>
  );
}
