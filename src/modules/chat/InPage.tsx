"use client";

// The answer as the first of the search engine's results (Answer.tsx). The page keeps room for it at their head and has the
// scrollbar; the answer is drawn here, over that room, in a box as high as the part of the page they scroll in, and the two
// scroll as one: over the answer the wheel, a finger and the keyboard scroll this box and the page follows, and the other way
// round (shared/bar.ts, pageScroll and answerScroll). Over a live page, which has no results, it is under the bar instead.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { answerScroll, below, pageScroll } from "@/shared/bar";
import { useStore } from "@/shared/store";

const GAP = 12; // px: over the answer, and between it and the results under it (globals.css, .bar-page)

/** `first`: the question it began with. `goesOn`: there is more than that, so what is said last is what you look for. `folded`:
 *  only its head is there. */
export function InPage({ first, goesOn, folded, children }: { first: string; goesOn: boolean; folded: boolean; children: ReactNode }) {
  const max = useStore(pageScroll, (s) => s.max);
  const box = useRef<HTMLDivElement>(null);
  const put = useRef(0); // where it was last put from here: from anywhere else it is you who scrolled
  const near = useRef(true); // the box to go on from it is in view, and is kept there as the answer over it grows

  useLayoutEffect(() => {
    const el = box.current!;
    const follow = () => {
      const { top } = pageScroll.state;
      if (top === null || Math.abs(el.scrollTop - top) < 1) return;
      el.scrollTop = top;
      put.current = el.scrollTop;
    };
    const off = pageScroll.subscribe(follow);
    return () => {
      off();
      answerScroll.set({ top: null });
      below.set({ px: 0 });
    };
  }, []);

  // A question of its own is answered at the head of the page, wherever in the results you were.
  useLayoutEffect(() => {
    near.current = true;
    box.current!.scrollTop = put.current = 0;
    answerScroll.set({ top: 0 });
  }, [first]);

  // Folded from the middle of it, by the head that stays at the top: back to where that head is.
  useLayoutEffect(() => {
    const el = box.current!;
    if (folded && el.scrollTop > GAP) el.scrollTop = GAP;
  }, [folded]);

  useLayoutEffect(() => {
    const el = box.current!;
    const answer = el.querySelector<HTMLElement>(".bar-answer")!;
    const sizes = new ResizeObserver(() => {
      if (!answer.offsetHeight) return;
      below.set({ px: answer.offsetHeight + GAP }); // before it scrolls into that room
      if (!goesOn || !near.current) return;
      const under = answer.getBoundingClientRect().bottom + GAP - el.getBoundingClientRect().bottom;
      if (under > 0) el.scrollTop += under;
    });
    sizes.observe(answer);
    return () => sizes.disconnect();
  }, [goesOn]);

  return (
    <div
      ref={box}
      className="bar-page"
      onScroll={(e) => {
        const el = e.currentTarget;
        if (e.target !== el) return; // the list beside the answer
        const [at, view] = [el.querySelector(".follow-up")?.getBoundingClientRect(), el.getBoundingClientRect()];
        near.current = !!at && at.bottom <= view.bottom + 40 && at.top >= view.top;
        if (Math.abs(el.scrollTop - put.current) < 1) return;
        put.current = el.scrollTop;
        answerScroll.set({ top: el.scrollTop });
      }}
    >
      <div style={{ "--more": `${max}px` } as React.CSSProperties}>{children}</div>
    </div>
  );
}
