"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { canListen, listen } from "@/modules/listen";
import { chosenModel, cloudModel, cloudSaved, llm, llmEngine, MODELS, runsQwen, setModelSize, type ModelSize } from "@/modules/llm";
import { voice } from "@/modules/voice";
import { fileCatalog, fileNames, ide, shortPath, workspace } from "@/modules/workspace";
import { pane, pin, runningArtifact } from "@/shared/pane";
import { power } from "@/shared/power";
import { Store, useStore } from "@/shared/store";
import { PopMenu } from "@/shared/ui/pop-menu";
import { COMMANDS, attach, detach, held, queued, send, stop, talk, unqueue, useBusyHere } from "./conversation";
import { mentionQuery, rankFiles, withMention } from "./mention";
import { heardLine, Icon } from "./parts";
import { MAX, chatStore, setReplyTo } from "./store";

export const COMPOSER_ID = "arcanus-composer";

/** What is typed and not sent. Kept here, so it is still there when the chat moves between its panel and the Graph Engine. */
const drafting = new Store({ text: "" });
const setDraft = (text: string) => drafting.set({ text });

const yes = () => true;
const never = () => () => undefined;

/** A file Arcanus is reading, as a pill inside the message box, as big as its name. */
function Reading({ label, title, onClose }: { label: string; title?: string; onClose: () => void }) {
  return (
    <span className="file-pill" title={`Reading ${title ?? label}`}>
      <span className="truncate">{label}</span>
      <button type="button" aria-label={`Stop reading ${label}`} onClick={onClose}>
        <Icon name="close" size={12} />
      </button>
    </span>
  );
}

/** Which language model writes the replies, and the way to change it now. ARC 1 is built in: shown, not changeable. */
function ModelPick() {
  const chosen = useStore(chosenModel, (s) => s.size);
  // Both change what stands in: Qwen3 taking over (state), and its own load moving or failing (next).
  useStore(llm.state, () => llm.standIn());
  const standIn = useStore(llm.next, () => llm.standIn());
  const note = !standIn ? "" : llm.next.state.status === "error" ? " · failed" : llm.next.state.downloading ? " · downloading" : " · loading";
  const cloud = useStore(cloudSaved, cloudModel);
  const sizes = (Object.keys(MODELS) as ModelSize[]).filter((size) => size !== "qwen" || runsQwen());
  return (
    <PopMenu
      label="Language model"
      title={cloud ? `${cloud} writes the replies (Settings)` : `Language model: ${llmEngine.detail}`}
      className="model-pick"
      trigger={
        <>
          <span className="truncate">{cloud || MODELS[chosen].label + note}</span>
          <Icon name="chevron" size={12} />
        </>
      }
      items={[
        ...(cloud ? [{ label: `${cloud} · cloud`, checked: true, disabled: true, run: () => undefined }] : []),
        ...sizes.map((size) => ({ label: MODELS[size].label, checked: !cloud && size === chosen, run: () => setModelSize(size) })),
        { label: "ARC 1 · built in", disabled: true, run: () => undefined },
      ]}
    />
  );
}

/** `children`: a row over the message box, as wide as it is (the way back from a delete). */
export function Composer({ children }: { children?: ReactNode }) {
  const replyTo = useStore(chatStore, (s) => s.replyTo);
  const voiceOn = !useStore(voice.state, (s) => s.off);
  const talking = useStore(listen.state, (s) => s.on);
  const heard = useStore(listen.state, heardLine);
  const problem = useStore(listen.state, (s) => s.problem);
  const micOk = useSyncExternalStore(never, canListen, yes);
  const busy = useBusyHere();
  const speaking = useStore(voice.state, (s) => s.speaking);
  const waiting = useStore(queued, (s) => s.items);
  const chatId = useStore(chatStore, (s) => s.currentId);
  const on = useStore(power, (s) => s.on);
  const skills = useStore(workspace, (s) => s.skills);
  const pinned = useStore(pane, (s) => s.pinned);
  const front = useStore(ide, (s) => (s.focus ? s.activeRight : s.active));
  const openKey = useStore(ide, (s) => s.tabs.map((t) => t.path).join("\0"));
  const running = useStore(pane, runningArtifact);
  const files = useStore(held, (s) => s.files);
  const quiet = useStore(held, (s) => s.quiet);
  const draft = useStore(drafting, (s) => s.text);
  const [cursor, setCursor] = useState(draft.length);
  const [active, setActive] = useState(0);
  const [mentionClosed, setMentionClosed] = useState(false);
  const listed = useStore(fileCatalog, (s) => s);
  // Typing "/" opens the command list, narrowed as you type; arrows pick, Tab completes, Enter runs.
  // Typing "@" attaches a file the same way. Skills from .arcanus/skills are commands too.
  const commands = [...COMMANDS, ...skills.filter((s) => !COMMANDS.some((c) => c.name === `/${s.name}`)).map((s) => ({ name: `/${s.name}`, hint: s.description }))];
  const matches = /^\/[\w-]*$/.test(draft) ? commands.filter((c) => c.name.startsWith(draft.toLowerCase())) : [];
  const pick = Math.min(active, matches.length - 1);
  const query = mentionQuery(draft, cursor);
  const choosingFile = query !== null && !mentionClosed;
  const open = openKey ? openKey.split("\0") : [];
  const hits = choosingFile && listed.ready ? rankFiles([...new Set([...open, ...listed.paths])], query ?? "", open) : null;
  const filePick = Math.min(active, Math.max((hits?.length ?? 1) - 1, 0));
  const covers = (label: string) => !!pinned && !pinned.href && (pinned.label === label || pinned.label.endsWith(`/${label}`) || label.endsWith(`/${pinned.label}`));

  useEffect(() => {
    if (choosingFile && !listed.ready) void fileNames();
  }, [choosingFile, listed.ready]);

  // The list scrolls, so keep the row the arrow keys picked in view.
  useEffect(() => {
    document.querySelector('.commands [aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [pick, filePick]);

  function field() {
    const el = document.getElementById(COMPOSER_ID);
    return el instanceof HTMLTextAreaElement ? el : null;
  }

  function submit(text = draft) {
    if (!send(text)) return;
    setDraft("");
    setCursor(0);
    const el = field();
    if (el) el.style.height = "auto";
  }

  /** "+": an "@" at the caret, which opens the file list, as typing it does. */
  function mentionFile() {
    const before = draft.slice(0, cursor);
    const glue = before && !/\s$/.test(before) ? " " : "";
    const at = cursor + glue.length + 1;
    setDraft(`${before}${glue}@${draft.slice(cursor)}`);
    setCursor(at);
    setActive(0);
    setMentionClosed(false);
    requestAnimationFrame(() => {
      const el = field();
      el?.focus();
      el?.setSelectionRange(at, at);
    });
  }

  function takeFile(path: string) {
    attach(path);
    const next = withMention(draft, path.split("/").pop() ?? path, cursor);
    setDraft(next.text);
    setCursor(next.cursor);
    setActive(0);
    setMentionClosed(true);
    requestAnimationFrame(() => {
      const el = field();
      if (!el) return;
      el.setSelectionRange(next.cursor, next.cursor);
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    });
  }

  // What Arcanus is reading: the pinned page, the files you attached, the file in front, the artifact running.
  const reading = [
    pinned ? <Reading key="\0pinned" label={pinned.label} title={pinned.href ?? pinned.label} onClose={() => pin(null)} /> : null,
    ...files.filter((path) => !covers(path)).map((path) => <Reading key={path} label={shortPath(path)} title={path} onClose={() => detach(path)} />),
    front && !quiet.includes(front) && !files.includes(front) && !covers(front) ? (
      <Reading key={`\0front${front}`} label={shortPath(front)} title={front} onClose={() => detach(front, ...(running && front.endsWith(`/${running}`) ? [running] : []))} />
    ) : null,
    running && !front.endsWith(`/${running}`) && !quiet.includes(running) && !covers(running) && !files.some((path) => path.endsWith(`/${running}`)) ? (
      <Reading key={`\0running${running}`} label={running} title={running} onClose={() => detach(running)} />
    ) : null,
  ].filter(Boolean);

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {children}
      {/* Sent while Arcanus was still answering: each goes in turn, or is taken back. */}
      {waiting
        .filter((w) => w.chatId === chatId)
        .map((w) => (
          <div key={w.id} className="attachment">
            <span className="attachment-label">Queued</span>
            <p className="truncate">{w.text}</p>
            <button type="button" className="icon-btn" aria-label="Remove from the queue" onClick={() => unqueue(w.id)}>
              <Icon name="close" size={14} />
            </button>
          </div>
        ))}
      {replyTo ? (
        <div className="attachment">
          <span className="attachment-label">Replying to</span>
          <p className="truncate">{replyTo.text}</p>
          <button type="button" className="icon-btn" aria-label="Cancel reply" onClick={() => setReplyTo(null)}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}
      {problem ? (
        <div className="attachment" role="alert">
          <p>{problem}</p>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => listen.state.set({ problem: "" })}>
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}
      {choosingFile ? (
        <div className="commands" role="listbox" aria-label="Files">
          {hits === null ? (
            <p>Looking through your files…</p>
          ) : hits.length === 0 ? (
            <p>No file with that name</p>
          ) : (
            hits.map((path, i) => {
              const name = path.split("/").pop() ?? path;
              const where = shortPath(path);
              const dir = where.endsWith(name) ? where.slice(0, -name.length).replace(/\/$/, "") : where;
              return (
                <button
                  key={path}
                  type="button"
                  role="option"
                  aria-selected={i === filePick}
                  title={where}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => takeFile(path)}
                >
                  <code>{name}</code>
                  {dir ? <span>{dir}</span> : null}
                </button>
              );
            })
          )}
        </div>
      ) : matches.length ? (
        <div className="commands" role="listbox" aria-label="Commands">
          {matches.map((c, i) => (
            <button
              key={c.name}
              type="button"
              role="option"
              aria-selected={i === pick}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => submit(c.name)}
            >
              <code>{c.name}</code>
              <span>{c.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
      <div className="composer-box" data-command={draft.startsWith("/") || undefined}>
        {reading.length ? <div className="file-pills">{reading}</div> : null}
        <textarea
          id={COMPOSER_ID}
          value={draft}
          maxLength={MAX}
          rows={1}
          placeholder={!on ? "Arcanus is off · type /run to start it" : heard || "Message Arcanus, @ a file, or / for commands"}
          aria-label="Message Arcanus, attach a file with @, or type a command"
          onChange={(e) => {
            setDraft(e.target.value);
            setCursor(e.target.selectionStart ?? e.target.value.length);
            setActive(0);
            setMentionClosed(false);
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
          onKeyDown={(e) => {
            if (choosingFile && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              if (hits?.length) setActive((filePick + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
            } else if (choosingFile && hits?.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
              e.preventDefault();
              takeFile(hits[filePick]);
            } else if (choosingFile && !hits && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
            } else if (choosingFile && e.key === "Escape") {
              e.preventDefault();
              setMentionClosed(true);
            } else if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              e.preventDefault();
              setActive((pick + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
            } else if (matches.length && e.key === "Tab") {
              e.preventDefault();
              setDraft(matches[pick].name);
            } else if (matches.length && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(matches[pick].name);
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit();
            } else if (e.key === "Escape" && replyTo) setReplyTo(null);
          }}
        />
        {/* Under the field: a file and the model on the left; the count, the voice toggle and send on the right. */}
        <div className="composer-bar">
          <button type="button" className="icon-btn" aria-label="Attach a file" title="Attach a file (@)" onClick={mentionFile}>
            <Icon name="plus" />
          </button>
          <ModelPick />
          <span className="count" data-warn={draft.length > MAX - 200}>
            {draft.length > MAX * 0.8 ? `${draft.length}/${MAX}` : null}
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-pressed={voiceOn}
            aria-label={voiceOn ? "Turn voice off" : "Turn voice on"}
            title={voiceOn ? "Voice on" : "Voice off"}
            onClick={() => voice.setEnabled(!voiceOn)}
          >
            <Icon name={voiceOn ? "voice" : "mute"} />
          </button>
          {/* A new message doesn't cut off what is being said, so the voice has a stop of its own. */}
          {speaking && !busy && !talking ? (
            <button type="button" className="icon-btn" aria-label="Stop speaking" title="Stop speaking" onClick={stop}>
              <Icon name="stop" />
            </button>
          ) : null}
          {/* One button, three jobs: stop a reply, send what is typed, or (nothing typed) start or end live voice chat. */}
          {draft.trim() ? (
            <button type="submit" className="send" aria-label="Send" title="Send (Enter)">
              <Icon name="send" />
            </button>
          ) : busy && !talking ? (
            <button type="button" className="send" data-stop aria-label="Stop" title="Stop" onClick={stop}>
              <Icon name="stop" />
            </button>
          ) : (
            <button
              type="button"
              className="send"
              data-recording={talking || undefined}
              aria-pressed={talking}
              aria-label={talking ? "End the voice conversation" : "Talk to Arcanus"}
              title={talking ? "End the voice conversation" : "Talk to Arcanus, hands-free"}
              disabled={!on || !micOk}
              onClick={talk}
            >
              <Icon name="live" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
