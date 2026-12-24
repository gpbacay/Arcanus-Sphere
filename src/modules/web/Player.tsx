"use client";

// The video Arcanus plays. The search engine draws the results page, but it is a sealed page: it can hold no other
// site's player. So the player is drawn here, over the place the search engine keeps for it (`stage`), and when that
// place isn't on screen (scrolled away, another tab, the chat in front) it goes on playing small, in a corner.
import { Maximize2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { cover, openArtifact, pane } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { isVideoId } from "@/shared/media";
import { useIsMobile } from "@/shared/hooks/use-mobile";

/** The search engine's file: its frame is where the player's place is. */
const SEARCH = "search-engine.html";

export const player = new Store({ id: "", title: "" });

/** The place kept for the player, in the search engine's own coordinates; `top` and `bottom`: how much of it is scrolled
 *  out of sight. Apart from `player`, because the search engine is told of that one and answers with this. */
export type Stage = { x: number; y: number; width: number; height: number; top: number; bottom: number };
const stage = new Store<{ at: Stage | null }>({ at: null });
export const setStage = (at: Stage | null) => stage.set({ at });

const YOUTUBE = "https://www.youtube-nocookie.com";

/** Play it. Asked for the one already here: it goes on, if it was paused. */
export function play(video: { id: string; title: string }) {
  if (!isVideoId(video.id)) return;
  if (video.id !== player.state.id) return player.set({ id: video.id, title: video.title });
  document.querySelector<HTMLIFrameElement>(".player iframe")?.contentWindow?.postMessage('{"event":"command","func":"playVideo","args":""}', YOUTUBE);
}
export const stopVideo = () => player.set({ id: "", title: "" });

export function Player() {
  const id = useStore(player, (s) => s.id);
  return id ? <Playing id={id} /> : null;
}

function Playing({ id }: { id: string }) {
  const title = useStore(player, (s) => s.title);
  const box = useRef<HTMLElement>(null);
  const mobile = useIsMobile();

  useEffect(() => {
    const el = box.current!;
    const place = () => {
      const frame = document.querySelector<HTMLElement>(`.art-frame[data-artifact="${SEARCH}"]`);
      const at = stage.state.at;
      // Less than a third of it in view: small in the corner, so what plays is never half hidden.
      const shown = !!frame?.checkVisibility({ visibilityProperty: true });
      const seen = !!at && shown && at.height - at.top - at.bottom > at.height / 3;
      el.toggleAttribute("data-mini", !seen);
      el.toggleAttribute("data-foot", shown);
      if (!seen) {
        el.removeAttribute("style");
        // The chat stands in that corner of the search engine: the small player goes beside it, not over its message box.
        const chat = shown && !mobile ? document.querySelector(".panel[data-at] > .composer")?.getBoundingClientRect() : null;
        if (!chat?.width) return;
        // Or over it, where the chat has the whole width.
        if (chat.left - frame!.getBoundingClientRect().left > el.offsetWidth + 8) el.style.right = `${innerWidth - chat.left + 8}px`;
        else el.style.bottom = `${innerHeight - document.querySelector(".panel[data-at] > .panel-head")!.getBoundingClientRect().top + 8}px`;
        return;
      }
      const from = frame!.getBoundingClientRect();
      Object.assign(el.style, { left: `${from.left + at.x}px`, top: `${from.top + at.y}px`, width: `${at.width}px`, height: `${at.height}px`, clipPath: `inset(${at.top}px 0 ${at.bottom}px)` });
    };
    // A pane moved, closed or brought to the front moves the frame without resizing it: once it has drawn.
    const later = () => requestAnimationFrame(() => requestAnimationFrame(place));
    place();
    const offs = [stage.subscribe(place), pane.subscribe(later), cover.subscribe(later)];
    const resized = new ResizeObserver(later);
    resized.observe(document.body);
    return () => {
      offs.forEach((off) => off());
      resized.disconnect();
    };
  }, [mobile]);

  // Ended (state 0): YouTube leaves a black box, so the player goes and the video's picture is back in its place.
  useEffect(() => {
    const heard = ({ origin, data }: MessageEvent) => origin === YOUTUBE && typeof data === "string" && /"playerState":0\b/.test(data) && stopVideo();
    addEventListener("message", heard);
    return () => removeEventListener("message", heard);
  }, []);

  // Arcanus is cross-origin isolated (its models run on threads), which keeps out a frame that doesn't say it may be
  // isolated. YouTube's doesn't: it is let in without its cookies (credentialless), which Chrome and Edge can do.
  const open = !globalThis.crossOriginIsolated || "credentialless" in HTMLIFrameElement.prototype;
  return (
    <section ref={box} className="player" data-mini aria-label={`Playing ${title}`}>
      {open ? (
        <iframe
          key={id}
          onLoad={(e) => e.currentTarget.contentWindow?.postMessage('{"event":"listening"}', YOUTUBE)}
          {...{ credentialless: "" }}
          title={title || "Video"}
          src={`${YOUTUBE}/embed/${id}?autoplay=1&playsinline=1&rel=0&enablejsapi=1`}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          referrerPolicy="strict-origin-when-cross-origin"
        />
      ) : (
        <p>
          This browser can&apos;t show YouTube&apos;s player here.{" "}
          <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer">
            Watch it on YouTube
          </a>
        </p>
      )}
      <div className="player-bar">
        <span className="player-title">{title}</span>
        <button type="button" className="icon-btn" aria-label="Show it in the search engine" title="Show it in the search engine" onClick={() => openArtifact(SEARCH)}>
          <Maximize2 size={15} />
        </button>
        <button type="button" className="icon-btn" aria-label="Stop the video" title="Stop" onClick={stopVideo}>
          <X size={16} />
        </button>
      </div>
    </section>
  );
}
