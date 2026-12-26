"use client";

import { AtSign, ImagePlus, Paperclip, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { canListen, listen } from "@/modules/listen";
import { chosenModel, cloudModel, cloudSaved, llm, llmEngine, MODELS, runsQwen, setModelSize, type ModelSize } from "@/modules/llm";
import { voice } from "@/modules/voice";
import { SEARCH } from "@/modules/web";
import { fileCatalog, fileNames, ide, shortPath, workspace } from "@/modules/workspace";
import { bars, below, COMPOSER_ID, showInBar, type Bar } from "@/shared/bar";
import { mediaKind } from "@/shared/media-kind";
import { barFor, pane, pin, runningArtifact } from "@/shared/pane";
import { power } from "@/shared/power";
import { Store, useStore } from "@/shared/store";
import { PopMenu } from "@/shared/ui/pop-menu";
import { askAnew, followOn, markRead } from "./Answer";
import { asks, rowsFor, type Row } from "./asks";
import { attaching, attachMedia, filesIn, pickMedia } from "./attach";
import { BAR_LIST, BarList, HINT, rowId, SHORT_HINT, useHits } from "./Bar";
import { COMMANDS, attach, detach, held, queued, send, stop, talk, unqueue, useBusyHere } from "./conversation";
import { mentionQuery, rankFiles, withMention } from "./mention";
import { heardLine, Icon } from "./parts";
import { MediaPill } from "./Seen";
import { MAX, awaitsAnswer, chatStore, setReplyTo } from "./store";

/** What is typed and not sent. Kept here, so it is still there when the chat moves between its panel and the Graph Engine. */
const drafting = new Store({ text: "" });
/** The same for the box under an answer (`follow`), which is on screen with the other one. */
const following = new Store({ text: "" });
const FOLLOW_ID = "arcanus-follow-up";
const LIST_H = 244; // its list of commands or files at its tallest, with the gap (.follow-up > .commands)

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
  const note = !standIn ? "" : llm.next.state.status === "error" ? "failed" : llm.next.state.downloading ? "downloading" : "loading";
  const cloud = useStore(cloudSaved, cloudModel);
  const sizes = (Object.keys(MODELS) as ModelSize[]).filter((size) => size !== "qwen" || runsQwen());
  return (
    <PopMenu
      label="Language model"
      title={cloud ? `${cloud} writes the replies (Settings)` : `Language model: ${llmEngine.detail}`}
      className="model-pick"
      trigger={
        <>
          <span className="model-words">
            <span className={cloud ? "truncate" : undefined}>{cloud || MODELS[chosen].label}</span>
            {note && !cloud ? <span>{note}</span> : null}
          </span>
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

/** `children`: a row over the message box, as wide as it is (the way back from a delete). `bar`: it is an artifact's search
 *  field, too (Bar.tsx): one line, with what the words find under it, and `children` there (the answer). `short`: that line is a short one.
 *  `docked`: in the code editor's column, laid out as Cursor's: the model at the left, the rest at the right. `hint`: what the empty field says.
 *  `follow`: the one under an answer on the search engine's page (Overview.tsx), for what goes on from it. It is drawn inside the bar's
 *  own form, and a form can't hold another: so it is none, and its button sends. */
export function Composer({ children, bar = null, short = false, docked = false, follow = false, hint = "Message Arcanus, @ a file, or / for commands" }: { children?: ReactNode; bar?: Bar | null; short?: boolean; docked?: boolean; follow?: boolean; hint?: string }) {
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
  const coming = useStore(attaching, (s) => s.busy); // pictures and videos being read
  const refused = useStore(attaching, (s) => s.problem);
  const pictured = files.some((path) => mediaKind(path)); // a picture says enough: it can be sent with no words
  const drafts = follow ? following : drafting;
  const draft = useStore(drafts, (s) => s.text);
  const setDraft = (text: string) => drafts.set({ text });
  const id = follow ? FOLLOW_ID : COMPOSER_ID;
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
  // As a search field. At rest it shows what the artifact does (the place, the words searched for), which is there to change
  // once you are in it. `touched`: you typed since you came to it, or took a row, so the list is about your words.
  const finder = bar?.finder;
  const answered = useStore(below, (s) => s.px > 0) && !!bar && barFor(pane.state) === SEARCH; // one of the results there, which × clears
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const [answers, setAnswers] = useState(false); // typed right after Arcanus asked something
  const still = useRef(false);
  const plain = !!bar && !/^\//.test(draft) && !choosingFile;
  const found = useHits(finder, draft, plain && focused && touched, still);
  const own = plain ? finder?.own?.(draft.trim()) : null;
  const rows = plain ? rowsFor(draft, found, { own: !!own, first: own?.first, said: files.length > 0 || !!replyTo || answers }) : [];
  const rowPick = Math.min(active, Math.max(rows.length - 1, 0));
  const listing = rows.length > 0 && focused && touched;
  const shows = bar && !focused && !talking ? draft || bar.text : draft;

  const covers = (label: string) => !!pinned && !pinned.href && (pinned.label === label || pinned.label.endsWith(`/${label}`) || label.endsWith(`/${pinned.label}`));

  useEffect(() => {
    if (choosingFile && !listed.ready) void fileNames();
  }, [choosingFile, listed.ready]);

  // The list scrolls, so keep the row the arrow keys picked in view.
  useEffect(() => {
    document.querySelector('.commands [aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [pick, filePick, rowPick]);

  // Under a short answer there is no room over the box for its list, which then opens under it, as the bar's does.
  const choosing = choosingFile || matches.length > 0;
  useLayoutEffect(() => {
    const box = follow && choosing ? document.getElementById(FOLLOW_ID)?.closest(".follow-up") : null;
    if (!box) return;
    const [at, view] = [box.getBoundingClientRect(), box.closest(".bar-page")?.getBoundingClientRect()]; // cut off at the page's edges
    const over = at.top - (view?.top ?? 0);
    box.toggleAttribute("data-down", over < LIST_H && (view?.bottom ?? window.innerHeight) - at.bottom > over);
  }, [follow, choosing]);

  function field() {
    const el = document.getElementById(id);
    return el instanceof HTMLTextAreaElement ? el : null;
  }

  function empty() {
    setDraft("");
    setCursor(0);
    setActive(0);
    setTouched(false);
    still.current = false;
    const el = field();
    if (el) el.style.height = "auto";
  }

  function submit(text = draft) {
    if (coming.length) return; // or the message would go without them
    if (follow) followOn();
    else askAnew();
    if (send(text, follow)) empty();
  }

  /** Do what a row of the bar says: say the words to Arcanus, or go to what they find. The field then shows that. */
  function take(row: Row | undefined) {
    if (!row || !finder) return;
    if (row.kind === "ask") return submit();
    const hit = row.kind === "hit" ? row.hit : undefined;
    const text = draft.trim();
    showInBar(barFor(pane.state), { text: hit?.label ?? text, filled: true });
    markRead(); // what is found has the place of the last answer
    empty();
    field()?.blur(); // the page has the room, and a phone's keyboard goes
    finder.go(text, hit);
  }

  /** Enter and the button: the row picked, or the message. */
  const go = () => (rows.length ? take(rows[rowPick]) : submit());

  /** Step through a list of `count` with the arrow keys. */
  function arrow(e: React.KeyboardEvent, at: number, count: number) {
    e.preventDefault();
    if (count) setActive((at + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
  }

  /** Into the bar: what it shows is yours to change, all of it picked, so typing starts anew. */
  function enter(el: HTMLTextAreaElement) {
    setFocused(true);
    const text = bar && bars.state[barFor(pane.state)]?.text; // as it is now: × clears it and comes here before this is drawn again
    if (!text || draft) return;
    setDraft(text);
    setCursor(text.length);
    requestAnimationFrame(() => el.select());
  }
  /** Out of it: words you didn't change are the page's again, not a message half written. */
  function leave() {
    setFocused(false);
    setTouched(false);
    setActive(0);
    still.current = false;
    if (bar && draft.trim() === bar.text.trim()) setDraft("");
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
    ...files.filter((path) => mediaKind(path)).map((path) => <MediaPill key={path} path={path} onClose={() => detach(path)} />),
    ...coming.map((name, i) => (
      <span key={`\0coming${i}`} className="file-pill" role="status">
        <span className="truncate">Opening {name}…</span>
      </span>
    )),
    ...files.filter((path) => !mediaKind(path) && !covers(path)).map((path) => <Reading key={path} label={shortPath(path)} title={path} onClose={() => detach(path)} />),
    front && !quiet.includes(front) && !files.includes(front) && !covers(front) ? (
      <Reading key={`\0front${front}`} label={shortPath(front)} title={front} onClose={() => detach(front, ...(running && front.endsWith(`/${running}`) ? [running] : []))} />
    ) : null,
    // Not in its own search field: the bar is that page's, which says as much.
    running && !bar && !follow && !front.endsWith(`/${running}`) && !quiet.includes(running) && !covers(running) && !files.some((path) => path.endsWith(`/${running}`)) ? (
      <Reading key={`\0running${running}`} label={running} title={running} onClose={() => detach(running)} />
    ) : null,
  ].filter(Boolean);
  const attachButton = (
    <PopMenu
      label="Attach"
      title="Attach a picture, a video or a file"
      trigger={docked ? <Paperclip size={16} aria-hidden /> : <Icon name="plus" />}
      items={[
        { label: "Picture or video", title: "From this device. You can also paste one, or drop it here", icon: ImagePlus, run: pickMedia },
        { label: "One of my files", icon: AtSign, kbd: "@", run: mentionFile },
      ]}
    />
  );

  const Root = follow ? "div" : "form";
  /** The box under the answer has no form of its own: its press is not the bar's to send. */
  const press = follow
    ? (e: React.MouseEvent) => {
        e.preventDefault();
        go();
      }
    : undefined;

  return (
    <Root
      className={follow ? "composer follow-up" : "composer"}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      // Into the box under the answer is out of the bar, too.
      onBlur={(e) => (!e.currentTarget.contains(e.relatedTarget) || (!follow && e.relatedTarget?.closest(".follow-up"))) && leave()}
    >
      {bar ? null : children}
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
      {refused && !follow ? (
        <div className="attachment" role="alert">
          <p>{refused}</p>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => attaching.set({ problem: "" })}>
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
      ) : listing ? (
        <BarList rows={rows} active={rowPick} text={draft} finder={finder!} onPoint={setActive} onPick={take} />
      ) : null}
      <div className="composer-box" data-command={draft.startsWith("/") || undefined}>
        {reading.length ? <div className="file-pills">{reading}</div> : null}
        {bar ? <Search className="bar-glass" size={16} aria-hidden /> : null}
        <textarea
          id={id}
          value={shows}
          maxLength={MAX}
          rows={1}
          spellCheck={bar ? false : undefined} // names of places and files
          placeholder={heard || (bar ? (short ? SHORT_HINT : (bar.hint ?? HINT)) : !on ? "Arcanus is off · type /run to start it" : hint)}
          aria-label={`${bar ? (bar.hint ?? HINT) : follow ? hint : "Message Arcanus"}, attach a file with @, or type a command`}
          {...(bar ? { role: "combobox", "aria-autocomplete": "list", "aria-expanded": listing, "aria-controls": BAR_LIST, "aria-activedescendant": listing ? rowId(rowPick) : undefined } : {})}
          onFocus={(e) => enter(e.currentTarget)}
          onChange={(e) => {
            setDraft(e.target.value);
            setCursor(e.target.selectionStart ?? e.target.value.length);
            setActive(0);
            setMentionClosed(false);
            setTouched(true);
            still.current = false;
            if (bar) {
              setAnswers(awaitsAnswer());
              if (!/^\/|@/.test(e.target.value) && !asks(e.target.value)) bar.finder.typed?.(e.target.value);
            }
            e.target.style.height = "auto";
            e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
          }}
          onSelect={(e) => setCursor(e.currentTarget.selectionStart ?? 0)}
          onPaste={(e) => {
            const pasted = filesIn(e.clipboardData);
            if (!pasted.length) return;
            e.preventDefault();
            void attachMedia(pasted, true);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return; // Enter ends a word being composed, not the message
            if (choosingFile && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              arrow(e, filePick, hits?.length ?? 0);
            } else if (choosingFile && hits?.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) {
              e.preventDefault();
              takeFile(hits[filePick]);
            } else if (choosingFile && !hits && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
            } else if (choosingFile && e.key === "Escape") {
              e.preventDefault();
              setMentionClosed(true);
            } else if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              arrow(e, pick, matches.length);
            } else if (matches.length && e.key === "Tab") {
              e.preventDefault();
              setDraft(matches[pick].name);
            } else if (matches.length && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(matches[pick].name);
            } else if (listing && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
              still.current = true;
              arrow(e, rowPick, rows.length);
            } else if (listing && e.key === "Escape") {
              e.preventDefault(); // closes the list; a second one leaves the field as it was
              setTouched(false);
              setActive(0);
            } else if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              go();
            } else if (e.key === "Escape" && replyTo) setReplyTo(null);
            else if (e.key === "Escape" && bar) {
              markRead();
              empty();
              e.currentTarget.blur();
            }
          }}
        />
        {/* Under the field: a file and the model on the left; the count, the voice toggle and send on the right. In the bar
            they are on the field's own line, after the way to clear it. */}
        <div
          className="composer-bar"
          // Pressing a button in the bar leaves the cursor in the field: out of it the rows close and the buttons shift, under the press.
          onMouseDown={(e) => bar && !(e.target as Element).closest(".model-pick") && e.preventDefault()}
        >
          {bar && (shows || bar.filled || answered) ? (
            <button
              type="button"
              className="icon-btn"
              aria-label="Clear"
              title="Clear"
              onClick={() => {
                empty();
                if (answered) markRead();
                showInBar(barFor(pane.state), { text: "", filled: false });
                bar.finder.clear();
                field()?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          ) : null}
          {docked ? null : attachButton}
          <ModelPick />
          <span className="count" data-warn={draft.length > MAX - 200}>
            {draft.length > MAX * 0.8 ? `${draft.length}/${MAX}` : null}
          </span>
          {docked ? attachButton : null}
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
          {draft.trim() || pictured ? (
            rows.length && rows[rowPick].kind !== "ask" ? (
              <button type="submit" className="send" aria-label="Search" title="Search (Enter)" onClick={press}>
                <Search size={16} aria-hidden />
              </button>
            ) : (
              <button type="submit" className="send" aria-label="Send" title="Send (Enter)" disabled={coming.length > 0} onClick={press}>
                <Icon name="send" />
              </button>
            )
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
              onClick={() => {
                if (follow) followOn(); // what is said goes on from the answer, too
                talk();
              }}
            >
              <Icon name="live" />
            </button>
          )}
        </div>
      </div>
      {/* After the field it stands under, so Tab and a screen reader go down the page. */}
      {bar ? children : null}
    </Root>
  );
}
