"use client";

// How a reply is made, beside the one making it: the real orb, doing what each step says as that step is lit. The steps
// go by on their own until you point at one, press it or tab to it; then it is yours, and stays.
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { REPLY } from "./content";

const OrbStage = dynamic(() => import("@/modules/sphere/OrbStage"), { ssr: false });
const EACH = 5200; // ms a step is lit for

export function Reply({ picture }: { picture: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState(false);
  const [near, setNear] = useState(false); // close enough to fetch the orb
  const [seen, setSeen] = useState(false);
  const [wide, setWide] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current!;
    const coming = new IntersectionObserver(([e]) => e.isIntersecting && (setNear(true), coming.disconnect()), { rootMargin: "700px" });
    const here = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.4 });
    coming.observe(el);
    here.observe(el);
    const room = matchMedia("(min-width: 901px)");
    const measure = () => setWide(room.matches);
    measure();
    room.addEventListener("change", measure);
    return () => {
      coming.disconnect();
      here.disconnect();
      room.removeEventListener("change", measure);
    };
  }, []);

  useEffect(() => {
    if (!seen || picked || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setAt((i) => (i + 1) % REPLY.length), EACH);
    return () => clearInterval(timer);
  }, [seen, picked]);

  const pick = (i: number) => {
    setPicked(true);
    setAt(i);
  };
  const { doing } = REPLY[at];
  return (
    <div className="lp-reply" ref={box}>
      <div className="lp-orb">
        {/* Keyed by its place: the camera is set up once for where the orb stands. */}
        {failed ? picture : near ? <OrbStage key={String(wide)} doing={doing} aside={wide ? 0.235 : 0} onFail={() => setFailed(true)} /> : null}
        <p className="lp-doing" data-doing={doing} aria-hidden>
          <i />
          {doing === "speaking" ? "Speaking" : "Thinking"}
        </p>
      </div>
      <div className="lp-steps">
        <h2 id="reply-title">From your message to its voice</h2>
        <ol>
          {REPLY.map(({ title, body }, i) => (
            <li key={title} data-on={i === at || undefined} onPointerEnter={(e) => e.pointerType === "mouse" && pick(i)}>
              <h3>
                <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => pick(i)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && pick(i)}>
                  {title}
                </button>
              </h3>
              <p>{body}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
