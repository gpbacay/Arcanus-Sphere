"use client";

// Arcanus making, renaming and deleting files and folders when a message asks ("create a folder named Hello World",
// "rename it to Projects", "write a python script that …"): in its root folder, .arcanus (the Graph Engine maps it),
// unless a place is named; asking before it deletes, or first writes to a folder elsewhere on this computer; and always
// saying where it is. Done here, not by the language model, which only writes the code.
import { awaitReply, codeBlock, codeName, forgetMade, lastMade, noteMade, PC, type MakeCommand } from "./command";
import { expand, GUARDRAILS, HOME, list, makeFolder, onDisk, ready, remove, rename, SOURCE, workspace, write } from "./fs";
import { closeTab, openDir, openFile } from "./ide";
import { fileSystem } from "./notes";
import { connectSource, knownFolders, source } from "./source";

export type Made = { label: string; reply: string; results?: string[] };
type Want = { folder: boolean; name: string; content: string };

/** A change asked about and not yet made: `to` is the new path, or "" to delete. */
type Change = { path: string; to: string };
let held: (Want & { base: string }) | Change | null = null; // asked "Shall I …?"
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
function located(path: string, brief = false) {
  if (path.startsWith(`${PC}/`)) {
    const at = path.slice(PC.length + 1);
    return at.startsWith("root/") ? at.slice(4) : at.replace(/\//g, "\\");
  }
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

/** Make it in `base`. Nothing is ever replaced: a file takes the next free name. */
async function createAt({ folder, name, content }: Want, base: string): Promise<Made> {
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
  await openFile(file);
  noteMade(file);
  return { label: "Saved a file", reply: `${free === leaf ? "" : `${leaf} is taken, so I named it ${free}. `}Saved ${located(file)}.`, results: [file] };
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
    return { label: "Can't reach there", reply: `I can't reach ${place} from here: this page only gets my own files, or a folder you open from the Operating System. Shall I make it in my own files instead?` };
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
async function find(name: string, what: "folder" | "file" | "", place: string): Promise<string[]> {
  const fits = (kind: "file" | "directory") => !what || (what === "file") === (kind === "file");
  if (!name) {
    const made = lastMade();
    const there = made ? await entryAt(made) : undefined;
    return there && fits(there.kind) ? [made] : [];
  }
  const want = name.toLowerCase();
  // "the notes file" may be notes.txt.
  const named = (path: string, kind: "file" | "directory") => fits(kind) && [nameOf(path), kind === "file" ? nameOf(path).replace(/\.[^.]+$/, "") : ""].some((n) => n.toLowerCase() === want);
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
    case "answer":
      if (!asked && !wanted) return null;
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
      return put({ folder: false, name: command.name, content: command.content && `${command.content}\n` }, command.place, false, guard);
    case "delete":
    case "rename":
      return change(command, guard);
  }
}

/** Keep the code the language model wrote for `ask`. Null when its reply holds no code block. */
export async function saveCode(command: { name: string; place: string }, ask: string, reply: string, guard: () => void = () => undefined): Promise<Made | null> {
  const block = codeBlock(reply);
  if (!block) return null;
  held = placing = null;
  await ready();
  const done = await put({ folder: false, name: codeName(ask, block.lang, command.name), content: block.code }, command.place, false, guard);
  return block.cut ? { ...done, reply: `${done.reply} The code was cut off before its end.` } : done;
}
