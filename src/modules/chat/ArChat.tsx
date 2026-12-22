"use client";

// Talking to Arcanus in AR: the same conversation, voice chat and replies as the chat's thread and composer, laid
// low over the camera so the orb stays in view. What you say shows as it is written, the reply streams in as it does in
// the chat, and live voice chat is the same hands-free, full-duplex talk(): tap the mic once, then just talk; each
// pause sends, and talking over Arcanus interrupts it. The line under them says what it is doing in the composer's
// words (heardLine). Resting, the last exchange fades so the camera is clear; History shows the conversation.
import { History, Keyboard } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { canListen, listen } from "@/modules/listen";
import { llm } from "@/modules/llm";
import { voice } from "@/modules/voice";
import { power } from "@/shared/power";
import { useStore } from "@/shared/store";
import { Markdown } from "@/shared/ui/markdown";
import { live, queued, send, stop, talk, useBusy } from "./conversation";
import { heardLine, Icon } from "./parts";
import { MAX, chatStore, selectCurrent, type Msg } from "./store";

const FADE_MS = 9000; // how long the last exchange stays up once all is quiet and the mic is closed
const HISTORY = 30; // messages History shows
const yes = () => true;
const never = () => () => undefined;

/** The conversation's messages worth showing over the camera: what was said (the greeting too, without its boot log). */
const said = (m: Msg) => !!m.text.trim();

export function ArChat() {
  const busy = useBusy();
  const on = useStore(power, (s) => s.on);
  const speaking = useStore(voice.state, (s) => s.speaking);
  const voiceOn = !useStore(voice.state, (s) => s.off);
  const talking = useStore(listen.state, (s) => s.on);
  const heard = useStore(listen.state, heardLine);
  const problem = useStore(listen.state, (s) => s.problem);
  const model = useStore(llm.state, (s) => s.status);
  const pct = useStore(llm.state, (s) => (s.total ? Math.min(99, Math.round((s.loaded / s.total) * 100)) : 0));
  const reply = useStore(live, (s) => s.reply);
  const waiting = useStore(queued, (s) => s.items.length);
  const current = useStore(chatStore, selectCurrent);
  const micOk = useSyncExternalStore(never, canListen, yes);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [history, setHistory] = useState(false);
  const [visible, setVisible] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const messages = (current?.messages ?? []).filter(said);
  const writingHere = !!reply && reply.chatId === current?.id;
  // Resting: your last message and the answer to it. History: the conversation.
  const lastAsk = messages.findLastIndex((m) => m.role === "user");
  const shown = history ? messages.slice(-HISTORY) : writingHere ? messages.slice(lastAsk >= 0 ? lastAsk : messages.length).slice(-1) : messages.slice(Math.max(0, lastAsk)).slice(-2);

  // Up while anything happens and while the mic is open (a live conversation keeps its words on screen, as the chat
  // does); FADE_MS after it all goes quiet, it fades so the camera is clear.
  const active = busy || speaking || talking || typing || history;
  const newest = messages.at(-1)?.id;
  useEffect(() => {
    setVisible(true);
    if (active) return;
    const timer = setTimeout(() => setVisible(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [active, newest]);

  useEffect(() => {
    if (typing) inputRef.current?.focus();
  }, [typing]);

  // The newest words stay in view as they stream, as the chat's thread follows them.
  const streamed = reply?.text.length ?? 0;
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [streamed, newest, history, heard]);

  // Leaving the page (or the AR view) must never leave the microphone open.
  useEffect(() => () => listen.cancel(), []);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (send(draft)) {
      setDraft("");
      setTyping(false);
    }
  }

  const loading = on && (model === "loading" || model === "idle");
  // One line under the conversation, in the chat's own words: the mic's (your words as they are written), else what
  // Arcanus is doing.
  const status = !on
    ? "Arcanus is off · type /run to start it"
    : heard || (busy ? `Thinking on this device${waiting ? ` · ${waiting} queued` : ""}` : speaking ? "Speaking · tap the mic to talk over it" : loading ? `Waking up${pct ? ` · ${pct}%` : "…"} · you can still talk` : "");
  const step = reply?.trace.findLast((s) => s.status === "active")?.label ?? reply?.trace.at(-1)?.label;

  return (
    <div className="arc" data-recording={talking || undefined} data-history={history || undefined}>
      {visible && (shown.length || writingHere) ? (
        <div ref={logRef} className="arc-log" role="log" aria-label="Conversation" aria-live="polite">
          {shown.map((m) => (
            <article key={m.id} className="msg" data-role={m.role} data-kind={m.kind}>
              <div className={m.role === "assistant" && m.kind !== "command" ? "msg-bubble md" : "msg-bubble"}>{m.role === "assistant" && m.kind !== "command" ? <Markdown text={m.text} /> : m.text}</div>
            </article>
          ))}
          {writingHere ? (
            <article className="msg" data-role="assistant" aria-busy="true">
              {reply.text ? (
                <div className="msg-bubble md">
                  <Markdown text={reply.text} caret />
                </div>
              ) : (
                <p className="arc-thinking">
                  <i aria-hidden />
                  {step ? `Thinking · ${step}` : "Thinking…"}
                </p>
              )}
            </article>
          ) : null}
        </div>
      ) : null}

      {problem ? (
        <p className="arc-status" role="alert" data-warn>
          <span>{problem}</span>
          <button type="button" className="arc-dismiss" aria-label="Dismiss" onClick={() => listen.state.set({ problem: "" })}>
            <Icon name="close" size={14} />
          </button>
        </p>
      ) : status ? (
        <p className="arc-status" role="status" data-mood={heard ? "listening" : busy ? "thinking" : speaking ? "speaking" : undefined}>
          <i aria-hidden />
          <span>{status}</span>
        </p>
      ) : null}

      <form className="arc-dock" onSubmit={submit}>
        {typing ? (
          <>
            <button type="button" className="arc-btn" aria-label="Close the keyboard" onClick={() => setTyping(false)}>
              <Icon name="close" size={18} />
            </button>
            <input
              ref={inputRef}
              className="arc-input"
              value={draft}
              maxLength={MAX}
              placeholder={on ? "Message Arcanus" : "/run starts Arcanus"}
              aria-label="Message Arcanus"
              enterKeyHint="send"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setTyping(false)}
            />
            <button type="submit" className="arc-btn" data-primary aria-label="Send" disabled={!draft.trim()}>
              <Icon name="send" size={18} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="arc-btn" aria-pressed={history} aria-label={history ? "Hide the conversation" : "Show the conversation"} title="Conversation" onClick={() => setHistory((v) => !v)}>
              <History size={19} aria-hidden />
            </button>
            <button type="button" className="arc-btn" aria-label="Type a message" title="Type a message" onClick={() => setTyping(true)}>
              <Keyboard size={20} aria-hidden />
            </button>
            <button
              type="button"
              className="arc-mic"
              data-recording={talking || undefined}
              aria-pressed={talking}
              aria-label={talking ? "End the voice conversation" : "Talk to Arcanus"}
              title={!micOk ? "This browser can't use the microphone" : talking ? "End the voice conversation" : "Talk to Arcanus, hands-free"}
              disabled={!on || !micOk}
              onClick={talk}
            >
              <Icon name="live" size={26} />
            </button>
            <button type="button" className="arc-btn" aria-pressed={voiceOn} aria-label={voiceOn ? "Turn voice off" : "Turn voice on"} title={voiceOn ? "Voice on" : "Voice off"} onClick={() => voice.setEnabled(!voiceOn)}>
              <Icon name={voiceOn ? "voice" : "mute"} size={18} />
            </button>
            {/* Stops a reply (and its voice), as the chat's stop does; with nothing to stop it waits, so nothing moves. */}
            <button type="button" className="arc-btn" aria-label="Stop" title="Stop" disabled={!busy && !speaking} onClick={stop}>
              <Icon name="stop" size={18} />
            </button>
          </>
        )}
      </form>
    </div>
  );
}
