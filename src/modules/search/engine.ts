"use client";

// Arcanus's search engine: its own file system first, then this computer's, and the web when it is needed and there.
// Files are searched as you type (they are on this device, so it takes milliseconds), and this computer's by name once
// you pause (found.ts); pressing Enter also reads the lines in them, asks ARC 1 whether the query needs the
// internet, and searches the web too when it does (or when no file matches) and the device is online. A query about
// a file or artifact already open does not: that stays in the files. An address
// (example.com, http://localhost:3001) goes straight to the browser: one box for all three. The web side is the web module's browser, so what the chat's web skill reads shows here.
import { searchIntent } from "@/modules/brain";
import { aboutOpen } from "@/modules/harness";
import { clearView, go, toTarget } from "@/modules/web";
import { ide, searchFiles, type FileResults, type FindOptions } from "@/modules/workspace";
import { online } from "@/shared/net";
import { pane, shownAt } from "@/shared/pane";
import { Store } from "@/shared/store";
import { isFileName } from "./command";
import { clearPc, findPc } from "./found";

/** Why the web was or wasn't searched: ARC 1's choice, no file matched, or offline. */
export type WebWhy = "arc1" | "no files" | "offline" | "not needed";

export const engine = new Store({
  query: "",
  options: {} as FindOptions,
  files: null as FileResults | null,
  searching: false,
  /** ARC 1's reading of the last query searched with Enter. */
  intent: null as { where: "files" | "web"; by: string } | null,
  web: null as WebWhy | null,
});

let seq = 0;

let pausing: ReturnType<typeof setTimeout> | undefined;
/** Files as you type: my own at once, this computer's by name when you pause. One or two letters fit too much to be of use. */
export function findTyped() {
  void findFiles();
  clearTimeout(pausing);
  const { query, options } = engine.state;
  const q = query.trim();
  if (searchKey() === ranFor) return; // the chat or Enter just looked for it: not again, and not less of it
  ranFor = ""; // typed on: coming back to those words looks for them anew
  if (q.length < 3 || (isAddress(q) && !isFileName(q))) return clearPc();
  pausing = setTimeout(() => void findPc({ query: q, place: "", by: "name" }, options, true), 350);
}
const isAddress = (q: string) => !toTarget(q).startsWith("search:");
/** Enter opens it in the browser. "resume.pdf" reads as an address too, and is a file's name. */
export const opensAddress = (q: string) => isAddress(q.trim()) && !isFileName(q, true);
/** What this computer was last searched for whole. The page sends it back as if typed when a search sets the box. */
let ranFor = "";
const searchKey = () => `${engine.state.query.trim()} ${JSON.stringify(engine.state.options)}`;

/** Show `query` in the box as what was looked for, without searching for it as typed words. */
export function showQuery(query: string) {
  clearTimeout(pausing);
  engine.set({ query, web: null, intent: null });
  ranFor = searchKey();
}

/** Search the files only, as the query is typed. */
export async function findFiles(query = engine.state.query) {
  const mine = ++seq;
  const q = query.trim();
  if (!q) return engine.set({ files: null, searching: false });
  engine.set({ searching: true });
  // Arcanus's own files show the moment they are read; the source's join them when the server answers.
  const files = await searchFiles(q, engine.state.options, (partial) => mine === seq && engine.set({ files: partial })).catch(
    (err: unknown) => ({ files: [], matches: 0, more: false, error: String(err) }) as FileResults,
  );
  if (mine === seq) engine.set({ files, searching: false });
  return files;
}

/** The whole search, as Enter runs it: files, then the web if ARC 1 says it is needed (or nothing local matched). */
export async function runSearch(query = engine.state.query) {
  const q = query.trim();
  if (!q) return;
  if (opensAddress(q)) {
    engine.set({ files: null, intent: null, web: null });
    return void go(q).catch(() => undefined);
  }
  clearTimeout(pausing);
  ranFor = searchKey();
  const onPc = findPc({ query: q, place: "", by: "both" }, engine.state.options, true);
  const [files, intent] = await Promise.all([findFiles(q), searchIntent(q)]);
  if (q !== engine.state.query.trim()) return; // typed on since
  // A query about a file or artifact already open stays in the files. The browser is not opened for it.
  const artifact = shownAt(pane.state, "artifacts") ? pane.state.artifact : "";
  const local = aboutOpen(q, ide.state.tabs.map((t) => t.path), /\.html?$/i.test(artifact) ? artifact : "");
  // Only when nothing else decides it is this computer's answer waited for.
  const nowhere = async () => {
    if (files?.files.length) return false;
    const there = await onPc;
    return !there?.hits.length && !there?.apps.length;
  };
  const wanted = !local && (intent?.where === "web" || (await nowhere()));
  if (q !== engine.state.query.trim()) return;
  const web: WebWhy = !wanted ? "not needed" : !online() ? "offline" : intent?.where === "web" ? "arc1" : "no files";
  engine.set({ intent: intent && { where: intent.where, by: intent.by }, web });
  if (web === "arc1" || web === "no files") void go(`search:${q}`).catch(() => undefined);
  else clearView();
}
