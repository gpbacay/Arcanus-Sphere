"use client";

import { EllipsisVertical, Pencil, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { COMPOSER_ID } from "@/shared/bar";
import { CHAT, chatShown, openPane, pane, pickArtifact } from "@/shared/pane";
import { useStore } from "@/shared/store";
import { PopMenu } from "@/shared/ui/pop-menu";
import { discard, live, releaseHeld } from "./conversation";
import { NAME_MAX, chatStore, listed, newChat, rename, select, selectCurrent, togglePin, undo, type Chat } from "./store";

/** Start a conversation, ready to type in: in the chat's own tab, where the message field starts in the middle, or
 *  `here`, where the chat is already open (over the sphere, the map or the graph). */
export function startNew(here = false) {
  newChat();
  releaseHeld();
  if (!here) pickArtifact(CHAT);
  openPane("chat");
  requestAnimationFrame(() => document.getElementById(COMPOSER_ID)?.focus()); // once the tab has drawn: a hidden field takes no focus
}

/** The conversation open is a new one: nothing has been said in it. */
export const useFresh = () => useStore(chatStore, (s) => s.hydrated && !selectCurrent(s)?.messages.length);

/** A conversation's name, being changed where it stands. Enter or leaving the field keeps it, Esc doesn't. */
export function RenameField({ chat, done }: { chat: Chat; done: () => void }) {
  const [value, setValue] = useState(chat.title);
  const keep = () => {
    rename(value, chat.id);
    done();
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        keep();
      }}
    >
      <input
        className="field"
        value={value}
        maxLength={NAME_MAX}
        aria-label="Conversation name"
        autoFocus
        onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault(); // it closes the field, not the drawer or menu it is in
          e.stopPropagation();
          done();
        }}
      />
    </form>
  );
}

/** Deletes apply at once; this is the way back, for a few seconds. */
export function UndoBar() {
  const pending = useStore(chatStore, (s) => s.undo);
  if (!pending) return null;
  return (
    <div className="undo" role="status">
      <p>{pending.label}</p>
      <button type="button" className="btn" onClick={undo}>
        Undo
      </button>
    </div>
  );
}

/** Your conversations for the sidebar, under a heading with the button that starts one: the pinned ones, then the newest. Each has its menu behind ⋮. */
export function Conversations() {
  const chats = useStore(chatStore, (s) => s.chats);
  const current = useStore(chatStore, (s) => s.currentId);
  const answering = useStore(live, (s) => Object.keys(s.replies).join(" "));
  const chatOpen = useStore(pane, chatShown); // it has the way back from a delete itself
  const [renaming, setRenaming] = useState("");
  const rows = useMemo(() => listed(chats), [chats]);
  return (
    <section className="side-chats" aria-labelledby="side-chats-title" data-chat-open={chatOpen || undefined}>
      <header className="side-chats-head">
        <h2 id="side-chats-title">Conversations</h2>
        <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => startNew()}>
          <Plus size={18} aria-hidden />
        </button>
      </header>
      {rows.length ? (
        <ul>
          {rows.map((chat) =>
            renaming === chat.id ? (
              <li key={chat.id}>
                <RenameField chat={chat} done={() => setRenaming("")} />
              </li>
            ) : (
              <li key={chat.id}>
                <button
                  type="button"
                  className="side-item"
                  title={chat.title}
                  aria-current={chat.id === current || undefined}
                  onClick={() => {
                    select(chat.id);
                    openPane("chat");
                  }}
                >
                  <span className="truncate">{chat.title}</span>
                </button>
                {answering.includes(chat.id) ? <i className="side-mark" data-live role="img" aria-label="Arcanus is answering" /> : chat.pinned ? <Pin className="side-mark" size={13} role="img" aria-label="Pinned" /> : null}
                <PopMenu
                  label={`${chat.title}: options`}
                  title="Options"
                  className="side-more"
                  trigger={<EllipsisVertical size={16} />}
                  items={[
                    { label: chat.pinned ? "Unpin" : "Pin", icon: chat.pinned ? PinOff : Pin, run: () => togglePin(chat.id) },
                    { label: "Rename", icon: Pencil, run: () => setRenaming(chat.id) },
                    { label: "Delete", icon: Trash2, danger: true, run: () => discard({ kind: "chat", id: chat.id }) },
                  ]}
                />
              </li>
            ),
          )}
        </ul>
      ) : (
        <p className="side-none">What you talk about is kept here, on this device.</p>
      )}
      <UndoBar />
    </section>
  );
}
