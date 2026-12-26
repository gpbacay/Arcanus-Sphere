"use client";

// The Artifacts pane: the window's center, a tab for the chat, each artifact, and Settings while it is open. An artifact is
// either a file, any .html page in .arcanus/artifacts/, or a page built into Arcanus (app/Arcanus.tsx hands it in): the Graph
// Engine, the code editor, whose files are tabs of its own (workspace/Center.tsx), and AR, whose camera can't work sealed. The sphere, the search engine and the world map are files, so their
// code is Arcanus's own to read and rewrite, and a page dropped beside them becomes a tab the same way. The Graph Engine is
// both: its 3D graph is built in, and the Graph of Thought beside it is a file. A file runs
// sealed in a frame (seal.ts) and reaches Arcanus only through the bridge (bridge.ts).
import { ArrowLeft, ArrowRight, CalendarCheck, AppWindow, CodeXml, EllipsisVertical, MapPin, MessageSquare, Orbit, PanelLeft, PanelRight, RotateCcw, Search, TriangleAlert, Undo2, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { artifacts, artifactTitle, BUILT_IN_ARTIFACTS, ide, openFile, restoreArtifact, workspace, type Artifact } from "@/modules/workspace";
import { MAP } from "@/modules/location";
import { studio } from "@/modules/studio";
import { chatInHand, chatStrip } from "@/shared/chat-strip";
import { AR_ENGINE, CHAT, chatBuiltIn, chatDocks, chatEdge, chatInTabs, closePane, closeSettings, cover, DOCKED, EDITOR, GRAPH, moveChat, pane, showAr, showThoughts, pickArtifact, pressChatTab, restoreArtifactTab, SETTINGS, THOUGHTS, usePlace, type Section } from "@/shared/pane";
import { hideStage, showStage } from "@/shared/stage";
import { useStore } from "@/shared/store";
import { arranged, movedTo, nudged } from "@/shared/tab-order";
import { PaneControls } from "@/shared/ui/pane-controls";
import { PopMenu, type PopItem } from "@/shared/ui/pop-menu";
import { tabId, TabStrip, type HeldTab, type StripTab } from "@/shared/ui/tab-strip";
import { connect } from "./bridge";
import { Dock } from "./Dock";
import { seal } from "./seal";
import { keepTabOrder, restoreTabOrder, tabOrder } from "./tabOrder";

/** A page built into Arcanus, shown as an artifact. `view` is the page itself: its header, then its body. */
export type ArtifactPage = { id: string; label: string; hint?: string; icon: LucideIcon; view: ReactNode };
/** Its key is the artifact: a file's name, or a page's id. */
type Tab = StripTab & { view?: ReactNode; file?: Artifact };

/** The width under which the code editor has no room for its chat beside the code: the chat goes under it. */
const TIGHT = 660;

const ICONS: Record<string, LucideIcon> = { "sphere.html": Orbit, "search-engine.html": Search, "world-map.html": MapPin, "planner-engine.html": CalendarCheck };
/** The chat's tab. The chat itself is drawn over this pane (chat/ChatPanel.tsx), so what you were typing outlives a change of tab. */
const CHAT_TAB: Tab = { key: CHAT, label: "Chat", title: "Chat: talk with Arcanus", panel: "chat-panel", icon: MessageSquare };
const shipped = (file: Artifact) => BUILT_IN_ARTIFACTS.includes(file.name);

const named = (label: string, hint?: string) => ({ label, title: hint ? `${label}: ${hint}` : label, panel: "artifact-panel" });
/** A file's tab: named by its <title>, explained by its <meta name="description">. */
const fileTab = (file: Artifact): Tab => ({
  key: file.name,
  ...named(artifactTitle(file), file.text.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1]),
  icon: ICONS[file.name] ?? AppWindow,
  file,
});
const pageTab = ({ id, label, hint, icon, view }: ArtifactPage): Tab => ({ key: id, ...named(label, hint), icon, view });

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
    restoreTabOrder();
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

  const unsaved = useStore(ide, (s) => s.tabs.some((t) => t.text !== t.saved)); // a dot on the code editor's tab
  const settingsOpen = useStore(pane, (s) => !!s.settings);
  const dockOpen = useStore(pane, (s) => s.dock);
  // The chat comes first, then what Arcanus ships, then its built-in pages, then the artifacts you or Arcanus added, then
  // Settings, while it is open: until you drag one somewhere else.
  const mine = (files ?? []).filter((f) => !DOCKED.includes(f.name) && f.name !== THOUGHTS).map(fileTab);
  const built: Tab[] = pages.filter((p) => p.id !== SETTINGS).map((p) => ({ ...pageTab(p), dirty: p.id === EDITOR && unsaved }));
  const settings: Tab[] = settingsOpen ? pages.filter((p) => p.id === SETTINGS).map((p) => ({ ...pageTab(p), close: closeSettings })) : [];
  // The shipped ones in the order Arcanus ships them (the AR Engine first), not the order the folder lists them in.
  const ships = mine.filter((t) => shipped(t.file!)).sort((a, b) => BUILT_IN_ARTIFACTS.indexOf(a.key) - BUILT_IN_ARTIFACTS.indexOf(b.key));
  const laid: Tab[] = [CHAT_TAB, ...ships, ...built, ...mine.filter((t) => !shipped(t.file!)), ...settings];
  const dragged = useStore(tabOrder, (s) => s.keys);
  const order = arranged(laid.map((t) => t.key), dragged);
  const tabs = order.map((key) => laid.find((t) => t.key === key)!);
  // Until the files are read the first artifact isn't known, so nothing is shown in its place.
  // A tab that left (the editor, once the File System draws it) returns to the previous artifact, not the first tab.
  const pick = (id: string) => tabs.find((t) => t.key === id);
  const active = pick(chosen) ?? pick(back) ?? (ready && files ? laid[1] : undefined);
  const ids = laid.map((t) => t.key).join("\n");
  useEffect(() => {
    if (!current || !chosen || ids.split("\n").includes(chosen)) return;
    const fallback = pane.state.artifactBack;
    if (fallback && ids.split("\n").includes(fallback)) pickArtifact(fallback);
  }, [current, chosen, ids]);
  // The first tab can be on screen before a click stores it. The reply's context reads that stored id.
  const shown = active?.key ?? "";
  useEffect(() => {
    if (current && shown && shown !== pane.state.artifact) pickArtifact(shown);
  }, [current, shown]);
  const file = active?.file;
  // The Graph of Thought, beside the Graph Engine's 3D graph. None while it is turned off.
  const thoughtsOpen = useStore(pane, (s) => s.thoughts);
  const thoughtsMin = useStore(pane, (s) => s.thoughts && s.thoughtsMin); // only its bar shows: the − in it (graph-of-thought.html)
  const list = shown === GRAPH ? files?.find((f) => f.name === THOUGHTS) : undefined;
  // The chat is a column of the code editor at its right, as wide as you dragged it (globals.css, data-dock), or under the
  // code where the pane is narrow (data-tight). Moved in among the files it is over the room they have (data-among), while its
  // tab is the one shown. A phone has it as a page of its own.
  const narrow = useStore(pane, (s) => s.narrow);
  const docks = !narrow && chatDocks(shown);
  const beside = useStore(pane, (s) => s.chat && !s.chatTab);
  const among = useStore(pane, (s) => chatInTabs(s) && s.chatFront);
  const whole = useRef<HTMLElement>(null);
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = whole.current;
    if (!docks || !el) return;
    const observer = new ResizeObserver(() => setTight(el.clientWidth < TIGHT));
    observer.observe(el);
    return () => observer.disconnect();
  }, [docks]);
  // On a phone it floats over the AR Engine (data-float). The page inside is told how much of it that covers, measured from
  // where the composer is drawn. As an artifact's search field (shared/bar.ts) the composer covers nothing: the page has the
  // place for it.
  const floats = !!active && chatBuiltIn(shown, narrow);
  // Among the things of an AR project, lit as in a room, the chat's messages keep to the foot, under what was made (globals.css).
  const lit = useStore(studio, (s) => s.page === "editor" && !!s.projects.find((p) => p.id === s.open)?.things.some((t) => t.kind !== "orb" && !t.hidden));
  const main = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = main.current;
    if (!el) return;
    let live = true; // the tab this measures for: the frames it asked for still come after another is chosen
    const measure = () => {
      if (!live) return;
      const page = el.getBoundingClientRect();
      const edge = chatEdge();
      const chat = edge && getComputedStyle(edge).visibility !== "hidden" ? edge.getBoundingClientRect() : null;
      const over = !!chat?.width && chat.left < page.right - 1 && chat.right > page.left + 1 && chat.top < page.bottom && chat.bottom > page.top;
      const across = over && chat.width > page.width * 0.8;
      const aside = over && !across;
      const onLeft = aside && chat.left + chat.right < page.left + page.right;
      // Its header and its messages: what is made in the AR Engine is shown between them. The messages come and go (it is
      // minimized, or a conversation is new) and the header is as tall as the name in it, so each is watched from when it
      // is there.
      const [top, thread] = [":scope > .panel-head", ":scope > .thread"].map((part) => (over ? document.querySelector(".panel")?.querySelector(part) : null));
      for (const part of [top, thread]) {
        if (!part || watched.has(part)) continue;
        watched.add(part);
        observer.observe(part);
      }
      const next = {
        left: onLeft ? Math.round(chat!.right - page.left) : 0,
        right: aside && !onLeft ? Math.round(page.right - chat!.left) : 0,
        bottom: across ? Math.round(page.bottom - chat.top) : 0,
        head: top ? Math.max(0, Math.round(top.getBoundingClientRect().bottom - page.top)) : 0,
        foot: over ? Math.max(0, Math.round(page.bottom - Math.min(chat!.top, thread?.getBoundingClientRect().top ?? Infinity))) : 0,
      };
      const now = cover.state;
      if (Object.entries(next).some(([side, px]) => px !== now[side as keyof typeof next])) cover.set(next);
    };
    const watched = new WeakSet<Element>();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const panel = document.querySelector(".panel");
    const composer = panel?.querySelector(":scope > .composer");
    if (composer) observer.observe(composer);
    const folded = new MutationObserver(measure); // minimized or opened again, or the composer gone to the page's search field and back
    if (panel) folded.observe(panel, { attributes: true, attributeFilter: ["data-min", "data-bar"], childList: true });
    // A page moved, closed or brought to the front can move the chat without resizing either: once it has drawn.
    const off = pane.subscribe(() => requestAnimationFrame(() => requestAnimationFrame(measure)));
    return () => {
      live = false;
      observer.disconnect();
      folded.disconnect();
      off();
    };
  }, [shown]);
  const dock = dockOpen && shown === EDITOR; // the terminal goes with the editor, not with every artifact

  const choose = (tab: Tab) => (tab.key === CHAT ? pressChatTab() : pickArtifact(tab.key));
  const rearrange = (next: string[]) => next !== order && keepTabOrder(next);
  /** A conversation dragged here from the code editor opens in the chat's own tab, which goes where it was dropped. One of
   *  that tab's own strip, just under this one, has nothing to do here. */
  const take = (tab: HeldTab) => {
    const id = chatInHand(tab);
    if (!id || shown === CHAT) return undefined;
    return (before: string | null) => {
      chatStrip.state.choose(id);
      rearrange(movedTo(order, CHAT, before));
      pickArtifact(CHAT);
    };
  };
  const nudge = (key: string, step: -1 | 1) => rearrange(nudged(order, key, step));
  const place = active ? order.indexOf(active.key) : -1;

  const page = file ?? list;
  const pageMenu: PopItem[] = page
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
  const menu: PopItem[] = active
    ? [
        ...pageMenu,
        { label: "Move tab left", icon: ArrowLeft, disabled: place === 0, run: () => nudge(active.key, -1) },
        { label: "Move tab right", icon: ArrowRight, disabled: place === order.length - 1, run: () => nudge(active.key, 1) },
        ...(dragged.length ? [{ label: "Reset the tabs' order", icon: Undo2, run: () => keepTabOrder([]) }] : []),
      ]
    : [];

  return (
    <section ref={whole} className="side-pane artifacts-pane" aria-label="Artifacts" data-kind={file ? "file" : undefined} data-float={floats || undefined} data-lit={(floats && lit) || undefined} data-flush={shown === AR_ENGINE || undefined} data-ar={(floats && arOpen && !!ar) || undefined} data-dock={(docks && beside) || undefined} data-among={(docks && among) || undefined} data-tight={(docks && tight) || undefined} data-map={file?.name === MAP || undefined} data-chat={shown === CHAT || undefined} data-at={at ?? undefined} data-wide={wide || undefined} data-front={front || undefined} hidden={!at}>
      <header className="art-head">
        <TabStrip name="artifact" label="Artifacts" tabs={tabs} active={active} front={front} choose={choose} move={(key, before) => rearrange(movedTo(order, key, before))} take={take} />
        <div className="art-controls">
          {list ? (
            <button type="button" className="icon-btn" aria-label="Thoughts" aria-pressed={thoughtsOpen && !thoughtsMin} title={thoughtsOpen && !thoughtsMin ? "Hide the thoughts" : "Show the thoughts"} onClick={() => (thoughtsOpen && !thoughtsMin ? pane.set({ thoughts: false }) : showThoughts())}>
              <PanelLeft size={15} />
            </button>
          ) : null}
          {docks ? (
            <button type="button" className="icon-btn" aria-label="Chat beside the code" aria-pressed={beside} title={beside ? "Hide the chat" : among ? "Move the chat to the right" : "Show the chat at the right"} onClick={() => (beside ? closePane(CHAT) : moveChat(false))}>
              <PanelRight size={15} />
            </button>
          ) : null}
          {active ? <PopMenu label={`${active.label} options`} title="Options" trigger={<EllipsisVertical size={15} />} items={menu} /> : null}
          <PaneControls page="artifacts" title="Artifacts" />
        </div>
      </header>
      <div className="art-panel" role="tabpanel" id="artifact-panel" aria-labelledby={active ? tabId("artifact", active.key) : undefined} hidden={shown === CHAT}>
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
        ) : shown === GRAPH ? (
          // The thoughts and the graph; the thoughts under it where there is no room for both (globals.css).
          <div className="graph-room" ref={main}>
            <div className="art-split">
              {list && thoughtsOpen ? (
                <aside className="thought-drawer" aria-label="Graph of Thought" data-min={thoughtsMin || undefined}>
                  <Frame file={list} label={artifactTitle(list)} fill={!thoughtsMin} />
                </aside>
              ) : null}
              <div className="art-main">{active?.view}</div>
            </div>
          </div>
        ) : shown === SETTINGS ? null : (
          active?.view
        )}
        {/* Settings stays while its tab does, so what you typed there outlives a look at another tab. */}
        {settings.map((tab) => (
          <div key={tab.key} className="art-kept" hidden={active !== tab}>
            {tab.view}
          </div>
        ))}
      </div>
      {/* The bottom panel (the terminal), at the foot of the code editor: the File System draws it while it draws the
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
