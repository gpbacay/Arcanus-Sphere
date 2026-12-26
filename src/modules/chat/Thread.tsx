"use client";

import { Pencil, Reply, RotateCcw, Trash2, Volume2 } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { useStore } from "@/shared/store";
import { ChainOfThoughtTrace, type ThoughtStep } from "@/shared/ui/chain-of-thought";
import { Skeleton } from "@/shared/ui/skeleton";
import { booting, discard, live, resend, retry, speak, useBusyHere } from "./conversation";
import { FoundList } from "./FoundList";
import { LinkCard, SourceCards, Sources } from "./Links";
import { MapCard } from "./MapCard";
import { linkMentions } from "./mention";
import { PlanCard } from "./PlanCard";
import { SeenCards, Shots } from "./Seen";
import { StudioCard } from "./StudioCard";
import { Markdown } from "@/shared/ui/markdown";
import { MAX, chatStore, selectCurrent, setEditing, setReplyTo, type Msg } from "./store";
import { MAP } from "@/modules/location";
import { SEARCH } from "@/modules/web";
import { showFile } from "@/modules/workspace";
import { mediaKind } from "@/shared/media-kind";

const clock = (at: number) =>
  new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at);

/** The conversation's shape while saved chats are read: two of yours, one of Arcanus's. */
function ThreadSkeleton() {
  return (
    <div className="thread" aria-busy="true" aria-label="Loading conversation">
      {(
        [
          ["user", 180, 34],
          ["assistant", "85%", 64],
          ["user", 120, 34],
        ] as const
      ).map(([role, width, height], i) => (
        <div key={i} className="msg" data-role={role}>
          <Skeleton className="skeleton" style={{ width, height }} />
        </div>
      ))}
    </div>
  );
}

export function Thread() {
  const hydrated = useStore(chatStore, (s) => s.hydrated);
  const current = useStore(chatStore, selectCurrent);
  const editingId = useStore(chatStore, (s) => s.editingId);
  const replyingTo = useStore(live, (s) => s.replies[current?.id ?? ""]?.to ?? null);
  const busy = useBusyHere();
  // The message whose reply's reasoning you opened as it was written: the finished reply under it keeps it open.
  const [watched, setWatched] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // follow the newest text unless you scrolled up to read
  const hiding = useRef<number | undefined>(undefined);
  // The scrollbar shows while the pointer moves or the wheel turns over the thread, and hides a moment after (CSS
  // reads data-scrollbar). Set on the element, not in state, so a pointer move never re-renders the thread.
  const reveal = () => {
    const el = threadRef.current;
    if (!el) return;
    el.dataset.scrollbar = "";
    clearTimeout(hiding.current);
    hiding.current = window.setTimeout(() => delete el.dataset.scrollbar, 1200);
  };
  useEffect(() => () => clearTimeout(hiding.current), []);

  // Keep the bottom in view whenever the thread grows: a message, a streamed token, a thinking step opening.
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    pinned.current = true;
    const follow = () => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    };
    const sizes = new ResizeObserver(follow); // a child growing without any text changing (a trace unfolding)
    const watch = () => {
      sizes.disconnect();
      for (const child of el.children) sizes.observe(child);
    };
    const changes = new MutationObserver((records) => {
      if (records.some((r) => r.target === el)) watch();
      follow();
    });
    changes.observe(el, { childList: true, subtree: true, characterData: true });
    watch();
    follow();
    return () => {
      sizes.disconnect();
      changes.disconnect();
    };
  }, [hydrated, current?.id]);

  // Sending a message (or a reply starting) always jumps back to the bottom, even if you had scrolled up.
  useEffect(() => {
    const el = threadRef.current;
    if (!el || !replyingTo) return;
    pinned.current = true;
    el.scrollTop = el.scrollHeight;
  }, [replyingTo]);

  if (!hydrated || !current) return <ThreadSkeleton />;
  const lastAssistant = current.messages.findLastIndex((m) => m.role === "assistant");

  return (
    <div
      ref={threadRef}
      className="thread"
      role="log"
      aria-label="Conversation"
      onPointerMove={reveal}
      onWheel={reveal}
      onScroll={(e) => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {current.messages.map((message, index) => (
        <Fragment key={message.id}>
          <Message
            message={message}
            quote={message.replyToId ? current.messages.find((m) => m.id === message.replyToId) : undefined}
            editing={editingId === message.id}
            busy={busy}
            canRetry={message.role === "assistant" && index === lastAssistant && !message.kind}
            watched={watched !== null && current.messages[index - 1]?.id === watched}
          />
          {/* Under the message it answers, where it will stay: a command run meanwhile lands below it. */}
          {message.id === replyingTo ? <LiveReply chatId={current.id} open={watched === message.id} onOpenChange={(open) => setWatched(open ? message.id : null)} /> : null}
        </Fragment>
      ))}
    </div>
  );
}

function UserText({ text, files }: { text: string; files?: string[] }) {
  return (
    <div className="msg-bubble">
      {linkMentions(text, files ?? []).map((part, i) =>
        part.path ? (
          <button key={i} type="button" className="msg-file" aria-label={`Open ${part.text.slice(1)} in the file system`} onClick={() => showFile(part.path!)}>
            {part.text}
          </button>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </div>
  );
}

/** What a message says, with a card for what it used. `over`: the artifact it is read over, which is there: no card for that. */
export function Said({ message, over = "" }: { message: Msg; over?: string }) {
  // What my agents made together reads as an overview: the answer first and a little larger, then the details, each with its
  // site beside it, and the sites as cards under it.
  const overview = message.planner?.view === "automations";
  return (
    <>
      {message.text ? (
        message.role === "assistant" && message.kind !== "command" ? (
          <>
            <div className="msg-bubble md" data-overview={overview || undefined}>
              <Markdown text={message.text} end={message.sources && !overview ? <Sources links={message.sources} /> : null} />
            </div>
            {message.sources && overview ? <SourceCards links={message.sources} /> : null}
          </>
        ) : message.role === "user" ? (
          <>
            {message.files?.some((path) => mediaKind(path)) ? <Shots paths={message.files.filter((path) => mediaKind(path))} /> : null}
            <UserText text={message.text} files={message.files} />
          </>
        ) : (
          <div className="msg-bubble">{message.text}</div>
        )
      ) : null}
      {message.map && over !== MAP ? <MapCard card={message.map} /> : null}
      {message.planner ? <PlanCard card={message.planner} /> : null}
      {message.studio ? <StudioCard card={message.studio} /> : null}
      {message.seen ? <SeenCards seen={message.seen} /> : null}
      {message.listed?.length && over !== SEARCH ? <FoundList rows={message.listed} /> : null}
      {message.link && over !== SEARCH ? <LinkCard page={message.link} /> : null}
    </>
  );
}

function Message({ message, quote, editing, busy, canRetry, watched }: { message: Msg; quote?: Msg; editing: boolean; busy: boolean; canRetry: boolean; /** its reasoning was open while it was written */ watched: boolean }) {
  const [text, setText] = useState(message.text);

  if (editing) {
    return (
      <article className="msg" data-role={message.role}>
        <div className="edit">
          <textarea
            className="field"
            value={text}
            maxLength={MAX}
            aria-label="Edit message"
            autoFocus
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                resend(message.id, text);
              } else if (e.key === "Escape") setEditing(null);
            }}
          />
          <div className="row">
            <span className="count">
              {text.length}/{MAX}
            </span>
            <button type="button" className="btn btn-primary" onClick={() => resend(message.id, text)}>
              Save and resend
            </button>
            <button type="button" className="btn" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="msg" data-role={message.role} data-kind={message.kind}>
      {quote ? <p className="msg-quote">{quote.text}</p> : null}
      {message.kind === "boot" ? (
        <BootTrace id={message.id} saved={message.trace} />
      ) : message.role === "assistant" && message.trace?.length ? (
        // The reasoning is its own block, apart from the response, and a screen reader skips it: only the response is read.
        <div className="msg-trace" aria-live="off">
          <ChainOfThoughtTrace label={message.kind === "command" ? `Models · ${modelCount(message.trace)}` : undefined} ms={message.ms} steps={message.trace} defaultOpen={watched} />
        </div>
      ) : null}
      <Said message={message} />
      <div className="msg-actions">
        <time dateTime={new Date(message.at).toISOString()}>{clock(message.at)}</time>
        {message.kind === "command" ? null : (
          <button type="button" className="icon-btn" aria-label="Reply" title="Reply" onClick={() => setReplyTo(message)}>
            <Reply size={16} strokeWidth={1.75} />
          </button>
        )}
        {message.kind === "command" ? null : message.role === "user" ? (
          <>
            <button type="button" className="icon-btn" aria-label="Retry message" title="Retry" disabled={busy} onClick={() => resend(message.id, message.text)}>
              <RotateCcw size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Edit"
              title="Edit"
              disabled={busy}
              onClick={() => {
                setText(message.text);
                setEditing(message.id);
              }}
            >
              <Pencil size={16} strokeWidth={1.75} />
            </button>
          </>
        ) : message.text ? (
          <button type="button" className="icon-btn" aria-label="Speak" title="Speak" onClick={() => speak(message.text)}>
            <Volume2 size={16} strokeWidth={1.75} />
          </button>
        ) : null}
        <button type="button" className="icon-btn" data-danger aria-label="Delete" title="Delete" disabled={busy} onClick={() => discard({ kind: "message", id: message.id })}>
          <Trash2 size={16} strokeWidth={1.75} />
        </button>
        {canRetry ? (
          <button type="button" className="icon-btn" aria-label="Retry" title="Retry" disabled={busy} onClick={retry}>
            <RotateCcw size={16} strokeWidth={1.75} />
          </button>
        ) : null}
      </div>
    </article>
  );
}

const modelCount = (steps: ThoughtStep[]) => {
  const ready = steps.filter((s) => s.results?.[0] === "ready" || s.results?.[0] === "WebGPU").length;
  const failed = steps.filter((s) => s.results?.[0] === "failed").length;
  return `${ready}/${steps.length} ready${failed ? ` · ${failed} failed` : ""}`;
};

/** The boot log on Arcanus's introduction: held open and live while the models load, then folded away like any trace. */
function BootTrace({ id, saved }: { id: string; saved?: ThoughtStep[] }) {
  const steps = useStore(booting, (s) => (s.id === id ? s.steps : null));
  const shown = steps ?? saved;
  if (!shown?.length) return null;
  const loading = steps !== null;
  const done = shown.filter((s) => !s.status).length;
  return (
    <div className="msg-trace" aria-live="off">
      <ChainOfThoughtTrace
        label={loading ? `Initializing Arcanus · ${done}/${shown.length} models` : `Boot log · ${modelCount(shown)}`}
        steps={shown}
        thinking={loading}
        open={loading || undefined}
      />
    </div>
  );
}

/**
 * The reply being written. The only part of the thread that re-renders per token. The reasoning so far is one line
 * naming what Arcanus is doing and for how long, closed unless you open it, so it never pushes the response down as it is written.
 */
export function LiveReply({ chatId, open, onOpenChange }: { chatId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const reply = useStore(live, (s) => s.replies[chatId]);
  if (!reply) return null;
  return (
    <article className="msg" data-role="assistant" aria-busy="true">
      <div className="msg-trace" aria-live="off">
        <ChainOfThoughtTrace steps={reply.trace} since={reply.begun} open={open} onOpenChange={onOpenChange} thinking />
      </div>
      {reply.text ? (
        <div className="msg-bubble md">
          <Markdown text={reply.text} caret />
        </div>
      ) : null}
    </article>
  );
}
