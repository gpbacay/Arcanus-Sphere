"use client";

// The answer to what you ask in an artifact's bar (shared/bar.ts), dropped down under it: the last thing said, not the
// conversation, which is in the chat's own tab. It is there until you have read it: closed with its × or Escape, seen in the
// chat, or gone as you look for something else.
import { MessageSquare } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { below } from "@/shared/bar";
import { CHAT, openPane } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { unread } from "./asks";
import { live, useBusyHere } from "./conversation";
import { Icon } from "./parts";
import { chatStore, currentChat, selectCurrent } from "./store";
import { LiveReply, Said } from "./Thread";

const GAP = 8; // px: between the bar, the answer and what the page has under it (globals.css, .bar-answer)

/** How far the conversation on screen is read: its last message then. */
const read = new Store({ chat: "", id: "" });
export function markRead() {
  const chat = currentChat();
  read.set({ chat: chat?.id ?? "", id: chat?.messages.at(-1)?.id ?? "" });
}

/** What the chat's own column shows is read, once it is written; so is a conversation just gone to, and an answer when you
 *  leave the artifact it was given on. `shown`: the column is on screen; `over`: the artifact the bar is on. */
export function useKeepRead(shown: boolean, over: string) {
  const chatId = useStore(chatStore, (s) => s.currentId);
  const last = useStore(chatStore, (s) => selectCurrent(s)?.messages.at(-1)?.id ?? "");
  const asked = useStore(chatStore, (s) => selectCurrent(s)?.messages.findLast((m) => m.role === "user")?.id ?? "");
  const busy = useBusyHere();
  const before = useRef("");
  useEffect(() => {
    // The same words in another conversation: a new topic, which took them to one of its own (conversation.ts). You didn't go.
    const moved = !!asked && asked === before.current;
    if (read.state.chat !== chatId && moved) read.set({ chat: chatId, id: "" });
    else if ((shown && !busy) || read.state.chat !== chatId) markRead();
    before.current = asked;
  }, [shown, busy, chatId, last, asked]);
  // Not one still being written: Arcanus may be the one that changes the artifact, to show what it answers with.
  const was = useRef(over);
  useEffect(() => {
    if (was.current && was.current !== over && !busy) markRead();
    was.current = over;
  }, [over, busy]);
}

/** `over`: the artifact it is read over. */
export function Answer({ over }: { over: string }) {
  const chat = useStore(chatStore, selectCurrent);
  const seen = useStore(read, (s) => (s.chat === chat?.id ? s.id : null));
  const reply = useStore(live, (s) => s.replies[chat?.id ?? ""]?.to ?? null);
  const [open, setOpen] = useState(false); // the reasoning, as it is written
  const box = useRef<HTMLElement>(null);

  const fresh = chat && seen !== null ? unread(chat.messages, seen) : [];
  const asked = fresh.find((m) => m.role === "user");
  const said = fresh.filter((m) => m.role === "assistant");
  const writing = !!reply && fresh.some((m) => m.id === reply);
  const shown = writing || said.length > 0;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // Not while the bar's list has its place: what the page has under it stays where it is.
    const sizes = new ResizeObserver(() => el.offsetHeight && below.set({ px: el.offsetHeight + GAP }));
    sizes.observe(el);
    return () => {
      sizes.disconnect();
      below.set({ px: 0 });
    };
  }, [shown]);

  if (!chat || !shown) return null;
  return (
    <section
      ref={box}
      className="bar-answer"
      aria-label="Arcanus's answer"
      onKeyDown={(e) => {
        if (e.key === "Escape") markRead();
      }}
    >
      <header>
        <p className="truncate" title={asked?.text}>
          {asked?.text ?? "Arcanus"}
        </p>
        <button type="button" className="icon-btn" aria-label="Open the chat" title="Open the chat" onClick={() => openPane(CHAT)}>
          <MessageSquare size={14} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close the answer" title="Close (Esc)" onClick={markRead}>
          <Icon name="close" size={14} />
        </button>
      </header>
      <div className="bar-answer-said" aria-live="polite">
        {said.map((message) => (
          <article key={message.id} className="msg" data-role="assistant" data-kind={message.kind}>
            <Said message={message} over={over} />
          </article>
        ))}
        {writing ? <LiveReply chatId={chat.id} open={open} onOpenChange={setOpen} /> : null}
      </div>
    </section>
  );
}
