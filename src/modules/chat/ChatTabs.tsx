"use client";

// The chat's header as a column of the code editor, as Cursor's: the conversations open there as tabs, a new one, and the
// rest behind the clock. A tab closed is put away, not deleted. Which are open is kept on this device.
import { Bot, MessageSquare } from "lucide-react";
import { useEffect } from "react";
import { scopedKey } from "@/modules/account";
import { CHAT, closePane } from "@/shared/pane";
import { Store, useStore } from "@/shared/store";
import { beside, movedTo, openNow } from "@/shared/tab-order";
import { TabStrip, type StripTab } from "@/shared/ui/tab-strip";
import { live } from "./conversation";
import { startNew, useFresh } from "./Conversations";
import { ConversationsMenu } from "./ConversationsMenu";
import { Icon } from "./parts";
import { chatName, chatStore, listed, newChat, select } from "./store";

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

export function ChatTabs() {
  const hydrated = useStore(chatStore, (s) => s.hydrated);
  const chats = useStore(chatStore, (s) => s.chats);
  const current = useStore(chatStore, (s) => s.currentId);
  const answering = useStore(live, (s) => Object.keys(s.replies).join(" "));
  const was = useStore(opened, (s) => s.ids);
  const fresh = useFresh();
  const ids = hydrated ? openNow(was ?? saved(), current, chats.map((c) => c.id)) : [];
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
    return { key: id, label: chatName(chat), icon: chat.role ? Bot : MessageSquare, live: answering.includes(id), close: () => close(id) };
  });

  return (
    <header className="panel-head chat-strip">
      <TabStrip name="chat" label="Open conversations" small tabs={tabs} active={tabs.find((t) => t.key === current)} choose={(t) => select(t.key)} move={(id, before) => keep(movedTo(ids, id, before))} />
      <div className="ed-tools">
        <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => startNew(true)}>
          <Icon name="plus" />
        </button>
        <ConversationsMenu />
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
