"use client";

/**
 * Chain of Thought: what an AI model did, as a quiet activity log. This is Arcanus's own copy of the ARCANE library's
 * component (gpbacay-arcane docs), redrawn: one thin rail, small dots, one line per step until you open it, and a card
 * for what a tool or a search brought back. It knows nothing about the model behind it. Needs React 19 and Tailwind.
 * The colours are `--cot-*` (set on `.cot` in globals.css), so one place re-tones it.
 * `open` / `onOpenChange` on the trace let the chat hold it open while a reply is streaming.
 */
import { Children, createContext, isValidElement, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BookOpen, Brain, ChevronDown, PenLine, Search, Terminal, X, type LucideIcon } from "lucide-react";
import { failed, heading, kindOf, span, type ThoughtKind, type ThoughtStatus, type ThoughtStep } from "@/shared/thought";

export type { ThoughtKind, ThoughtStatus, ThoughtStep } from "@/shared/thought";

const ThoughtContext = createContext<{ open: boolean; toggle: () => void; id: string; bare: boolean } | null>(null);

/** Whether a step is the last of its list: the rail runs on from every step but that one. */
const PlaceContext = createContext({ last: true });

function useThought() {
  const context = useContext(ThoughtContext);
  if (!context) throw new Error("ChainOfThought parts must be inside <ChainOfThought>");
  return context;
}

const ICONS: Record<ThoughtKind, LucideIcon> = { think: Brain, search: Search, read: BookOpen, tool: Terminal, write: PenLine };

// The one easing and the two durations of the log: opening is a touch slower than closing.
const EASE = "ease-[cubic-bezier(0.2,0,0,1)]";

function Dot({ status }: { status: ThoughtStatus }) {
  const look = status === "pending" ? "border border-cot-rail" : status === "failed" ? "bg-cot-error" : status === "active" ? "bg-cot-primary" : "bg-cot-ok";
  return (
    <span aria-hidden className={`absolute left-0 top-[8.5px] size-[7px] rounded-full ${look}`}>
      {status === "active" && <span className="absolute inset-0 animate-ping rounded-full bg-cot-primary opacity-60 motion-reduce:hidden" />}
    </span>
  );
}

/** Opens and closes by animating its height, and takes its contents out of the tab order while shut. */
function Collapse({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  return (
    <div
      id={id}
      inert={!open}
      className={`grid transition-[grid-template-rows,opacity] ${EASE} ${open ? "grid-rows-[1fr] duration-[180ms]" : "grid-rows-[0fr] opacity-0 duration-150"}`}
    >
      {/* The side padding, pulled back by the negative margin, keeps a focus ring and the active dot's ping from being clipped. */}
      <div className="-mx-1 min-h-0 overflow-hidden px-1">{children}</div>
    </div>
  );
}

function StepList({ className = "", children }: { className?: string; children: ReactNode }) {
  const items = Children.toArray(children);
  return (
    <ol className={`flex flex-col gap-1 ${className}`}>
      {items.map((item, index) => (
        <PlaceContext.Provider key={isValidElement(item) ? item.key : index} value={{ last: index === items.length - 1 }}>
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
  const isOpen = bare || (open ?? own);
  const toggle = () => {
    if (bare) return;
    setOwn(!isOpen);
    onOpenChange?.(!isOpen);
  };
  const id = useId();
  return (
    <ThoughtContext.Provider value={{ open: isOpen, toggle, id, bare }}>
      <div className={`cot w-full ${className}`}>{children}</div>
    </ThoughtContext.Provider>
  );
}

/** The heading that opens the steps. While `thinking`, its words shimmer and, unless you give some, read "Thinking". */
export function ChainOfThoughtHeader({ thinking = false, children }: { thinking?: boolean; children?: ReactNode }) {
  const { open, toggle, id } = useThought();
  return (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={open}
      aria-controls={id}
      className="flex h-7 max-w-full items-center gap-1 rounded-[6px] text-left text-[13px] leading-5 text-cot-quiet transition-colors hover:text-cot-text aria-expanded:text-cot-text"
    >
      <span className={`min-w-0 truncate ${thinking ? "animate-pulse motion-reduce:animate-none" : ""}`}>{children ?? (thinking ? "Thinking" : "Thought")}</span>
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

/** Sub-steps of a step: a nested list with its own rail and dots. Can nest. */
export function ChainOfThoughtSubsteps({ children }: { children: ReactNode }) {
  return <StepList className="mt-1">{children}</StepList>;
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
        <button type="button" onClick={() => setAll(!all)} className="mx-3 mb-2 h-6 rounded-[6px] text-[12px] text-cot-primary hover:underline">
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
 * sub-steps) the line is a button that opens it. Chips and sub-steps go in `children`.
 */
export function ChainOfThoughtStep({
  label,
  description,
  status = "complete",
  kind = "tool",
  ms,
  output,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  status?: ThoughtStatus;
  kind?: ThoughtKind;
  ms?: number;
  output?: string;
  children?: ReactNode;
}) {
  const { last } = useContext(PlaceContext);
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
      <span className={`min-w-0 shrink truncate text-[13px] leading-5 group-hover:text-cot-text ${status === "pending" ? "text-cot-faint" : status === "active" ? "text-cot-text" : "text-cot-quiet"}`}>{label}</span>
      {description && !open ? <span className="min-w-0 flex-1 basis-0 truncate text-[12px] leading-4 text-cot-faint">{description}</span> : <span className="flex-1" />}
      {ms !== undefined && ms >= 1000 ? <span className="shrink-0 font-mono text-[11px] text-cot-faint">{span(ms)}</span> : null}
      {opens ? <ChevronDown aria-hidden size={12} strokeWidth={2} className={`shrink-0 text-cot-faint transition-transform duration-200 ${EASE} ${open ? "rotate-180" : ""}`} /> : null}
    </>
  );
  return (
    <li className="relative pl-5 transition-[opacity,translate] duration-150 starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
      {/* The rail, from under this dot to the top of the next. */}
      {!last && <span aria-hidden className="absolute -bottom-[12.5px] left-[3px] top-[15.5px] w-px bg-cot-rail" />}
      <Dot status={status} />
      {opens ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={id}
          className="group flex min-h-6 w-full min-w-0 items-center gap-2 rounded-[6px] text-left"
        >
          {words}
        </button>
      ) : (
        <div className="flex min-h-6 w-full min-w-0 items-center gap-2">{words}</div>
      )}
      {opens ? (
        <Collapse open={open} id={id}>
          <div className="flex min-w-0 flex-col gap-2 pb-1 pt-1">
            {description && !card ? <p className={`break-words text-[12px] leading-4 ${failure ? "text-cot-error" : "text-cot-faint"}`}>{description}</p> : null}
            {rest}
            {card ? <OutputCard kind={kind} label={label} description={description} output={output!} failure={failure} /> : null}
            {substeps}
          </div>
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
  return <span className="inline-flex h-6 max-w-full items-center truncate rounded-[8px] border border-cot-rail px-2 text-[11px] leading-4 text-cot-quiet">{children}</span>;
}

function StepFromData({ step }: { step: ThoughtStep }) {
  const { results, steps, label, description, status, ms, output } = step;
  return (
    <ChainOfThoughtStep label={label} description={description} status={failed(step) ? "failed" : status} kind={kindOf(step)} ms={ms} output={output}>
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

/** What a live heading says: the newest step in progress, in its own words, else "Thinking". */
const doing = (steps: ThoughtStep[]) => {
  const now = steps.findLast((step) => step.status === "active");
  return now ? now.description || now.label : "Thinking";
};

/** A whole trace from data. Closed by default. Without a `label` the heading says how long it took and what it did. */
export function ChainOfThoughtTrace({
  label,
  steps,
  ms,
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
      {bare ? null : <ChainOfThoughtHeader thinking={thinking}>{label || thinking || quiet ? words : undefined}</ChainOfThoughtHeader>}
      <ChainOfThoughtContent>
        {steps.map((step, index) => (
          <StepFromData key={index} step={step} />
        ))}
      </ChainOfThoughtContent>
    </ChainOfThought>
  );
}
