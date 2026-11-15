"use client";

// The graph view: every folder a square, every file a dot, a line from a folder to what is inside it, and a dashed
// line where a note's [[link]] points at another note. The file open in the editor is lit; pointing at a node lights
// it and what it connects to. Click a file to open it, a folder to show it, a missing note to make it. Drag to move
// around, the wheel to zoom.
import { useEffect, useMemo, useRef, useState } from "react";
import { errorText, useStore } from "@/shared/store";
import { workspace } from "./fs";
import { openDir, openFile } from "./ide";
import { layout, neighbors, type Graph } from "./links";
import { noteGraph, openNote } from "./notes";

/** A folder's own child: the path is under it with nothing between. */
const holds = (parent: string, child: string) => child.startsWith(`${parent}/`) && !child.slice(parent.length + 1).includes("/");

type Box = { x: number; y: number; w: number; h: number };

export function NoteGraph({ current }: { current: string }) {
  const version = useStore(workspace, (s) => s.version);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [view, setView] = useState<Box | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  useEffect(() => {
    let live = true;
    noteGraph().then((g) => live && setGraph(g), (err) => live && setError(errorText(err)));
    return () => void (live = false);
  }, [version]);

  const at = useMemo(() => (graph ? layout(graph, graph.nodes.length > 180 ? 40 : 300) : new Map<string, { x: number; y: number }>()), [graph]);
  const degree = useMemo(() => {
    const d = new Map<string, number>();
    for (const [a, b] of graph?.edges ?? []) for (const id of [a, b]) d.set(id, (d.get(id) ?? 0) + 1);
    return d;
  }, [graph]);
  const fit = useMemo((): Box => {
    const xs = [...at.values()].map((p) => p.x);
    const ys = [...at.values()].map((p) => p.y);
    if (!xs.length) return { x: -100, y: -100, w: 200, h: 200 };
    const [x0, x1, y0, y1] = [Math.min(...xs) - 40, Math.max(...xs) + 40, Math.min(...ys) - 40, Math.max(...ys) + 40];
    return { x: x0, y: y0, w: Math.max(x1 - x0, 200), h: Math.max(y1 - y0, 200) };
  }, [at]);
  const box = view ?? fit;
  useEffect(() => setView(null), [fit]); // new notes: fit them all in again

  // The wheel zooms about the pointer. Not React's onWheel: that listener is passive, so the page would scroll too.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const zoom = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setView((v) => {
        const b = v ?? fit;
        const k = Math.exp(e.deltaY * 0.0015);
        const px = b.x + ((e.clientX - r.left) / r.width) * b.w;
        const py = b.y + ((e.clientY - r.top) / r.height) * b.h;
        return { x: px - (px - b.x) * k, y: py - (py - b.y) * k, w: b.w * k, h: b.h * k };
      });
    };
    el.addEventListener("wheel", zoom, { passive: false });
    return () => el.removeEventListener("wheel", zoom);
  }, [fit, graph]);

  if (error) return <p className="pane-note" role="alert">{error}</p>;
  if (!graph) return <p className="pane-note">Reading the files…</p>;
  if (!graph.nodes.length) return <p className="pane-note">No files yet.</p>;

  const lit = hover ?? current;
  const near = new Set(lit ? [lit, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []);
  const open = (id: string) => {
    const node = graph.nodes.find((n) => n.id === id);
    if (node?.dir) return void openDir(id);
    if (!node?.missing) return void openFile(id).catch((err) => setError(errorText(err)));
    const from = graph.edges.find(([, b]) => b === id)?.[0] ?? "";
    void openNote(node.name, from).catch((err) => setError(errorText(err)));
  };
  const folders = graph.nodes.filter((n) => n.dir).length;
  const files = graph.nodes.filter((n) => !n.dir && !n.missing).length;
  const links = graph.edges.filter(([a, b]) => !holds(a, b)).length;

  return (
    <div className="note-graph">
      <p className="note-graph-sum">
        {folders} folders · {files} files · {links} links
      </p>
      <svg
        ref={svg}
        viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
        role="group"
        aria-label="Graph of folders, the files inside them, and the links between notes"
        data-lit={lit || undefined}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = e.currentTarget.getBoundingClientRect();
          const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          if (!d.moved) return;
          setView({ ...box, x: box.x - (dx / r.width) * box.w, y: box.y - (dy / r.height) * box.h });
          drag.current = { x: e.clientX, y: e.clientY, moved: true };
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          // A press that didn't move is a click on what is under it: the capture took the click from the dot.
          const id = !d?.moved && (document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-note]") as SVGElement | null)?.dataset.note;
          if (id) open(id);
        }}
        onDoubleClick={() => setView(null)}
      >
        {graph.edges.map(([a, b]) => {
          const [p, q] = [at.get(a)!, at.get(b)!];
          return <line key={`${a}>${b}`} x1={p.x} y1={p.y} x2={q.x} y2={q.y} data-link={holds(a, b) ? undefined : true} data-near={(a === lit || b === lit) || undefined} />;
        })}
        {graph.nodes.map((n) => {
          const p = at.get(n.id)!;
          const span = 6 + Math.sqrt(degree.get(n.id) ?? 0) * 2;
          return (
            <g
              key={n.id}
              data-note={n.id}
              data-dir={n.dir || undefined}
              data-missing={n.missing || undefined}
              data-near={near.has(n.id) || undefined}
              data-current={n.id === current || undefined}
              transform={`translate(${p.x} ${p.y})`}
              role="button"
              tabIndex={0}
              aria-label={n.dir ? `Open folder ${n.name}` : n.missing ? `${n.name}, not written yet: make it` : `Open ${n.name}`}
              onPointerEnter={() => setHover(n.id)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(n.id)}
              onBlur={() => setHover(null)}
              onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), open(n.id))}
            >
              <title>{n.missing ? `${n.name} (not written yet)` : n.id}</title>
              {n.dir ? <rect x={-span} y={-span} width={span * 2} height={span * 2} rx={2} /> : <circle r={span} />}
              <text y={span + 14}>{n.name}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
