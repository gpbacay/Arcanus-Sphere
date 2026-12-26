"use client";

// Arcanus's own file system. Like .claude/ or .cursor/ in a project, Arcanus keeps its files in a .arcanus/ folder:
//   .arcanus/ARCANUS.md          standing instructions, read before every reply
//   .arcanus/SKILL.md            Arcanus's own skill: the brief every agent it leads reads first
//   .arcanus/AGENTS.md           the roles its agents take, put to work by /agents and in the Planner's Automations tab
//   .arcanus/skills/<name>/SKILL.md  skills you or Arcanus wrote, run with /<name>
//   .arcanus/memory/*.md         notes Arcanus remembers, recalled when a message is about them
//   .arcanus/knowledge/*.md|txt  books and documents you add; Arcanus answers from their passages (brain/shelf.ts)
//   .arcanus/artifacts/          its artifacts, the .html pages its Artifacts pane runs (the Graph of Thought is
//                                one), each a tab there; data/ holds what each keeps (arcanus.call("store.set", …))
//   .arcanus/planner/*.md        the planner's boards and calendar, with maps/ (mind maps) and schedule.json, what runs
//                                by itself (modules/planner)
//   .arcanus/saved/              what Arcanus saves: replies (/save), and what an artifact saves (file.save)
//   .arcanus/scripts/*.js        scripts: small programs that work through Arcanus's files and tools, run with
//                                /script or when a message asks for what one does (modules/codemode)
//   .arcanus/source/             Arcanus's own source code: the project it runs from, with its git history (source.ts)
// The root is either Arcanus's private home in this browser (the Origin Private File System, every browser) or a
// folder on this device you open (File System Access API, Chrome and Edge). Nothing here leaves the device.
// .arcanus/source is not in either: it is mounted from the server Arcanus runs from, at localhost only, so the same
// list, read, write, rename and remove work on the code that is running. So is This PC, beside .arcanus: the
// computer's own drives (C:, D: …), every folder on them, from the same server.
// ponytail: OPFS writes use createWritable(), which older Safari lacks; Safari then shows the error in the File System.
import { scopedHome, scopedKey } from "@/modules/account";
import { decodeText, fileKind, isOffice, mimeOf } from "@/shared/file-kind";
import { BUILT_IN_GUARDRAILS, parseAgents, parseScript, parseSkill, slug, stripComments, type AgentFile, type ScriptInfo, type SkillFile } from "@/modules/harness";
import { kept } from "@/shared/idb";
import { Store, errorText } from "@/shared/store";
import { bornIn, carry, gone, made, there, thereBy, touch, type When } from "./born";
import { plainLinks } from "./links";
import { templateFor } from "./templates";
import { PC, artifactsTouched } from "./command";
import { connectSource, pcFs, source, sourceFs, sourceGit } from "./source";

type Dir = FileSystemDirectoryHandle;
type Permissioned = Dir & {
  queryPermission(opts: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(opts: { mode: "readwrite" }): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};

/** `free` and `total`, in bytes, on a drive of This PC. */
export type Entry = { name: string; kind: "file" | "directory"; free?: number; total?: number };
export type Skill = SkillFile & { path: string };
/** A role in AGENTS.md: a skill a conversation keeps. */
export type Agent = AgentFile & { path: string };

export const HOME = ".arcanus";
/** Where Arcanus's own source code is mounted. */
export const SOURCE = `${HOME}/source`;
/** Arcanus's guardrails: built-in.md (the ones in its code) and rules.md (yours, read before every reply). */
export const GUARDRAILS = `${HOME}/guardrails`;
/** The pages the Artifacts pane runs, and in data/ what each of them keeps. */
export const ARTIFACTS = `${HOME}/artifacts`;
const ARTIFACT_DATA = `${ARTIFACTS}/data`;
export { PC };
const MAX_READ = 2_000_000; // bytes of a text file
const MAX_DOCUMENT = 50_000_000; // bytes of a PDF or an Office file, whose words are far fewer

export const workspace = new Store({
  ready: false,
  /** "home": Arcanus's private folder in this browser. "folder": a folder on this device you opened. */
  kind: "home" as "home" | "folder",
  name: "",
  /** A folder opened on an earlier visit, waiting for a click to grant access again. */
  reconnect: "",
  error: "",
  /** Bumped on every change, so views of the files read them again. */
  version: 0,
  /** Bumped only on a change that can touch the artifacts' pages, so the Artifacts pane reads them only then. */
  artifacts: 0,
  skills: [] as Skill[],
  /** The roles in AGENTS.md, in order. */
  agents: [] as Agent[],
  /** SKILL.md's instructions: what every agent reads before its role. */
  brief: "",
});

export const canOpenFolder = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

// ------------------------------------------------------------------ the root, and remembering an opened folder

let root: Promise<Dir> | null = null;

async function mount(dir: Dir, kind: "home" | "folder") {
  root = Promise.resolve(dir);
  bornIn(kind === "home" ? kind : `folder ${dir.name}`);
  await setUp();
  workspace.set({ ready: true, kind, name: kind === "home" ? "Arcanus home" : dir.name, reconnect: kind === "folder" ? "" : workspace.state.reconnect, error: "" });
  changed();
  return dir;
}

/** The signed-in account's private home: the browser's own file system, in a folder of its own per account. */
const home = async () => {
  let dir = await navigator.storage.getDirectory();
  for (const name of scopedHome()) dir = await dir.getDirectoryHandle(name, { create: true });
  return mount(dir, "home");
};
/** Where the signed-in account's opened folder is remembered. The owner's keeps the name it had before accounts. */
const folderKey = () => scopedKey("folder").replace(/^arcanus_folder$/, "folder");

/** The root, set up on first use: the folder opened last time if access is still granted, otherwise Arcanus home. */
export function ready(): Promise<Dir> {
  root ??= (async () => {
    void connectSource().then(() => source.state.available && changed()); // the source appears in .arcanus/ once found
    const folder = await kept<Permissioned | undefined>("readonly", (s) => s.get(folderKey())).catch(() => undefined);
    if (folder && (await folder.queryPermission({ mode: "readwrite" }).catch(() => "denied")) === "granted") return mount(folder, "folder");
    if (folder) workspace.set({ reconnect: folder.name });
    return home();
  })();
  root.catch((err: unknown) => {
    root = null;
    workspace.set({ error: errorText(err) });
  });
  return root;
}

/** Pick a folder on this device; Arcanus keeps its files in <folder>/.arcanus. Call from a click. */
export async function openFolder() {
  const picker = (window as unknown as { showDirectoryPicker(o: object): Promise<Dir> }).showDirectoryPicker;
  const dir = await picker({ id: "arcanus", mode: "readwrite" });
  await kept("readwrite", (s) => s.put(dir, folderKey()));
  await mount(dir, "folder");
}

/** Grant access again to the folder opened on an earlier visit. Call from a click. */
export async function reconnect() {
  const folder = await kept<Permissioned | undefined>("readonly", (s) => s.get(folderKey()));
  if (folder && (await folder.requestPermission({ mode: "readwrite" })) === "granted") await mount(folder, "folder");
}

/** Back to Arcanus's private home in this browser. The folder is forgotten, not touched. */
export async function backToHome() {
  await kept("readwrite", (s) => s.delete(folderKey())).catch(() => undefined);
  workspace.set({ reconnect: "" });
  await home();
}

// ------------------------------------------------------------------ files

/** "a/b/c.md" -> ["a", "b", "c.md"]. Never climbs out of the root. */
function parts(path: string) {
  const list = path.split("/").filter(Boolean);
  if (list.some((p) => p === "." || p === ".." || p.includes("\\"))) throw new Error(`Not a path inside the workspace: ${path}`);
  return list;
}

async function dirAt(names: string[], create: boolean) {
  let dir = await ready();
  for (const [i, name] of names.entries()) {
    const path = names.slice(0, i + 1).join("/");
    const found = await dir.getDirectoryHandle(name).catch((err) => {
      if (create && missing(err)) return null;
      throw err;
    });
    dir = found ?? (await dir.getDirectoryHandle(name, { create }));
    if (create) await (found ? there(path, Date.now) : made(path));
  }
  return dir;
}

const missing = (err: unknown) => err instanceof DOMException && (err.name === "NotFoundError" || err.name === "TypeMismatchError");

const tidy = (path: string) => path.split("/").filter(Boolean).join("/");
/** A path's place inside Arcanus's source ("" is its root) when the path is under .arcanus/source, otherwise null. */
export function inSource(path: string) {
  const clean = tidy(path);
  return clean === SOURCE ? "" : clean.startsWith(`${SOURCE}/`) ? clean.slice(SOURCE.length + 1) : null;
}
/** A path on the computer's disk, and the operations that reach it: in the source, or on This PC ("" is This PC
 *  itself, its drives). Null for a path in a browser folder. */
export function onDisk(path: string) {
  const clean = tidy(path);
  const src = inSource(clean);
  if (src !== null) return { at: src, on: sourceFs, pc: false };
  if (clean === PC || clean.startsWith(`${PC}/`)) return { at: clean.slice(PC.length + 1), on: pcFs, pc: true };
  return null;
}
/** "source/src/app" is short for ".arcanus/source/src/app": what the chat's file commands accept. */
export const expand = (path: string) => tidy(path).replace(/^source(?=\/|$)/, SOURCE);

export async function list(path = ""): Promise<Entry[]> {
  const disk = onDisk(path);
  const entries: Entry[] = [];
  if (disk) entries.push(...(await disk.on.list(disk.at)));
  else {
    const dir = (await dirAt(parts(path), false)) as Permissioned;
    for await (const handle of dir.values()) entries.push({ name: handle.name, kind: handle.kind });
    // The source is mounted here, not stored here: it shows beside Arcanus's other files.
    if (source.state.available && tidy(path) === HOME && !entries.some((e) => e.name === "source")) entries.push({ name: "source", kind: "directory" });
    if (source.state.available && !tidy(path) && !entries.some((e) => e.name === PC)) entries.push({ name: PC, kind: "directory" });
  }
  return entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
}

/** The words of the documents read from browser folders, by path: taking them out of a PDF again for each search
 *  would be slow. Forgotten when the file's size or time changes. */
const words = new Map<string, { stamp: string; text: string }>();

async function wordsOf(path: string, file: Blob) {
  const kind = fileKind(path);
  const stamp = file instanceof File ? `${file.size}:${file.lastModified}` : "";
  const had = words.get(path);
  if (stamp && had?.stamp === stamp) return had.text;
  if (file.size > MAX_DOCUMENT) throw new Error(`${path.split("/").pop()} is too large to read (${Math.round(file.size / 1e6)} MB).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const text = kind === "pdf" ? await (await import("./pdf")).textOfPdf(bytes) : isOffice(kind) ? (await import("@/shared/office")).officeText(bytes, kind) : "";
  if (stamp) words.set(path, { stamp, text });
  return text;
}

/** A file's text, or null when it isn't there. A PDF's or an Office file's is its words. Throws for a file that has
 *  none (a picture, a program), so nothing takes it for text and writes it back. */
export async function read(path: string): Promise<string | null> {
  const kind = fileKind(path);
  const name = path.split("/").pop();
  if (kind === "pdf" || isOffice(kind)) {
    const file = await readBlob(path);
    return file && wordsOf(tidy(path), file);
  }
  const disk = onDisk(path);
  if (disk) return disk.at ? disk.on.read(disk.at) : null;
  const file = await readBlob(path);
  if (!file) return null;
  if (file.size > MAX_READ) throw new Error(`${name} is too large to open as text (${Math.round(file.size / 1e6)} MB).`);
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (text === null) throw new Error(`${name} isn't text.`);
  return text;
}

/** Write `text` to a file, in the file's own format: a Word, Excel or PowerPoint file has its words changed and keeps
 *  its styles; a new PDF is made from the text; a new picture is a blank one. */
export async function write(path: string, text: string) {
  const kind = fileKind(path);
  const disk = onDisk(path);
  if (kind === "text") {
    if (disk) await disk.on.write(disk.at, text);
    else await writeBytes(path, new TextEncoder().encode(text), false);
  } else {
    const had = await readBytes(path);
    const name = path.split("/").pop();
    if (isOffice(kind)) await writeBytes(path, (await import("@/shared/office")).officeSave(had ?? new Uint8Array(), kind, text), false);
    else if (had?.length) throw new Error(`${name} already holds ${kind === "pdf" ? "a PDF, and text would replace its pages" : "something that isn't text"}.`);
    else if (kind === "pdf") await writeBytes(path, await (await import("./pdf")).newPdf(text), false);
    else if (text) throw new Error(`${name} can't hold text.`);
    else await writeBytes(path, /\.(?:png|jpe?g|webp)$/i.test(path) ? await blankPicture(mimeOf(path)) : new Uint8Array(), false);
  }
  changed([path]);
}

/** An empty white picture, to start from. */
async function blankPicture(type: string) {
  const canvas = new OffscreenCanvas(800, 600);
  const ink = canvas.getContext("2d")!;
  ink.fillStyle = "#fff";
  ink.fillRect(0, 0, 800, 600);
  return canvas.convertToBlob({ type });
}

/** A file's bytes, or null when it isn't there. */
export async function readBytes(path: string): Promise<Uint8Array | null> {
  const file = await readBlob(path);
  return file && new Uint8Array(await file.arrayBuffer());
}

/** A file as the browser reads it by itself, a piece at a time: a video isn't taken into memory whole. Null when it
 *  isn't there. */
export async function readBlob(path: string): Promise<Blob | null> {
  const disk = onDisk(path);
  if (disk) return disk.at ? disk.on.blob(disk.at) : null;
  const names = parts(path);
  const name = names.pop();
  if (!name) return null;
  try {
    return await (await (await dirAt(names, false)).getFileHandle(name)).getFile();
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/** Write bytes to a file. `notify`: the File System reads the files again. */
export async function writeBytes(path: string, bytes: Uint8Array | Blob, notify = true) {
  const disk = onDisk(path);
  if (disk) {
    await disk.on.writeBytes(disk.at, bytes);
    if (notify) changed([path]);
    return;
  }
  const names = parts(path);
  const name = names.pop();
  if (!name) throw new Error("A file needs a name.");
  const dir = await dirAt(names, true);
  const old = await dir.getFileHandle(name).catch(() => null);
  const handle = old ?? (await dir.getFileHandle(name, { create: true }));
  await (old ? there(tidy(path), async () => (await old.getFile()).lastModified) : made(tidy(path))); // before it changes
  const out = await handle.createWritable();
  await out.write(bytes instanceof Blob ? bytes : new Uint8Array(bytes));
  await out.close();
  if (notify) changed([path]);
}

/** Copy files from outside (picked, or dropped on the list) into `into`, of any kind and as they are. A name already
 *  taken gets a number: nothing is written over. Returns their paths. */
export async function importFiles(files: Iterable<File>, into: string) {
  const taken = new Set((await list(into).catch(() => [])).map((e) => e.name.toLowerCase()));
  const added: string[] = [];
  for (const file of files) {
    const clean = file.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^\.\.?$/, "file") || "file";
    const dot = clean.lastIndexOf(".");
    const [stem, end] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    let name = clean;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${end}`;
    taken.add(name.toLowerCase());
    const path = [tidy(into), name].filter(Boolean).join("/");
    await writeBytes(path, file);
    added.push(path);
  }
  return added;
}

/** Where the pictures and videos you attach are kept. */
const MEDIA = `${HOME}/media`;
const ALIKE = 32e6; // bytes: a larger file isn't compared with the one of its name, it is kept beside it

/** Keep a copy of a picture or a video you attached, so the conversation still has it after a reload. Resolves to its path:
 *  the one it has already, when the same file was attached before. */
export async function keepMedia(file: Blob, name: string): Promise<string> {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^[. -]+/, "").slice(-100) || "picture";
  const at = clean.lastIndexOf(".");
  const [stem, end] = at > 0 ? [clean.slice(0, at), clean.slice(at)] : [clean, ""];
  const same = async (kept: Blob) => {
    if (kept.size !== file.size || file.size > ALIKE) return false;
    const [a, b] = await Promise.all([kept.arrayBuffer(), file.arrayBuffer()]).then((all) => all.map((bytes) => new Uint8Array(bytes)));
    return a.every((byte, i) => byte === b[i]);
  };
  for (let n = 1; ; n++) {
    const path = `${MEDIA}/${stem}${n > 1 ? `-${n}` : ""}${end}`;
    const kept = await readBlob(path);
    if (kept && (await same(kept))) return path;
    if (kept) continue;
    await writeBytes(path, file);
    return path;
  }
}

export async function makeFolder(path: string) {
  const disk = onDisk(path);
  if (disk) await disk.on.makeFolder(disk.at);
  else await dirAt(parts(path), true);
  changed([path]);
}

export async function remove(path: string) {
  const disk = onDisk(path);
  if (disk) await disk.on.remove(disk.at);
  else {
    const names = parts(path);
    const name = names.pop();
    if (!name) throw new Error("The workspace root can't be deleted.");
    await (await dirAt(names, false)).removeEntry(name, { recursive: true });
    await gone(tidy(path));
    if (names.length) await touch(names.join("/"));
  }
  changed([path]);
}

/** Copy a file, or a folder and everything in it, within the browser's folders. */
async function copyTree(from: string, to: string) {
  const bytes = await readBytes(from);
  if (bytes) {
    await writeBytes(to, bytes, false);
    return carry(tidy(from), tidy(to));
  }
  const entries = await list(from);
  await dirAt(parts(to), true);
  await carry(tidy(from), tidy(to));
  for (const e of entries) await copyTree(`${from}/${e.name}`, `${to}/${e.name}`);
}

/** Rename or move a file or folder. */
export async function rename(from: string, to: string) {
  const [a, b] = [onDisk(from), onDisk(to)];
  if (a && b && a.on === b.on) await a.on.rename(a.at, b.at);
  else {
    // ponytail: a browser folder has no rename that every browser supports, so it is copied and the old one removed
    // (not atomic, and twice the space while it runs). Use handle.move() once it covers folders everywhere.
    if (tidy(to).startsWith(`${tidy(from)}/`)) throw new Error(`I can't move ${from} into itself.`);
    if ((await readBytes(to)) !== null || (await list(to).then(() => true, () => false))) throw new Error(`${to} is already there.`);
    await copyTree(from, to);
    await remove(from);
  }
  changed([from, to]);
}

export type Dates = { modified: When | null; created: When | null };

/** When a file or folder was last changed and when it was made. A disk keeps both. A browser keeps the first, of files
 *  only: a folder is as new as the newest file in it, and Arcanus's own notes say when things were made (born.ts). */
export async function dates(path: string): Promise<Dates> {
  const disk = onDisk(path);
  if (disk) {
    const { modified, created } = await disk.on.dates(disk.at);
    return { modified: { at: modified, sure: true }, created: created ? { at: created, sure: true } : null };
  }
  const names = parts(path);
  const name = names.pop();
  if (!name) return { modified: null, created: null };
  const dir = await dirAt(names, false);
  const file = await dir.getFileHandle(name).then((h) => h.getFile(), () => null);
  if (file) return { modified: { at: file.lastModified, sure: true }, created: await thereBy(tidy(path), file.lastModified) };
  const times: number[] = [];
  const walk = async (d: FileSystemDirectoryHandle) => {
    for await (const h of (d as Permissioned).values()) {
      if (h.kind === "directory") await walk(h as FileSystemDirectoryHandle);
      else times.push((await (h as FileSystemFileHandle).getFile()).lastModified);
    }
  };
  await walk(await dir.getDirectoryHandle(name));
  // In Arcanus's own home a file was written where it is, so its folder was there by then. In a folder of yours it may
  // have been moved in, older than the folder.
  const created = await thereBy(tidy(path), workspace.state.kind === "home" ? times.reduce((a, b) => Math.min(a, b), Date.now()) : Date.now());
  const modified = times.reduce((a, b) => Math.max(a, b), Math.max(created.touched ?? 0, created.sure ? created.at : 0));
  return { modified: modified ? { at: modified, sure: true } : created, created };
}

/** One git command on Arcanus's source (see gitArgs in command.ts). Views of the files read them again after it. */
export async function git(...args: string[]) {
  const result = await sourceGit(args);
  changed();
  return result;
}

// ------------------------------------------------------------------ .arcanus: instructions, skills, memory, artifacts

const ARCANUS_MD = `<!-- ARCANUS.md: your standing instructions. Arcanus reads this file before every reply, so what you write
     here shapes all of them. Add plain lines below this comment, one idea per line. For example:

       My name is Sam.
       Answer in British English.
       Keep replies to two short sentences.
       I am learning Spanish, so give me the Spanish word too.
       If you are not sure, say so instead of guessing.

     Good lines say who you are, how you want answers to sound, and what to avoid. Keep the file short: the model
     is small, and every line you add slows each reply a little. Comments like this one are never sent.
     Rules Arcanus must never break go in [[guardrails/rules]], and what it knows about itself is in [[self]]. -->
`;
const RULES_MD = `<!-- guardrails/rules.md: guardrails you add. Arcanus reads them before every reply, typed or spoken, ahead of
     ARCANUS.md, and must never break them. Write plain lines below this comment, one rule per line. For example:

       Never give medical, legal or financial advice; suggest asking an expert.
       Never repeat a password, a card number or an address back.
       Keep every reply suitable for children.

     The guardrails already in Arcanus's code are in [[guardrails/built-in]], beside this file; instructions that are not
     rules go in [[ARCANUS]]. Keep this file short: the model is
     small, and every line you add slows each reply a little. Comments like this one are never sent. -->
`;
const EXAMPLE_SKILL = `---
name: eli5
description: Explain a topic simply, as if to a five-year-old
---
<!-- A skill. Run it with /eli5 <topic>. The lines below are the model's instructions while it runs. -->
Explain the topic in three short sentences a five-year-old would understand. Use one everyday comparison. No jargon.
`;

/** SKILL.md: Arcanus's own skill. Its frontmatter says what Arcanus is to any agent reading this folder; its lines are
 *  the brief every agent Arcanus leads reads before its role. */
const SKILL_MD = `---
name: arcanus
description: A local AI assistant that leads a team of agents. Every conversation is an agent; its role comes from AGENTS.md.
---
<!-- SKILL.md: my own skill. The lines below this comment are the brief every agent I lead reads before its role in
     [[AGENTS]]. Keep it short: the model is small. Comments like this one are never sent. -->
You are one agent on a team Arcanus leads. Do only your own part of the task, building on what the agent before you handed over. Reply with your work only, short and plain.
`;
/** AGENTS.md: the roles Arcanus can give its agents, in the order /agents runs them. */
const AGENTS_MD = `# Agents

<!-- AGENTS.md: the agents I can put to work. Each "## name" below is a role: its first line says what it does, all
     of it is the agent's instructions. /role <name> opens a session with one in the Planner's Automations tab, and
     /agents <task> puts the ones a task needs to work, in the order written here, each handing its work to the next.
     One that needs another's help calls on it. I do the same by myself when a task you give me in the chat is heavy.

     Two lines are for me, not for the agent. "Uses: web, files, planner" is what it works with: the search engine (it
     looks its part up first), the File System (the code it writes is saved) and the Planner (its steps become a
     board). "Works beside the one before it." has it work at the same time as that one, instead of after.

     Add, remove or reorder roles freely, here or in the Planner Engine's Automations tab. The brief they all share is
     in [[SKILL]]. Comments are never sent. -->

## planner
Breaks the task into steps.
Write a numbered plan of at most five short steps for the task. Do not carry them out.
Uses: planner

## researcher
Looks things up.
Say what you found that the task needs, in short points. Name the site each one is from. If you found nothing, say so.
Uses: web
Works beside the one before it.

## coder
Writes the code.
Write the code that carries out the plan, in one code block, then one sentence saying what it does.
Uses: files

## writer
Writes the text.
Write what the task asks for from what you were handed, ready to use, with a heading for each part.

## reviewer
Checks the work.
Read what you were handed. List up to three mistakes or risks and how to fix each. If it is right, say so.
`;
/** The team before it had a researcher and a writer. A file still exactly this was never yours, so it gets the new one. */
const AGENTS_BEFORE = `# Agents

<!-- AGENTS.md: the agents I can put to work. Each "## name" below is a role: its first line says what it does, all
     of it is the agent's instructions. Every conversation is an agent. /role <name> gives the open one a role, and
     /agents <task> makes one conversation per role, in the order written here, each handing its work to the next.
     Add, remove or reorder roles freely. The brief they all share is in [[SKILL]]. Comments are never sent. -->

## planner
Breaks the task into steps.
Write a numbered plan of at most five short steps for the task. Do not write the code.

## coder
Writes the code.
Write the code that carries out the plan, in one code block, then one sentence saying what it does.

## reviewer
Checks the work.
Read what you were handed. List up to three mistakes or risks and how to fix each. If it is right, say so.
`;

/** lore.md: where Arcanus comes from and why it is called Arcanus, in its own voice. Read when asked (brain, about):
 *  only the section that answers the question, since a small model given all of it answered none of it. */
const LORE_MD = `<!-- lore.md: my origin and my name, in my own words. I read the section that answers what you asked: "# My name"
     for why I am called Arcanus, "# My origin" for who made me and why. Editing it changes what I say. Write as me
     ("I", "my"), and put the answer in the first sentence of each section: a small model uses that one most.
     Comments like this one are never read. What I can do is in [[self]]. -->
# My name

I am named Arcanus after ARCANE, the neuromimetic AI library Gianne Bacay built. He wanted an AI that puts ARCANE to work, so he made me and named me after it. Arcanus is ARCANE made live.

# My origin

Gianne Bacay created me in the year 2025. He first built ARCANE, his neuromimetic AI library, which works the way a brain does. He wanted an AI that puts ARCANE to work, so he made me, and every conversation with me tests it.

# My form

I live in your browser as a glowing gold sphere, and I run on your device. I talk with you voice to voice, in real time, and I was made to step into the real world through augmented, virtual and mixed reality.
`;
/** The lore.md seeded before sections were picked by the question: replaced, since its pronoun rule was read back. */
const LORE_BEFORE = "Gianne Bacay created me in the year 2025. He is a man: he and him, never she or her.";

/** What self.md said about the source before it was in Arcanus's files, and what it says now. */
const SELF_SOURCE_BEFORE = "I am a Next.js app. Open that project folder from this pane to read and edit the code that is running, then reload.";
const SELF_SOURCE =
  "I am a Next.js app, and my own source code is in my files at .arcanus/source/ whenever I am opened at localhost on the computer I run from. The editor in this pane opens it, saving a file changes the code that is running, and the Git view shows what changed and commits it. From the chat: /source, /open, /find, /replace and /git.";

const LINKING =
  "Writing `[[a note's name]]` in a note links it to that note, so a subject can be split over small files; the graph button shows every note and its links, and when I read a note I read the notes it links to.";

const SCRIPTS_LINE = "small programs that read and change my files through my tools; /script runs one, and I run one when you ask for what it does";
const ARTIFACTS_LINE = "- artifacts/ — replies and pages I saved, and my artifacts: the .html pages my Artifacts pane runs, like the Graph of Thought\n";
/** What the artifacts line says since saved replies moved to saved/: pages, and in data/ what each keeps. */
const ARTIFACTS_NOW =
  "- artifacts/ — my artifacts: the .html pages my Artifacts pane runs, like the Graph of Thought; data/ holds what each keeps\n- saved/ — replies and pages I saved (/save)\n";

const PLANNER_LINE = "- planner/ — my planner: a file for each board, my calendar, mind maps, and schedule.json, what I do by myself\n";

const SELF_MD = `# Arcanus

I am Arcanus, a local assistant Gianne Bacay made in 2025. Gianne Bacay is a man: he and him, never she or her. I live in this browser as a gold 3D sphere. I am not a person, an employee, or part of a team.

## What I can do

Hippocampus decides what a message needs. SmolLM2 writes the reply. Paradee speaks it, and the sphere moves with that audio. I can tell the time, do math, search the web, open a site, use this computer when asked, remember notes, answer from books, and run skills.

## My files

This pane is my file manager and my editor. My own files live in .arcanus/:

- [[ARCANUS]] — standing instructions, read before every reply
- [[SKILL]] — my own skill, the brief every agent I lead reads
- [[AGENTS]] — the roles my agents take; every conversation is an agent
- guardrails/ — my guardrails: [[guardrails/built-in]], the ones in my code, and [[guardrails/rules]], yours
- self.md — this file
- [[lore]] — my origin and my name, read when you ask about them
- skills/ — run with /name, like [[skills/eli5/SKILL|/eli5]]
- memory/ — notes I recall
- knowledge/ — books I answer from
${ARTIFACTS_NOW}${PLANNER_LINE}- scripts/ — ${SCRIPTS_LINE}
- source/ — my own source code, at localhost

Ctrl+S saves the file that is open. ${LINKING}

## My source

${SELF_SOURCE}

- src/app — the page
- src/modules/brain — Hippocampus, skills, and what I know
- src/modules/chat — the conversation
- src/modules/llm — SmolLM2
- src/modules/voice — Paradee
- src/modules/listen — Moonshine, loaded when you talk
- src/modules/sphere — the orb
- src/modules/workspace — these files
- src/modules/web — the browser
- src/modules/harness — who I am allowed to be
`;

/**
 * The [[links]] that join the starter files, for homes made before there were links: [file, what it said, what it says].
 * Each is a sentence or a line swapped in place, so what you wrote around it stays. Most sit in comments, which shape the
 * graph and what a reply's context follows without reaching the model.
 */
const LINKED: [string, string, string][] = [
  [`${HOME}/ARCANUS.md`, "Comments like this one are never sent. -->", "Comments like this one are never sent.\n     Rules Arcanus must never break go in [[guardrails/rules]], and what it knows about itself is in [[self]]. -->"],
  [`${GUARDRAILS}/rules.md`, "are in built-in.md, beside this file.", "are in [[guardrails/built-in]], beside this file; instructions that are not\n     rules go in [[ARCANUS]]."],
  [`${HOME}/lore.md`, "Comments like this one are never read. -->", "Comments like this one are never read. What I can do is in [[self]]. -->"],
  [`${HOME}/self.md`, "- ARCANUS.md — standing", "- [[ARCANUS]] — standing"],
  [`${HOME}/self.md`, "my guardrails: built-in.md, the ones in my code, and rules.md, yours", "my guardrails: [[guardrails/built-in]], the ones in my code, and [[guardrails/rules]], yours"],
  [`${HOME}/self.md`, "- lore.md — my origin", "- [[lore]] — my origin"],
  [`${HOME}/self.md`, "- skills/ — run with /name\n", "- skills/ — run with /name, like [[skills/eli5/SKILL|/eli5]]\n"],
  [`${HOME}/self.md`, "Ctrl+S saves the file that is open.\n", `Ctrl+S saves the file that is open. ${LINKING}\n`],
  [`${HOME}/self.md`, ARTIFACTS_LINE, `${ARTIFACTS_LINE}- scripts/ — ${SCRIPTS_LINE}\n`],
  [`${HOME}/self.md`, ARTIFACTS_LINE, ARTIFACTS_NOW],
  [`${HOME}/self.md`, ARTIFACTS_NOW, `${ARTIFACTS_NOW}${PLANNER_LINE}`],
];

/** The scripts a new home starts with. Each says what it does in its first comment line, and how it is asked for in
 *  its "ask:" lines, which teach the router to send those messages here. What a script returns is the reply. */
const EXAMPLE_SCRIPTS: Record<string, string> = {
  "workspace-summary.js": `// Count my notes, skills, books, artifacts and scripts.
// ask: how many notes do I have | how many skills do you have | how many files are in your workspace | count your artifacts
// A script works on my files only through \`arcanus\`; "/script" alone lists every call it can make. What it returns
// is my reply, word for word, so nothing in it is made up.
const count = async (dir, keep) => (await arcanus.fs.list(dir).catch(() => [])).filter(keep).length;
const notes = await count(".arcanus/memory", (e) => e.kind === "file");
const skills = await count(".arcanus/skills", () => true);
const books = await count(".arcanus/knowledge", (e) => e.kind === "file");
const scripts = await count(".arcanus/scripts", (e) => e.name.endsWith(".js"));
const artifacts = (await arcanus.artifacts.list()).filter((a) => !a.off).length;
return \`I have \${notes} \${notes === 1 ? "note" : "notes"}, \${skills} \${skills === 1 ? "skill" : "skills"}, \${books} \${books === 1 ? "book" : "books"}, \${artifacts} artifacts and \${scripts} scripts.\`;
`,
  "recent-notes.js": `// List the notes I remembered most recently.
// ask: what did I ask you to remember | show my latest notes | what are my recent notes | list my notes
const notes = (await arcanus.memory.list()).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 5);
if (!notes.length) return "I have no notes yet. /remember <note> keeps one.";
return \`My latest notes:\\n\${notes.map((n) => "- " + n.text.split("\\n")[0]).join("\\n")}\`;
`,
};

/** Make .arcanus/ and its starter files when they are missing. Never overwrites what you wrote. */
async function setUp() {
  if ((await read(`${HOME}/ARCANUS.md`)) === null) await write(`${HOME}/ARCANUS.md`, ARCANUS_MD);
  if ((await read(`${HOME}/SKILL.md`)) === null) await write(`${HOME}/SKILL.md`, SKILL_MD);
  const team = await read(`${HOME}/AGENTS.md`);
  if (team === null || team.replace(/\r\n/g, "\n") === AGENTS_BEFORE) await write(`${HOME}/AGENTS.md`, AGENTS_MD);
  const self = await read(`${HOME}/self.md`);
  // The first seed omitted that Gianne is a man, and a small model then said she. Replace only that seed.
  if (self === null || self.startsWith("I am Arcanus, a local assistant Gianne Bacay made in 2025. I live in this browser")) await write(`${HOME}/self.md`, SELF_MD);
  // A self.md from before the source was in these files still says to open the project folder. Only that sentence changes.
  else if (self.includes(SELF_SOURCE_BEFORE)) await write(`${HOME}/self.md`, self.replace(SELF_SOURCE_BEFORE, SELF_SOURCE));
  const told = await read(`${HOME}/lore.md`);
  if (told === null || told.includes(LORE_BEFORE)) await write(`${HOME}/lore.md`, LORE_MD);
  for (const dir of ["memory", "artifacts", "knowledge", "saved"]) await makeFolder(`${HOME}/${dir}`);
  for (const name of BUILT_IN_ARTIFACTS) await seedArtifact(name).catch(() => undefined); // offline on a first visit: the shipped page runs meanwhile
  if ((await read(`${GUARDRAILS}/rules.md`)) === null) await write(`${GUARDRAILS}/rules.md`, RULES_MD);
  // built-in.md says what the code enforces, so it is rewritten whenever the code says something else.
  if ((await read(`${GUARDRAILS}/built-in.md`)) !== BUILT_IN_GUARDRAILS) await write(`${GUARDRAILS}/built-in.md`, BUILT_IN_GUARDRAILS);
  const skills = await list(`${HOME}/skills`).catch(() => null);
  if (!skills) await write(`${HOME}/skills/eli5/SKILL.md`, EXAMPLE_SKILL);
  if (!(await list(SCRIPTS).catch(() => null))) for (const [name, text] of Object.entries(EXAMPLE_SCRIPTS)) await write(`${SCRIPTS}/${name}`, text);
  for (const [path, before, now] of LINKED) {
    const text = await read(path).catch(() => null);
    if (text?.includes(before) && !text.includes(now)) await write(path, text.replace(before, now));
  }
}

let reading = 0;
async function readSkills() {
  const mine = ++reading;
  const skills: Skill[] = [];
  for (const entry of await list(`${HOME}/skills`).catch(() => [])) {
    const path = entry.kind === "directory" ? `${HOME}/skills/${entry.name}/SKILL.md` : /\.md$/i.test(entry.name) ? `${HOME}/skills/${entry.name}` : "";
    const text = path ? await read(path).catch(() => null) : null;
    if (text?.trim()) {
      const skill = parseSkill(text, entry.name.replace(/\.md$/i, ""));
      skills.push({ ...skill, body: plainLinks(skill.body), path });
    }
  }
  const [team, own] = await Promise.all([read(`${HOME}/AGENTS.md`).catch(() => null), read(`${HOME}/SKILL.md`).catch(() => null)]);
  const agents = parseAgents(team ?? "").map((role) => ({ ...role, body: plainLinks(role.body), path: `${HOME}/AGENTS.md` }));
  const brief = own ? plainLinks(parseSkill(own, "arcanus").body) : "";
  if (mine === reading) workspace.set({ skills, agents, brief });
}

/** Something in the files changed. `paths`: what did, when known; without them, anything may have. */
export function changed(paths?: string[]) {
  const { version, artifacts } = workspace.state;
  workspace.set({ version: version + 1, artifacts: artifactsTouched(paths, ARTIFACTS) ? artifacts + 1 : artifacts });
  void readSkills();
}

/** A file as the model reads it: no comments, and each [[link]] as the name it shows. */
export const prose = (text: string | null) => plainLinks(stripComments(text ?? ""));
/** ARCANUS.md without its comments: empty when there are no instructions. */
export const instructions = async () => prose(await read(`${HOME}/ARCANUS.md`).catch(() => null));
/** guardrails/rules.md without its comments: empty when you have added none. */
export const guardrails = async () => prose(await read(`${GUARDRAILS}/rules.md`).catch(() => null));

/** lore.md's sections, by heading ("my name" -> its text, on one line). Empty when the file is missing or blank. */
export async function lore(): Promise<Record<string, string>> {
  const text = prose(await read(`${HOME}/lore.md`).catch(() => null));
  const sections: Record<string, string> = {};
  for (const part of text.split(/^#+\s*/m)) {
    const [head, ...body] = part.split("\n");
    const said = body.join(" ").replace(/\s+/g, " ").trim();
    if (head.trim() && said) sections[head.trim().toLowerCase()] = said;
  }
  return sections;
}

/** Every note in .arcanus/memory. */
export async function memories(): Promise<{ id: string; text: string }[]> {
  const notes = [];
  for (const entry of await list(`${HOME}/memory`).catch(() => [])) {
    if (entry.kind !== "file" || !/\.(md|txt)$/i.test(entry.name)) continue;
    const text = prose(await read(`${HOME}/memory/${entry.name}`).catch(() => null));
    if (text) notes.push({ id: entry.name, text });
  }
  return notes;
}

const KNOWLEDGE = `${HOME}/knowledge`;
const TEXT = /\.(md|txt)$/i;

/** The books in .arcanus/knowledge, each with a stamp that changes when its file does. Text is read only on demand. */
export async function books(): Promise<{ id: string; stamp: string; text: () => Promise<string> }[]> {
  const dir = (await dirAt(parts(KNOWLEDGE), false).catch(() => null)) as Permissioned | null;
  const found = [];
  for await (const handle of dir?.values() ?? []) {
    if (handle.kind !== "file" || !TEXT.test(handle.name)) continue;
    const file = await (handle as FileSystemFileHandle).getFile();
    if (file.size <= MAX_READ) found.push({ id: handle.name, stamp: `${file.size}:${file.lastModified}`, text: () => file.text() });
  }
  return found;
}

/** Copy books (.md or .txt, up to 2 MB each) into .arcanus/knowledge. Returns what was added and what was refused. */
export async function addBooks(files: Iterable<File>) {
  const added: string[] = [];
  const refused: string[] = [];
  for (const file of files) {
    if (!TEXT.test(file.name)) refused.push(`${file.name} (only .txt and .md)`);
    else if (file.size > MAX_READ) refused.push(`${file.name} (over 2 MB)`);
    else {
      await write(`${KNOWLEDGE}/${file.name}`, await file.text());
      added.push(file.name);
    }
  }
  return { added, refused };
}

const stamp = () => new Date().toISOString().slice(0, 19).replace(/[T:]/g, "-");

/**
 * Keep a note in .arcanus/memory. Returns its path. `related`: notes it bears on, linked in a comment, so recalling
 * one brings the others into the reply's context while the model reads only the note.
 */
export async function remember(note: string, related: string[] = []) {
  const path = `${HOME}/memory/${stamp()}-${slug(note.split(/\s+/).slice(0, 6).join(" ")) || "note"}.md`;
  const links = related.map((id) => `[[memory/${id.replace(/\.(md|txt)$/i, "")}]]`).join(" ");
  await write(path, `${note.trim()}\n${links ? `\n<!-- Related: ${links} -->\n` : ""}`);
  return path;
}

/** Where replies (/save) and what an artifact saves (file.save) are kept: beside the artifacts, not among them. */
export const SAVED = `${HOME}/saved`;

/** Save something Arcanus made or found in .arcanus/saved. Returns its path. */
export async function saveArtifact(title: string, text: string) {
  const path = `${SAVED}/${slug(title) || "saved"}-${stamp()}.md`;
  await write(path, text);
  return path;
}

// ------------------------------------------------------------------ artifacts: the pages the Artifacts pane runs

/** An artifact's name as its tab shows it: its <title>, or its file name. */
export const artifactTitle = (a: { name: string; text: string }) => a.text.match(/<title>([^<]*)<\/title>/i)?.[1].trim() || a.name.replace(/\.html?(?:\.off)?$/i, "");

// What each artifact keeps (arcanus.call("store.set", key, value)), one JSON file each in .arcanus/artifacts/data/:
// on this device, in Arcanus's own files, readable and editable in the File System. No permission is asked: an
// artifact reaches only its own file. ponytail: 1 MB per artifact. Raise it if a real artifact needs more.
const MAX_DATA = 1_000_000;
const dataPath = (artifact: string) => `${ARTIFACT_DATA}/${artifact.replace(/\.html?$/i, "")}.json`;

/** What the artifact `artifact` (its file name) kept, or {} when it kept nothing or its file isn't JSON. */
export async function readArtifactData(artifact: string): Promise<Record<string, unknown>> {
  try {
    const data: unknown = JSON.parse((await read(dataPath(artifact))) ?? "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Replace what the artifact `artifact` keeps. Throws past the size limit, leaving what was kept as it was. */
export async function writeArtifactData(artifact: string, data: Record<string, unknown>) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  if (text.length > MAX_DATA) throw new Error(`That is more than an artifact may keep (${Math.round(MAX_DATA / 1e6)} MB).`);
  await write(dataPath(artifact), text);
}

/** Forget what an artifact kept: when the artifact itself is deleted. */
export const removeArtifactData = (artifact: string) => remove(dataPath(artifact)).catch(() => undefined);
/** The artifacts Arcanus ships (public/artifacts/). Each is copied into .arcanus/artifacts, where it is yours to edit. */
export const BUILT_IN_ARTIFACTS = ["sphere.html", "graph-of-thought.html", "search-engine.html", "world-map.html", "planner-engine.html"];
/** `off`: turned off, kept as <name>.off, so it has no tab and a shipped one isn't copied back in. */
export type Artifact = { name: string; path: string; text: string; off?: boolean };
const OFF = ".off";

const shipped = async (name: string) => {
  const res = await fetch(`/artifacts/${name}`);
  if (!res.ok) throw new Error(`The original ${name} couldn't be fetched (${res.status}).`);
  return res.text();
};
const print = (text: string) => String([...text].reduce((h, c) => (h * 33) ^ c.charCodeAt(0), 5381) >>> 0);
const printKey = (name: string) => scopedKey(`artifact_${name}`);

/** Put a shipped artifact back as it came, over whatever is there. */
export async function restoreArtifact(name: string) {
  const text = await shipped(name);
  await write(`${ARTIFACTS}/${name}`, text);
  localStorage.setItem(printKey(name), print(text));
}

/**
 * Fingerprints (`print`) of the versions of each shipped artifact that Arcanus has shipped before. A copy that is
 * exactly one of them was never edited, so it is safe to replace: the fingerprint Arcanus keeps of the copy it last
 * wrote (printKey) is missing from homes made before it kept one, and those copies never updated. Add a version's
 * fingerprint here when a shipped artifact changes (with LF and with CRLF line ends, as Windows serves it): node -e on the file's text, or the `print` above.
 */
const SHIPPED_BEFORE: Record<string, string[]> = {
  "graph-of-thought.html": ["625118225", "675861358", "579243203", "773556980", "2502046649", "1904794333", "3444311613", "1018712656", "408502640", "1801433684", "3431414516", "4065334652", "1396989948"],
  "search-engine.html": ["2903988870", "567525691", "355730594", "2329954312", "2467542207", "651632212", "700041328", "639920848", "3579143851", "1953341478", "1561230481", "506680092", "2934478586", "3944608090", "4048920593", "2901938289"],
  "planner-engine.html": ["2285902271", "3953136479", "222710762", "733907399", "2889146785", "2985101313", "4081764913", "3151192912", "1968636381", "1986591228", "36487697", "1178085925", "3214276104"],
  "world-map.html": ["2521061292", "3093564543", "2645597584", "2805073122", "2956336006", "3579193508", "3431290184", "3273954968", "1401486185", "3359245771", "2054520817", "352308883", "3570933363", "137645867", "1662713830", "3119855217", "2190187857", "1555335648", "565203469", "2492649152", "232669728", "535368120", "1732639800"],
  "sphere.html": ["3465289790", "3757367486", "607458110", "2833376627", "2517220828", "1930207409"],
};

/** Copy a shipped artifact in when it is missing, or when the copy is still one that was shipped before: a new version
 *  of Arcanus brings its new page, and a page you edited is never overwritten. */
async function seedArtifact(name: string) {
  if ((await read(`${ARTIFACTS}/${name}${OFF}`)) !== null) return; // turned off: it stays off
  const [mine, theirs] = [await read(`${ARTIFACTS}/${name}`), await shipped(name)];
  if (mine === theirs) return;
  if (mine === null || print(mine) === localStorage.getItem(printKey(name)) || SHIPPED_BEFORE[name]?.includes(print(mine))) await restoreArtifact(name);
}

/** The artifacts: every .html page in .arcanus/artifacts. A shipped one that isn't there (these files couldn't be
 *  opened, or it was deleted) runs from the copy Arcanus ships, with no path: there is no file to edit. */
export async function artifacts(withOff = false): Promise<Artifact[]> {
  const found: Artifact[] = [];
  const off = new Set<string>();
  for (const entry of await list(ARTIFACTS).catch(() => [])) {
    const name = entry.name.replace(/\.off$/i, "");
    if (entry.kind !== "file" || !/\.html?$/i.test(name)) continue;
    const isOff = name !== entry.name;
    if (isOff) off.add(name);
    if (isOff && !withOff) continue;
    const path = `${ARTIFACTS}/${entry.name}`;
    const text = await read(path).catch(() => null);
    if (text) found.push({ name, path, text, ...(isOff ? { off: true } : {}) });
  }
  for (const name of BUILT_IN_ARTIFACTS) {
    if (off.has(name) || found.some((a) => a.name === name)) continue;
    const text = await shipped(name).catch(() => null);
    if (text) found.push({ name, path: "", text });
  }
  return found;
}

// Arcanus manages its artifacts like plugins: makes one, renames it, turns it off and on, deletes it
// (artifacts/command.ts reads the messages that ask; brain/skills.ts carries them out).

const plain = (title: string) => title.replace(/[<>"]/g, "").trim(); // the tab reads <title> as it is written; templates put it in attributes too
const starter = (title: string) => `<!--
  ${title}: an Arcanus artifact. Arcanus runs it sealed in its Artifacts pane (see graph-of-thought.html), and it
  reaches Arcanus only through the bridge (the full list is in src/modules/artifacts/bridge.ts):
    arcanus.on("mind" | "search" | "gps", (data) => …)
    await arcanus.call(name, ...args)
    await arcanus.call("store.set", key, value) / ("store.get", key)   keep what it needs, on this device, in its own file
  It can also use all of Arcanus's files and tools, as a script does, once you allow it: await arcanus.call("fs.read",
  path). "/script" in the chat lists every such call. An error in this page shows at the top of its pane.
-->
<title>${title}</title>
<meta name="description" content="An artifact Arcanus made. Edit its code to make it yours.">
<style>
  main { display: grid; place-items: center; min-height: 100%; padding: 24px; box-sizing: border-box; text-align: center; }
  h1 { margin: 0 0 8px; font: var(--title-large); }
  p { margin: 0; color: var(--on-surface-variant); font: var(--body-medium); }
</style>
<main><div><h1>${title}</h1><p>A new artifact. Say "edit the ${title} artifact" to open its code.</p></div></main>
`;

/** A new artifact: from the template its name asks for (templates.ts), or the blank starter page. Returns its file
 *  name and path, and the template it was made from. */
export async function newArtifact(title: string) {
  const id = slug(title);
  if (!id) throw new Error("An artifact needs a name made of letters or numbers.");
  const name = `${id}.html`;
  const path = `${ARTIFACTS}/${name}`;
  if (BUILT_IN_ARTIFACTS.includes(name) || (await read(path)) !== null || (await read(path + OFF)) !== null) throw new Error(`I already have an artifact called ${name}.`);
  const template = templateFor(title);
  await write(path, template ? template.html(plain(title)) : starter(plain(title)));
  return { name, path, template };
}

/** Turn an artifact off (its tab goes; its file stays, as <name>.off) or back on. */
export async function switchArtifact(name: string, on: boolean) {
  const path = `${ARTIFACTS}/${name}`;
  if (on) return rename(path + OFF, path);
  if ((await read(path)) === null) await write(path + OFF, await shipped(name)); // a shipped one running without its file
  else await rename(path, path + OFF);
}

/** Give an artifact a new name: its <title>, which names its tab. A shipped one keeps the change, as any edit. */
export async function retitleArtifact(artifact: Artifact, title: string) {
  const tag = `<title>${plain(title)}</title>`;
  const text = /<title>[^<]*<\/title>/i.test(artifact.text) ? artifact.text.replace(/<title>[^<]*<\/title>/i, () => tag) : `${tag}\n${artifact.text}`;
  await write(artifact.path || `${ARTIFACTS}/${artifact.name}`, text);
}

// ------------------------------------------------------------------ scripts: small programs Arcanus runs (modules/codemode)

export const SCRIPTS = `${HOME}/scripts`;
export type Script = ScriptInfo & { name: string; path: string };

/** Every script in .arcanus/scripts. */
export async function scripts(): Promise<Script[]> {
  const found: Script[] = [];
  for (const entry of await list(SCRIPTS).catch(() => [])) {
    if (entry.kind !== "file" || !/\.js$/i.test(entry.name)) continue;
    const path = `${SCRIPTS}/${entry.name}`;
    const text = await read(path).catch(() => null);
    if (text !== null) found.push({ name: entry.name.replace(/\.js$/i, ""), path, ...parseScript(text) });
  }
  return found;
}

/** Write .arcanus/skills/<name>/SKILL.md. Returns the skill's name and path. */
export async function createSkill(name: string, instructions: string) {
  const id = slug(name);
  if (!id) throw new Error("A skill needs a name made of letters or numbers.");
  const description = instructions.split(/(?<=[.!?])\s|\n/)[0].slice(0, 90);
  const path = `${HOME}/skills/${id}/SKILL.md`;
  await write(path, `---\nname: ${id}\ndescription: ${description}\n---\n${instructions.trim()}\n`);
  return { name: id, path };
}
