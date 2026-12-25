"use client";

// Arcanus opening, making, renaming and deleting files and folders when a message asks ("open my downloads", "create a
// folder named Hello World", "rename it to Projects", "write a python script that …"): in its root folder, .arcanus (the Graph Engine maps it),
// unless a place is named; asking before it deletes, or first writes to a folder elsewhere on this computer; and always
// saying where it is. Done here, not by the language model, which only writes the code.
import { awaitReply, codeBlock, codeName, forgetMade, lastMade, lastShown, noteMade, noteShown, OWN_APP, PC, runnable, type MakeCommand } from "./command";
import { go } from "@/modules/web";
import { expand, GUARDRAILS, HOME, list, makeFolder, onDisk, ready, remove, rename, SOURCE, workspace, write } from "./fs";
import { closeTab, ide, openDir, openFile } from "./ide";
import { fileSystem } from "./notes";
import { findOnPc } from "./pcfind";
import { connectSource, knownFolders, source, sourceFiles } from "./source";

/** `launch`: a document on This PC ("C:/…") that only its own app shows, still to be opened there (brain/skills.ts asks
 *  you first). `run`: a file you asked to run, found or just saved, still to be run (run.ts runAsked). `missing`: what wasn't among my files, for the search engine to look for on the whole computer. */
export type Made = { label: string; reply: string; results?: string[]; launch?: string; run?: string; missing?: { name: string; what: "file" | "folder" | ""; place: string } };
type What = "folder" | "file" | "";
type Want = { folder: boolean; name: string; content: string; run?: true; /** Kept, and not opened: an agent saves it while you are elsewhere. */ behind?: boolean };

/** A change asked about and not yet made: `to` is the new path, or "" to delete. */
type Change = { path: string; to: string };
let held: (Want & { base: string }) | Change | { runs: string } | null = null; // asked "Shall I …?"
let placing: Want | null = null; // asked "Which folder?"
const allowed = new Set<string>(); // the folders on this computer you said yes to writing in, until Arcanus is reloaded

const join = (...parts: string[]) => parts.join("/").split("/").filter(Boolean).join("/");
const dirOf = (path: string) => path.split("/").slice(0, -1).join("/");
/** Where `name` really lands: a name may carry folders of its own, one of them on the disk. */
const target = (base: string, name: string) => expand(join(base, name.replace(/\\/g, "/")));
const nameOf = (path: string) => path.split("/").pop() ?? path;
const entryAt = async (path: string) => (await list(dirOf(path)).catch(() => [])).find((e) => e.name.toLowerCase() === nameOf(path).toLowerCase());

/** Where things go when no place is said: .arcanus, the root the Graph Engine draws. An opened folder is its own root. */
const mine = () => (workspace.state.kind === "home" ? HOME : "");

/** A path as you would read it: the computer's own on This PC, else where it is in my files. `brief`: without saying
 *  whose files, for a question that goes on after it. */
export function located(path: string, brief = false) {
  if (path.startsWith(`${PC}/`)) {
    const at = path.slice(PC.length + 1);
    return at.startsWith("root/") ? at.slice(4) : at.replace(/\//g, "\\");
  }
  if (path === SOURCE || path.startsWith(`${SOURCE}/`)) return `source${path.slice(SOURCE.length)}, my own source code`;
  const { kind, name } = workspace.state;
  if (brief) return `${kind === "folder" ? name : "Arcanus home"}/${path}`;
  return kind === "folder" ? `${name}/${path}, in the folder you opened` : `Arcanus home/${path}, in my own files in this browser`;
}

/** The folder a spoken place is, as a path in my files (inside my root folder). "which": the computer, but no folder of it.
 *  "unreachable": a place on the computer, when this page can't reach its disk. */
async function folderFor(place: string): Promise<{ base: string } | "which" | "unreachable"> {
  const said = place.trim().replace(/^(?:(?:my|the|this)\s+)+/i, "");
  const word = said.replace(/\s+(?:folder|directory)$/i, "");
  const key = word.toLowerCase();
  if (!said || /(?:^|\s)(?:files|file ?system|workspace)$/.test(key)) return { base: mine() };
  if (/^(?:computer|device|pc|laptop|machine|disk|hard drive)$/.test(key)) return "which";
  const drive = word.match(/^(?:drive\s+)?([a-z]:.*)$/i)?.[1];
  const known = key.match(/^(desktop|documents?|downloads?|pictures|music|videos|home)$/)?.[1].replace(/^(document|download)$/, "$1s");
  if (!drive && !known && !word.startsWith("/")) {
    const at = expand(word.replace(/\\/g, "/"));
    return { base: at === HOME || at.startsWith(`${HOME}/`) ? at : join(mine(), at) };
  }
  if (!source.state.available) await connectSource();
  if (!source.state.available) return "unreachable";
  if (drive) return { base: join(PC, drive[0].toUpperCase() + drive.slice(1).replace(/\\/g, "/")) };
  return { base: known ? join(PC, (await knownFolders())[known]) : join(PC, "root", word) };
}

/** The folder on this computer a place means, to search in: "my downloads", "C:\work", or "the Clients folder" by its
 *  name, wherever it is. Throws when there is none. */
export async function pcPlace(place: string, signal?: AbortSignal): Promise<string> {
  const to = await folderFor(place);
  if (to === "unreachable") throw new Error("I can search this computer only when I'm opened at localhost on it.");
  if (typeof to !== "string" && to.base.startsWith(`${PC}/`)) return to.base;
  const name = place.replace(/^(?:(?:my|the|this)\s+)+/i, "").replace(/\s+(?:folder|directory)$/i, "");
  const { hits } = await findOnPc({ query: name, kind: "folder", by: "name" }, undefined, signal);
  if (!hits.length) throw new Error(`I don't see a folder called ${name} on this computer.`);
  return hits[0].path;
}

/** Make it in `base`. Nothing is ever replaced: a file takes the next free name. */
async function createAt({ folder, name, content, run, behind }: Want, base: string): Promise<Made> {
  const path = target(base, name);
  const there = await entryAt(path);
  if (folder) {
    if (there?.kind === "file") return { label: "Not made", reply: `There is already a file called ${there.name} there, so I didn't make the folder.` };
    if (!there) await makeFolder(path);
    noteMade(path);
    openDir(dirOf(path));
    return { label: there ? "Already there" : "Made a folder", reply: there ? `That folder is already there: ${located(path)}.` : `Created the folder ${located(path)}.`, results: [path] };
  }
  const taken = new Set((await list(dirOf(path)).catch(() => [])).map((e) => e.name.toLowerCase()));
  const leaf = nameOf(path), dot = leaf.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [leaf.slice(0, dot), leaf.slice(dot)] : [leaf, ""];
  let free = leaf;
  for (let n = 2; taken.has(free.toLowerCase()); n++) free = `${stem}-${n}${ext}`;
  const file = join(dirOf(path), free);
  await write(file, content);
  if (!behind) await openFile(file, true);
  noteMade(file);
  return { label: "Saved a file", reply: `${free === leaf ? "" : `${leaf} is taken, so I named it ${free}. `}Saved ${located(file)}.`, results: [file], ...(run ? { run: file } : {}) };
}

/** Make `want` at `place`, or ask what has to be asked first. `answered`: you just named the folder when asked. */
async function put(want: Want, place: string, answered: boolean, guard: () => void): Promise<Made> {
  const full = want.name.match(/^([a-z]:[\\/](?:.*[\\/])?|\/(?:.*\/)?)([^\\/]+)$/i); // the name is a whole path
  if (full && !place) [place, want] = [full[1], { ...want, name: full[2] }];
  if (/[<>:"|?*\u0000-\u001f]|(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(want.name)) return { label: "Not a file name", reply: `"${want.name}" can't be a name: leave out < > : " | ? * and "..".` };
  const to = await folderFor(place);
  if (to === "which") {
    placing = want;
    awaitReply("place");
    return { label: "Asked where", reply: "Which folder on this computer? Say Desktop, Documents, Downloads or a path like C:\\Projects, or say your files." };
  }
  if (to === "unreachable") {
    held = { ...want, base: mine() };
    awaitReply("yes");
    return { label: "Can't reach there", reply: `I can't reach ${place} from here: this page only gets my own files, or a folder you open from the File System. Shall I make it in my own files instead?` };
  }
  const at = target(to.base, want.name);
  const disk = onDisk(at);
  if (disk && !answered && !allowed.has(dirOf(at))) {
    held = { ...want, base: to.base };
    awaitReply("yes");
    return { label: "Asked first", reply: `Shall I create ${want.folder ? "the folder " : ""}${located(join(to.base, want.name))}? Say yes or no.` };
  }
  if (disk) allowed.add(dirOf(at));
  guard();
  return createAt(want, to.base);
}

async function whereIs(open: boolean): Promise<Made> {
  const path = lastMade();
  if (!path) return { label: "Nothing made yet", reply: "I haven't made a file or folder since you opened me. What I make goes in my own files, unless you name a place." };
  const there = await entryAt(path);
  if (!there) return { label: "Looked for it", reply: `I made it at ${located(path)}, but it isn't there any more.` };
  if (there.kind === "directory") openDir(open ? path : dirOf(path));
  else await openFile(path);
  return { label: open ? "Opened it" : "Showed where it is", reply: open ? `Opened ${located(path)}.` : `It's at ${located(path)}.`, results: [path] };
}

/** What is never renamed or deleted: my root, my source, my guardrails, This PC and its drives. */
const kept = (path: string) => !path || [HOME, SOURCE, GUARDRAILS, PC].includes(path) || dirOf(path) === PC;

/**
 * The files or folders a name means: the one just made for "", one in the place said, else any in my root folder or at
 * the top of my files (where I made them before). More than one is asked about, never picked.
 */
const fitting = (what: What) => (kind: "file" | "directory") => !what || (what === "file") === (kind === "file");
/** Whether a path is called `name`: by its last part ("the notes file" may be notes.txt), or its last few ("app/page.tsx"). */
function naming(name: string, what: What) {
  const want = name.toLowerCase().replace(/\\/g, "/");
  return (path: string, kind: "file" | "directory") =>
    fitting(what)(kind) &&
    (want.includes("/")
      ? `/${path.toLowerCase()}`.endsWith(`/${want}`)
      : [nameOf(path), kind === "file" ? nameOf(path).replace(/\.[^.]+$/, "") : ""].some((n) => n.toLowerCase() === want));
}
async function find(name: string, what: What, place: string): Promise<string[]> {
  const fits = fitting(what);
  if (!name) {
    const made = lastMade();
    const there = made ? await entryAt(made) : undefined;
    return there && fits(there.kind) ? [made] : [];
  }
  const want = name.toLowerCase();
  const named = naming(name, what);
  const search = async (paths: string[], kind: "file" | "directory") => paths.filter((p) => named(p, kind));
  if (place) {
    const to = await folderFor(place);
    if (typeof to === "string") return [];
    return (await list(to.base).catch(() => [])).filter((e) => named(e.name, e.kind)).map((e) => join(to.base, e.name));
  }
  const { dirs, files } = await fileSystem();
  const top = mine() ? await list("").catch(() => []) : [];
  const loose = top.filter((e) => e.name !== HOME && e.name !== PC && named(e.name, e.kind)).map((e) => e.name);
  const found = [...(await search(dirs, "directory")), ...(await search(files, "file")), ...loose];
  const exact = found.filter((p) => nameOf(p).toLowerCase() === want);
  return exact.length ? exact : found;
}

/** Where else something you ask to open may be, my own files not having it: this computer's own folders, then my source. */
async function elsewhere(name: string, what: What): Promise<string[]> {
  if (!source.state.available) await connectSource();
  if (!source.state.available) return [];
  const named = naming(name, what);
  // ponytail: what is right in Desktop, Documents, Downloads …, not in folders of theirs: name the folder for those.
  const folders = [...new Set(Object.values(await knownFolders()))].map((at) => join(PC, at));
  const near = await Promise.all(folders.map(async (dir) => (await list(dir).catch(() => [])).map((e) => ({ path: join(dir, e.name), kind: e.kind }))));
  const files = await sourceFiles().catch(() => []);
  const dirs = new Set(files.flatMap((f) => f.split("/").slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join("/"))));
  const all = [...near.flat(), ...[...dirs].map((d) => ({ path: `${SOURCE}/${d}`, kind: "directory" as const })), ...files.map((f) => ({ path: `${SOURCE}/${f}`, kind: "file" as const }))];
  return [...new Set(all.filter((e) => named(e.path, e.kind)).map((e) => e.path))];
}

/** What `name` in `place` means, for opening: nothing is changed, so it looks further than `find` does. */
async function seek(name: string, what: What, place: string): Promise<string[] | "unreachable"> {
  if (!place) {
    const mine = await find(name, what, "");
    return mine.length || !name ? mine : elsewhere(name, what);
  }
  const to = await folderFor(place);
  if (typeof to === "string") return to === "which" ? seek(name, what, "") : to;
  // "the Projects folder" may be one of yours outside my own files.
  const bases = !to.base || (await entryAt(to.base)) ? [to.base] : await seek(nameOf(to.base), "folder", "");
  if (typeof bases === "string") return bases;
  const named = naming(name, what);
  return (await Promise.all(bases.map(async (dir) => (await list(dir).catch(() => [])).filter((e) => named(e.name, e.kind)).map((e) => join(dir, e.name))))).flat();
}

/** What my browser shows and my editor can't: the file on this computer's disk opens there. */
const SEEN = /\.(?:pdf|png|jpe?g|gif|webp|avif|svg|ico|mp[34]|webm|wav|ogg)$/i;

/** Open a file or folder: a name, a name in a place, or the place itself. More than one is asked about, never picked. */
export async function openNamed({ name, what, place }: { name: string; what: What; place: string }): Promise<Made> {
  const thing = what || "file or folder";
  let path: string;
  if (!name && place) {
    const to = await folderFor(place);
    if (to === "which" && !source.state.available) await connectSource();
    if (to === "unreachable" || (to === "which" && !source.state.available)) return { label: "Can't reach there", reply: `I can't reach ${place} from here: this page only gets my own files, or a folder you open from the File System.` };
    path = to === "which" ? PC : to.base;
  } else {
    const found = await seek(name, what, place);
    if (found === "unreachable") return { label: "Can't reach there", reply: `I can't reach ${place} from here: this page only gets my own files, or a folder you open from the File System.` };
    if (!found.length) return { label: "Didn't find it", ...(name ? { missing: { name, what, place } } : {}), reply: name ? `I don't see a ${thing} called ${name}${place ? ` in ${place}` : ""}. Say which folder it is in, or its whole path.` : `Which ${thing}? Say open, then its name.` };
    if (found.length > 1) return { label: "Asked which", results: found.slice(0, 6), reply: `There are ${found.length} called ${name}: ${found.slice(0, 4).map((p) => located(p, true)).join("; ")}${found.length > 4 ? ", and more" : ""}. Say which folder it is in.` };
    path = found[0];
  }
  return openAt(path);
}

/** Show the folder a file or folder is in. */
export async function showInFolder(path: string): Promise<Made> {
  if (!(await entryAt(path))) return { label: "Not there", reply: `There is nothing at ${located(path)}.` };
  openDir(dirOf(path));
  ide.set({ selected: path });
  return { label: "Showed where it is", results: [path], reply: `It's at ${located(path)}. Its folder is open in the File System.` };
}

/** Open the file or folder at `path`: text in my editor, what a browser shows in mine, a folder in the File System. */
export async function openAt(path: string): Promise<Made> {
  const entry = path && path !== PC ? await entryAt(path) : undefined;
  if (path && path !== PC && !entry) return { label: "Not there", reply: `There is nothing at ${located(path)}.` };
  if (entry?.kind !== "file") {
    openDir(path);
    return { label: "Opened a folder", results: [path || "/"], reply: `Opened ${path === PC ? "This PC" : path ? located(path) : `${workspace.state.name}, the folder you opened`}.` };
  }
  const disk = SEEN.test(path) ? onDisk(path) : null;
  const pc = onDisk(path)?.pc ? path.slice(PC.length + 1) : "";
  if (pc && OWN_APP.test(path)) return { label: "Opens in its own app", results: [path], launch: pc, reply: `${located(path)} opens in its own app.` };
  if (disk) await go(`${disk.pc ? "disk" : "file"}:${disk.at}`, { tab: "agent" });
  else {
    try {
      await openFile(path);
    } catch (err) {
      if (!pc) throw err;
      // A program, an archive, a film too big to read: never run from its file, so you get its folder.
      await showInFolder(path);
      return { label: "Showed where it is", results: [path], reply: `I can't show ${nameOf(path)} here, so I opened its folder: ${located(dirOf(path))}.` };
    }
  }
  noteShown(path);
  return { label: "Opened a file", results: [path], reply: `Opened ${located(path)}.` };
}

/** Find the file you asked to run. One on this computer that you gave only the name of is asked about first: the one of
 *  that name I happen to find there may not be the one you mean. */
async function toRun({ name, place, which }: Extract<MakeCommand, { kind: "run" }>): Promise<Made> {
  let path = "";
  if (!name) {
    const { active, activeRight, focus } = ide.state;
    path = which === "open" ? (focus ? activeRight : active) || lastShown() : which ? lastShown() : "";
    if (!path) return { label: "Asked which", reply: which === "open" ? "No file is open in my editor. Say run, then the file's name." : "Which file? Say run, then its name." };
  } else {
    const full = name.match(/^([a-z]:[\\/](?:.*[\\/])?|\/(?:.*\/)?)([^\\/]+)$/i); // its whole path was said
    if (full && !place) [place, name] = [full[1], full[2]];
    const found = await seek(name, "file", place);
    if (found === "unreachable") return { label: "Can't reach there", reply: `I can't reach ${place} from here: this page only gets my own files, or a folder you open from the File System.` };
    if (!found.length) return { label: "Didn't find it", missing: { name, what: "file", place }, reply: `I don't see a file called ${name}${place ? ` in ${place}` : ""}.` };
    const runs = found.length > 1 ? found.filter(runnable) : found; // "the hello file": hello.py, not hello.txt
    if (runs.length !== 1) return { label: "Asked which", results: (runs.length ? runs : found).slice(0, 6), reply: `There are ${(runs.length ? runs : found).length} called ${name}: ${(runs.length ? runs : found).slice(0, 4).map((p) => located(p, true)).join("; ")}. Say which folder it is in.` };
    path = runs[0];
  }
  if ((await entryAt(path))?.kind !== "file") return { label: "Not there", reply: `There is no file at ${located(path)}.` };
  if (!runnable(path)) return { label: "Not a program", results: [path], reply: `${nameOf(path)} isn't something I can run. I run programs, like .py, .js, .ts, .sh or .bat files, in my terminal, and open .html pages in my browser.` };
  if (name && !place && onDisk(path)?.pc) {
    held = { runs: path };
    awaitReply("yes");
    return { label: "Asked first", results: [path], reply: `Shall I run ${located(path)}? Say yes or no.` };
  }
  return { label: "Found it", results: [path], run: path, reply: "" };
}

async function apply({ path, to }: Change): Promise<Made> {
  if (!(await entryAt(path))) return { label: "Not there", reply: `${located(path)} isn't there any more.` };
  if (to) {
    await rename(path, to);
    closeTab(path);
    noteMade(to);
    openDir(dirOf(to));
    return { label: "Renamed", reply: `Renamed ${nameOf(path)} to ${nameOf(to)}: ${located(to)}.`, results: [to] };
  }
  await remove(path);
  closeTab(path);
  if (lastMade() === path) forgetMade();
  openDir(dirOf(path));
  return { label: "Deleted", reply: `Deleted ${located(path)}.`, results: [path] };
}

/** Delete (no `to`) or rename what you named. A delete always asks first, as does a rename on the computer's disks. */
async function change(command: Extract<MakeCommand, { kind: "delete" | "rename" }>, guard: () => void): Promise<Made> {
  const { name, what, place } = command;
  const thing = what || "file or folder";
  const found = await find(name, what, place);
  if (!found.length) return { label: "Didn't find it", reply: name ? `I don't see a ${thing} called ${name}.` : `Which ${thing}? Say ${command.kind} the ${what || "folder"} and its name.` };
  if (found.length > 1) return { label: "Asked which", reply: `There are ${found.length} called ${name}: ${found.map((p) => located(p, true)).join("; ")}. Say which folder it is in.` };
  const path = found[0];
  if (kept(path)) return { label: "Kept", reply: `${located(path)} is part of me. I won't ${command.kind} it.` };
  const entry = (await entryAt(path))!;
  let to = "";
  if (command.kind === "rename") {
    noteMade(path); // so "rename it to …" means this one
    if (!command.to) return { label: "Asked the name", reply: `What should I call it? Say rename it to, then the new name.` };
    if (/[<>:"/\\|?*\u0000-\u001f]|^\.{1,2}$/.test(command.to)) return { label: "Not a file name", reply: `"${command.to}" can't be a name: leave out < > : " / \\ | ? * and "..".` };
    // A file renamed without an extension keeps its own.
    const ext = entry.kind === "file" && !command.to.includes(".") ? (entry.name.match(/\.[^.]+$/)?.[0] ?? "") : "";
    to = join(dirOf(path), `${command.to}${ext}`);
    if (to === path) return { label: "Same name", reply: `It's already called ${entry.name}.` };
    const taken = await entryAt(to);
    if (taken && taken.name !== entry.name) return { label: "Not renamed", reply: `There is already a ${taken.kind === "file" ? "file" : "folder"} called ${taken.name} there.` };
  }
  if (to && !onDisk(path)) {
    guard();
    return apply({ path, to });
  }
  const inside = !to && entry.kind === "directory" ? (await list(path).catch(() => [])).length : 0;
  held = { path, to };
  awaitReply("yes");
  const the = `${entry.kind === "directory" ? "the folder " : ""}${located(path, true)}`;
  return { label: "Asked first", reply: to ? `Shall I rename ${the} to ${nameOf(to)}? Say yes or no.` : `Shall I delete ${the}${inside ? ` and the ${inside === 1 ? "one thing" : `${inside} things`} in it` : ""}? It can't be undone. Say yes or no.` };
}

/** Carry out what makeCommand read. Null hands the message on to the language model (code to write, a stray "yes"). */
export async function makeAction(command: MakeCommand, guard: () => void = () => undefined): Promise<Made | null> {
  if (command.kind === "code") return null;
  const [asked, wanted] = [held, placing];
  held = placing = null;
  awaitReply(null);
  await ready();
  switch (command.kind) {
    case "where":
      return whereIs(command.open);
    case "open":
      guard();
      return openNamed(command);
    case "answer":
      if (!asked && !wanted) return null;
      if (asked && "runs" in asked) return command.yes ? { label: "Found it", results: [asked.runs], run: asked.runs, reply: "" } : { label: "Left it", reply: `Okay, I didn't run ${nameOf(asked.runs)}.` };
      if (!command.yes) return { label: "Left it", reply: asked && "path" in asked ? `Okay, I left ${nameOf(asked.path)} as it is.` : "Okay, I didn't make it." };
      if (!asked) return put(wanted!, "computer", false, guard); // "yes" to "which folder?": asked again
      if ("path" in asked) {
        guard();
        return apply(asked);
      }
      allowed.add(dirOf(target(asked.base, asked.name)));
      guard();
      return createAt(asked, asked.base);
    case "place":
      return wanted ? put(wanted, command.place, true, guard) : null;
    case "folder":
      return put({ folder: true, name: command.name, content: "" }, command.place, false, guard);
    case "file":
      return put({ folder: false, name: command.name, content: command.content && `${command.content}\n`, run: command.run }, command.place, false, guard);
    case "run":
      return toRun(command);
    case "delete":
    case "rename":
      return change(command, guard);
  }
}

/** Keep the code the language model wrote for `ask`. Null when its reply holds no code block. */
export async function saveCode(command: { name: string; place: string; run?: true }, ask: string, reply: string, guard: () => void = () => undefined, behind = false): Promise<Made | null> {
  const block = codeBlock(reply);
  if (!block) return null;
  if (!behind) held = placing = null; // what I asked you in the chat isn't answered by an agent's file
  await ready();
  const name = codeName(ask, block.lang, command.name);
  const run = command.run && !block.cut && runnable(name) ? command.run : undefined;
  const done = await put({ folder: false, name, content: block.code, run, behind }, command.place, false, guard);
  return block.cut ? { ...done, reply: `${done.reply} The code was cut off before its end${command.run ? ", so I didn't run it" : ""}.` } : done;
}
