"use client";

import { useRef, useState } from "react";
import { llm } from "@/modules/llm";
import { useOnline } from "@/modules/offline";
import { offlineMode } from "@/shared/net";
import { voice } from "@/modules/voice";
import { bars } from "@/shared/bar";
import { barFor, CHAT, chatBuiltIn, chatDocks, chatShown, closePane, pane, usePlace } from "@/shared/pane";
import { power } from "@/shared/power";
import { useStore } from "@/shared/store";
import { Answer, useKeepRead } from "./Answer";
import { useBarPlace } from "./Bar";
import { ChatTabs, Recent } from "./ChatTabs";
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
  // A tab of the Artifacts, drawn over that pane: under its strip while the tab is chosen, floating over the AR Engine, which
  // it is part of, and as a column of the code editor. Behind any other tab it is hidden (globals.css), not unmounted.
  const own = usePlace("chat");
  const under = usePlace("artifacts");
  const tab = useStore(pane, (s) => s.artifact === CHAT);
  const builtIn = useStore(pane, (s) => chatBuiltIn(s.artifact));
  const docked = useStore(pane, (s) => !s.narrow && chatDocks(s.artifact));
  const folded = collapsed && !tab && !docked;
  const fresh = useFresh() && (tab || docked); // over the sphere the field stays at the foot, clear of it
  // On an artifact with a search field (the map, the search engine, the Graph Engine) the message box is drawn in that field's
  // place and is both (shared/bar.ts), with the answer under it. The header and the conversation aren't there, nor is any of
  // it until the field's place is known.
  const over = useStore(pane, barFor);
  const bar = useStore(bars, (s) => s[over]) ?? null;
  const panel = useRef<HTMLElement>(null);
  const short = useBarPlace(panel, bar);
  const { at, wide, front } = bar ? under : own;
  useKeepRead(useStore(pane, (s) => (s.narrow ? s.front === CHAT : chatShown(s))) && !folded, over);

  // The header stays at the top and the composer at the bottom; minimizing hides only the thread between them.
  // A new conversation has the composer in the middle: the room under it (.ideas) grows as much as the room above. In the
  // code editor it is at the top, with nothing above it, as in Cursor, and goes to the foot with the first message.
  // One tree for all of it, so the composer (and what you were typing) stays mounted.
  return (
    <aside ref={panel} className="panel" id="chat-panel" data-bar={bar ? "" : undefined} data-min={folded || undefined} data-new={(fresh && tab) || undefined} data-fresh={(fresh && docked) || undefined} data-at={at ?? undefined} data-wide={wide || undefined} data-front={front || undefined} hidden={!at} aria-label="Arcanus chat">
      {over ? null : docked ? <ChatTabs /> : <Header mood={mood} collapsed={folded} onToggle={tab ? undefined : () => setCollapsed((v) => !v)} onClose={tab || builtIn ? undefined : () => closePane(CHAT)} />}
      {over || folded ? null : !fresh ? <Thread /> : tab ? <Hello /> : null}
      <Composer bar={bar} short={short} docked={docked && !bar} hint={!docked ? undefined : fresh ? "Plan, build, / for commands, @ for context" : "Add a follow-up"}>
        {bar ? <Answer over={over} /> : over || folded ? null : <UndoBar />}
      </Composer>
      <div className="ideas">{!fresh ? null : tab ? <Ideas /> : <Recent />}</div>
    </aside>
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
            ? online ? "SmolLM2 didn't load · time, math and facts still work" : offlineMode() ? "Offline mode · turn it off once so the models can download" : "Offline · connect once so the models can download"
            : online ? "Loading models · you can send now" : "Offline · loading models from this device";
  return { text: text + note, live: mood === "thinking" || mood === "speaking" || (mood === "ready" && model === "ready") };
}

/** `onToggle` and `onClose` missing: the chat's own tab, where there is nothing behind it to minimize it or close it for.
 *  `onClose` alone: the AR Engine, which it is part of. */
function Header({ mood, collapsed = false, onToggle, onClose }: { mood: Mood; collapsed?: boolean; onToggle?: () => void; onClose?: () => void }) {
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
