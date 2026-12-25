"use client";

// Searching this computer for the chat and for the search engine's page alike: what is looked for, what was found, and
// opening one of them. Both see the same search, so "open the second one" is the second one on the page.
import { findApp } from "@/modules/device";
import { findOnPc, openAt, pcPlace, showInFolder, type FindOptions, type Made, type PcEnd, type PcHit } from "@/modules/workspace";
import { errorText, Store } from "@/shared/store";
import { noteSought, type PcAsk } from "./command";

/** The last search of this computer. `apps`: installed apps of that name; `end` is null while it goes on. */
export type PcView = { ask: PcAsk; apps: string[]; hits: PcHit[]; end: PcEnd | null; error?: string };
export const pc = new Store({ view: null as PcView | null });

/** One thing found: an app comes before the files. */
export type Found = { app: string } | { hit: PcHit };
export const allFound = (view = pc.state.view): Found[] => (view ? [...view.apps.map((app) => ({ app })), ...view.hits.map((hit) => ({ hit }))] : []);

/** A found thing as an answer lists it: its name, the folder it is in, and the path that opens it (none for an app). */
export type FoundRow = { kind: "app" | "folder" | "file"; name: string; folder: string; path?: string; line?: number };

const PROGRAMS = "*.exe, *.lnk, *.msi, *.app, *.desktop";
let going: AbortController | null = null;

/** Stop looking, and show nothing of it. */
export function clearPc() {
  going?.abort();
  going = null;
  if (pc.state.view) pc.set({ view: null });
}

/**
 * Look for `ask` on this computer: its installed apps, then its files. The page shows them as they are found. Null when
 * another search took its place. `quiet`: typed in the box, so "find it" in the chat isn't about it.
 */
export async function findPc(ask: PcAsk, options: FindOptions = {}, quiet = false): Promise<PcView | null> {
  going?.abort();
  const mine = (going = new AbortController());
  let view: PcView = { ask, apps: [], hits: [], end: null };
  const show = (change: Partial<PcView>) => {
    view = { ...view, ...change };
    if (going === mine) pc.set({ view });
  };
  show({});
  const app = ask.what === "app";
  // An app by its name in the Start menu, which is what "open" can start. Not for a glob, a folder or words in files.
  const named = ask.by !== "lines" && !ask.types && !ask.place && (!ask.what || app) && !/[*?]/.test(ask.query);
  const apps = named ? findApp(ask.query).then((name) => name && show({ apps: [name] }), () => undefined) : null;
  try {
    const base = ask.place ? await pcPlace(ask.place, mine.signal) : undefined;
    const include = [ask.types ?? (app ? PROGRAMS : ""), options.include ?? ""].filter(Boolean)[0];
    const { hits, end } = await findOnPc(
      { query: app ? ask.query.replace(/\s+(?:web\s+)?browser$/i, "") : ask.query, options: { ...options, include }, base, kind: app ? undefined : (ask.what as PcHit["kind"] | undefined), by: ask.by, programs: app, newest: ask.newest },
      (some) => show({ hits: some }),
      mine.signal,
    );
    await apps;
    show({ hits, end });
  } catch (err) {
    if (mine.signal.aborted) return null;
    await apps;
    show({ hits: [], end: { looked: 0, ms: 0 }, error: errorText(err) });
  }
  if (going !== mine) return null;
  if (!quiet) noteSought(ask, allFound(view).length);
  return view;
}

/** Open a file or folder that was found: in my editor, my browser or the File System. `launch` in what comes back: only
 *  its own app shows it. A path that wasn't found is refused, so a page can't open one it made up. */
export function openFound(path: string, folder = false): Promise<Made> {
  const hit = pc.state.view?.hits.find((h) => h.path === path);
  if (!hit) return Promise.reject(new Error("That isn't among what I found."));
  return folder ? showInFolder(path) : openAt(path);
}
