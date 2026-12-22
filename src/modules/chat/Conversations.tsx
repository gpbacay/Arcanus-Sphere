"use client";

import { openPane } from "@/shared/pane";
import { useStore } from "@/shared/store";
import { COMPOSER_ID } from "./Composer";
import { releaseHeld } from "./conversation";
import { chatStore, newChat, select } from "./store";

/** Start a conversation, with the chat in view and ready to type in. */
export function startNew() {
  newChat();
  releaseHeld();
  openPane("chat");
  document.getElementById(COMPOSER_ID)?.focus();
}

/** Your conversations, newest first, for the sidebar. Finding, renaming and deleting one stay in the chat's own menu. */
export function Conversations() {
  const chats = useStore(chatStore, (s) => s.chats);
  const current = useStore(chatStore, (s) => s.currentId);
  return (
    <section className="side-chats" aria-labelledby="side-chats-title">
      <h2 id="side-chats-title">Conversations</h2>
      <ul>
        {chats.map((chat) => (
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
          </li>
        ))}
      </ul>
    </section>
  );
}
