"use client";

// The answer to what you ask in an artifact's bar (shared/bar.ts), dropped down under it: the last thing said. It is there
// until you have read it: closed with its × or Escape, seen in the chat, or gone as you look for something else. Its chat
// button unfolds the whole conversation in the same place, so you stay on the artifact you are using. On the search engine it
// is the first of the results instead (InPage.tsx, Overview.tsx): it scrolls and folds as they do, with a box under it to go on
// from it, and comes and goes with them. So it has no ×: it is there on the page it was given on, until you look for something else.
import { ChevronRight, MessageSquare, Sparkles } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { below } from "@/shared/bar";
import { browser, SEARCH } from "@/modules/web";
import { AR_ENGINE } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { followed, unread } from "./asks";
import { live, useBusyHere } from "./conversation";
import { UndoBar } from "./Conversations";
import { InPage } from "./InPage";
import { Overview } from "./Overview";
import { Icon } from "./parts";
import { chatName, chatStore, currentChat, selectCurrent } from "./store";
import { LiveReply, Said, Thread } from "./Thread";

const GAP = 8; // px: between the bar, the answer and what the page has under it (globals.css, .bar-answer)

const ANSWER = 340; // px: the most the answer takes of the page. The whole conversation is drawn over what is under that.
/** The AR Engine is an editor: nothing is drawn over it. The answer is a strip across it, and it makes room for all of that. */
const strip = (over: string) => over === AR_ENGINE;

/** How far the conversation on screen is read: its last message then. `whole`: all of it is unfolded under the bar. `first`:
 *  the question the answer on the search engine's page began with, once you have gone on from it there. */
const read = new Store({ chat: "", id: "", whole: false, first: "" });
const readToEnd = () => {
  const chat = currentChat();
  return { chat: chat?.id ?? "", id: chat?.messages.at(-1)?.id ?? "", first: "" };
};
/** Read, and put away. */
export const markRead = () => read.set({ ...readToEnd(), whole: false });

/** What is asked next goes on from the answer on screen, which stays over it. */
export function followOn() {
  const chat = currentChat();
  if (!chat || read.state.first) return;
  const shown = unread(chat.messages, read.state.id);
  read.set({ first: (shown.find((m) => m.role === "user") ?? shown[0])?.id ?? "" });
}
/** What is asked next is a question of its own: its answer takes the place of the one on screen. */
export const askAnew = () => read.set({ first: "" });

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
    if (read.state.chat !== chatId && moved) read.set({ chat: chatId, id: "", first: "" });
    else if (shown && !busy) markRead();
    else if (read.state.chat !== chatId) read.set(readToEnd()); // the one gone to is shown in its place, when all of it was
    before.current = asked;
  }, [shown, busy, chatId, last, asked]);
  // Not one still being written: Arcanus may be the one that changes the artifact, to show what it answers with.
  const was = useRef(over);
  useEffect(() => {
    if (was.current && was.current !== over && !busy) markRead();
    was.current = over;
  }, [over, busy]);
}

/** The page of the search engine on screen: its tab, and where in that tab's history. */
const pageShown = ({ active, at }: typeof browser.state) => `${active}:${at}`;
/** Whether another page is on screen than the one the last answer was given on. While it is being written Arcanus may be the
 *  one that turns the page, to show what it answers with. */
function useElsewhere(last: string, busy: boolean) {
  const here = useStore(browser, pageShown);
  const [home, setHome] = useState({ last: "", here: "" });
  const moves = busy || home.last !== last;
  if (moves && (home.last !== last || home.here !== here)) setHome({ last, here });
  return !moves && home.here !== here;
}

/** `over`: the artifact it is read over. `box`: where you go on from the answer, on the search engine's page. */
export function Answer({ over, box: followUp }: { over: string; box: ReactNode }) {
  const chat = useStore(chatStore, selectCurrent);
  const seen = useStore(read, (s) => (s.chat === chat?.id ? s.id : null));
  const first = useStore(read, (s) => s.first);
  const inPage = over === SEARCH;
  const whole = useStore(read, (s) => s.whole) && !inPage;
  const reply = useStore(live, (s) => s.replies[chat?.id ?? ""]?.to ?? null);
  const [open, setOpen] = useState(false); // the reasoning, as it is written
  const [shut, setShut] = useState(""); // the question whose answer you folded: the next one's is open
  const elsewhere = useElsewhere(chat?.messages.at(-1)?.id ?? "", useBusyHere());
  const box = useRef<HTMLElement>(null);

  const fresh = !chat || seen === null ? [] : inPage ? followed(chat.messages, seen, first) : unread(chat.messages, seen);
  const asked = fresh.find((m) => m.role === "user");
  const said = fresh.filter((m) => m.role === "assistant");
  const writing = !!reply && fresh.some((m) => m.id === reply);
  const shown = whole || ((writing || said.length > 0) && !(inPage && elsewhere));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || inPage) return; // InPage.tsx does
    // Not while the bar's list has its place: what the page has under it stays where it is.
    const sizes = new ResizeObserver(() => el.offsetHeight && below.set({ px: strip(over) ? el.offsetHeight : Math.min(el.offsetHeight, ANSWER) + GAP }));
    sizes.observe(el);
    return () => {
      sizes.disconnect();
      below.set({ px: 0 });
    };
  }, [shown, inPage, over]);

  if (!chat || !shown) return null;
  if (inPage) {
    const first = asked?.id ?? fresh[0].id;
    const unfolded = shut !== first;
    return (
      <InPage first={first} goesOn={fresh.filter((m) => m.role === "user").length > 1} folded={!unfolded}>
        <section className="bar-answer" data-overview aria-label="Arcanus's answer">
          <h3>
            <button type="button" className="overview-head" aria-expanded={unfolded} onClick={() => setShut(unfolded ? first : "")}>
              <ChevronRight size={13} aria-hidden />
              <Sparkles size={13} aria-hidden />
              AI answer
              <span className="truncate" title={asked?.text}>
                {asked?.text}
              </span>
            </button>
          </h3>
          {unfolded ? (
            <Overview key={first} chatId={chat.id} messages={fresh} reply={reply} over={over}>
              {followUp}
            </Overview>
          ) : null}
        </section>
      </InPage>
    );
  }
  return (
    <section
      ref={box}
      className="bar-answer"
      data-whole={whole || undefined}
      aria-label={whole ? "This conversation" : "Arcanus's answer"}
      onKeyDown={(e) => {
        // Not the Escape that leaves a message you are changing.
        if (e.key === "Escape" && !(e.target as HTMLElement).matches("textarea, input")) markRead();
      }}
    >
      <header>
        <p className="truncate" title={whole ? undefined : asked?.text}>
          {whole ? chatName(chat) : (asked?.text ?? "Arcanus")}
        </p>
        <button type="button" className="icon-btn" aria-pressed={whole} aria-label="The whole conversation" title={whole ? "Show only the answer" : "Show the whole conversation"} onClick={() => read.set({ whole: !whole })}>
          <MessageSquare size={14} />
        </button>
        <button type="button" className="icon-btn" aria-label={whole ? "Close the conversation" : "Close the answer"} title="Close (Esc)" onClick={markRead}>
          <Icon name="close" size={14} />
        </button>
      </header>
      {whole ? (
        <>
          <Thread />
          <UndoBar />
        </>
      ) : (
        <div className="bar-answer-said" aria-live="polite">
          {said.map((message) => (
            <article key={message.id} className="msg" data-role="assistant" data-kind={message.kind}>
              <Said message={message} over={over} />
            </article>
          ))}
          {writing ? <LiveReply chatId={chat.id} open={open} onOpenChange={setOpen} /> : null}
        </div>
      )}
    </section>
  );
}
