"use client";

// The pictures and videos of a conversation: small in the message box, over the message they came with, and under a reply
// that found things in them, with each thing outlined and named.
import { Maximize2, Play, X } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { clock, inWords, tally, type Shown, type Thing } from "@/modules/vision";
import { useFileUrl } from "@/modules/workspace";
import { mediaKind } from "@/shared/media-kind";
import { Icon } from "./parts";

const nameOf = (path: string) => path.split("/").pop() ?? path;

/** One attached and not sent yet. */
export function MediaPill({ path, onClose }: { path: string; onClose: () => void }) {
  const url = useFileUrl(path);
  const name = nameOf(path);
  const video = mediaKind(path) === "video";
  return (
    <span className="media-pill" title={name}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a file of yours, at an address only this page has */}
      {!url ? null : video ? <video src={url} muted playsInline preload="metadata" aria-label={name} /> : <img src={url} alt={name} />}
      {video ? <Play size={14} aria-hidden /> : null}
      <button type="button" aria-label={`Remove ${name}`} title="Remove" onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </span>
  );
}

/** A picture in the middle of the window, as large as it fits. `children`: what is drawn over it. */
function Large({ url, name, ratio, box, children }: { url: string; name: string; ratio?: number; box: React.RefObject<HTMLDialogElement | null>; children?: ReactNode }) {
  return (
    <dialog ref={box} className="seen-large" aria-label={name} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="seen-view" style={ratio ? ({ "--ratio": ratio } as CSSProperties) : undefined}>
        {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
        <img src={url} alt={name} />
        {children}
      </div>
      <button type="button" className="icon-btn" aria-label="Close" title="Close" onClick={() => box.current?.close()}>
        <X size={18} />
      </button>
    </dialog>
  );
}

function Shot({ path }: { path: string }) {
  const url = useFileUrl(path);
  const large = useRef<HTMLDialogElement>(null);
  const name = nameOf(path);
  if (url === null) return <span className="msg-shot" data-gone>{`${name} was deleted`}</span>;
  if (!url) return <span className="msg-shot" aria-busy="true" aria-label={name} />;
  if (mediaKind(path) === "video") return <video className="msg-shot" src={url} controls playsInline preload="metadata" aria-label={name} />;
  return (
    <>
      <button type="button" className="msg-shot" aria-label={`Show ${name} large`} title={name} onClick={() => large.current?.showModal()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
        <img src={url} alt={name} />
      </button>
      <Large url={url} name={name} box={large} />
    </>
  );
}

/** What a message of yours came with. */
export const Shots = ({ paths }: { paths: string[] }) => (
  <div className="msg-shots">
    {paths.map((path) => (
      <Shot key={path} path={path} />
    ))}
  </div>
);

// ------------------------------------------------------------------ what was found in them

const HUES = [205, 75, 150, 330, 45, 285, 120, 15]; // far apart, so neighbours in the list never look alike
const hue = (i: number) => ({ "--hue": HUES[i % HUES.length] }) as CSSProperties;
const CROWDED = 14; // names: past that they cover the picture, and only the kind you pick is named

/** Each thing's outline and name over the picture, in its kind's colour. `only`: that kind alone. */
function Outlines({ things, only }: { things: Thing[]; only: string | null }) {
  const kinds = tally(things).map(([name]) => name);
  const drawn = only ? things.filter((t) => t.name === only) : things;
  return (
    <div className="seen-outlines" aria-hidden>
      <svg viewBox="0 0 1 1" preserveAspectRatio="none">
        {drawn.map((thing, i) => {
          // All the loops in one path, so a hole in a thing stays a hole.
          const d = thing.outline.map((loop) => `M${loop.map((v, n) => (n % 2 ? `${v}` : `${n ? "L" : ""}${v} `)).join("")}Z`).join("");
          return d ? (
            <g key={i} style={hue(kinds.indexOf(thing.name))}>
              <path className="seen-under" d={d} />
              <path className="seen-line" d={d} />
            </g>
          ) : null;
        })}
      </svg>
      {only || things.length <= CROWDED
        ? drawn.map((thing, i) => (
            <span key={i} className="seen-name" style={{ ...hue(kinds.indexOf(thing.name)), left: `${Math.min(thing.box[0], 0.85) * 100}%`, top: `${Math.min(thing.box[1], 0.93) * 100}%` }}>
              {thing.name}
            </span>
          ))
        : null}
    </div>
  );
}

function Found({ seen }: { seen: Shown }) {
  const url = useFileUrl(seen.path);
  const [at, setAt] = useState(0);
  const [only, setOnly] = useState<string | null>(null);
  const [still, setStill] = useState(true); // the video stands at the moment looked at: the outlines fit only there
  const large = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const moment = seen.moments[Math.min(at, seen.moments.length - 1)];
  const kinds = tally(moment.things);
  const picked = kinds.some(([name]) => name === only) ? only : null;
  const name = nameOf(seen.path);
  const outlines = <Outlines things={moment.things} only={picked} />;
  if (url === null) return null; // deleted since: the message over it says so

  function go(i: number) {
    setAt(i);
    const el = video.current;
    if (!el) return;
    el.pause();
    el.currentTime = seen.moments[i].at;
  }

  return (
    <figure className="seen-card" aria-label={`${name}: ${inWords(moment.things)}, outlined`}>
      <div className="seen-view" style={{ "--ratio": seen.width / seen.height } as CSSProperties}>
        {!url ? null : seen.kind === "video" ? (
          <video
            ref={video}
            src={url}
            controls
            muted
            playsInline
            preload="auto"
            aria-label={name}
            onLoadedMetadata={(e) => (e.currentTarget.currentTime = moment.at)}
            onPlay={() => setStill(false)}
            onSeeked={(e) => setStill(e.currentTarget.paused && Math.abs(e.currentTarget.currentTime - moment.at) < 0.1)}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- as above
          <img src={url} alt={name} />
        )}
        {url && still ? outlines : null}
        {url && seen.kind === "picture" ? (
          <button type="button" className="icon-btn seen-enlarge" aria-label="Show it large" title="Show it large" onClick={() => large.current?.showModal()}>
            <Maximize2 size={16} />
          </button>
        ) : null}
      </div>
      {seen.moments.length > 1 ? (
        <div className="seen-row" role="group" aria-label="Moments looked at">
          {seen.moments.map((m, i) => (
            <button key={m.at} type="button" className="seen-chip" aria-pressed={i === at} title={inWords(m.things)} onClick={() => go(i)}>
              {clock(m.at)}
            </button>
          ))}
        </div>
      ) : null}
      <div className="seen-row" role="group" aria-label="Things found: press one to see it alone">
        {kinds.map(([kind, n], i) => (
          <button key={kind} type="button" className="seen-chip" style={hue(i)} aria-pressed={picked === kind} onClick={() => setOnly(picked === kind ? null : kind)}>
            <i aria-hidden />
            {kind}
            {n > 1 ? <b>{n}</b> : null}
          </button>
        ))}
      </div>
      {url && seen.kind === "picture" ? (
        <Large url={url} name={name} ratio={seen.width / seen.height} box={large}>
          {outlines}
        </Large>
      ) : null}
    </figure>
  );
}

/** Under a reply that looked at something: every picture and video it found things in. */
export const SeenCards = ({ seen }: { seen: Shown[] }) => seen.filter((s) => s.moments.length).map((s) => <Found key={s.path} seen={s} />);
