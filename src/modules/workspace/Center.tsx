"use client";

// The code editor: the open files as tabs, as in Cursor, and the one you are on, split in two groups side by side like VS
// Code's once a file is opened to the right. An artifact of its own (EDITOR_PAGE), with the terminal under it and the chat
// beside it; or the File System draws it, when that has the room (expanded, or in the window's center).
import { ChevronRight, Code, CodeXml, Columns2, EllipsisVertical, Eye, FolderTree, Globe, MessageSquareText, Play, Save, SquareTerminal, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import { Fragment, useState } from "react";
import { COMPOSER_ID } from "@/shared/bar";
import { EDITOR, openPane, pane, pin, shownAt } from "@/shared/pane";
import { errorText, useStore } from "@/shared/store";
import { Markdown, WikiLinks } from "@/shared/ui/markdown";
import { PopMenu, type PopItem } from "@/shared/ui/pop-menu";
import { tabId, TabStrip, type StripTab } from "@/shared/ui/tab-strip";
import { SOURCE } from "./fs";
import { closeFile, discard, editTab, ide, moveTab, openDir, openIn, saveTab, show, showTerminal, togglePreview, type Group } from "./ide";
import { openNote } from "./notes";
import { RUNNERS } from "./command";
import { runFile } from "./run";
import { source } from "./source";
import { iconOf } from "./Tree";

// The editor is a chunk of its own, fetched when a file is first opened.
const Editor = dynamic(() => import("./Editor"), { ssr: false, loading: () => <p className="pane-note">Opening the editor…</p> });

const baseName = (path: string) => path.split("/").pop() ?? path;

/**
 * A markdown file as it reads. Its HTML comments show as notes, not hidden: in Arcanus's own files (ARCANUS.md,
 * guardrails/rules.md) the comment is the guide to the file, and until you write under it, all there is.
 */
function Preview({ text }: { text: string }) {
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

/** The center. With nothing open, `away` (the code editor's own tab) says how to start; the File System says it itself. */
export function Center({ away = false }: { away?: boolean }) {
  const tabs = useStore(ide, (s) => s.tabs);
  if (!tabs.length) return away ? <Start /> : null;
  return (
    <div className="fs-center">
      <EditorGroup g={0} />
      {tabs.some((t) => t.in.includes(1)) ? <EditorGroup g={1} /> : null}
    </div>
  );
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
    <div className="ed-start">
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
    </div>
  );
}

/** One editor group: its files as tabs, what to do with the open one at their right, and under them where it is and what
 *  it holds. Using it gives it the focus. */
function EditorGroup({ g }: { g: Group }) {
  const all = useStore(ide, (s) => s.tabs);
  const active = useStore(ide, (s) => (g ? s.activeRight : s.active));
  const focused = useStore(ide, (s) => s.focus === g);
  const [error, setError] = useState("");
  const files = all.filter((t) => t.in.includes(g));
  const tab = files.find((t) => t.path === active);
  const act = (run: () => Promise<unknown>) => () => run().catch((err) => setError(errorText(err)));

  const name = `editor-${g}`;
  const panel = `${name}-panel`;
  const tabs: StripTab[] = files.map((t) => {
    const label = baseName(t.path);
    const twin = files.some((x) => x !== t && baseName(x.path) === label); // two of one name: each says its folder
    return { key: t.path, label, note: twin ? (t.path.split("/").at(-2) ?? "") : undefined, title: t.path, icon: iconOf(label), panel, dirty: t.text !== t.saved, close: () => closeFile(t.path, g) };
  });

  const closing = (list: typeof files) => list.forEach((t) => closeFile(t.path, g));
  const menu: PopItem[] = tab
    ? [
        { label: "Ask Arcanus about this file", title: "It reads this file with every message until you remove it", icon: MessageSquareText, run: () => pin({ label: tab.path, text: tab.text }) },
        { label: "Save", icon: Save, kbd: "Ctrl+S", disabled: tab.text === tab.saved, run: act(() => saveTab(tab.path)) },
        ...(files.length > 1 ? [{ label: "Close the others", icon: X, run: () => closing(files.filter((t) => t !== tab)) }] : []),
        { label: "Close all", icon: X, run: () => closing(files) },
        { label: "Delete…", icon: Trash2, danger: true, run: act(() => discard(tab.path)) },
      ]
    : [];
  const ext = tab?.path.split(".").pop()?.toLowerCase() ?? "";

  return (
    <section className="fs-group" data-focused={focused || undefined} aria-label={g ? "Right editor" : "Editor"} onFocus={() => focused || ide.set({ focus: g })}>
      {files.length ? (
        <header className="ed-head">
          <TabStrip name={name} label={g ? "Files open on the right" : "Open files"} small tabs={tabs} active={tabs.find((t) => t.key === active)} choose={(t) => show(g, t.key)} move={(path, before) => moveTab(g, path, before)} />
          {tab ? (
            <div className="ed-tools">
              {tab.text !== tab.saved ? (
                <button type="button" className="icon-btn icon-btn-primary" aria-label="Save" title="Save (Ctrl+S)" onClick={act(() => saveTab(tab.path))}>
                  <Save size={15} />
                </button>
              ) : null}
              {/^(?:md|markdown)$/.test(ext) ? (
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
      {tab ? (
        <div className="editor" role="tabpanel" id={panel} aria-labelledby={tabId(name, tab.path)}>
          {tab.preview ? (
            <div className="md md-preview" tabIndex={0} aria-label={`Preview of ${baseName(tab.path)}`}>
              <WikiLinks.Provider value={(target) => void act(() => openNote(target, tab.path))()}>
                <Preview text={tab.text} />
              </WikiLinks.Provider>
            </div>
          ) : (
            <Editor path={tab.path} text={tab.text} onChange={(text) => editTab(tab.path, text)} onSave={act(() => saveTab(tab.path))} />
          )}
        </div>
      ) : null}
    </section>
  );
}

/** The code editor as an artifact, while the File System isn't drawing it itself. */
export const EDITOR_PAGE = { id: EDITOR, label: "Code editor", hint: "your files, the terminal, and Arcanus beside them", icon: CodeXml, view: <Center away /> };
