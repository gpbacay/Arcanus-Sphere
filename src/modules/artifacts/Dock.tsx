"use client";

// The bottom panel, VS Code's: tabs along its head for the artifacts that live down here, the terminal and the Graph of
// Thought (shared/pane.ts: DOCKED), at the foot of the center, a third of its height to start and dragged by its top
// edge. The terminal is a page built into Arcanus (it runs the shell, which a sealed frame can't); the Graph of Thought
// is a file, .arcanus/artifacts/graph-of-thought.html, run sealed like every file artifact.
import { Network, SquareTerminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { artifacts, artifactTitle, ide, TerminalActions, TerminalBody, workspace, type Artifact } from "@/modules/workspace";
import { closeDock, openDock, pane } from "@/shared/pane";
import { useStore } from "@/shared/store";
import { Frame } from "./Artifacts";

const GRAPH = "graph-of-thought.html";

export function Dock() {
  const bottom = useStore(pane, (s) => s.bottom);
  const height = useStore(ide, (s) => s.termH);
  const version = useStore(workspace, (s) => s.artifacts);
  const [graph, setGraph] = useState<Artifact | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    void artifacts().then((found) => live && setGraph(found.find((a) => a.name === GRAPH) ?? null)); // turned off: no tab
    return () => void (live = false);
  }, [version]);

  const tabs = [{ id: "terminal", label: "Terminal", icon: SquareTerminal }, ...(graph ? [{ id: GRAPH, label: artifactTitle(graph), icon: Network }] : [])];
  const shown = tabs.find((t) => t.id === bottom) ?? tabs[0];
  const size = (h: number) => ide.set({ termH: Math.min(0.8, Math.max(0.15, h)) });
  function drag(e: React.PointerEvent<HTMLDivElement>) {
    const box = panel.current?.parentElement?.getBoundingClientRect();
    if (e.buttons && box) size((box.bottom - e.clientY) / box.height);
  }

  return (
    <section className="dock" ref={panel} style={{ height: `${height * 100}%` }} aria-label="Bottom panel">
      <div
        className="term-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the bottom panel"
        aria-valuenow={Math.round(height * 100)}
        aria-valuemin={15}
        aria-valuemax={80}
        tabIndex={0}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={drag}
        onKeyDown={(e) => {
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          size(height + (e.key === "ArrowUp" ? 0.05 : -0.05));
        }}
      />
      <div className="dock-head">
        <div className="dock-tabs" role="tablist" aria-label="Bottom panel">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" role="tab" className="dock-tab" aria-selected={id === shown.id} aria-controls="dock-panel" onClick={() => openDock(id)}>
              <Icon size={13} aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <div className="dock-actions">
          {shown.id === "terminal" ? <TerminalActions /> : null}
          <button type="button" className="icon-btn" aria-label="Close the bottom panel" title="Close the panel" onClick={closeDock}>
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="dock-body" role="tabpanel" id="dock-panel" aria-label={shown.label}>
        {shown.id === GRAPH && graph ? <Frame key={graph.name} file={graph} label={shown.label} fill /> : <TerminalBody />}
      </div>
    </section>
  );
}
