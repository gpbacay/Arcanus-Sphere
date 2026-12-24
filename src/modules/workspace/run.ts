"use client";

// Running a line in a terminal, and a file the way its kind asks: what the terminal's prompt, the editor's Run button and
// the chat ("run hello.py", "write a script that … and run it") all do.
import { errorText } from "@/shared/store";
import { noteShown, RUNNERS, ranReply, type Ran } from "./command";
import { SCRIPTS } from "./fs";
import { closeTerminal, ide, newTerminal, openFile, patchTerm, running, saveTab, showTerminal, type Term } from "./ide";
import { located, type Made } from "./make";
import { connectSource, source } from "./source";
import { browseFile, promptOf, runLine } from "./terminal";

/** Type a line at a terminal's prompt and run it (the terminal shown, unless told). Enter on nothing is a new prompt.
 *  Resolves to what it answered, once it ends; `heard` gets that as it comes. Null when nothing ran. */
export async function exec(typed: string, from?: number, heard?: (text: string) => void): Promise<Ran | null> {
  const text = typed.trim();
  showTerminal();
  const id = from ?? ide.state.term;
  const here = () => ide.state.terms.find((t) => t.id === id);
  if (!here()) return null;
  if (here()?.busy) return null; // a program is running there: Ctrl+C first
  patchTerm(id, (t) => ({ line: "", busy: !!text, log: [...t.log, { kind: "in", text, at: promptOf(t.cwd) }] }));
  if (!text) return null;
  const stop = new AbortController();
  running.set(id, stop);
  let said = "";
  const hear = (text: string) => {
    said = (said + text).slice(-200_000);
    heard?.(text);
  };
  // A program's output comes in pieces: each adds to the answer under the line typed. Only the newest 200 000
  // characters are kept, so a dev server left running for hours doesn't fill the page.
  const stream = (text: string) => {
    hear(text);
    patchTerm(id, (t) => {
      const last = t.log.at(-1);
      return { log: last?.kind === "out" ? [...t.log.slice(0, -1), { kind: "out", text: (last.text + text).slice(-200_000) }] : [...t.log, { kind: "out", text }] };
    });
  };
  try {
    const out = await runLine(text, here()?.cwd ?? "", stream, stop.signal);
    if (out.out) hear(out.out);
    const answer = [out.out, out.note].filter(Boolean).join("\n");
    patchTerm(id, (t) => ({
      busy: false,
      cwd: out.cwd ?? t.cwd,
      log: out.clear ? [] : answer ? [...trimmed(t.log), { kind: "out", text: answer }] : trimmed(t.log),
    }));
    if (out.exit) closeTerminal(id);
    const ended = said.match(/\n?Exited with code (-?\d+)\.\s*$/); // how the server ends a program's output (api/source.ts)
    return { out: ended ? said.slice(0, ended.index) : said, code: Number(ended?.[1] ?? 0) };
  } catch (err) {
    patchTerm(id, (t) => ({ busy: false, log: [...t.log, { kind: "err", text: errorText(err) }] }));
    return { out: errorText(err), code: 1 };
  } finally {
    running.delete(id);
  }
}

/** A program's answer ends with a newline, which would show as an empty row. */
const trimmed = (log: Term["log"]) => {
  const last = log.at(-1);
  return last?.kind === "out" ? [...log.slice(0, -1), { ...last, text: last.text.replace(/\s+$/, "") }] : log;
};

/**
 * Open a file the way its kind asks, saved first: a page in my browser, and the answer is where; a program run in a
 * terminal, from its own folder (a new terminal when this one is busy); one of my scripts sealed, as /script runs it.
 * Resolves when it ends or, with `wait`, after that many milliseconds, with what it has printed by then.
 */
export async function runFile(path: string, wait?: number): Promise<Ran | string> {
  await saveTab(path);
  const at = path.lastIndexOf("/");
  const file = path.slice(at + 1);
  const ext = file.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "html" || ext === "htm") return browseFile(path);
  const mine = ext === "js" && path.startsWith(`${SCRIPTS}/`);
  const runner = Object.hasOwn(RUNNERS, ext) ? RUNNERS[ext] : "";
  if (!runner) throw new Error(`${file} isn't a program my terminal can run.`);
  if (/["$`\\\n]/.test(file)) throw new Error(`${file} has marks in its name that a shell reads as commands. Rename it first.`);
  if (!mine && !source.state.available) await connectSource();
  if (!mine && !source.state.available) throw new Error("My terminal runs programs only when I'm opened at localhost, on the computer I run from.");
  if (ide.state.terms.find((t) => t.id === ide.state.term)?.busy || !ide.state.terms.length) newTerminal();
  patchTerm(ide.state.term, () => ({ cwd: path.slice(0, Math.max(at, 0)) }));
  let out = "";
  const done = exec(mine ? `script ${file}` : `${runner} "${file}"`, undefined, (text) => void (out += text)).then((ran) => ran ?? { out: "", code: 1 });
  if (!wait) return done;
  let timer: ReturnType<typeof setTimeout>;
  const going = new Promise<Ran>((resolve) => (timer = setTimeout(() => resolve({ out, code: 0, going: true }), wait)));
  return Promise.race([done, going]).finally(() => clearTimeout(timer));
}

/** How long a reply waits for a program to end. Past that it is a server or a long job, and I say it is running. */
const PATIENCE = 8000;

/** Run a file because you asked in the chat: it opens in the editor, the terminal under it, and what it printed is the reply. */
export async function runAsked(path: string, guard: () => void = () => undefined): Promise<Made> {
  const file = path.split("/").pop()!;
  const page = /\.html?$/i.test(file);
  if (!page) await openFile(path);
  guard();
  const ran = await runFile(path, PATIENCE);
  noteShown(path); // so "run it again" means this one
  if (typeof ran === "string") return { label: "Opened a page", results: [path], reply: `Opened ${file} in ${ran}.` };
  return { label: ran.going ? "Running in my terminal" : ran.code ? "It stopped with an error" : "Ran in my terminal", results: [located(path)], reply: ranReply(file, ran) };
}
