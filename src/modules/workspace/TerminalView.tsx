"use client";

import { Columns2, Plus, SquareTerminal, Trash2, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useStore } from "@/shared/store";
import { closeTerminal, ide, newTerminal, patchTerm, running, splitTerminal, type Term } from "./ide";
import { exec } from "./run";
import { splitMark } from "./split";
import { complete, promptOf } from "./terminal";

/** A terminal is named by its place among those open, so three open ones are 1, 2 and 3 however many came and went. */
const name = (terms: Term[], t: Term) => `arcanus ${terms.indexOf(t) + 1}`;

/** A diff's added and removed lines, and its hunk marks, are coloured; the rest of an answer is plain. */
const rowTone = (row: string) => (/^\+(?!\+\+)/.test(row) ? "add" : /^-(?!--)/.test(row) ? "del" : row.startsWith("@@") ? "hunk" : undefined);

/** The terminal's buttons, in the bottom panel's head while the terminal is its tab: a new terminal, split the one in
 *  use, kill it. */
export function TerminalActions() {
  const current = useStore(ide, (s) => s.term);
  return (
    <>
      <button type="button" className="icon-btn" aria-label="New terminal" title="New terminal" onClick={() => newTerminal()}>
        <Plus size={15} />
      </button>
      <button type="button" className="icon-btn" aria-label="Split terminal" title="Split terminal (Ctrl+Shift+5)" onClick={() => splitTerminal()}>
        <Columns2 size={14} />
      </button>
      <button type="button" className="icon-btn" aria-label="Kill this terminal" title="Kill this terminal" onClick={() => closeTerminal(current)}>
        <Trash2 size={14} />
      </button>
    </>
  );
}

/** The terminals: the one in use with any split beside it, side by side, and with more than one open, the list of them
 *  down the right, a split group's members joined (┌ ├ └) as in VS Code. Using a terminal makes it the one in use. */
export function TerminalBody() {
  const terms = useStore(ide, (s) => s.terms);
  const current = useStore(ide, (s) => s.term);
  const active = terms.find((t) => t.id === current) ?? terms[0];
  if (!active) {
    return (
      <div className="term-body">
        <p className="pane-note">
          No terminal is open.{" "}
          <button type="button" className="btn" onClick={() => newTerminal()}>
            New terminal
          </button>
        </p>
      </div>
    );
  }
  const group = terms.filter((t) => t.group === active.group);
  return (
    <div
      className="term-body"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.shiftKey && e.code === "Digit5") {
          e.preventDefault();
          splitTerminal();
        }
      }}
    >
      <div className="term-split">
        {group.map((t) => (
          <Shell key={t.id} term={t} focused={t.id === active.id} />
        ))}
      </div>
      {terms.length > 1 ? (
        <ul className="term-list" aria-label="Terminals">
          {terms.map((t) => (
            <li key={t.id} data-active={t.id === active.id || undefined} data-shown={(t.group === active.group && t.id !== active.id) || undefined} data-busy={t.busy || undefined}>
              <button type="button" aria-current={t.id === active.id || undefined} onClick={() => ide.set({ term: t.id })}>
                <span className="term-mark" aria-hidden>
                  {splitMark(terms, t)}
                </span>
                <SquareTerminal size={14} aria-hidden />
                <span className="truncate">{name(terms, t)}</span>
              </button>
              <button type="button" className="icon-btn" aria-label={`Kill ${name(terms, t)}`} title="Kill" onClick={() => closeTerminal(t.id)}>
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** One terminal's screen: what was typed and answered, and the prompt right after the last answer. */
function Shell({ term, focused }: { term: Term; focused: boolean }) {
  const { id, log, line, cwd, busy } = term;
  const screen = useRef<HTMLDivElement>(null);
  const prompt = useRef<HTMLInputElement>(null);
  const recall = useRef(-1); // how far Up has gone back through what was typed
  const cycle = useRef<{ shown: string; options: string[]; at: number } | null>(null); // Tab's choices, one at a time

  useEffect(() => {
    screen.current?.scrollTo({ top: screen.current.scrollHeight }); // newer Chrome returns a promise: not the effect's to return
  }, [log, busy]);
  useEffect(() => {
    if (focused) prompt.current?.focus(); // keep the keys here while a program runs (Ctrl+C), and after it ends
  }, [busy, focused]);

  const set = (next: string) => patchTerm(id, () => ({ line: next }));
  const typed = log.filter((l) => l.kind === "in" && l.text);

  async function tab() {
    const c = cycle.current;
    if (c && c.shown === line) {
      c.at = (c.at + 1) % c.options.length;
      c.shown = c.options[c.at];
      return set(c.shown);
    }
    const options = await complete(line, cwd);
    if (!options.length) return;
    cycle.current = { shown: options[0], options, at: 0 };
    set(options[0]);
  }

  function keys(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      recall.current = Math.max(-1, Math.min(recall.current + (e.key === "ArrowUp" ? 1 : -1), typed.length - 1));
      set(recall.current < 0 ? "" : typed[typed.length - 1 - recall.current].text);
    } else if (e.key === "Tab") {
      e.preventDefault();
      void tab();
    } else if (e.key === "Escape") set("");
    else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      patchTerm(id, () => ({ log: [] }));
    } else if (e.key === "c" && e.ctrlKey && prompt.current?.selectionStart === prompt.current?.selectionEnd) {
      e.preventDefault(); // cmd: ^C stops the program running, or drops the line and gives a new prompt
      if (busy) return void running.get(id)?.abort();
      patchTerm(id, (t) => ({ line: "", log: [...t.log, { kind: "in", text: `${line}^C`, at: promptOf(t.cwd) }] }));
    }
  }

  return (
    <div
      className="term-screen"
      ref={screen}
      role="log"
      aria-label="Terminal output"
      data-focused={focused || undefined}
      onFocus={() => focused || ide.set({ term: id })}
      onClick={() => !window.getSelection()?.toString() && prompt.current?.focus()}>
      {log.map((l, i) =>
        l.kind === "in" ? (
          <div key={i} className="term-in">
            <span aria-hidden>{l.at}</span>
            {l.text}
          </div>
        ) : (
          <div key={i} className="term-out" data-err={l.kind === "err" || undefined}>
            {l.text.split("\n").map((row, j) => (
              <div key={j} data-tone={rowTone(row)}>
                {row || " "}
              </div>
            ))}
          </div>
        )
      )}
      <form
        className="term-prompt"
        data-busy={busy || undefined}
        onSubmit={(e) => {
          e.preventDefault();
          recall.current = -1;
          void exec(line, id);
        }}
      >
        <span aria-hidden>{promptOf(cwd)}</span>
        <input
          ref={prompt}
          value={busy ? "" : line}
          readOnly={busy} // not disabled: it keeps the keys, so Ctrl+C reaches a running program
          placeholder={busy ? "Running… Ctrl+C stops it" : undefined}
          aria-label={`Command, at ${promptOf(cwd)}`}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          onKeyDown={keys}
          onChange={(e) => set(e.target.value)}
        />
      </form>
    </div>
  );
}
