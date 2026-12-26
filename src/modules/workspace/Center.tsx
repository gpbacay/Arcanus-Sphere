"use client";

// The code editor: the open files as tabs, as in Cursor, and the one you are on, split in two groups side by side like VS
// Code's once a file is opened to the right. An artifact of its own (EDITOR_PAGE), with the terminal under it and the chat
// beside it, or among its tabs once you drag it there; or the File System draws it, when that has the room (expanded, or in
// the window's center).
import { ChevronRight, Code, CodeXml, Columns2, Download, EllipsisVertical, Eye, FolderTree, Globe, MessageSquareText, Play, Save, SquareTerminal, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { COMPOSER_ID } from "@/shared/bar";
import { chatInHand, chatStrip, isChat, placeChat } from "@/shared/chat-strip";
import { chatInTabs, EDITOR, openPane, pane, pin, shownAt } from "@/shared/pane";
import { fileKind } from "@/shared/file-kind";
import { errorText, useStore } from "@/shared/store";
import { arranged, movedTo } from "@/shared/tab-order";
import { Markdown, WikiLinks } from "@/shared/ui/markdown";
import { PopMenu, type PopItem } from "@/shared/ui/pop-menu";
import { TabDrop, tabId, TabStrip, type StripTab, type Take } from "@/shared/ui/tab-strip";
import { SOURCE } from "./fs";
import { chatTo, closeFile, discard, download, editTab, ide, moveTab, openDir, openIn, saveTab, show, showTerminal, togglePreview, type Group, type Tab } from "./ide";
import { openNote } from "./notes";
import { Picture, useFileUrl } from "./Picture";
import { RUNNERS } from "./command";
import { runFile } from "./run";
import { source } from "./source";
import { iconOf } from "./Tree";

// The editor is a chunk of its own, fetched when a file is first opened.
const Editor = dynamic(() => import("./Editor"), { ssr: false, loading: () => <p className="pane-note">Opening the editor…</p> });

const PdfView = dynamic(() => import("./Viewers").then((m) => m.PdfView), { ssr: false, loading: () => <p className="pane-note">Opening the PDF…</p> });
const DocView = dynamic(() => import("./Viewers").then((m) => m.DocView), { ssr: false, loading: () => <p className="pane-note">Opening the document…</p> });
const Bytes = dynamic(() => import("./Viewers").then((m) => m.Bytes), { ssr: false });

const baseName = (path: string) => path.split("/").pop() ?? path;

/**
 * A markdown file as it reads. Its HTML comments show as notes, not hidden: in Arcanus's own files (ARCANUS.md,
 * guardrails/rules.md) the comment is the guide to the file, and until you write under it, all there is.
 */
export function Preview({ text }: { text: string }) {
  if (!text.trim()) return <p className="pane-note">This file is empty.</p>;
  // A skill's front matter (name, description) shows as its properties, the way a notes app shows them.
  const front = /^---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text);
  const props = front ? front[1].split(/\r?\n/).map((line) => /^([\w-]+):\s*(.*)$/.exec(line)).filter((m) => m !== null) : [];
  return (
    <>
      {props.length ? (
        <dl className="md-props" aria-label="Properties">
          {props.map(([, key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {text
        .slice(props.length ? front![0].length : 0)
        .split(/(<!--[\s\S]*?-->)/)
        .map((part, i) =>
          part.startsWith("<!--") ? (
            <aside key={i} className="md-note md" aria-label="Comment">
              <Markdown text={commentText(part.slice(4, -3))} file />
            </aside>
          ) : part.trim() ? (
            <Markdown key={i} text={part} file />
          ) : null
        )}
    </>
  );
}

/**
 * A comment as markdown. Its lines are wrapped and indented to sit under "<!--": the indent they share is taken off
 * so the wrapped lines run together, and a line indented further (an example) keeps a line of its own, as a quote.
 */
function commentText(body: string) {
  const [first, ...rest] = body.trim().split("\n");
  const indent = Math.min(...rest.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length));
  return [first, ...rest.map((l) => l.slice(Number.isFinite(indent) ? indent : 0))].map((l) => (/^\s+\S/.test(l) ? `> ${l.trim()}` : l)).join("\n");
}

/** A group takes the chat's tab, from the column at its right, the other group or the Artifacts' strip. */
const takeChat = (g: Group): Take => (tab) => {
  const id = chatInHand(tab);
  return id ? (before) => chatTo(g, id, before) : undefined;
};

/** An SVG as the picture it draws, edits and all. */
function Drawing({ path }: { path: string }) {
  const saved = useStore(ide, (s) => s.tabs.find((t) => t.path === path));
  const url = useFileUrl(path, saved?.saved.length);
  return (
    <div className="fs-picture">
      {/* eslint-disable-next-line @next/next/no-img-element -- a file of yours, at an address only this page has */}
      {url ? <img src={url} alt={`${baseName(path)}, as saved`} /> : null}
    </div>
  );
}

/** The center. With nothing open, `away` (the code editor's own tab) says how to start; the File System says it itself. The
 *  chat is a tab of the code editor's own tab only. */
export function Center({ away = false }: { away?: boolean }) {
  const tabs = useStore(ide, (s) => s.tabs);
  const chatIn = useStore(ide, (s) => s.chatIn);
  const chat = useStore(pane, chatInTabs) && away;
  if (!tabs.length && !chat) return away ? <Start /> : null;
  const host = chat ? chatIn : null;
  return (
    <div className="fs-center">
      <EditorGroup g={0} chat={host === 0} take={away ? takeChat(0) : undefined} />
      {host === 1 || tabs.some((t) => t.in.includes(1)) ? <EditorGroup g={1} chat={host === 1} take={away ? takeChat(1) : undefined} /> : null}
    </div>
  );
}

/** The room for the chat while its tab is the one shown: it is drawn over this (chat/ChatPanel.tsx). */
function ChatRoom() {
  const room = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => placeChat(room.current!), []);
  return <div ref={room} className="fs-chat" />;
}

/** The code editor with no file open: where to get one. */
function Start() {
  const files = useStore(pane, (s) => (s.narrow ? s.front === "files" : !!shownAt(s, "files")));
  const dock = useStore(pane, (s) => s.dock);
  const hasSource = useStore(source, (s) => s.available);
  const ask = () => {
    openPane("chat");
    requestAnimationFrame(() => document.getElementById(COMPOSER_ID)?.focus()); // once it has drawn: a hidden field takes no focus
  };
  return (
    <TabDrop className="ed-start" take={takeChat(0)}>
      <h2>{files ? "Pick a file to open it here" : "Open a file to edit it here"}</h2>
      <ul className="ideas-list">
        {files ? null : (
          <li>
            <button type="button" onClick={() => openPane("files")}>
              <FolderTree size={16} aria-hidden />
              Show my files
            </button>
          </li>
        )}
        <li>
          <button type="button" onClick={ask}>
            <MessageSquareText size={16} aria-hidden />
            Ask Arcanus to write one
          </button>
        </li>
        {hasSource ? (
          <li>
            <button type="button" onClick={() => openDir(SOURCE)}>
              <CodeXml size={16} aria-hidden />
              Browse Arcanus&apos;s source
            </button>
          </li>
        ) : null}
        {dock ? null : (
          <li>
            <button type="button" onClick={() => showTerminal()}>
              <SquareTerminal size={16} aria-hidden />
              Open the terminal
            </button>
          </li>
        )}
      </ul>
    </TabDrop>
  );
}

/** One editor group: its files as tabs, what to do with the open one at their right, and under them where it is and what
 *  it holds. Using it gives it the focus. `chat`: the conversations are tabs of it too, and the one in use is shown here while
 *  its tab is chosen. */
function EditorGroup({ g, chat, take }: { g: Group; chat: boolean; take?: Take }) {
  const all = useStore(ide, (s) => s.tabs);
  const active = useStore(ide, (s) => (g ? s.activeRight : s.active));
  const focused = useStore(ide, (s) => s.focus === g);
  const [error, setError] = useState("");
  const files = all.filter((t) => t.in.includes(g));
  const chats = useStore(chatStrip);
  const laid = useStore(ide, (s) => s.laid);
  const chosen = useStore(pane, (s) => s.chatFront);
  const talking = chat && (chosen || !files.length); // the chat is what is shown
  const tab = talking ? undefined : files.find((t) => t.path === active);
  // The last file closed, or none open since a reload: the chat is what is left here, chosen or not.
  useEffect(() => {
    if (talking && !chosen) pane.set({ chatFront: true });
  }, [talking, chosen]);
  const act = (run: () => Promise<unknown>) => () => run().catch((err) => setError(errorText(err)));

  const name = `editor-${g}`;
  const panel = `${name}-panel`;
  const fileTabs: StripTab[] = files.map((t) => {
    const label = baseName(t.path);
    const twin = files.some((x) => x !== t && baseName(x.path) === label); // two of one name: each says its folder
    return { key: t.path, label, note: twin ? (t.path.split("/").at(-2) ?? "") : undefined, title: t.path, icon: iconOf(label), panel, dirty: t.text !== t.saved, close: () => closeFile(t.path, g) };
  });
  const both = chat ? [...fileTabs, ...chats.tabs.map((t) => ({ ...t, panel: "chat-panel" }))] : fileTabs;
  const order = arranged(both.map((t) => t.key), chat ? laid : []);
  const tabs = order.map((key) => both.find((t) => t.key === key)!);
  function choose({ key }: StripTab) {
    if (!chat || !isChat(key)) return show(g, key);
    chats.choose(key);
    ide.set({ focus: g });
    pane.set({ chatFront: true });
  }
  /** Among the chat's tabs, the strip has an order of its own (ide.laid); the files, and the conversations, keep theirs too. */
  function move(key: string, before: string | null) {
    const next = movedTo(order, key, before);
    const talk = isChat(key);
    const after = next.slice(next.indexOf(key) + 1).find((k) => isChat(k) === talk) ?? null;
    if (talk) chats.move(key, after);
    else moveTab(g, key, after);
    if (chat || g === ide.state.chatIn) ide.set({ laid: chat ? next : [] });
  }

  const closing = (list: typeof files) => list.forEach((t) => closeFile(t.path, g));
  const menu: PopItem[] = tab
    ? [
        { label: "Ask Arcanus about this file", title: "It reads this file with every message until you remove it", icon: MessageSquareText, run: () => pin({ label: tab.path, text: tab.text }) },
        { label: "Save", icon: Save, kbd: "Ctrl+S", disabled: tab.text === tab.saved, run: act(() => saveTab(tab.path)) },
        ...(files.length > 1 ? [{ label: "Close the others", icon: X, run: () => closing(files.filter((t) => t !== tab)) }] : []),
        { label: "Close all", icon: X, run: () => closing(files) },
        { label: "Download", icon: Download, title: "Save a copy of the file", run: act(() => download(tab.path)) },
        { label: "Delete…", icon: Trash2, danger: true, run: act(() => discard(tab.path)) },
      ]
    : [];
  const ext = tab?.path.split(".").pop()?.toLowerCase() ?? "";

  return (
    <section className="fs-group" data-focused={focused || undefined} aria-label={g ? "Right editor" : "Editor"} onFocus={() => focused || ide.set({ focus: g })}>
      {tabs.length ? (
        <header className="ed-head">
          <TabStrip name={name} label={g ? "Files open on the right" : "Open files"} small tabs={tabs} active={tabs.find((t) => t.key === (talking ? chats.current : active))} choose={choose} move={move} take={take} />
          {talking ? <div className="ed-tools">{chats.tools}</div> : null}
          {tab ? (
            <div className="ed-tools">
              {tab.text !== tab.saved ? (
                <button type="button" className="icon-btn icon-btn-primary" aria-label="Save" title="Save (Ctrl+S)" onClick={act(() => saveTab(tab.path))}>
                  <Save size={15} />
                </button>
              ) : null}
              {!tab.bytes && (/^(?:md|markdown|svg)$/.test(ext) || fileKind(tab.path) === "pdf" || fileKind(tab.path) === "docx") ? (
                <button type="button" className="icon-btn" aria-pressed={!!tab.preview} aria-label="Preview" title={tab.preview ? "Back to the text" : "Preview: see it as it reads"} onClick={() => togglePreview(tab.path)}>
                  {tab.preview ? <Code size={15} /> : <Eye size={15} />}
                </button>
              ) : /^html?$/.test(ext) ? (
                <button type="button" className="icon-btn" aria-label="Open in my browser" title="Open in my browser (saves it first)" onClick={act(() => runFile(tab.path))}>
                  <Globe size={15} />
                </button>
              ) : RUNNERS[ext] ? (
                <button type="button" className="icon-btn" aria-label="Run in the terminal" title="Run in the terminal (saves it first)" onClick={act(() => runFile(tab.path))}>
                  <Play size={15} />
                </button>
              ) : null}
              {g === 0 ? (
                <button type="button" className="icon-btn" aria-label="Split right" title="Split right: open this file on the right too. What you open next goes in the side you last used" onClick={() => openIn(1, tab.path)}>
                  <Columns2 size={15} />
                </button>
              ) : null}
              <PopMenu label={`${baseName(tab.path)}: options`} title="Options" trigger={<EllipsisVertical size={15} />} items={menu} />
            </div>
          ) : null}
        </header>
      ) : null}
      {tab ? (
        // Where it is: a tab says only its name.
        <p className="ed-path" title={tab.path}>
          {tab.path.split("/").map((part, i) => (
            <Fragment key={i}>
              {i ? <ChevronRight size={12} aria-hidden /> : null}
              <span>{part}</span>
            </Fragment>
          ))}
        </p>
      ) : null}
      {error ? (
        <p className="pane-note" role="alert">
          {error}
        </p>
      ) : null}
      {talking ? <ChatRoom /> : null}
      {tab ? (
        <TabDrop className="editor" role="tabpanel" id={panel} aria-labelledby={tabId(name, tab.path)} take={take}>
          <Contents tab={tab} onSave={act(() => saveTab(tab.path))} onLink={(target) => void act(() => openNote(target, tab.path))()} />
        </TabDrop>
      ) : null}
    </section>
  );
}

/** What the open file holds, shown the way its kind is: text to edit, or a view of it. */
function Contents({ tab, onSave, onLink }: { tab: Tab; onSave: () => void; onLink: (target: string) => void }) {
  const kind = fileKind(tab.path);
  if (tab.bytes) return <Bytes path={tab.path} rev={tab.rev ?? 0} />;
  if (kind === "picture" || kind === "video" || kind === "audio") return <Picture key={tab.path} path={tab.path} />;
  if (tab.preview && kind === "pdf") return <PdfView key={tab.path} path={tab.path} rev={tab.rev ?? 0} />;
  if (tab.preview && kind === "docx") return <DocView key={`${tab.path}:${tab.saved}`} path={tab.path} stale={tab.text !== tab.saved} />;
  if (tab.preview && /\.svg$/i.test(tab.path)) return <Drawing path={tab.path} />;
  if (tab.preview)
    return (
      <div className="md md-preview" tabIndex={0} aria-label={`Preview of ${baseName(tab.path)}`}>
        <WikiLinks.Provider value={onLink}>
          <Preview text={tab.text} />
        </WikiLinks.Provider>
      </div>
    );
  return <Editor path={tab.path} text={tab.text} readOnly={kind === "pdf" || kind === "odt"} onChange={(text) => editTab(tab.path, text)} onSave={onSave} />;
}

/** The code editor as an artifact, while the File System isn't drawing it itself. */
export const EDITOR_PAGE = { id: EDITOR, label: "Code editor", hint: "your files, the terminal, and Arcanus beside them", icon: CodeXml, view: <Center away /> };
