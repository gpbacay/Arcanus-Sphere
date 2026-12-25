// The AR projects on this device: what each holds, which one is open, and every change to them. The AR Engine's page, the
// chat and View in AR all work on this one store, so a table asked for in the chat is on the page at once, and undo takes
// back whatever was done last, wherever it was done. Each project is a file you can read, .arcanus/ar/projects/<id>.json,
// saved a moment after a change, with the .glb files and the target picture you brought in a folder beside it.
import { deleteSavedExperience, imageMime, listSavedExperiences, readExperience } from "@/modules/sphere";
import { HOME as FILES, listFiles, readArtifactData, readBytes, readFile, removeFile, workspace, workspaceReady, writeBytes, writeFile } from "@/modules/workspace";
import { Lru } from "@/shared/lru";
import { motionOf, type Clip } from "@/shared/motion";
import { AR_ENGINE, pane, shownAt } from "@/shared/pane";
import { scopedKey } from "@/modules/account";
import { errorText, Store } from "@/shared/store";
import { noteStudio } from "./command";
import { modeller, type Source } from "./maker";
import { restingOn, stand, type By } from "./place";
import { recipeOf, settle } from "./recipes";
import { clamp, HOME, MAX_FILE, MAX_PROJECTS, MAX_THINGS, nameOf, newId, orbAlone, orbAmong, ORB_UP, poseOf, projectOf, reach, validId, type Look, type Making, type Pose, type Project, type Settings, type Thing, type Track, type Vec } from "./shape";

export const DIR = `${FILES}/ar/projects`;

export const studio = new Store({
  ready: false,
  /** What went wrong keeping or reading them, for the page to say. */
  error: "",
  projects: [] as Project[],
  open: HOME,
  /** Which page the AR Engine is on: all the projects, or the one that is open. Every visit begins with all of them. */
  page: "projects" as "projects" | "editor",
  /** Counts the times it was asked to play how things move: the page starts it from the beginning at each. */
  play: 0,
  /** What was last made, changed or picked, the main one first: what "it" is in the chat, and "them". */
  hand: [] as string[],
  /** The one picked on the page, "" for none. */
  picked: "",
  /** What is being made right now, in words. */
  making: "",
  /** The blueprint on the page: a thing's id, "" the whole project's, null none. */
  sheet: null as string | null,
  undo: false,
  redo: false,
});

export const projectBy = (id: string) => studio.state.projects.find((p) => p.id === id);
export const openProject = (): Project => projectBy(studio.state.open) ?? projectBy(HOME) ?? blank("Arcanus", { id: HOME, things: [orbAlone()] });
/** Arcanus first, then the one last worked on. */
export const inOrder = () => [...studio.state.projects].sort((a, b) => Number(b.id === HOME) - Number(a.id === HOME) || b.changed - a.changed);

const blank = (name: string, more: Partial<Project> = {}): Project => ({ id: newId(), name, track: "world", things: [], made: Date.now(), changed: Date.now(), ...more });

// ------------------------------------------------------------------ kept

const unsaved = new Set<string>();
let saving: ReturnType<typeof setTimeout> | undefined;
/** One write after another: two of the same file at once would lose one. */
let writes: Promise<unknown> = Promise.resolve();

function save(id: string) {
  unsaved.add(id);
  clearTimeout(saving);
  saving = setTimeout(() => void saveNow(), 500);
}
export function saveNow() {
  clearTimeout(saving);
  const ids = [...unsaved];
  unsaved.clear();
  writes = writes.then(async () => {
    for (const id of ids) {
      const project = projectBy(id);
      const path = `${DIR}/${id}.json`;
      try {
        if (project) await writeFile(path, `${JSON.stringify(project, null, 1)}\n`);
        else if ((await readFile(path)) !== null) await removeFile(path);
        if (studio.state.error) studio.set({ error: "" });
      } catch (err) {
        studio.set({ error: `I couldn't save ${project ? `“${project.name}”` : "that"}: ${errorText(err)}` });
      }
    }
  });
  return writes;
}

const openKey = () => scopedKey("ar_project");
const remembered = () => {
  try {
    return localStorage.getItem(openKey()) ?? "";
  } catch {
    return "";
  }
};

/** Read every project once. Arcanus's own is made on the first visit, its orb where you last saved it. */
async function load() {
  await workspaceReady();
  const entries = await listFiles(DIR).catch(() => []);
  const projects: Project[] = [];
  for (const entry of entries) {
    if (entry.kind !== "file" || !/^[a-f0-9]{16}\.json$/.test(entry.name)) continue;
    try {
      const project = projectOf(JSON.parse((await readFile(`${DIR}/${entry.name}`)) ?? "null"));
      if (project && `${project.id}.json` === entry.name) projects.push(project);
    } catch {
      // One that can't be read is left as it is: it is yours to look at in the File System.
    }
  }
  const home = projects.find((p) => p.id === HOME);
  if (!home) {
    const orb = orbAlone();
    const was = (await readArtifactData(AR_ENGINE)).orb;
    if (was) orb.pose = poseOf(was, { p: [0, 0, 0], r: [0, 0, 0], s: 1 });
    if (was) orb.pose.p[1] += ORB_UP; // it was measured from where the orb floats, not from the floor
    projects.push(blank("Arcanus", { id: HOME, things: [orb], made: 0, changed: 0 }));
  } else if (!home.things.some((t) => t.kind === "orb")) home.things.unshift(orbAlone());
  studio.set({ ready: true, error: "", projects, open: projects.some((p) => p.id === remembered()) ? remembered() : HOME, hand: [], picked: "", sheet: null });
  void tidy(entries.filter((e) => e.kind === "directory").map((e) => e.name));
  void adoptSaved().catch(() => undefined); // no server to ask, or offline: at the next visit
}

/** What was saved for phones on this computer before there were projects (the orb in a room, or on a picture) becomes a
 *  project under the same id, so its link still works. One with a model is another account's project: it stays theirs. */
async function adoptSaved() {
  for (const { id, name, type, model } of await listSavedExperiences()) {
    if (model || projectBy(id) || studio.state.projects.length >= MAX_PROJECTS) continue;
    const orb = type === "image" ? { ...orbAmong(), pose: { p: [0, 0.2, 0] as Vec, r: [0, 0, 0] as Vec, s: 0.14 } } : orbAlone();
    const project = blank(projectName(name), { id, track: type, things: [orb], changed: 1 });
    if (type === "image") {
      const image = (await readExperience(id))?.image;
      const bytes = image ? new Uint8Array(await (await fetch(image)).arrayBuffer()) : null;
      if (bytes && imageMime(bytes)) {
        project.target = `${newId()}.img`;
        await writeBytes(`${DIR}/${id}/${project.target}`, bytes, false);
      }
    }
    put(id, { ...project, live: { at: 1, print: livePrint(project) } });
  }
}

/** Files brought into projects that are gone, or that were taken out and not put back: they were kept until now for undo. */
async function tidy(folders: string[]) {
  for (const id of folders.filter(validId)) {
    const project = projectBy(id);
    const used = new Set([project?.target, ...(project?.things.map((t) => t.file) ?? [])]);
    for (const { name } of await listFiles(`${DIR}/${id}`).catch(() => [])) {
      if (/^[a-f0-9]{16}\.(?:glb|img)$/.test(name) && !used.has(name)) await removeFile(`${DIR}/${id}/${name}`).catch(() => undefined);
    }
  }
}

let loading: Promise<void> | null = null;
let from = "";
export function studioReady(): Promise<void> {
  loading ??= load().then(
    () => void (from = `${workspace.state.kind}/${workspace.state.name}`),
    (err: unknown) => {
      loading = null; // the next look tries again
      studio.set({ error: `I couldn't open your AR projects: ${errorText(err)}` });
      throw err;
    },
  );
  return loading;
}
// Another folder was opened, or closed: it has projects of its own.
workspace.subscribe(() => {
  if (!studio.state.ready || !workspace.state.ready || from === `${workspace.state.kind}/${workspace.state.name}`) return;
  from = `${workspace.state.kind}/${workspace.state.name}`;
  past.length = future.length = 0;
  unsaved.clear();
  loading = null;
  void studioReady().catch(() => undefined);
});
if (typeof window !== "undefined") window.addEventListener("pagehide", () => void (unsaved.size && saveNow()));

// ------------------------------------------------------------------ changes, and taking them back

/** One change: the project as it was before it, null when it wasn't there. */
type Step = { id: string; was: Project | null; as: string; at: number };
const past: Step[] = [];
const future: Step[] = [];
const MOST_STEPS = 100;
/** A slider dragged, or a colour picked, is one step however many values it went through. */
const ONE_STEP = 1500;

function put(id: string, project: Project | null) {
  const { projects } = studio.state;
  const next = !project ? projects.filter((p) => p.id !== id) : projects.some((p) => p.id === id) ? projects.map((p) => (p.id === id ? project : p)) : [...projects, project];
  studio.set({ projects: next, undo: past.length > 0, redo: future.length > 0 });
  save(id);
}
/** `as`: what the change is, so the next of the same kind right after it is the same step. */
function step(id: string, project: Project | null, as = "") {
  const last = past.at(-1);
  if (as && last?.as === as && last.id === id && Date.now() - last.at < ONE_STEP) last.at = Date.now();
  else past.push({ id, was: projectBy(id) ?? null, as, at: Date.now() });
  if (past.length > MOST_STEPS) past.shift();
  future.length = 0;
  put(id, project);
}
const setProject = (id: string, change: Partial<Project>, as?: string) => {
  const project = projectBy(id);
  if (project) step(id, { ...project, ...change, changed: Date.now() }, as);
};

/** Take the last change back, or make it again. Returns the project it was in, which is opened, or null: there is none. */
function travel(back: boolean): Project | null {
  const [one, other] = back ? [past, future] : [future, past];
  const last = one.pop();
  if (!last) return null;
  const now = projectBy(last.id) ?? null;
  other.push({ ...last, was: now, as: "" });
  put(last.id, last.was);
  const shown = last.was ?? openProject();
  // On the page you are on: a project deleted from the list is back in the list.
  if (studio.state.open !== shown.id) openNow(shown.id, studio.state.page);
  const there = new Set(shown.things.map((t) => t.id));
  studio.set({ hand: studio.state.hand.filter((id) => there.has(id)), picked: there.has(studio.state.picked) ? studio.state.picked : "", sheet: studio.state.sheet && !there.has(studio.state.sheet) ? null : studio.state.sheet });
  return last.was ?? now;
}
export const undo = () => travel(true);
export const redo = () => travel(false);

// ------------------------------------------------------------------ projects

/** Show a project, on its own page unless told. */
export function openNow(id: string, page: "projects" | "editor" = "editor") {
  if (!projectBy(id)) throw new Error("That project isn't here any more.");
  studio.set({ open: id, page, picked: "", hand: [], sheet: null });
  try {
    localStorage.setItem(openKey(), id);
  } catch {
    // private mode: Arcanus's own is open again next time
  }
}

/** Back to all of them. The open one stays the one the chat's words are about. */
export const showProjects = () => studio.set({ page: "projects", picked: "", sheet: null });
export const playNow = () => studio.set({ play: studio.state.play + 1 });

/** A name no other project has: "Kitchen", "Kitchen 2". */
function freeName(name: string, taken: string[]) {
  const all = new Set(taken.map((t) => t.toLowerCase()));
  if (!all.has(name.toLowerCase())) return name;
  const base = name.replace(/ \d+$/, "");
  for (let n = 2; ; n++) if (!all.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}
const projectName = (name: string, but = "") => freeName(nameOf(name, "Untitled"), studio.state.projects.filter((p) => p.id !== but).map((p) => p.name));

export function newProject(name = "", more: { id?: string; track?: Track; things?: Thing[] } = {}): Project {
  if (studio.state.projects.length >= MAX_PROJECTS) throw new Error(`${MAX_PROJECTS} projects is the most I keep. Delete one first.`);
  const project = blank(projectName(name), { ...(more.id ? { id: more.id } : {}), track: more.track ?? "world", things: more.things ?? [] });
  step(project.id, project);
  openNow(project.id);
  return project;
}
export function renameProject(id: string, name: string) {
  const said = nameOf(name);
  if (!said) throw new Error("A project needs a name.");
  if (projectBy(id)?.name !== said) setProject(id, { name: projectName(said, id) }, `name ${id}`);
}
export const setTrack = (id: string, track: Track) => setProject(id, { track });

export async function copyProject(id: string, page?: "projects" | "editor"): Promise<Project> {
  const was = projectBy(id);
  if (!was) throw new Error("That project isn't here any more.");
  if (studio.state.projects.length >= MAX_PROJECTS) throw new Error(`${MAX_PROJECTS} projects is the most I keep. Delete one first.`);
  const copy = blank(projectName(was.name), { ...(was.about ? { about: was.about } : {}), track: was.track, things: was.things.map((t) => ({ ...t, id: newId() })), ...(was.target ? { target: was.target } : {}), ...(was.thumb ? { thumb: was.thumb } : {}) });
  for (const file of new Set([was.target, ...was.things.map((t) => t.file)].filter((f): f is string => !!f))) {
    const bytes = await readBytes(`${DIR}/${id}/${file}`);
    if (bytes) await writeBytes(`${DIR}/${copy.id}/${file}`, bytes, false);
  }
  step(copy.id, copy);
  openNow(copy.id, page);
  return copy;
}
export function removeProject(id: string) {
  if (id === HOME) throw new Error("That one is me: Arcanus's own project can't be deleted.");
  const project = projectBy(id);
  if (!project) return;
  if (project.live) {
    // Off your phone too. Undo brings the project back, to be put there again.
    setLive(id, undefined);
    void deleteSavedExperience(id).catch(() => undefined);
  }
  step(id, null);
  if (studio.state.open === id) openNow(HOME, "projects");
}
/** The picture the page took of a project. Not a change of yours: no step to take back, and it isn't "worked on" by it. */
export function setThumb(id: string, thumb: string) {
  const project = projectBy(id);
  if (project && project.thumb !== thumb && thumb.length < 120_000 && /^data:image\/(?:webp|png|jpeg);base64,/.test(thumb)) put(id, { ...project, thumb });
}
/** What was put online for phones, or that it was taken off. Not a step either: undo can't reach a phone. */
export function setLive(id: string, live: Project["live"]) {
  const project = projectBy(id);
  if (project) put(id, { ...project, live });
}

// ------------------------------------------------------------------ things

/** A project's things as GLBs, by how each is made: what the page is handed, and what a phone is sent. */
const glbs = new Lru<string, { glb: ArrayBuffer; size?: Vec; volume?: number }>(80);
const wholeOf = async (make: Making, name: string) => {
  const key = JSON.stringify(make);
  let made = glbs.get(key);
  if (!made) glbs.set(key, (made = await modeller("make", { make, name })));
  return made as { glb: ArrayBuffer; size: Vec; volume: number };
};
/** What a thing is drawn from, for the page to know when it must be drawn anew. */
export const printOf = (thing: Thing): string => hash(thing.make ? JSON.stringify(thing.make) : (thing.file ?? ""));
export const hash = (text: string) => ([...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0).toString(36);

/** What a phone would see of it, as a print: another one means the phone has an older version. */
export const livePrint = (project: Project) => hash(JSON.stringify([project.name, project.track, project.track === "image" ? project.target : "", project.things.filter((t) => !t.hidden).map((t) => [t.name, t.kind === "orb" ? "orb" : printOf(t), t.pose, ...(t.motion?.length ? [t.motion] : [])])]));

const fileBytes = async (project: string, file: string) => {
  const key = `${project}/${file}`;
  const kept = glbs.get(key)?.glb;
  if (kept) return kept;
  const bytes = await readBytes(`${DIR}/${key}`);
  if (!bytes) throw new Error("Its file is gone from this device.");
  const glb = bytes.slice().buffer;
  glbs.set(key, { glb });
  return glb;
};
/** A thing's GLB: the kept copy, so slice it before giving it away. */
export const glbOf = async (project: Project, thing: Thing): Promise<ArrayBuffer> => (thing.make ? (await wholeOf(thing.make, thing.name)).glb : fileBytes(project.id, thing.file!));

/** Things as the modeller's worker takes them, for a blueprint, a print or a phone. */
export const sources = (project: Project, things: Thing[]): Promise<Source[]> =>
  Promise.all(
    things.map(async ({ name, pose, kind, make, file, motion }): Promise<Source> => ({ name, pose, ...(motion?.length ? { motion } : {}), ...(kind === "orb" ? { orb: true } : make ? { make } : { glb: (await fileBytes(project.id, file!)).slice(0) }) })),
  );

/** `moves`: its clips, once it is known how large it is. */
export type Draft = { name: string; make: Making; count?: number; place?: { how: By["how"]; what: number | string }; moves?: (thing: Thing) => Clip[] };

/** The things asked for, built, and stood where they were asked to be. In the project that is open, or a new one: when it
 *  is asked for, and when the open one is Arcanus's own, which is kept as it is. Nothing changes if one can't be built. */
export async function makeThings(drafts: Draft[], into?: { name?: string; track?: Track }): Promise<{ project: Project; things: Thing[][]; fresh: boolean }> {
  await studioReady();
  const count = drafts.reduce((n, d) => n + (d.count ?? 1), 0);
  const fresh = !!into || studio.state.open === HOME;
  if (count + (fresh ? 0 : openProject().things.length) > MAX_THINGS) throw new Error(`A project holds up to ${MAX_THINGS} things. Start another one, or take something out.`);
  studio.set({ making: drafts.map((d) => d.name).join(", ") });
  try {
    const built = await Promise.all(drafts.map(({ make, name }) => wholeOf(make, name)));
    const there = fresh ? [] : openProject().things; // read after the building: you may have moved something meanwhile
    const all = [...there];
    const firsts: Thing[] = []; // of each draft, for the ones placed by it
    const things = drafts.map(({ name, make, count: many = 1, place, moves }, i): Thing[] => {
      const { size, volume } = built[i];
      const beside = typeof place?.what === "string" ? there.find((t) => t.name === place.what) : undefined;
      const by = place && (beside ?? (typeof place.what === "number" ? firsts[place.what] : undefined));
      const made = stand(all, size, many, by && { how: place.how, thing: by }).map((pose, n): Thing => {
        const called = nameOf(many > 1 ? `${name} ${n + 1}` : name, "Object");
        const thing: Thing = { id: newId(), name: freeName(called, all.map((t) => t.name)), kind: "made", make, pose, size, volume };
        return moves ? { ...thing, motion: moves(thing) } : thing;
      });
      firsts.push(made[0]);
      all.push(...made);
      return made;
    });
    const project = fresh ? newProject(into?.name ?? sayTogether(drafts), { track: into?.track, things: all }) : openProject();
    if (!fresh) setProject(project.id, { things: all });
    studio.set({ hand: things.flat().map((t) => t.id), picked: things[0][0].id, sheet: null });
    return { project: projectBy(project.id)!, things, fresh };
  } finally {
    studio.set({ making: "" });
  }
}
/** "Table and chairs", "Rocket": a new project's name when none is given. */
function sayTogether(drafts: Draft[]): string {
  const [a, b] = drafts.map((d) => ((d.count ?? 1) > 1 && !/s$/i.test(d.name) ? `${d.name}s` : d.name));
  return !b ? a : drafts.length === 2 ? `${a} and ${b.charAt(0).toLowerCase()}${b.slice(1)}` : `${a} and more`;
}

export type Patch = { set?: Settings; make?: Making; color?: string | null; look?: Look | null; name?: string; pose?: Pose; hidden?: boolean; /** Its whole track. */ motion?: Clip[] };

/** Change things of the open project, all in one step. What must be built anew is built first: a number that can't be is
 *  said, and the thing stays as it was. What stands on one goes with it. */
export async function changeThings(changes: { id: string; patch: Patch }[], as?: string): Promise<Thing[]> {
  const project = openProject();
  const next = await Promise.all(
    changes.map(async ({ id, patch }) => {
      const thing = project.things.find((t) => t.id === id);
      if (!thing) throw new Error("That isn't in the project any more.");
      let make = patch.make ?? thing.make;
      if (make?.by === "recipe" && patch.set) {
        const recipe = recipeOf(make.recipe);
        if (recipe) make = { ...make, set: settle(recipe, { ...make.set, ...patch.set }) };
      }
      if (make && make.by !== "plan" && (patch.color !== undefined || patch.look !== undefined)) {
        const { color, look, ...rest } = make;
        make = { ...rest, ...((patch.color === undefined ? color : patch.color) ? { color: (patch.color ?? color)! } : {}), ...((patch.look === undefined ? look : patch.look) ? { look: (patch.look ?? look)! } : {}) } as Making;
      }
      const built = make && make !== thing.make ? await wholeOf(make, thing.name) : null;
      return { id, patch, make, built };
    }),
  );
  const now = projectBy(project.id);
  if (!now) throw new Error("That project isn't here any more.");
  let things = now.things;
  for (const { id, patch, make, built } of next) {
    const was = things.find((t) => t.id === id);
    if (!was) continue;
    const rest = { ...was };
    delete rest.hidden;
    const hidden = patch.hidden ?? was.hidden;
    const thing: Thing = {
      ...rest,
      ...(hidden ? { hidden: true } : {}),
      ...(patch.name !== undefined ? { name: freeName(nameOf(patch.name, was.name), things.filter((t) => t.id !== id).map((t) => t.name)) } : {}),
      ...(patch.pose ? { pose: poseOf(patch.pose, was.pose) } : {}),
      ...(built ? { make, size: built.size, volume: built.volume } : {}),
    };
    if (patch.motion) {
      const motion = motionOf(patch.motion).filter((c) => c.move !== "file" || (c.clip ?? 0) < (was.clips?.length ?? 0));
      if (motion.length) thing.motion = motion;
      else delete thing.motion;
    }
    const [before, after] = [reach(was), reach(thing)];
    const by: Vec = [thing.pose.p[0] - was.pose.p[0], after.y[1] - before.y[1], thing.pose.p[2] - was.pose.p[2]];
    const carried = by.some((n) => Math.abs(n) > 1e-6) ? new Set(restingOn(things, was).map((t) => t.id).filter((t) => !next.some((n) => n.id === t && n.patch.pose))) : null;
    things = things.map((t) => (t.id === id ? thing : carried?.has(t.id) ? { ...t, pose: { ...t.pose, p: t.pose.p.map((v, i) => v + by[i]) as Vec } } : t));
  }
  setProject(project.id, { things }, as);
  const ids = changes.map((c) => c.id);
  if (ids.join() !== studio.state.hand.slice(0, ids.length).join()) studio.set({ hand: ids });
  return ids.map((id) => things.find((t) => t.id === id)!);
}

/** Put a thing before another in the project's list, or last. Where it stands stays as it is. */
export function orderThing(id: string, before: string) {
  const { id: project, things } = openProject();
  const thing = things.find((t) => t.id === id);
  if (!thing || id === before) return;
  const rest = things.filter((t) => t !== thing);
  const at = rest.findIndex((t) => t.id === before);
  const next = at < 0 ? [...rest, thing] : [...rest.slice(0, at), thing, ...rest.slice(at)];
  if (next.some((t, i) => t !== things[i])) setProject(project, { things: next });
}

export function removeThings(ids: string[]) {
  const project = openProject();
  if (project.id === HOME && project.things.some((t) => t.kind === "orb" && ids.includes(t.id))) throw new Error("That is me: my orb stays in Arcanus's own project. In another project you can take it out.");
  setProject(project.id, { things: project.things.filter((t) => !ids.includes(t.id)) });
  studio.set({ hand: studio.state.hand.filter((id) => !ids.includes(id)), picked: ids.includes(studio.state.picked) ? "" : studio.state.picked, sheet: studio.state.sheet && ids.includes(studio.state.sheet) ? null : studio.state.sheet });
}

export function copyThing(id: string): Thing {
  const project = openProject();
  const thing = project.things.find((t) => t.id === id);
  if (!thing) throw new Error("That isn't in the project any more.");
  if (thing.kind === "orb") throw new Error("There is only one of me.");
  room(project);
  const { x, y, z } = reach(thing);
  const [spot] = stand(project.things.filter((t) => Math.abs(reach(t).y[0] - y[0]) < 0.02).map((t) => (y[0] ? { ...t, pose: { ...t.pose, p: [t.pose.p[0], 0, t.pose.p[2]] as Vec } } : t)), [(x[1] - x[0]) * 1000, (z[1] - z[0]) * 1000, (y[1] - y[0]) * 1000], 1, { how: "beside", thing });
  const copy: Thing = { ...thing, id: newId(), name: freeName(thing.name, project.things.map((t) => t.name)), pose: { ...thing.pose, p: [spot.p[0], thing.pose.p[1], spot.p[2]] } };
  setProject(project.id, { things: [...project.things, copy] });
  studio.set({ hand: [copy.id], picked: copy.id });
  return copy;
}
const room = (project: Project) => {
  if (project.things.length >= MAX_THINGS) throw new Error(`A project holds up to ${MAX_THINGS} things. Start another one, or take something out.`);
};

/** Arcanus's orb in a project of yours, floating beside what is there. */
export function addOrb(): Thing {
  const project = openProject();
  const there = project.things.find((t) => t.kind === "orb");
  if (there) return there;
  room(project);
  const orb = project.things.length ? orbAmong(project.things) : orbAlone();
  setProject(project.id, { things: [...project.things, orb] });
  studio.set({ hand: [orb.id], picked: orb.id });
  return orb;
}

/** A .glb file of yours, checked, measured and stood on the floor. */
export async function addFile(name: string, bytes: ArrayBuffer): Promise<Thing> {
  await studioReady();
  if (bytes.byteLength > MAX_FILE) throw new Error(`That file is over ${MAX_FILE / 1e6} MB, more than a phone can be sent.`);
  const called = nameOf(name.replace(/\.(?:glb|gltf)$/i, "").replace(/[_-]+/g, " "), "Object");
  studio.set({ making: called });
  try {
    const { glb, size, clips } = await modeller("bring", { glb: bytes, name: called });
    const fresh = studio.state.open === HOME || studio.state.page === "projects"; // Arcanus's own is kept as it is; and on the page of them all, a file starts one
    const id = fresh ? newId() : studio.state.open;
    if (!fresh) room(openProject());
    const file = `${newId()}.glb`;
    await writeBytes(`${DIR}/${id}/${file}`, new Uint8Array(glb), false);
    // Many files say metres and mean something else: one a building's size or a crumb's starts a metre across.
    const most = Math.max(...size) / 1000;
    const s = most > 30 || most < 0.005 ? clamp(1 / most, 0.001, 1000) : 1;
    const there = fresh ? [] : (projectBy(id)?.things ?? []);
    const [pose] = stand(there, size.map((mm) => mm * s) as Vec, 1);
    const thing: Thing = { id: newId(), name: freeName(called, there.map((t) => t.name)), kind: "file", file, pose: { ...pose, s }, size, ...(clips.length ? { clips, motion: motionOf([{ move: "file", clip: 0, length: clips[0].length, plays: 0 }]) } : {}) }; // one that came with an animation plays it
    if (fresh) newProject(called, { id, things: [thing] });
    else setProject(id, { things: [...there, thing] });
    studio.set({ hand: [thing.id], picked: thing.id });
    return thing;
  } finally {
    studio.set({ making: "" });
  }
}

/** The picture a phone looks for, kept with the project. */
export async function setTarget(id: string, bytes: Uint8Array) {
  const file = `${newId()}.img`;
  await writeBytes(`${DIR}/${id}/${file}`, bytes, false);
  setProject(id, { target: file, track: "image" });
}
export const targetOf = async (project: Project) => (project.target ? readBytes(`${DIR}/${project.id}/${project.target}`) : null);

/** Pick a thing, or none. */
export function pick(id: string) {
  const there = openProject().things.some((t) => t.id === id);
  studio.set({ picked: there ? id : "", ...(there ? { hand: [id, ...studio.state.hand.filter((h) => h !== id)] } : {}), ...(studio.state.sheet && studio.state.sheet !== id ? { sheet: null } : {}) });
}

// ------------------------------------------------------------------ what the chat's rules know of it (command.ts)

function tell() {
  const { hand } = studio.state;
  const { name, things } = openProject();
  const s = pane.state;
  const at = (id: string) => (hand.includes(id) ? hand.indexOf(id) : hand.length + things.length - things.findIndex((t) => t.id === id));
  noteStudio({
    seen: (!s.artifact || s.artifact === AR_ENGINE) && !!shownAt(s, "artifacts"),
    project: name,
    projects: studio.state.projects.map((p) => p.name),
    things: [...things].sort((a, b) => at(a.id) - at(b.id)).map((t) => ({ name: t.name, ...(t.make?.by === "recipe" ? { recipe: t.make.recipe } : {}) })),
  });
}
studio.subscribe(tell);
pane.subscribe(tell);
