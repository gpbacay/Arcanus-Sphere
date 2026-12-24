"use client";

// The Artifacts pane: the window's center, a tab for the chat, each artifact, each file open in the editor, and Settings while it is open. An artifact is
// either a file, any .html page in .arcanus/artifacts/, or a page built into Arcanus (AR: app/page.tsx hands it in; the
// camera can't work sealed). The sphere, the search engine and the world map are files, so their
// code is Arcanus's own to read and rewrite, and a page dropped beside them becomes a tab the same way. The Graph Engine is
// both: its 3D graph is built in, and the Graph of Thought beside it is a file. A file runs
// sealed in a frame (seal.ts) and reaches Arcanus only through the bridge (bridge.ts).
import { CalendarCheck, AppWindow, CodeXml, EllipsisVertical, FileCode, MapPin, MessageSquare, Orbit, PanelLeft, RotateCcw, Search, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { artifacts, artifactTitle, BUILT_IN_ARTIFACTS, closeFile, ide, openFile, restoreArtifact, showTab, workspace, type Artifact } from "@/modules/workspace";
import { MAP } from "@/modules/location";
import { choosing, AR_ENGINE, CHAT, chatAside, chatClears, chatFloats, closeSettings, cover, dockInArtifacts, DOCKED, GRAPH, pane, showAr, showThoughts, pickArtifact, pressChatTab, restoreArtifactTab, SETTINGS, THOUGHTS, usePlace, type Section } from "@/shared/pane";
import { hideStage, showStage } from "@/shared/stage";
import { useStore } from "@/shared/store";
import { PaneControls } from "@/shared/ui/pane-controls";
import { PopMenu, type PopItem } from "@/shared/ui/pop-menu";
import { connect } from "./bridge";
import { Dock } from "./Dock";
import { seal } from "./seal";

/** A page built into Arcanus, shown as an artifact. `view` is the page itself: its header, then its body. */
export type ArtifactPage = { id: string; label: string; icon: LucideIcon; view: ReactNode };
/** `key`: unique in the strip. A file open in the editor is a tab of the editor page (id "editor"), with its `path`. */
type Tab = Omit<ArtifactPage, "view"> & { key: string; hint?: string; view?: ReactNode; file?: Artifact; path?: string; dirty?: boolean; close?: () => void };

const ICONS: Record<string, LucideIcon> = { "sphere.html": Orbit, "search-engine.html": Search, "world-map.html": MapPin, "planner-engine.html": CalendarCheck };
/** The chat's tab. The chat itself is drawn over this pane (chat/ChatPanel.tsx), so what you were typing outlives a change of tab. */
const CHAT_TAB: Tab = { key: CHAT, id: CHAT, label: "Chat", hint: "talk with Arcanus", icon: MessageSquare };
const shipped = (file: Artifact) => BUILT_IN_ARTIFACTS.includes(file.name);

/** A file's tab: named by its <title>, explained by its <meta name="description">. */
const fileTab = (file: Artifact): Tab => ({
  key: file.name,
  id: file.name,
  label: artifactTitle(file),
  hint: file.text.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1],
  icon: ICONS[file.name] ?? AppWindow,
  file,
});

/** The Artifacts, in whichever section they were put. Rendered only while open, so a closed pane costs nothing. */
/** `ar`: View in AR, drawn beside the AR Engine when it asks (its camera and QR code can't work sealed). */
export function Artifacts({ pages, ar }: { pages: ArtifactPage[]; ar?: ReactNode }) {
  const { home, at, wide, front } = usePlace("artifacts");
  return home ? <ArtifactsPane pages={pages} ar={ar} at={at} wide={wide} front={front} /> : null;
}

function ArtifactsPane({ pages, ar, at, wide, front }: { pages: ArtifactPage[]; ar?: ReactNode; at: Section | null; wide: boolean; front: boolean }) {
  const arOpen = useStore(pane, (s) => s.arOpen);
  const chosen = useStore(pane, (s) => s.artifact);
  const back = useStore(pane, (s) => s.artifactBack);
  // An artifact's page saved, added or deleted: the tabs are read again. Not for other files, or what an artifact keeps.
  const version = useStore(workspace, (s) => s.artifacts);
  const [files, setFiles] = useState<Artifact[] | null>(null);
  const [readAt, setReadAt] = useState(-1); // the version the files were read at
  const [ready, setReady] = useState(false);
  useEffect(() => {
    restoreArtifactTab();
    setReady(true);
  }, []);
  useEffect(() => {
    let live = true;
    void artifacts().then((found) => {
      if (!live) return;
      setFiles(found);
      setReadAt(version);
    });
    return () => void (live = false);
  }, [version]);
  // An artifact just made or turned on is chosen before its file is read: until then, the choice stands.
  const current = ready && files !== null && readAt === version;

  // The files open in the editor's first group, one line each ("*" first when unsaved), and the one it shows.
  const open = useStore(ide, (s) => s.tabs.filter((t) => t.in.includes(0)).map((t) => (t.text !== t.saved ? "*" : "") + t.path).join("\n"));
  const editing = useStore(ide, (s) => s.active);
  const settingsOpen = useStore(pane, (s) => !!s.settings);
  const dockOpen = useStore(pane, (s) => s.dock && dockInArtifacts(s));
  // The chat comes first, then what Arcanus ships, then its built-in pages, then the artifacts you or Arcanus added, then the open
  // files (the editor page is a tab per file, and none while no file is open), then Settings, while it is open.
  const mine = (files ?? []).filter((f) => !DOCKED.includes(f.name) && f.name !== THOUGHTS).map(fileTab);
  const built: Tab[] = pages.filter((p) => p.id !== "editor" && p.id !== SETTINGS).map((p) => ({ ...p, key: p.id }));
  const editor = pages.find((p) => p.id === "editor");
  const opened: Tab[] =
    editor && open
      ? open.split("\n").map((line) => {
          const path = line.replace(/^\*/, "");
          return { key: `file:${path}`, id: "editor", label: path.split("/").pop() ?? path, icon: FileCode, view: editor.view, path, dirty: line.startsWith("*"), close: () => closeFile(path, 0) };
        })
      : [];
  const settings: Tab[] = settingsOpen ? pages.filter((p) => p.id === SETTINGS).map((p) => ({ ...p, key: p.id, close: closeSettings })) : [];
  // The shipped ones in the order Arcanus ships them (the AR Engine first), not the order the folder lists them in.
  const ships = mine.filter((t) => shipped(t.file!)).sort((a, b) => BUILT_IN_ARTIFACTS.indexOf(a.id) - BUILT_IN_ARTIFACTS.indexOf(b.id));
  const tabs: Tab[] = [CHAT_TAB, ...ships, ...built, ...mine.filter((t) => !shipped(t.file!)), ...opened, ...settings];
  // Until the files are read the first artifact isn't known, so nothing is shown in its place.
  // A tab that left (the editor, once the File System draws it) returns to the previous artifact, not the first tab.
  const pick = (id: string) => (id === "editor" ? (opened.find((t) => t.path === editing) ?? opened[0]) : tabs.find((t) => t.id === id));
  const active = pick(chosen) ?? pick(back) ?? (ready && files ? tabs[1] : undefined);
  const ids = tabs.map((t) => t.id).join("\n");
  useEffect(() => {
    if (!current || !chosen || ids.split("\n").includes(chosen)) return;
    const fallback = pane.state.artifactBack;
    if (fallback && ids.split("\n").includes(fallback)) pickArtifact(fallback);
  }, [current, chosen, ids]);
  // The first tab can be on screen before a click stores it. The reply's context reads that stored id.
  const shown = active?.id ?? "";
  useEffect(() => {
    if (current && shown && shown !== pane.state.artifact) pickArtifact(shown);
  }, [current, shown]);
  // The open tab is in view in the strip, its close button too: a file's or Settings' is at the far end, past a phone's edge.
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void strip.current?.querySelector(".art-file[data-on], .art-tab[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active?.key, front]);
  const file = active?.file;
  // The Graph of Thought, beside the Graph Engine's 3D graph. None while it is turned off.
  const thoughtsOpen = useStore(pane, (s) => s.thoughts);
  const thoughtsMin = useStore(pane, (s) => s.thoughts && s.thoughtsMin); // only its bar shows: the − in it (graph-of-thought.html)
  const list = active?.id === GRAPH ? files?.find((f) => f.name === THOUGHTS) : undefined;
  // The chat floats over some artifacts (globals.css, data-float), at the right of all but the AR Engine (data-aside). The
  // page inside is told how much of it that covers, measured from where the composer is drawn: across the foot on a phone,
  // else down one side. The search engine and the code editor, its terminal too, keep clear of it (data-clear): they are
  // drawn in the room left, all of the pane once the chat is minimized to a box in its corner.
  const narrow = useStore(pane, (s) => s.narrow);
  const floats = !!active && chatFloats(active.id, narrow);
  const clears = floats && chatClears(active.id);
  const covered = useStore(cover, (s) => s.right);
  const coveredFoot = useStore(cover, (s) => s.bottom);
  const finding = useStore(choosing, (s) => s.on);
  const main = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = clears ? whole.current : main.current;
    if (!el) return;
    let live = true; // the tab this measures for: the frames it asked for still come after another is chosen
    const measure = () => {
      if (!live) return;
      const page = el.getBoundingClientRect();
      const composer = document.querySelector(".panel[data-at] > .composer");
      const chat = composer && getComputedStyle(composer).visibility !== "hidden" ? composer.getBoundingClientRect() : null;
      const over = !!chat?.width && chat.left < page.right - 1 && chat.right > page.left + 1 && chat.top < page.bottom && chat.bottom > page.top;
      const across = over && chat.width > page.width * 0.8;
      const panel = composer?.parentElement;
      const aside = over && !across && !(clears && panel?.hasAttribute("data-min"));
      const onLeft = aside && chat.left + chat.right < page.left + page.right;
      const next = {
        left: onLeft ? Math.round(chat!.right - page.left) : 0,
        right: aside && !onLeft ? Math.round(page.right - chat!.left) : 0,
        // Clear of all of it: its header and messages stand on the composer there.
        bottom: across ? Math.round(page.bottom - (clears ? panel!.querySelector(".panel-head")! : composer!).getBoundingClientRect().top) : 0,
      };
      const now = cover.state;
      if (next.left !== now.left || next.right !== now.right || next.bottom !== now.bottom) cover.set(next);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const composer = document.querySelector(".panel > .composer");
    if (composer) observer.observe(composer);
    const folded = new MutationObserver(measure); // minimized, or opened again
    if (composer) folded.observe(composer.parentElement!, { attributes: true, attributeFilter: ["data-min"] });
    // A page moved, closed or brought to the front can move the chat without resizing either: once it has drawn.
    const off = pane.subscribe(() => requestAnimationFrame(() => requestAnimationFrame(measure)));
    return () => {
      live = false;
      observer.disconnect();
      folded.disconnect();
      off();
    };
  }, [active?.id, clears]);
  const dock = dockOpen && active?.id === "editor"; // the terminal goes with the editor, not with every artifact

  const choose = (tab: Tab) => {
    if (tab.id === CHAT) return pressChatTab();
    if (tab.path) showTab(0, tab.path);
    pickArtifact(tab.id);
  };
  const tabId = (tab: Tab) => `artifact-tab-${tab.key.replace(/\s/g, "_")}`; // an artifact's is its file name, as before

  function arrows(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step || !active) return;
    const next = tabs[(tabs.indexOf(active) + step + tabs.length) % tabs.length];
    choose(next);
    // After the artifact has mounted: one that takes the focus as it opens (the search box) would end the arrowing there.
    requestAnimationFrame(() => document.getElementById(tabId(next))?.focus());
  }

  const page = file ?? list;
  const menu: PopItem[] = page
    ? [
        ...(page.path ? [{ label: list ? "Edit the thought list's code" : "Edit its code", icon: CodeXml, run: () => openFile(page.path).catch(() => undefined) }] : []),
        ...(shipped(page)
          ? [
              {
                label: list ? "Restore the original thought list" : "Restore the original",
                icon: RotateCcw,
                run: () => window.confirm(`Replace ${page.name} with the one Arcanus ships? Your edits to it are lost.`) && restoreArtifact(page.name).catch(() => undefined),
              },
            ]
          : []),
      ]
    : [];

  return (
    <section ref={whole} style={clears ? ({ "--cover-right": `${covered}px`, "--cover-bottom": `${coveredFoot}px` } as CSSProperties) : undefined} className="side-pane artifacts-pane" aria-label="Artifacts" data-kind={file ? "file" : undefined} data-float={floats || undefined} data-clear={clears || undefined} data-choosing={finding || undefined} data-map={file?.name === MAP || undefined} data-aside={(!!active && chatAside(active.id)) || undefined} data-chat={active?.id === CHAT || undefined} data-at={at ?? undefined} data-wide={wide || undefined} data-front={front || undefined} hidden={!at}>
      <header className="art-head">
        <div ref={strip} className="art-tabs" role="tablist" aria-label="Artifacts" onKeyDown={arrows}>
          {tabs.map((tab) => {
            const { key, label, hint, path, dirty, close, icon: Icon } = tab;
            const on = tab === active;
            const button = (
              <button
                key={key}
                type="button"
                role="tab"
                id={tabId(tab)}
                className="art-tab"
                aria-selected={on}
                aria-controls={tab.id === CHAT ? "chat-panel" : "artifact-panel"}
                aria-label={dirty ? `${label}, unsaved changes` : label}
                title={path ?? (hint ? `${label}: ${hint}` : label)}
                tabIndex={on ? 0 : -1}
                onClick={() => choose(tab)}
              >
                <Icon size={15} aria-hidden />
                <span>{label}</span>
                {dirty ? <i className="tab-dirty" aria-hidden /> : null}
              </button>
            );
            // A file's tab closes, and Settings'; an artifact is turned off from the chat instead.
            return close ? (
              <div key={key} className="art-file" role="presentation" data-on={on || undefined}>
                {button}
                <button type="button" className="art-close" aria-label={`Close ${label}`} title="Close" onClick={close}>
                  <X size={12} />
                </button>
              </div>
            ) : (
              button
            );
          })}
        </div>
        <div className="art-controls">
          {list ? (
            <button type="button" className="icon-btn" aria-label="Thoughts" aria-pressed={thoughtsOpen && !thoughtsMin} title={thoughtsOpen && !thoughtsMin ? "Hide the thoughts" : "Show the thoughts"} onClick={() => (thoughtsOpen && !thoughtsMin ? pane.set({ thoughts: false }) : showThoughts())}>
              <PanelLeft size={15} />
            </button>
          ) : null}
          {menu.length ? <PopMenu label={`${active!.label} options`} title="Options" trigger={<EllipsisVertical size={15} />} items={menu} /> : null}
          <PaneControls page="artifacts" title="Artifacts" />
        </div>
      </header>
      <div className="art-panel" role="tabpanel" id="artifact-panel" aria-labelledby={active ? tabId(active) : undefined} hidden={active?.id === CHAT}>
        {file ? (
          // A row, so View in AR opens beside the AR Engine and the scene narrows to make room, without reloading it.
          <div className="art-split">
            <div className="art-main" ref={main}>
              <Frame key={file.name} file={file} label={active.label} />
            </div>
            {arOpen && ar && file.name === AR_ENGINE ? (
              <aside className="ar-drawer" aria-label="View in AR">
                {ar}
                <button type="button" className="icon-btn ar-drawer-close" aria-label="Close View in AR" title="Close" onClick={() => showAr(false)}>
                  <X size={15} />
                </button>
              </aside>
            ) : null}
          </div>
        ) : active?.id === GRAPH ? (
          // The thoughts, the graph, and the chat over the graph's right; the thoughts under the graph where there is no room
          // for that (globals.css).
          <div className="graph-room" ref={main} style={{ "--cover-right": `${covered}px` } as CSSProperties}>
            <div className="art-split">
              {list && thoughtsOpen ? (
                <aside className="thought-drawer" aria-label="Graph of Thought" data-min={thoughtsMin || undefined}>
                  <Frame file={list} label={artifactTitle(list)} fill={!thoughtsMin} />
                </aside>
              ) : null}
              <div className="art-main">{active.view}</div>
            </div>
          </div>
        ) : active?.id === SETTINGS ? null : (
          active?.view
        )}
        {/* Settings stays while its tab does, so what you typed there outlives a look at another tab. */}
        {settings.map((tab) => (
          <div key={tab.key} className="art-kept" hidden={active !== tab}>
            {tab.view}
          </div>
        ))}
      </div>
      {/* The bottom panel (the terminal), at the foot of the Editor tab: the File System draws it while it draws the
          editor itself. */}
      {dock ? <Dock /> : null}
    </section>
  );
}

/** An error in a sealed page: the latest, and how many since it last loaded. `line` is the line in its own file. */
type Fault = { text: string; line?: number; count: number };

/** A file artifact, running sealed, connected to Arcanus by the bridge: what it may see, and what it may ask for. */
/** `fill`: always the full height it is given (the bottom panel), whatever height the page asks for. */
export function Frame({ file, label, fill = false }: { file: Artifact; label: string; fill?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [head, setHead] = useState("");
  const [height, setHeight] = useState<number | null>(null); // the page's own, once it sends it: the pane fits it
  const [fault, setFault] = useState<Fault | null>(null);
  useEffect(() => void seal().then(setHead), []);
  // The page's lines start after the seal's: an error's line in the frame, less these, is its line in the file.
  const before = useRef(0);
  useEffect(() => void (before.current = head.split("\n").length - 1), [head]);
  // A page saved again starts with no errors. Not on load: an error in the page's first run comes before its load event.
  useEffect(() => setFault(null), [file.text]);

  const link = useRef<ReturnType<typeof connect> | null>(null);

  useEffect(() => {
    link.current = connect(() => frame.current?.contentWindow, file.name);
    let staged = false; // this page put Arcanus's body on screen (the sphere): it leaves with the page
    const heard = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.arcanus === "stage") {
        staged = true;
        showStage();
      }
      if (e.data?.arcanus === "height" && Number.isFinite(e.data.height)) setHeight(Math.ceil(e.data.height));
      if (e.data?.arcanus === "error") {
        const at = Number(e.data.line) - before.current;
        setFault((was) => ({ text: String(e.data.error), line: at > 0 ? at : undefined, count: (was?.count ?? 0) + 1 }));
      }
    };
    window.addEventListener("message", heard);
    return () => {
      link.current?.off();
      window.removeEventListener("message", heard);
      if (staged) hideStage();
    };
  }, [file.name]);

  if (!head) return null;
  return (
    <>
      {fault ? (
        <div className="art-error" role="alert">
          <TriangleAlert size={14} aria-hidden />
          <p>
            {fault.text}
            {fault.line ? <span className="art-error-at"> · line {fault.line}</span> : null}
            {fault.count > 1 ? <span className="art-error-at"> · {fault.count} errors</span> : null}
          </p>
          {file.path ? (
            <button type="button" className="art-error-edit" onClick={() => void openFile(file.path).catch(() => undefined)}>
              Edit its code
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="Dismiss the error" title="Dismiss" onClick={() => setFault(null)}>
            <X size={14} />
          </button>
        </div>
      ) : null}
      <iframe
        ref={frame}
        className="art-frame"
        data-artifact={file.name}
        title={label}
        sandbox="allow-scripts"
        allow={file.name === MAP ? "screen-wake-lock *" : undefined} // the screen stays on during turn-by-turn
        srcDoc={head + file.text}
        onLoad={() => link.current?.sendAll()}
        data-fit={(!fill && height !== null) || undefined}
        style={!fill && height !== null ? { height } : undefined}
      />
    </>
  );
}
