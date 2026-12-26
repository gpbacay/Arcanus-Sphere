"use client";

/**
 * Chain of Thought: what an AI model did, as a quiet activity log. This is Arcanus's own copy of the ARCANE library's
 * component (gpbacay-arcane docs), redrawn: one thin rail, small dots, one line per step until you open it, and a card
 * for what a tool or a search brought back. Sub-steps stand on a lane of their own that forks off the rail and merges
 * back into it round two quarter circles, as a branch does in a commit graph. It knows nothing about the model behind it. Needs React 19 and Tailwind.
 * The colours are `--cot-*`, and the rail, the dots and all the motion `.cot-*` (globals.css), so one place re-tones it.
 * The Planner's Automations tab runs sealed and can't load this, so it draws the same markup (public/artifacts/
 * planner-engine.html): a change here belongs there too.
 * `open` / `onOpenChange` on the trace let the chat hold it open while a reply is streaming.
 */
import { Children, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { BookOpen, Brain, ChevronDown, PenLine, Search, Terminal, X, type LucideIcon } from "lucide-react";
import { doing, failed, heading, kindOf, span, within, type ThoughtKind, type ThoughtStatus, type ThoughtStep } from "@/shared/thought";

export type { ThoughtKind, ThoughtStatus, ThoughtStep } from "@/shared/thought";

const ThoughtContext = createContext<{ open: boolean; toggle: () => void; id: string; bare: boolean } | null>(null);

/** Where a step is in its list. The rail runs on from every step but the `last`, unless the list `merges` into another. */
const PlaceContext = createContext({ index: 0, last: true, merges: false });

/** Whether the list a step is in can be seen: opening it draws its steps in, one after another. */
const ShownContext = createContext(true);

function useThought() {
  const context = useContext(ThoughtContext);
  if (!context) throw new Error("ChainOfThought parts must be inside <ChainOfThought>");
  return context;
}

const ICONS: Record<ThoughtKind, LucideIcon> = { think: Brain, search: Search, read: BookOpen, tool: Terminal, write: PenLine };

// The one easing and the two durations of the log: opening is a touch slower than closing.
const EASE = "ease-[cubic-bezier(0.2,0,0,1)]";

/** A step's dot. While it runs a ring goes out from it, and once more when it is done. */
function Dot({ status }: { status: ThoughtStatus }) {
  const [was, setWas] = useState(status);
  const [settled, setSettled] = useState(false);
  if (was !== status) {
    setWas(status);
    setSettled(was === "active");
  }
  return <span aria-hidden className="cot-dot" data-status={status} data-settled={settled || undefined} />;
}

/** The turn from the rail into a lane's first dot (`fork`), or from its last one back to the rail (`merge`): each other's
 *  mirror. Two quarter circles, always the same size: down, round, across, round, and down again. What is left of the way
 *  is straight (globals.css), so a longer way never slackens the turn. The light runs along a fork into a step at work. */
const TURN = { fork: "M.5 0A10 10 0 0 0 10.5 10A10 10 0 0 1 20.5 20", merge: "M20.5 0A10 10 0 0 1 10.5 10A10 10 0 0 0 .5 20" };
function Wire({ to }: { to: "fork" | "merge" }) {
  return (
    <span aria-hidden className="cot-wire" data-to={to}>
      <svg viewBox="0 0 21 20">
        <path d={TURN[to]} />
        {to === "fork" ? <path className="cot-light" d={TURN.fork} pathLength={100} /> : null}
      </svg>
    </span>
  );
}

/** Opens and closes by animating its height, and takes its contents out of the tab order while shut. `lane`: it reaches
 *  over the rail at its left, up to the step's own dot and down to the next one's, which the lane inside it bends to. */
function Collapse({ open, id, lane = false, children }: { open: boolean; id: string; lane?: boolean; children: ReactNode }) {
  const shown = useContext(ShownContext) && open;
  return (
    <div
      id={id}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity] ${EASE} ${open ? "grid-rows-[1fr] duration-[180ms]" : "grid-rows-[0fr] opacity-0 duration-150"}`}
    >
      {/* The side padding, pulled back by the negative margin, keeps a focus ring and the active dot's ping from being clipped. */}
      <div className={`-mr-1 min-h-0 overflow-hidden pr-1 ${lane ? "cot-reach" : "-ml-1 pl-1"}`}>
        <ShownContext.Provider value={shown}>{children}</ShownContext.Provider>
      </div>
    </div>
  );
}

function StepList({ className = "", merges = false, children }: { className?: string; merges?: boolean; children: ReactNode }) {
  const items = Children.toArray(children);
  const shown = useContext(ShownContext);
  return (
    <ol className={`cot-list flex flex-col ${className}`} data-shown={shown || undefined}>
      {items.map((item, index) => (
        <PlaceContext.Provider key={isValidElement(item) ? item.key : index} value={{ index, last: index === items.length - 1, merges }}>
          {item}
        </PlaceContext.Provider>
      ))}
    </ol>
  );
}

export function ChainOfThought({
  open,
  defaultOpen = false,
  onOpenChange,
  bare = false,
  className = "",
  children,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Steps only, always open. The parent supplies the heading. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(defaultOpen);
  // Open from the start is a trace you were already reading (the reply was just finished): it is there, not drawn in again.
  const [still, setStill] = useState(defaultOpen);
  const isOpen = bare || (open ?? own);
  const toggle = () => {
    if (bare) return;
    setStill(false);
    setOwn(!isOpen);
    onOpenChange?.(!isOpen);
  };
  const id = useId();
  return (
    <ThoughtContext.Provider value={{ open: isOpen, toggle, id, bare }}>
      <div className={`cot w-full ${className}`} data-still={still || undefined}>
        {children}
      </div>
    </ThoughtContext.Provider>
  );
}

/** How long it has been, counting up, from the second second on. */
function Clock({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  return now - since < 2000 ? null : <span className="shrink-0 font-mono text-[11px] tabular-nums text-cot-faint">{span(now - since)}</span>;
}

/** The heading that opens the steps. While `thinking`, its words shimmer, each new line takes the place of the one before,
 *  and a clock counts from `since`. Unless you give some words, they read "Thinking". */
export function ChainOfThoughtHeader({ thinking = false, since, children }: { thinking?: boolean; since?: number; children?: ReactNode }) {
  const { open, toggle, id } = useThought();
  const words = children ?? (thinking ? "Thinking" : "Thought");
  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={id}
      className="cot-head flex h-7 max-w-full items-center gap-1 rounded-[6px] text-left text-[13px] leading-5 text-cot-quiet transition-colors hover:text-cot-text aria-expanded:text-cot-text"
    >
      <span key={thinking && typeof words === "string" ? words : "words"} className={`min-w-0 truncate ${thinking ? "cot-now" : ""}`}>
        {words}
      </span>
      {thinking && since !== undefined ? <Clock since={since} /> : null}
      <ChevronDown aria-hidden size={14} strokeWidth={2} className={`shrink-0 transition-transform duration-200 ${EASE} ${open ? "rotate-180" : ""}`} />
    </button>
  );
}

export function ChainOfThoughtContent({ children }: { children: ReactNode }) {
  const { open, id } = useThought();
  return (
    <Collapse open={open} id={id}>
      <StepList className="pb-1 pt-3">{children}</StepList>
    </Collapse>
  );
}

/** Sub-steps of a step: a list on a lane of its own, which forks off the rail and merges back into it where the rail runs
 *  on: to a next step, or, after the last one of a lane that merges itself, to that lane's own turn (its last step draws
 *  that). Can nest: lanes that end together step back out one turn after another. */
export function ChainOfThoughtSubsteps({ children }: { children: ReactNode }) {
  const { last, merges } = useContext(PlaceContext); // the step's own place, not its sub-steps'
  return (
    <div className="cot-lane" data-tail={(last && merges) || undefined}>
      <Wire to="fork" />
      <StepList merges={!last || merges}>{children}</StepList>
    </div>
  );
}

/** What a tool or a search brought back, verbatim, dimmed and cut off after a few lines; "Show all" lifts the cut. */
function OutputCard({ kind, label, description, output, failure }: { kind: ThoughtKind; label: ReactNode; description?: ReactNode; output: string; failure: boolean }) {
  const Icon = ICONS[kind];
  const body = useRef<HTMLPreElement>(null);
  const [all, setAll] = useState(false);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [output, all]);
  return (
    <div className="w-full min-w-0 overflow-hidden rounded-[12px] border border-cot-rail bg-cot-card">
      <div className="flex h-8 items-center gap-2 px-3 text-[12px] leading-4">
        <Icon aria-hidden size={14} strokeWidth={1.75} className="shrink-0 text-cot-quiet" />
        <span className="min-w-0 shrink truncate text-cot-text">{label}</span>
        {description && !failure ? <span className="min-w-0 flex-1 basis-0 truncate text-cot-faint">{description}</span> : null}
      </div>
      <div className="px-3 pb-2">
        <pre ref={body} className="cot-output" data-clipped={clipped && !all} data-all={all}>
          {output}
        </pre>
      </div>
      {clipped || all ? (
        <button type="button" onClick={() => setAll(!all)} className="cot-more mx-3 mb-2 h-6 rounded-[6px] text-[12px] text-cot-primary hover:underline">
          {all ? "Show less" : "Show all"}
        </button>
      ) : null}
      {failure ? (
        <div className="flex items-start gap-2 border-t border-cot-rail px-3 py-2 text-[12px] leading-4 text-cot-error">
          <X aria-hidden size={14} strokeWidth={2} className="mt-px shrink-0" />
          <span className="min-w-0 break-words">{description ?? "Failed"}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * One step: a dot on the rail and a line of words. When it has something to show (a description, chips, an output,
 * sub-steps) the line is a button that opens it. Chips and sub-steps go in `children`; `holds` is what the closed line
 * says of the sub-steps, so a failure in there is seen without opening it.
 */
export function ChainOfThoughtStep({
  label,
  description,
  status = "complete",
  kind = "tool",
  ms,
  output,
  holds,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  status?: ThoughtStatus;
  kind?: ThoughtKind;
  ms?: number;
  output?: string;
  holds?: { steps: number; failures: number };
  children?: ReactNode;
}) {
  const { index, last, merges } = useContext(PlaceContext);
  const shown = useContext(ShownContext);
  // A step that comes while the list is open comes at once; the ones in it when it opens take turns.
  const [late, setLate] = useState(shown);
  if (late && !shown) setLate(false);
  const id = useId();
  const parts = Children.toArray(children);
  const substeps = parts.filter((part) => isValidElement(part) && part.type === ChainOfThoughtSubsteps);
  const rest = parts.filter((part) => !substeps.includes(part));
  const opens = Boolean(description || output || parts.length);
  const failure = status === "failed";
  // A failure starts open: it is the line you came to read.
  const [open, setOpen] = useState(failure);
  const card = Boolean(output);
  const words = (
    <>
      <span className={`min-w-0 shrink truncate text-[13px] leading-5 group-hover:text-cot-text ${status === "pending" ? "text-cot-faint" : status === "active" ? "cot-shimmer text-cot-text" : "text-cot-quiet"}`}>{label}</span>
      {description && !open ? <span className="min-w-0 flex-1 basis-0 truncate text-[12px] leading-4 text-cot-faint">{description}</span> : <span className="flex-1" />}
      {status === "active" ? <span className="sr-only">Running</span> : null}
      {holds?.steps && !open ? <span className="shrink-0 text-[11px] leading-4 text-cot-faint">{holds.steps === 1 ? "1 step" : `${holds.steps} steps`}</span> : null}
      {failure || (holds?.failures && !open) ? <span className="shrink-0 rounded-[6px] bg-cot-error/15 px-1.5 text-[11px] leading-4 text-cot-error">{failure ? "Failed" : `${holds!.failures} failed`}</span> : null}
      {ms !== undefined && ms >= 1000 ? <span className="shrink-0 font-mono text-[11px] tabular-nums text-cot-faint">{span(ms)}</span> : null}
      {opens ? <ChevronDown aria-hidden size={12} strokeWidth={2} className={`shrink-0 text-cot-faint transition-transform duration-200 ${EASE} ${open ? "rotate-180" : ""}`} /> : null}
    </>
  );
  return (
    <li className="cot-step" data-status={status} style={{ "--i": late ? 0 : index } as CSSProperties}>
      {/* The rail, from under this dot: to the top of the next, or back to the rail its lane is beside. After the very last
          step there is only the way to its own lane, which .cot-stem draws. */}
      {!last ? <span aria-hidden className="cot-run" /> : merges ? <Wire to="merge" /> : null}
      <Dot status={status} />
      {opens ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={id}
          className="cot-row group flex w-full min-w-0 items-center gap-2 rounded-[6px] text-left"
        >
          {words}
        </button>
      ) : (
        <div className="cot-row flex w-full min-w-0 items-center gap-2">{words}</div>
      )}
      {opens ? (
        <Collapse open={open} id={id} lane>
          {/* With nothing to say, only the gap there is between any two steps: the first sub-step is one row down. */}
          <div className={`flex min-w-0 flex-col gap-2 pt-1 ${description || rest.length || card ? "pb-1" : ""} ${substeps.length && last && !merges ? "cot-stem" : ""}`}>
            {description && !card ? <p className={`break-words text-[12px] leading-4 ${failure ? "text-cot-error" : "text-cot-faint"}`}>{description}</p> : null}
            {rest}
            {card ? <OutputCard kind={kind} label={label} description={description} output={output!} failure={failure} /> : null}
          </div>
          {substeps}
        </Collapse>
      ) : null}
    </li>
  );
}

/** Chips under a step: what a search, a recall or a tool came back with. */
export function ChainOfThoughtResults({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1.5">{children}</div>;
}

export function ChainOfThoughtResult({ children }: { children: ReactNode }) {
  // A block, not a flex box: the ellipsis of one cut off is only drawn on a block's own text. The whole of it is its title.
  return (
    <span title={typeof children === "string" ? children : undefined} className="inline-block h-6 max-w-full truncate rounded-[8px] border border-cot-rail px-2 text-[11px] leading-[22px] text-cot-quiet">
      {children}
    </span>
  );
}

function StepFromData({ step }: { step: ThoughtStep }) {
  const { results, steps, label, description, status, ms, output } = step;
  return (
    <ChainOfThoughtStep label={label} description={description} status={failed(step) ? "failed" : status} kind={kindOf(step)} ms={ms} output={output} holds={within(step)}>
      {results?.length ? (
        <ChainOfThoughtResults>
          {results.map((result, index) => (
            <ChainOfThoughtResult key={`${index}:${result}`}>{result}</ChainOfThoughtResult>
          ))}
        </ChainOfThoughtResults>
      ) : null}
      {steps?.length ? (
        <ChainOfThoughtSubsteps>
          {steps.map((substep, index) => (
            <StepFromData key={index} step={substep} />
          ))}
        </ChainOfThoughtSubsteps>
      ) : null}
    </ChainOfThoughtStep>
  );
}

/** A whole trace from data. Closed by default. Without a `label` the heading says how long it took and what it did. */
export function ChainOfThoughtTrace({
  label,
  steps,
  ms,
  since,
  thinking = false,
  defaultOpen = false,
  open,
  onOpenChange,
  bare = false,
}: {
  label?: ReactNode;
  steps: ThoughtStep[];
  /** How long the reply took, for the heading. */
  ms?: number;
  /** When it began: while `thinking`, the heading counts up from it. */
  since?: number;
  thinking?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Skip the collapse header. Use when the trace already lives under its own heading. */
  bare?: boolean;
}) {
  const { verb, time, summary } = heading(steps, ms);
  // The verb stays quiet-to-bright with hover and open; the time and the summary stay faint.
  const quiet = [time, summary].filter(Boolean).join(" · ");
  const words = label ?? (thinking ? doing(steps) : <>{time ? verb : "Worked"}{quiet ? <span className="text-cot-faint"> {time ? "" : "· "}{quiet}</span> : null}</>);
  return (
    <ChainOfThought bare={bare} defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange}>
      {bare ? null : <ChainOfThoughtHeader thinking={thinking} since={since}>{label || thinking || quiet ? words : undefined}</ChainOfThoughtHeader>}
      <ChainOfThoughtContent>
        {steps.map((step, index) => (
          <StepFromData key={index} step={step} />
        ))}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
