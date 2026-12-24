"use client";

// The notes in Arcanus's file system and the [[links]] between them (links.ts), read once per change of the files.
// The graph view draws them, a [[link]] in a previewed note opens its file, and a reply's context follows them: a note
// Arcanus reads brings the notes it links to, so a subject split over small files is read whole.
import { GRAPH, openArtifact } from "@/shared/pane";
import { Store } from "@/shared/store";
import { PC } from "./command";
import { HOME, SOURCE, list, prose, read, workspace, write } from "./fs";
import { openFile } from "./ide";
import { describe, fileGraph, linkGraph, neighbors, resolve, type Graph, type Note } from "./links";
import { walk } from "./search";

const NAMES_KEY = "arcanus_graph_names_v1";
const savedNames = () => {
  try {
    return localStorage.getItem(NAMES_KEY);
  } catch {
    return null; // storage blocked, or no browser yet
  }
};
/** Whether the Graph Engine hides a file's name until you point at it (Settings). On until switched off, on this device. */
export const graphNames = new Store({ hide: savedNames() !== "shown" });
export function hideGraphNames(hide: boolean) {
  graphNames.set({ hide });
  try {
    localStorage.setItem(NAMES_KEY, hide ? "hidden" : "shown");
  } catch {
    /* storage blocked: the choice lasts this session */
  }
}

const MD = /\.(md|markdown)$/i;
let cached: { version: number; notes: Promise<Note[]> } | null = null;

/** Every markdown file: in Arcanus home its own folder, in an opened folder the whole of it. Not the source. */
export function allNotes(): Promise<Note[]> {
  const { version, kind } = workspace.state;
  if (cached?.version !== version) {
    const notes = (async () => {
      const paths: string[] = [];
      await walk(kind === "home" ? HOME : "", paths);
      const found = await Promise.all(paths.filter((p) => MD.test(p)).map(async (path) => ({ path, text: (await read(path).catch(() => null)) ?? "" })));
      return found;
    })();
    cached = { version, notes };
    notes.catch(() => (cached = null));
  }
  return cached.notes;
}

const SKIP = /^(?:node_modules|\.git|\.next|dist|build)$/;
// ponytail: the force layout is O(n²). Breadth-first, so the cap keeps the top of the tree (each folder and what is directly in it) rather than one deep branch.
const MAX_NODES = 400;

/** Whether the graph draws a path: what fileSystem() below walks, so not This PC, nor what is inside the source folder. */
export const inGraph = (path: string) =>
  !path.startsWith(`${SOURCE}/`) &&
  !path.split("/").some((part) => part === PC || SKIP.test(part)) &&
  (workspace.state.kind !== "home" || path === HOME || path.startsWith(`${HOME}/`));

/** Every folder and file under Arcanus's home (or the opened folder). The source folder is one node: walking into it would be the whole project. This PC is the computer's disks, not Arcanus's files. */
export async function fileSystem(): Promise<{ dirs: string[]; files: string[] }> {
  const dirs: string[] = [];
  const files: string[] = [];
  const start = workspace.state.kind === "home" ? HOME : "";
  if (start) dirs.push(start);
  const queue = [start];
  while (queue.length && dirs.length + files.length < MAX_NODES) {
    const dir = queue.shift()!;
    for (const entry of await list(dir).catch(() => [])) {
      if (dirs.length + files.length >= MAX_NODES) break;
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (!inGraph(path)) continue;
      if (path === SOURCE) {
        dirs.push(path);
        continue;
      }
      if (entry.kind === "directory") {
        dirs.push(path);
        queue.push(path);
      } else files.push(path);
    }
  }
  return { dirs, files };
}

const CODE = /\.(?:[cm]?[jt]sx?|css|scss|html?)$/i;
let built: { version: number; graph: Promise<Graph> } | null = null;

/** The knowledge graph: the file tree, the [[links]] and [text](links) between notes, and what code imports. Read once per change of the files. */
export function noteGraph(): Promise<Graph> {
  const { version } = workspace.state;
  if (built?.version !== version) {
    const graph = (async () => {
      const [{ dirs, files }, notes] = await Promise.all([fileSystem(), allNotes()]);
      const code = await Promise.all(files.filter((p) => CODE.test(p)).map(async (path) => ({ path, text: (await read(path).catch(() => null)) ?? "" })));
      return fileGraph(dirs, files, [...notes, ...code]);
    })();
    built = { version, graph };
    graph.catch(() => (built = null));
  }
  return built.graph;
}

/** The file or folder the Graph Engine is asked to show, or "": it turns to it, lights it, and clears this. */
export const graphAsk = new Store({ path: "" });
/** Open the Graph Engine at a file or folder. */
export async function showInGraph(path: string) {
  openArtifact(GRAPH);
  const { nodes } = await noteGraph();
  if (!nodes.some((n) => n.id === path)) throw new Error(`${path} isn't in the graph: it draws the first ${MAX_NODES} files and folders.`);
  graphAsk.set({ path });
}

/** Where a file sits in the graph, as a reply reads it: what it imports, links and names, and what does so to it. */
export const whereItSits = async (path: string) => describe(path, await noteGraph());

/** Open what a [[link]] in `from` means. A link no file answers yet makes that file, beside `from`, as Obsidian does. */
export async function openNote(target: string, from: string) {
  const notes = await allNotes();
  const found = resolve(target, notes.map((n) => n.path), from);
  if (found) return openFile(found);
  const name = target.replace(/#.*$/, "").trim();
  const path = [from.split("/").slice(0, -1).join("/"), MD.test(name) ? name : `${name}.md`].filter(Boolean).join("/");
  await write(path, `# ${name.split("/").pop()}\n\n`);
  await openFile(path);
}

/** The notes linked to or from these files ([[links]] and [text](links), not inferred mentions), not counting them: one step out in the graph. As the model reads them. */
export async function linkedNotes(paths: string[]): Promise<Note[]> {
  const notes = await allNotes();
  const graph = linkGraph(notes);
  const near = new Set(paths.flatMap((p) => neighbors(p, graph, ["link"])).filter((p) => !paths.includes(p)));
  return [...near].flatMap((p) => notes.filter((n) => n.path === p).map((n) => ({ path: n.path, text: prose(n.text) })).filter((n) => n.text));
}
