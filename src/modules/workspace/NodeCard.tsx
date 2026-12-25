"use client";

// The Graph Engine's word on the file or folder you clicked: a small pane of glass beside it, tied to it by a line (the
// stage draws that, NoteGraph.tsx). Its head has what you can do with it: show a folder in the File System, make the card
// bigger, close it. Then where it is, what is in it, its dates and what it joins; a file's button to the code editor is at
// the foot. A name in it goes to that one, so you can walk the graph from here.
import { Folder, FolderOpen, Maximize2, Minimize2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorText, useStore } from "@/shared/store";
import { WikiLinks } from "@/shared/ui/markdown";
import { Preview } from "./Center";
import { frame, trace, within } from "./frame";
import { dates, list, read, workspace, type Dates, type Entry } from "./fs";
import { linked, relations, type Graph, type Node } from "./links";
import { iconOf } from "./Tree";

const FEW = 3; // names shown of each kind, until you ask for them all
const MOST = 6_000; // characters of a file in its window; the editor has the rest
const ROWS = 200; // and of a folder

const plural = (n: number, what: string) => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;
const size = (text: string) => {
  const bytes = new Blob([text]).size;
  return bytes < 1000 ? plural(bytes, "byte") : `${(bytes / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} KB`;
};

type Inside = { id: string; text?: string; entries?: Entry[] };

/** `beside`: the side of the node it is on. `keys`: you asked for it in the graph, so the keyboard goes to it. `hold`: the stage ties its line to it. */
export function NodeCard({ node, graph, beside, keys, hold, onGo, onOpen, onClose }: { node: Node; graph: Graph; beside: "left" | "right"; keys: boolean; hold: (el: HTMLElement | null) => void; onGo: (id: string) => void; onOpen: (node: Node) => Promise<void>; onClose: () => void }) {
  const { id, dir, missing } = node;
  const version = useStore(workspace, (s) => s.version);
  const [inside, setInside] = useState<Inside | null>(null);
  const [when, setWhen] = useState<(Dates & { id: string }) | null>(null);
  const [trouble, setTrouble] = useState("");
  const [wide, setWide] = useState(false); // these two stay as you left them from card to card
  const [folded, setFolded] = useState(false);
  const card = useRef<HTMLElement>(null);

  useEffect(() => {
    setTrouble("");
    if (missing) return;
    let live = true;
    const look = async (): Promise<Inside> => {
      if (dir) return { id, entries: await list(id) };
      const text = await read(id);
      if (text === null) throw new Error("This file is no longer there.");
      return { id, text };
    };
    look().then((found) => live && setInside(found), (err) => live && setTrouble(errorText(err)));
    dates(id).then((found) => live && setWhen({ id, ...found }), () => undefined); // it can't be said: no dates
    return () => void (live = false);
  }, [id, dir, missing, version]);
  // The keyboard goes back to where it was when this closes. Before the effect that takes it.
  const from = useRef<Element | null>(null);
  useEffect(() => {
    from.current ??= document.activeElement;
    return () => {
      const was = from.current;
      if (document.activeElement === document.body && was instanceof HTMLElement && was !== document.body && was.isConnected) was.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (keys) card.current?.focus({ preventScroll: true });
    card.current?.querySelector(".node-card-body")?.scrollTo(0, 0);
  }, [id, keys]);

  // Escape closes it, from here or once you have turned the graph, when the keyboard is on nothing. Elsewhere it is not ours.
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const on = document.activeElement;
      if (e.key === "Escape" && !e.defaultPrevented && (on === document.body || card.current?.contains(on))) close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const path = id.replace(/^\?/, "");
  const name = path.split("/").pop() || path;
  const seen = inside?.id === id ? inside : null;
  const entries = seen?.entries;
  const text = seen?.text;
  const folders = entries?.filter((e) => e.kind === "directory").length ?? 0;
  const facts = entries
    ? [folders ? plural(folders, "folder") : "", entries.length - folders ? plural(entries.length - folders, "file") : ""].filter(Boolean).join(", ")
    : text
      ? `${size(text)}, ${plural(text.split("\n").length, "line")}`
      : "";
  const dated = when?.id === id ? when : null;
  const inGraph = new Set(graph.nodes.map((n) => n.id));
  const Icon = dir ? Folder : iconOf(name);
  const open = (what: Node) => void onOpen(what).catch((err) => setTrouble(errorText(err)));

  return (
    <section
      ref={(el) => {
        card.current = el;
        hold(el);
      }}
      className="node-card"
      role="dialog"
      aria-label={`About ${name}`}
      tabIndex={-1}
      data-kind={dir ? "folder" : "file"}
      data-beside={beside}
      data-wide={wide || undefined}
    >
      <Edge />
      <header className="node-card-head">
        <Icon size={15} aria-hidden />
        <h2 title={path}>{name}</h2>
        {dir ? (
          <button type="button" className="icon-btn" aria-label="Show in File System" title="Show in File System" onClick={() => open(node)}>
            <FolderOpen size={15} />
          </button>
        ) : null}
        <button type="button" className="icon-btn" aria-label={wide ? "Make smaller" : "Expand"} title={wide ? "Make smaller" : "Expand"} onClick={() => setWide(!wide)}>
          {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button type="button" className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      <div className="node-card-body">
        {missing || path.includes("/") ? <p className="node-card-where">{missing ? "Not written yet" : path.split("/").slice(0, -1).join("/")}</p> : null}
        {trouble ? (
          <p className="node-card-trouble" role="alert">
            {trouble}
          </p>
        ) : null}
        {seen ? (
          <details className="node-card-fold" open={!folded} onToggle={(e) => setFolded(!e.currentTarget.open)}>
            <summary>
              Contents <span>{facts}</span>
            </summary>
            {entries?.length ? (
              <ul>
                {entries.slice(0, ROWS).map((e) => {
                  const folder = e.kind === "directory";
                  const Kind = folder ? Folder : iconOf(e.name);
                  const at = `${id}/${e.name}`;
                  // What the graph doesn't draw (inside the source) has no card to go to: it opens where it can be seen.
                  const drawn = inGraph.has(at);
                  return (
                    <li key={e.name}>
                      <button type="button" title={drawn ? e.name : `${e.name}: ${folder ? "show in File System" : "open in editor"}`} onClick={() => (drawn ? onGo(at) : open({ id: at, name: e.name, dir: folder }))}>
                        <Kind size={13} aria-hidden data-kind={folder ? "folder" : "file"} />
                        <span>{e.name}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : !text?.trim() ? (
              <p>This {dir ? "folder" : "file"} is empty.</p>
            ) : text.includes("\0") ? (
              <p>This file isn&apos;t text, so there is nothing to read here.</p>
            ) : /\.(?:md|markdown)$/i.test(name) ? (
              <div className="md" tabIndex={0}>
                <WikiLinks.Provider value={(target) => onGo(linked(target, id, graph))}>
                  <Preview text={text.slice(0, MOST)} />
                </WikiLinks.Provider>
              </div>
            ) : (
              <pre tabIndex={0}>{text.slice(0, MOST)}</pre>
            )}
            {entries && entries.length > ROWS ? <p>And {plural(entries.length - ROWS, "more item")}.</p> : null}
            {text && text.length > MOST && !text.includes("\0") ? <p>The editor has the rest.</p> : null}
          </details>
        ) : null}
        {dated?.modified || dated?.created ? (
          <dl className="node-card-dates">
            <Dated said="Modified" when={dated.modified} />
            <Dated said="Created" when={dated.created} />
          </dl>
        ) : null}
        {relations(id, graph).map(({ said, ids }) => (
          <Names key={`${id} ${said}`} said={said} ids={ids} onGo={onGo} />
        ))}
      </div>
      {dir ? null : (
        <footer className="node-card-foot">
          <button type="button" className="btn" onClick={() => open(node)}>
            {missing ? "Write this note" : "Open in editor"}
          </button>
        </footer>
      )}
    </section>
  );
}

/** The glass and the line round it, cut to the card's size (frame.ts), which the glass always has. Apart from what is on
 *  it, which is not cut. */
function Edge() {
  const glass = useRef<HTMLDivElement>(null);
  const [[w, h], setSize] = useState([0, 0]);
  useLayoutEffect(() => {
    const el = glass.current!;
    const measure = () => setSize([el.offsetWidth, el.offsetHeight]);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { outline, bars } = frame(w, h);
  return (
    <>
      <div ref={glass} className="node-card-glass" style={w ? { clipPath: `path("${trace(outline)}")` } : undefined} aria-hidden />
      <svg className="node-card-edge" aria-hidden>
        {w ? (
          <>
            <path pathLength={1} d={trace(within(outline, w, h))} />
            <path d={bars.map(trace).join("")} />
          </>
        ) : null}
      </svg>
    </>
  );
}

/** A date, or the latest it can be: a browser doesn't say when a file was made, only Arcanus's own note does (born.ts). */
function Dated({ said, when }: { said: string; when: Dates["modified"] }) {
  if (!when) return null;
  const date = new Date(when.at);
  return (
    <div>
      <dt>{said}</dt>
      <dd title={when.sure ? undefined : "It was there before Arcanus began to note these dates"}>
        {when.sure ? "" : "On or before "}
        <time dateTime={date.toISOString()}>{date.toLocaleString(undefined, when.sure ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium" })}</time>
      </dd>
    </div>
  );
}

/** The nodes joined to this one in one way, each a way to its own card. */
function Names({ said, ids, onGo }: { said: string; ids: string[]; onGo: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all || ids.length <= FEW + 1 ? ids : ids.slice(0, FEW);
  return (
    <div className="node-card-joins" role="group" aria-label={said}>
      <h3>{said}</h3>
      <div>
        {shown.map((id) => (
          <button key={id} type="button" className="node-card-name" title={id.replace(/^\?/, "")} onClick={() => onGo(id)}>
            {id.replace(/^\?/, "").split("/").pop()}
          </button>
        ))}
        {shown.length < ids.length ? (
          <button type="button" className="node-card-more" onClick={() => setAll(true)}>
            {ids.length - shown.length} more
          </button>
        ) : null}
      </div>
    </div>
  );
}
