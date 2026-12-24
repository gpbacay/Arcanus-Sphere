"use client";

// The bottom panel, VS Code's: the terminal, at the foot of the editor (the Code editor's tab, or the File System while it
// draws the editor), a third of its height to start and dragged by its top edge. The terminal is a page built into
// Arcanus: it runs the shell, which a sealed frame can't.
import { SquareTerminal, X } from "lucide-react";
import { useRef } from "react";
import { ide, TerminalActions, TerminalBody } from "@/modules/workspace";
import { closeDock } from "@/shared/pane";
import { useStore } from "@/shared/store";

export function Dock() {
  const height = useStore(ide, (s) => s.termH);
  const panel = useRef<HTMLElement>(null);

  const size = (h: number) => ide.set({ termH: Math.min(0.8, Math.max(0.15, h)) });
  function drag(e: React.PointerEvent<HTMLDivElement>) {
    const box = panel.current?.getBoundingClientRect();
    if (e.buttons && box) size(((box.bottom - e.clientY) / box.height) * height); // its share now, by how much taller it gets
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
          <button type="button" role="tab" className="dock-tab" aria-selected aria-controls="dock-panel">
            <SquareTerminal size={13} aria-hidden />
            Terminal
          </button>
        </div>
        <div className="dock-actions">
          <TerminalActions />
          <button type="button" className="icon-btn" aria-label="Close the bottom panel" title="Close the panel" onClick={closeDock}>
            <X size={15} />
          </button>
        </div>
      </div>
      <div className="dock-body" role="tabpanel" id="dock-panel" aria-label="Terminal">
        <TerminalBody />
      </div>
    </section>
  );
}
