"use client";

import { useEffect, useRef, useState } from "react";
import { llm } from "@/modules/llm";
import { useOnline } from "@/modules/offline";
import { offlineMode } from "@/shared/net";
import { voice } from "@/modules/voice";
import { bars } from "@/shared/bar";
import { barFor, CHAT, chatBuiltIn, chatDocks, chatInTabs, chatShown, closePane, editorInArtifacts, openPane, pane, usePlace } from "@/shared/pane";
import { power } from "@/shared/power";
import { useStore } from "@/shared/store";
import { AtRight } from "@/shared/ui/panel-icons";
import { Answer, useKeepRead } from "./Answer";
import { attachMedia, bringsFiles } from "./attach";
import { useBarPlace } from "./Bar";
import { ChatTabs, Recent, toTheRight } from "./ChatTabs";
import { Composer } from "./Composer";
import { useBusyHere } from "./conversation";
import { startNew, UndoBar, useFresh } from "./Conversations";
import { ConversationsMenu } from "./ConversationsMenu";
import { Icon } from "./parts";
import { Thread } from "./Thread";
import { chatName, chatStore, selectCurrent } from "./store";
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
  // A tab of the Artifacts, drawn over that pane: under its strip while the tab is chosen, and in the code editor as a column,
  // or as one of its tabs, over the room that has for it (placeChat). On a phone it floats over the AR Engine, Arcanus's body.
  // Behind any other tab it is hidden (globals.css), not unmounted.
  const own = usePlace("chat");
  const under = usePlace("artifacts");
  const whole = useStore(pane, (s) => s.artifact === CHAT);
  const among = useStore(pane, chatInTabs); // the code editor's files
  const tab = whole || among; // with a whole pane to itself
  const builtIn = useStore(pane, (s) => chatBuiltIn(s.artifact, s.narrow));
  const docked = useStore(pane, (s) => !s.narrow && chatDocks(s.artifact) && !chatInTabs(s));
  const folded = collapsed && !tab && !docked;
  const fresh = useFresh() && (tab || docked); // over the sphere the field stays at the foot, clear of it
  // On an artifact with a search field (the AR Engine, the map, the search engine, the Graph Engine) the message box is drawn in that field's
  // place and is both (shared/bar.ts), with the answer under it. The header and the conversation aren't there, nor is any of
  // it until the field's place is known.
  const over = useStore(pane, barFor);
  const bar = useStore(bars, (s) => s[over]) ?? null;
  const beside = useStore(pane, (s) => s.artifact === CHAT && !s.narrow && editorInArtifacts(s)); // there is a code editor to put it beside
  const panel = useRef<HTMLElement>(null);
  const short = useBarPlace(panel, bar);
  const { at, wide, front } = bar ? under : own;
  const dropping = useDrops();
  useKeepRead(useStore(pane, (s) => (s.narrow ? s.front === CHAT : chatShown(s))) && !folded, over);

  // The header stays at the top and the composer at the bottom; minimizing hides only the thread between them.
  // A new conversation has the composer in the middle: the room under it (.ideas) grows as much as the room above. In the
  // code editor it is at the top, with nothing above it, as in Cursor, and goes to the foot with the first message.
  // One tree for all of it, so the composer (and what you were typing) stays mounted.
  return (
    <aside ref={panel} className="panel" id="chat-panel" data-bar={bar ? "" : undefined} data-min={folded || undefined} data-new={(fresh && tab) || undefined} data-fresh={(fresh && docked) || undefined} data-at={at ?? undefined} data-wide={wide || undefined} data-front={front || undefined} data-dropping={dropping || undefined} hidden={!at} aria-label="Arcanus chat">
      {over ? null : docked || among ? <ChatTabs strip={docked} /> : <Header mood={mood} collapsed={folded} onToggle={tab ? undefined : () => setCollapsed((v) => !v)} onClose={tab || builtIn ? undefined : () => closePane(CHAT)} onSide={beside ? toTheRight : undefined} />}
      {over || folded ? null : !fresh ? <Thread /> : tab ? <Hello /> : null}
      <Composer bar={bar} short={short} docked={docked && !bar} hint={!docked && !among ? undefined : fresh ? "Plan, build, / for commands, @ for context" : "Add a follow-up"}>
        {bar ? <Answer over={over} box={<Composer follow hint="Ask a follow-up" />} /> : over || folded ? null : <UndoBar />}
      </Composer>
      <div className="ideas">{!fresh ? null : tab ? <Ideas /> : <Recent />}</div>
    </aside>
  );
}

/** A picture or a video dropped anywhere on Arcanus is attached to your message; left to itself, the browser would go to the
 *  file and leave Arcanus. True while one is held over the page. */
function useDrops() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const watching = new AbortController();
    const { signal } = watching;
    window.addEventListener(
      "dragover",
      (e) => {
        if (!bringsFiles(e.dataTransfer)) return; // a tab, moved about
        e.preventDefault();
        setOver(true);
      },
      { signal },
    );
    window.addEventListener("dragleave", (e) => e.relatedTarget === null && setOver(false), { signal });
    window.addEventListener(
      "drop",
      (e) => {
        setOver(false);
        if (!bringsFiles(e.dataTransfer) || e.defaultPrevented) return;
        e.preventDefault();
        if (!pane.state.narrow && !chatShown(pane.state)) openPane(CHAT);
        void attachMedia(e.dataTransfer!.files);
      },
      { signal },
    );
    return () => watching.abort();
  }, []);
  return over;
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
            ? online ? "SmolLM2 didn't load · time, math and facts still work" : offlineMode() ? "Offline mode · turn it off once so the models can download" : "Offline · connect once so the models can download"
            : online ? "Loading models · you can send now" : "Offline · loading models from this device";
  return { text: text + note, live: mood === "thinking" || mood === "speaking" || (mood === "ready" && model === "ready") };
}

/** `onToggle` and `onClose` missing: the chat's own tab, where there is nothing behind it to minimize it or close it for.
 *  `onClose` alone: the AR Engine, which it is part of. `onSide`: that tab's, to put the chat beside the code. */
function Header({ mood, collapsed = false, onToggle, onClose, onSide }: { mood: Mood; collapsed?: boolean; onToggle?: () => void; onClose?: () => void; onSide?: () => void }) {
  const current = useStore(chatStore, selectCurrent);
  const status = useStatus(mood);
  return (
    <header className="panel-head">
      <div className="panel-title">
        <h2 className="panel-name truncate">{current ? chatName(current) : "Arcanus"}</h2>
        {/* Green while Arcanus can answer, grey while it is off, loading or offline; the words are its label. */}
        <span className="status-dot" data-live={status.live || undefined} role="img" aria-label={status.text} title={status.text} />
      </div>
      <ConversationsMenu />
      <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => startNew(true)}>
        <Icon name="plus" />
      </button>
      {onSide ? (
        <button type="button" className="icon-btn" aria-label="Move the chat to the right of the code" title="Move the chat to the right of the code" onClick={onSide}>
          <AtRight size={16} />
        </button>
      ) : null}
      {onToggle ? (
        <button type="button" className="icon-btn" aria-label={collapsed ? "Expand chat" : "Minimize chat"} title={collapsed ? "Expand chat" : "Minimize chat"} onClick={onToggle}>
          <Icon name={collapsed ? "down" : "up"} />
        </button>
      ) : null}
      {onClose ? (
        <button type="button" className="icon-btn" aria-label="Close the chat" title="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
      ) : null}
    </header>
  );
}
