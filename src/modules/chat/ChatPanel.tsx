"use client";

import { useEffect, useId, useRef, useState } from "react";
import { llm } from "@/modules/llm";
import { useOnline } from "@/modules/offline";
import { voice } from "@/modules/voice";
import { CHAT, closePane, pane, useChatInGraph, usePlace } from "@/shared/pane";
import { power } from "@/shared/power";
import { useStore } from "@/shared/store";
import { OpenMenu } from "@/shared/ui/pop-menu";
import { Composer } from "./Composer";
import { discard, useBusyHere } from "./conversation";
import { RenameField, startNew, UndoBar, useFresh } from "./Conversations";
import { Icon } from "./parts";
import { Thread } from "./Thread";
import { chatName, chatStore, listed, select, selectCurrent } from "./store";
import { Hello, Ideas } from "./Welcome";

type Mood = "off" | "ready" | "thinking" | "speaking";

function useMood(): Mood {
  const busy = useBusyHere();
  const on = useStore(power, (s) => s.on);
  const speaking = useStore(voice.state, (s) => s.speaking);
  return !on ? "off" : busy ? "thinking" : speaking ? "speaking" : "ready";
}

/** The chat: each part below reads its own data, so a streamed token or a loading model re-renders only its part. */
export function ChatPanel() {
  const [collapsed, setCollapsed] = useState(false);
  const mood = useMood();
  const inGraph = useChatInGraph();
  // A tab of the Artifacts, drawn over that pane: under its strip while the tab is chosen, floating over the AR Engine
  // and the map. Behind any other tab it is hidden (globals.css), not unmounted.
  const { at, wide, front } = usePlace("chat");
  const tab = useStore(pane, (s) => s.artifact === CHAT);
  const folded = collapsed && !tab;
  const fresh = useFresh() && tab; // over the sphere or the map the field stays at the foot, clear of them

  if (inGraph) return null; // it is there (GraphChat): two message boxes would share one id
  // The header stays at the top and the composer at the bottom; minimizing hides only the thread between them.
  // A new conversation has the composer in the middle: the room under it (.ideas) grows as much as the room above.
  // One tree for all of it, so the composer (and what you were typing) stays mounted.
  return (
    <aside className="panel" id="chat-panel" data-min={folded || undefined} data-new={fresh || undefined} data-at={at ?? undefined} data-wide={wide || undefined} data-front={front || undefined} hidden={!at} aria-label="Arcanus chat">
      <Header mood={mood} collapsed={folded} onToggle={tab ? undefined : () => setCollapsed((v) => !v)} />
      {folded ? null : fresh ? <Hello /> : <Thread />}
      <Composer>{folded ? null : <UndoBar />}</Composer>
      <div className="ideas">{fresh ? <Ideas /> : null}</div>
    </aside>
  );
}

/** The chat in the Graph Engine, under the thoughts it makes (Artifacts.tsx). Minimized, the message box stays. */
export function GraphChat() {
  const [collapsed, setCollapsed] = useState(false);
  const mood = useMood();
  return (
    <section className="graph-chat" data-min={collapsed || undefined} aria-label="Arcanus chat">
      <Header mood={mood} collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
      {collapsed ? null : <Thread />}
      <Composer>{collapsed ? null : <UndoBar />}</Composer>
    </section>
  );
}

/** What the chat shows when it crashed: the sphere and the models keep running behind it. */
export function ChatFallback() {
  return (
    <aside className="panel panel-fallback" role="alert">
      <p>The chat stopped working. Your conversations are saved on this device.</p>
      <button type="button" className="btn" onClick={() => location.reload()}>
        Reload
      </button>
    </aside>
  );
}

/** What Arcanus is doing, as words (the status dot's label) and whether it is live: on, and a reply can be written now. */
function useStatus(mood: Mood) {
  const online = useOnline();
  const model = useStore(llm.state, (s) => s.status);
  const saved = useStore(chatStore, (s) => s.saved);
  const note = saved === "none" ? " · can't save on this device" : "";
  const text =
    mood === "off"
      ? "Off · type /run to switch Arcanus on"
      : mood === "thinking"
      ? "Thinking on this device"
      : mood === "speaking"
        ? "Speaking"
        : model === "ready"
          ? online ? "Active" : "Offline"
          : model === "error"
            ? online ? "SmolLM2 didn't load · time, math and facts still work" : "Offline · connect once so the models can download"
            : online ? "Loading models · you can send now" : "Offline · loading models from this device";
  return { text: text + note, live: mood === "thinking" || mood === "speaking" || (mood === "ready" && model === "ready") };
}

/** `onToggle` missing: the chat's own tab, where there is nothing behind it to minimize it or close it for. */
function Header({ mood, collapsed = false, onToggle }: { mood: Mood; collapsed?: boolean; onToggle?: () => void }) {
  const menuId = useId();
  const current = useStore(chatStore, selectCurrent);
  const chats = useStore(chatStore, (s) => s.chats);
  const status = useStatus(mood);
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
    <header className="panel-head">
      <div className="panel-title">
        <h2 className="panel-name truncate">{current ? chatName(current) : "Arcanus"}</h2>
        {/* Green while Arcanus can answer, grey while it is off, loading or offline; the words are its label. */}
        <span className="status-dot" data-live={status.live || undefined} role="img" aria-label={status.text} title={status.text} />
      </div>
      <div className="panel-menu" ref={menuRef}>
        <button type="button" className="icon-btn" aria-label="Conversations" title="Conversations" aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen((v) => !v)}>
          <Icon name="history" />
        </button>
        {menuOpen ? (
          <OpenMenu id={menuId} aria-label="Conversations" anchor={(list) => list.closest<HTMLElement>(".panel-head")} onClose={() => setMenuOpen(false)} onKeyDown={(e) => e.key === "Escape" && !renaming && setMenuOpen(false)}>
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
                  <button
                    type="button"
                    role="menuitem"
                    className="icon-btn"
                    aria-label={`Rename ${chat.title}`}
                    title="Rename"
                    onClick={() => setRenaming(chat.id)}
                  >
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
      <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => startNew(true)}>
        <Icon name="plus" />
      </button>
      {onToggle ? (
        <>
          <button type="button" className="icon-btn" aria-label={collapsed ? "Expand chat" : "Minimize chat"} title={collapsed ? "Expand chat" : "Minimize chat"} onClick={onToggle}>
            <Icon name={collapsed ? "down" : "up"} />
          </button>
          <button type="button" className="icon-btn" aria-label="Close the chat" title="Close" onClick={() => closePane("chat")}>
            <Icon name="close" />
          </button>
        </>
      ) : null}
    </header>
  );
}
