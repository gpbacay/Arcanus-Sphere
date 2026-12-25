"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "@/shared/store";
import { OpenMenu } from "@/shared/ui/pop-menu";
import { RenameField, startNew } from "./Conversations";
import { discard } from "./conversation";
import { Icon } from "./parts";
import { chatStore, listed, select, selectCurrent } from "./store";

/** The conversations behind a clock in the chat's header: find one, open it, rename it, delete it. */
export function ConversationsMenu() {
  const menuId = useId();
  const current = useStore(chatStore, selectCurrent);
  const chats = useStore(chatStore, (s) => s.chats);
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The conversation being renamed, in its own row of the menu.
  const [renaming, setRenaming] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const shown = listed(chats).filter((c) => c.title.toLowerCase().includes(query.trim().toLowerCase()));

  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector("input")?.focus(); // not autoFocus: that comes before the menu is on screen
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  function pick(id: string) {
    select(id);
    setMenuOpen(false);
  }

  return (
    <div className="panel-menu" ref={menuRef}>
      <button type="button" className="icon-btn" aria-label="Conversations" title="Conversations" aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen((v) => !v)}>
        <Icon name="history" />
      </button>
      {menuOpen ? (
        <OpenMenu id={menuId} aria-label="Conversations" anchor={(list) => list.closest<HTMLElement>(".panel-head, .ed-head")} onClose={() => setMenuOpen(false)} onKeyDown={(e) => e.key === "Escape" && !renaming && setMenuOpen(false)}>
          <input className="field" value={query} placeholder="Search conversations" aria-label="Search conversations" onChange={(e) => setQuery(e.target.value)} />
          <div className="menu-list">
            {shown.map((chat) => (
              // A row: the conversation, a check on the open one, then its rename and delete buttons.
              <div key={chat.id} className="menu-row">
                {renaming === chat.id ? (
                  <RenameField chat={chat} done={() => setRenaming(null)} />
                ) : (
                  <button type="button" role="menuitem" className="menu-item" onClick={() => pick(chat.id)}>
                    <span className="truncate">{chat.title}</span>
                    {chat.id === current?.id ? <Icon name="check" size={14} /> : null}
                  </button>
                )}
                <button type="button" role="menuitem" className="icon-btn" aria-label={`Rename ${chat.title}`} title="Rename" onClick={() => setRenaming(chat.id)}>
                  <Icon name="pencil" size={14} />
                </button>
                <button type="button" role="menuitem" className="icon-btn" data-danger aria-label={`Delete ${chat.title}`} title="Delete" onClick={() => discard({ kind: "chat", id: chat.id })}>
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
            {!shown.length ? <p className="menu-empty">{query.trim() ? "No conversation matches." : "No conversations yet."}</p> : null}
          </div>
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item" onClick={() => (setMenuOpen(false), startNew(true))}>
            New conversation
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item danger"
            onClick={() => {
              setMenuOpen(false);
              discard({ kind: "all" });
            }}
          >
            Delete every conversation
          </button>
        </OpenMenu>
      ) : null}
    </div>
  );
}
