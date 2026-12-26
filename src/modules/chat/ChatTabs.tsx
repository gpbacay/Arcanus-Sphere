"use client";

// The chat's header in a wide window, as Cursor's: the conversations open as tabs, a new one, and the rest behind the clock.
// In the chat's own tab, and as the column at the right of the code, they are a strip of their own; moved into the main section
// they are in the code editor's, among the files (shared/chat-strip.ts). Dragging one there moves the chat, and so does the
// button at the end of the strip, which moves it back too. A tab closed is put away, not deleted. Which are open is kept on
// this device, and is the same wherever the chat is.
import { MessageSquare } from "lucide-react";
import { useEffect, useLayoutEffect } from "react";
import { scopedKey } from "@/modules/account";
import { chatTo, ide } from "@/modules/workspace";
import { COMPOSER_ID } from "@/shared/bar";
import { chatStrip } from "@/shared/chat-strip";
import { CHAT, chatInTabs, closePane, editorInArtifacts, moveChat, pane } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { beside, movedTo, openNow } from "@/shared/tab-order";
import { AtRight, InMain } from "@/shared/ui/panel-icons";
import { TabStrip, type StripTab } from "@/shared/ui/tab-strip";
import { live } from "./conversation";
import { startNew, useFresh } from "./Conversations";
import { ConversationsMenu } from "./ConversationsMenu";
import { Icon } from "./parts";
import { chatName, chatStore, listed, newChat, select, talks } from "./store";

const key = () => scopedKey("chat_tabs_v1");
/** The conversations open as tabs, by id. Null until they are read, once someone is signed in. */
const opened = new Store<{ ids: string[] | null }>({ ids: null });

function saved(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(key()) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return []; // storage blocked: only the conversation in use
  }
}
function keep(ids: string[]) {
  opened.set({ ids });
  try {
    localStorage.setItem(key(), JSON.stringify(ids));
  } catch {
    /* storage blocked: they last until the next visit */
  }
}

/** Put the chat back in the column at the right of the code, ready to type in. */
function toTheRight() {
  moveChat(false);
  requestAnimationFrame(() => document.getElementById(COMPOSER_ID)?.focus()); // once it has drawn there
}

/** At the end of the strip the conversations are in: a new one, the rest of them, and the chat's other place. */
function ChatTools() {
  const inTabs = useStore(pane, chatInTabs);
  const own = useStore(pane, (s) => s.artifact === CHAT); // its own tab
  const editor = useStore(pane, editorInArtifacts); // there is a code editor to put it in
  const move = own ? "Move the chat to the right of the code" : inTabs ? "Move the chat to the right" : "Move the chat to the main section";
  return (
    <>
      <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => startNew(true)}>
        <Icon name="plus" />
      </button>
      <ConversationsMenu />
      {own && !editor ? null : (
        <button type="button" className="icon-btn" aria-label={move} title={own || inTabs ? move : `${move}, or drag its tab there`} onClick={() => (own || inTabs ? toTheRight() : chatTo(ide.state.focus, chatStrip.state.current))}>
          {own || inTabs ? <AtRight size={15} /> : <InMain size={15} />}
        </button>
      )}
    </>
  );
}

/** `strip`: it draws them itself, as the chat's header. Without it they are in the code editor's own strip. */
export function ChatTabs({ strip }: { strip: boolean }) {
  const own = useStore(pane, (s) => s.artifact === CHAT); // in the chat's own tab, which has more room
  const hydrated = useStore(chatStore, (s) => s.hydrated);
  const chats = useStore(chatStore, (s) => s.chats);
  const current = useStore(chatStore, (s) => s.currentId);
  const answering = useStore(live, (s) => Object.keys(s.replies).join(" "));
  const was = useStore(opened, (s) => s.ids);
  const fresh = useFresh();
  const ids = hydrated ? openNow(was ?? saved(), current, talks(chats).map((c) => c.id)) : [];
  // One you come to from anywhere (the sidebar, a reply that began one) is a tab from then on.
  useEffect(() => {
    if (hydrated && ids.join() !== was?.join()) keep(ids);
  });

  function close(id: string) {
    const next = beside(ids, id);
    keep(ids.filter((x) => x !== id));
    if (id !== current) return;
    if (next) select(next);
    else if (fresh) closePane(CHAT); // the last one, with nothing in it: there is nothing left to show
    else newChat();
  }

  const tabs = ids.map((id): StripTab => {
    const chat = chats.find((c) => c.id === id)!;
    return { key: id, label: chatName(chat), icon: MessageSquare, live: answering.includes(id), close: () => close(id) };
  });

  const move = (id: string, before: string | null) => keep(movedTo(ids, id, before));

  // Handed over before the page is painted, and only when one of them changed: the editor draws them again then.
  const now = JSON.stringify([current, fresh, tabs.map((t) => [t.key, t.label, t.live])]);
  useLayoutEffect(() => {
    chatStrip.set({ tabs, current, choose: select, move, tools: <ChatTools /> });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` is all that is in them
  }, [now]);

  if (!strip) return null;
  return (
    <header className="panel-head chat-strip" data-own={own || undefined}>
      <TabStrip name="chat" label="Open conversations" small tabs={tabs} active={tabs.find((t) => t.key === current)} choose={(t) => select(t.key)} move={move} />
      <div className="ed-tools">
        <ChatTools />
      </div>
    </header>
  );
}

const RECENT = 5;
/** How long ago, as short as it can be said: "5m", "3h", "2d". */
function ago(at: number) {
  const minutes = Math.max(0, Math.floor((Date.now() - at) / 60_000));
  return minutes < 1 ? "now" : minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}

/** Under a new conversation's message box: the ones you had last, to go on with. */
export function Recent() {
  const chats = useStore(chatStore, (s) => s.chats);
  const last = listed(chats)
    .flatMap((chat) => (chat.messages.length ? [{ chat, at: chat.messages.at(-1)!.at }] : []))
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT);
  if (!last.length) return null;
  return (
    <section className="recent" aria-labelledby="recent-title">
      <h3 id="recent-title">Recent</h3>
      <ul>
        {last.map(({ chat, at }) => (
          <li key={chat.id}>
            <button type="button" title={chat.title} onClick={() => select(chat.id)}>
              <span className="truncate">{chat.title}</span>
              <time dateTime={new Date(at).toISOString()}>{ago(at)}</time>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
