"use client";

// The commit graph: a row per commit, its lanes drawn at the left and its branches as badges at the right. Pointing at
// a commit (or reaching it with the keyboard) opens a card beside it with the whole message, who wrote it and when, how
// much it changed, its hash to copy and its page on GitHub.
import { Check, Clock, Cloud, Copy, GitBranch } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Markdown } from "@/shared/ui/markdown";
import { placeBy } from "@/shared/ui/pop-menu";
import { lanes, onRemote, type Row } from "./graph";
import { sourceGit } from "./source";

export type Commit = { hash: string; parents: string[]; refs: string[]; subject: string; author: string; when: string };

const LANE = ["var(--primary)", "var(--think)", "var(--ok)", "var(--tertiary)", "var(--error)"];
const SEP = "\x1f";
const FIRST = 300; // ms the pointer rests on a commit before its card opens
const NEXT = 100; // and with a card open, before the next one's takes its place: crossing a row on the way to the card is not that
const LINGER = 200; // ms a card stays once the pointer has left, so it can be reached

/** `shown`: the commit whose files are listed over the graph. */
export function GitGraph({ commits, shown, onShow, box, height }: { commits: Commit[]; shown?: string; onShow: (hash: string) => void; box: RefObject<HTMLOListElement | null>; height?: number }) {
  const [card, setCard] = useState<{ hash: string; about: About } | null>(null);
  const timer = useRef(0);
  const at = useRef(""); // the commit pointed at
  const graph = lanes(commits);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function point(hash: string) {
    window.clearTimeout(timer.current);
    at.current = hash;
    if (!hash) timer.current = window.setTimeout(() => setCard(null), LINGER);
    else if (hash !== card?.hash)
      timer.current = window.setTimeout(
        () => about(hash).then((found) => at.current === hash && setCard({ hash, about: found }), () => undefined), // git didn't say: no card
        card ? NEXT : FIRST,
      );
  }

  return (
    <ol className="scm-graph" ref={box} style={{ height }}>
      {commits.map((c, i) => (
        // The card is inside its row: going from one to the other never leaves the row, and Tab goes from the commit into it.
        <li
          key={c.hash}
          onPointerEnter={(e) => e.pointerType === "mouse" && point(c.hash)}
          onPointerLeave={() => point("")}
          onFocus={(e) => e.target.matches(":focus-visible") && point(c.hash)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && point("")}
        >
          <button type="button" aria-pressed={shown === c.hash} onClick={() => onShow(c.hash)}>
            <Lanes row={graph.rows[i]} width={graph.width} head={c.refs.some((r) => r.startsWith("HEAD"))} />
            <span className="truncate">{c.subject}</span>
            {c.refs.map((ref) => (
              <RefBadge key={ref} name={ref} />
            ))}
          </button>
          {card?.hash === c.hash ? <CommitCard commit={c} about={card.about} pushed={onRemote(commits, c.hash)} onClose={() => setCard(null)} /> : null}
        </li>
      ))}
    </ol>
  );
}

type About = { date: string; body: string; files: number; added: number; removed: number; page: string };
const known = new Map<string, Promise<About>>(); // a commit never changes

/** What the graph's row leaves out of a commit. A merge is counted against the branch it went into. */
function about(hash: string) {
  let found = known.get(hash);
  if (!found) {
    found = Promise.all([sourceGit(["log", "-1", "-m", "--first-parent", "--shortstat", `--format=%cI${SEP}%b${SEP}`, hash]), sourceGit(["remote", "get-url", "origin"])]).then(([log, origin]) => {
      if (log.code) throw new Error(log.out);
      const [date, body, stat = ""] = log.out.split(SEP);
      const count = (what: RegExp) => Number(stat.match(what)?.[1] ?? 0);
      return { date, body: body.trim(), files: count(/(\d+) files? changed/), added: count(/(\d+) insertion/), removed: count(/(\d+) deletion/), page: origin.code ? "" : pageOf(origin.out.trim()) };
    });
    known.set(hash, found);
    found.catch(() => known.delete(hash)); // asked again next time
  }
  return found;
}

/** "git@github.com:me/repo.git" or "https://github.com/me/repo.git" -> the repository's page. */
export const pageOf = (remote: string) => remote.replace(/^git@([^:]+):/, "https://$1/").replace(/^(https?:\/\/)[^/@]+@/, "$1").replace(/\.git$/, "");

const plural = (n: number, what: string) => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;

/** `pushed`: it is on the remote, so it has a page there. */
function CommitCard({ commit, about: { date, body, files, added, removed, page }, pushed, onClose }: { commit: Commit; about: About; pushed: boolean; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    const el = card.current!;
    el.showPopover();
    placeBy(el, el.parentElement!, "beside");
    return () => el.hidePopover();
  }, []);

  return (
    // "hint": Esc and a press elsewhere close it, and it closes no menu that is open.
    <div ref={card} popover="hint" role="group" aria-label={`Commit ${commit.hash.slice(0, 7)}`} className="menu scm-card" onToggle={(e) => e.newState === "closed" && onClose()}>
      <div className="scm-card-text">
        <p className="scm-card-who">
          <span className="scm-card-face" aria-hidden>
            {commit.author.trim()[0]?.toUpperCase()}
          </span>
          <strong>{commit.author}</strong>
          <Clock size={12} aria-hidden />
          <span>
            {commit.when} <time dateTime={date}>({new Date(date).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" })})</time>
          </span>
        </p>
        <p className="scm-card-subject">{commit.subject}</p>
        {body ? (
          <div className="md">
            <Markdown text={body} />
          </div>
        ) : null}
        {files ? (
          <p className="scm-card-stat">
            {plural(files, "file")} changed
            {added ? <span data-line="add">{plural(added, "insertion")}(+)</span> : null}
            {removed ? <span data-line="del">{plural(removed, "deletion")}(-)</span> : null}
          </p>
        ) : null}
      </div>
      <div className="scm-card-foot">
        <button
          type="button"
          title="Copy the commit's full hash"
          onClick={() =>
            void navigator.clipboard.writeText(commit.hash).then(
              () => setCopied(true),
              () => undefined, // the browser wouldn't: the tick doesn't show
            )
          }
        >
          {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
          <code>{commit.hash.slice(0, 7)}</code>
          <span className="sr-only" role="status">
            {copied ? "Copied" : ""}
          </span>
        </button>
        {pushed && /^https:\/\/github\.com\//.test(page) ? (
          <a href={`${page}/commit/${commit.hash}`} target="_blank" rel="noreferrer">
            <GithubMark size={13} /> Open on GitHub
          </a>
        ) : null}
      </div>
    </div>
  );
}

/** A branch, remote branch or tag on a commit: the checked-out one marked, a remote one with a cloud. */
function RefBadge({ name }: { name: string }) {
  const local = name.startsWith("HEAD -> ") ? name.slice(8) : "";
  const tag = name.startsWith("tag: ") ? name.slice(5) : "";
  const remote = !local && !tag && name.includes("/");
  return (
    <span className="scm-ref" data-kind={local ? "head" : tag ? "tag" : remote ? "remote" : "branch"} title={name}>
      {remote ? <Cloud size={11} aria-hidden /> : <GitBranch size={11} aria-hidden />}
      {local || tag || name}
    </span>
  );
}

/** GitHub's mark (lucide has no brand icons), at the size and colour of the icons beside it. */
export function GithubMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const W = 14;
const H = 26;
const x = (lane: number) => W / 2 + lane * W;

/** One row of the graph: the lines through it and the commit's dot. */
function Lanes({ row, width, head }: { row: Row; width: number; head: boolean }) {
  const colour = (lane: number) => LANE[lane % LANE.length];
  return (
    <svg className="scm-lanes" width={width * W} height={H} viewBox={`0 0 ${width * W} ${H}`} aria-hidden>
      {row.top.map(([a, b], i) => (
        <path key={`t${i}`} d={`M${x(a)} 0 C${x(a)} ${H / 4} ${x(b)} ${H / 4} ${x(b)} ${H / 2}`} stroke={colour(a)} />
      ))}
      {row.bottom.map(([a, b], i) => (
        <path key={`b${i}`} d={`M${x(a)} ${H / 2} C${x(a)} ${(H * 3) / 4} ${x(b)} ${(H * 3) / 4} ${x(b)} ${H}`} stroke={colour(b)} />
      ))}
      <circle cx={x(row.col)} cy={H / 2} r={head ? 4.5 : 3.5} stroke={colour(row.col)} fill={head ? colour(row.col) : "var(--surface)"} />
    </svg>
  );
}
