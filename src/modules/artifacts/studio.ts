// The AR Engine's own bridge: the "studio" topic it draws from, and the "studio.*" calls it makes. Only the AR Engine gets
// them (bridge.ts checks the artifact's name). What the page sends is checked here, field by field: its frame is sealed,
// and its file is yours to edit. The page never builds a solid itself: WebAssembly can't run sealed, so it is handed each
// thing as a .glb, and sends back only numbers, names and places.
import { addFile, addOrb, changeThings, colorOf, copyProject, copyThing, exportAs, glbOf, GROUPS, HOME, inOrder, isLive, LOOKS, makeThings, nameOf, newProject, openNow, openProject, orderThing, pick, poseOf, printOf, projectBy, RECIPES, recipeOf, redo, removeProject, removeThings, renameProject, saySize, sayMaking, sayVolume, setThumb, setTrack, settle, sheetOf, showProjects, studio, studioReady, undo, validId, writeSvg, type Patch, type Settings, type Thing } from "@/modules/studio";
import type { BarHit } from "@/shared/bar";
import { motionOf, MOVES } from "@/shared/motion";
import { AR_ENGINE, chatLine, pane } from "@/shared/pane";

const text = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);

const thingFor = (t: Thing) => ({
  id: t.id,
  name: t.name,
  kind: t.kind,
  /** What it is, in words, and what it is drawn from: another print, and the page asks for it again. */
  is: t.kind === "orb" ? "Arcanus" : t.kind === "file" ? "File" : sayMaking(t.make!),
  print: t.kind === "orb" ? "orb" : printOf(t),
  pose: t.pose,
  hidden: t.hidden === true,
  size: t.size ?? null,
  measures: t.size ? saySize(t.size, t.pose.s) : "",
  volume: t.volume ? sayVolume(t.volume * t.pose.s ** 3) : "",
  /** Its track in the timeline (shared/motion.ts), and the animations its file came with. */
  motion: t.motion ?? [],
  clips: t.clips ?? [],
  ...(t.make?.by === "recipe" ? { recipe: t.make.recipe, set: recipeOf(t.make.recipe) ? settle(recipeOf(t.make.recipe)!, t.make.set) : t.make.set, color: t.make.color ?? recipeOf(t.make.recipe)?.color, look: t.make.look ?? recipeOf(t.make.recipe)?.look ?? "matte" } : {}),
  ...(t.make?.by === "parts" ? { by: t.make.writer ?? "", color: t.make.color ?? "", look: t.make.look ?? "" } : {}),
});

/** What the page draws: every project as its card, and the open one whole. It is sent at every change, so a project's
 *  picture goes as a print of it, and the page asks for the ones it hasn't seen (studio.picture). `page`: the one it is on.
 *  `behind`: a phone's chat is over it, so it draws only what stands in the project. `ar`: View in AR is open beside it. */
export function studioTopic() {
  void studioReady().catch(() => undefined); // read when the page first asks; its error is in the topic
  const { ready, error, open, page, play, picked, making, sheet, undo: back, redo: again } = studio.state;
  const project = openProject();
  const { narrow, front, arOpen, artifact } = pane.state;
  return {
    ready, error, page, play, picked, making, sheet, undo: back, redo: again,
    behind: narrow && front !== "artifacts" && (!artifact || artifact === AR_ENGINE),
    ar: arOpen,
    projects: ready ? inOrder().map((p) => ({ id: p.id, name: p.name, count: p.things.length, track: p.track, live: isLive(p), moves: p.things.some((t) => t.motion?.length), made: p.made, changed: p.changed, thumb: p.thumb ? `${p.thumb.length}${p.thumb.slice(-16)}` : "", home: p.id === HOME })) : [],
    project: ready ? { id: project.id, name: project.name, track: project.track, home: project.id === HOME, things: project.things.map(thingFor) } : null,
    open,
  };
}
export const studioStores = [studio, pane];

/** The library, once: every thing Arcanus can build, and the numbers each is made with. Of two names for one form ("armchair",
 *  "arm chair": the chat knows both) it has the first. */
const library = () => ({
  groups: GROUPS,
  recipes: RECIPES.map(({ id, name, group, color, forms = {}, params }) => ({ id, name, group, color, forms: Object.keys(forms).filter((f, i, all) => all.findIndex((g) => JSON.stringify(forms[g]) === JSON.stringify(forms[f])) === i), params: params.map(({ id: p, label, start, least, most, is }) => ({ id: p, label, start, least, most, is })) })),
  /** What a thing can do on its track, each with one play of it as samples (shared/motion.ts). */
  moves: MOVES.map(({ id, name, group, length, plays, hold, unit, amount, size, most, frames }) => ({ id, name, group, length, plays, hold, unit, amount, size: size === true, most, frames })),
});

const things = (ids: unknown) => {
  const all = (Array.isArray(ids) ? ids : [ids]).filter(validId);
  const there = openProject().things.filter((t) => all.includes(t.id));
  if (!there.length) throw new Error("That isn't in the project any more.");
  return there;
};
/** A project the page names, or the open one. */
const project = (id: unknown) => {
  const found = id === undefined || id === null ? openProject() : projectBy(text(id));
  if (!found) throw new Error("That project isn't here any more.");
  return found;
};

function patchOf(value: unknown): Patch {
  const raw = (value ?? {}) as Record<string, unknown>;
  const set = raw.set && typeof raw.set === "object" ? (Object.fromEntries(Object.entries(raw.set).filter(([, v]) => (typeof v === "number" && Number.isFinite(v)) || typeof v === "string").slice(0, 40)) as Settings) : undefined;
  return {
    ...(set ? { set } : {}),
    ...(raw.color === null || colorOf(raw.color) ? { color: colorOf(raw.color) ?? null } : {}),
    ...(raw.look === null || LOOKS.some((l) => l === raw.look) ? { look: (raw.look as Patch["look"]) ?? null } : {}),
    ...(nameOf(raw.name) ? { name: nameOf(raw.name) } : {}),
    ...(raw.pose ? { pose: poseOf(raw.pose) } : {}),
    ...(typeof raw.hidden === "boolean" ? { hidden: raw.hidden } : {}),
    ...(Array.isArray(raw.motion) ? { motion: motionOf(raw.motion) } : {}),
  };
}

type Call = (...args: never[]) => unknown;

/**
 * `onGesture`: the call runs only right after a press or a key in the page. It holds for whatever removes something,
 * writes a file to your downloads, or speaks to the chat. Moving a thing and dragging a slider don't wait for one: the end
 * of a drag can come after the browser stops counting it as a press, and each is one undo away.
 */
export const studioCalls = (onGesture: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => R): Record<string, Call> => ({
  "studio.library": library,
  /** A thing as a .glb, in its own frame: metres, standing on the floor. The page is given a copy, and it is sent whole. */
  "studio.mesh": async (id: string) => (await glbOf(openProject(), things(id)[0])).slice(0),
  "studio.pick": (id: unknown) => pick(text(id)),

  "studio.open": (id: string) => openNow(text(id)),
  "studio.projects": () => showProjects(),
  "studio.new": onGesture((name?: unknown, track?: unknown) => newProject(nameOf(name), { track: track === "image" ? "image" : "world" }).id),
  "studio.name": (id: string, name: string) => renameProject(text(id), nameOf(name)),
  "studio.track": (id: string, track: string) => setTrack(text(id), track === "image" ? "image" : "world"),
  "studio.copy": onGesture((id: string) => copyProject(text(id), studio.state.page).then((p) => p.id)),
  "studio.remove": onGesture((id: string) => removeProject(text(id))),
  "studio.thumb": (id: string, picture: string) => setThumb(text(id), String(picture ?? "")),
  "studio.picture": (id: string) => project(id).thumb ?? "",

  "studio.make": onGesture((recipe: string, form?: string) => build(text(recipe), form).then((made) => made.things[0][0].id)),
  "studio.orb": onGesture(() => addOrb().id),
  "studio.file": (name: string, bytes: ArrayBuffer) => {
    if (!(bytes instanceof ArrayBuffer)) throw new Error("That isn't a file.");
    return addFile(text(name, 120), bytes).then((t) => t.id);
  },
  /** Any of its numbers, colour, name, place, or its whole track. `as`: the slider or handle it is from, so one drag is one step to undo. */
  "studio.set": (id: string, patch: unknown, as?: string) => changeThings([{ id: things(id)[0].id, patch: patchOf(patch) }], as ? text(as, 40) : undefined).then(() => undefined),
  "studio.thing.copy": onGesture((id: string) => copyThing(things(id)[0].id).id),
  "studio.thing.order": (id: string, before?: string) => orderThing(things(id)[0].id, text(before)),
  "studio.thing.remove": onGesture((ids: unknown) => removeThings(things(ids).map((t) => t.id))),
  "studio.undo": () => void undo(),
  "studio.redo": () => void redo(),

  /** The blueprint shown on the page: a thing's, the whole project's (""), or none (null). */
  "studio.sheet": (id: string | null) => studio.set({ sheet: id === null ? null : id === "" ? "" : things(id)[0].id }),
  /** It, drawn: an SVG. */
  "studio.drawing": async (id: string, blue?: boolean) => writeSvg(await sheetOf(openProject(), id === "" ? openProject().things : things(id)), blue === true),
  "studio.export": onGesture((as: string, id?: unknown) => {
    const kind = (["stl", "glb", "svg", "dxf"] as const).find((k) => k === as);
    if (!kind) throw new Error("I can't save it as that.");
    const from = project(undefined);
    return exportAs(kind, from, id === undefined || id === null || id === "" ? from.things : things(id));
  }),
  /** One of the page's example requests, said to Arcanus as if you typed it. */
  "studio.ask": onGesture((line: string) => void chatLine.send(text(line, 300))),
});

// ------------------------------------------------------------------ what the chat's bar finds here (./finders.ts)

type Going = { open?: string; pick?: string; make?: { recipe: string; form?: string } };
/** What a recipe is called as one of its forms: "Coffee table". */
const formName = (form: string) => form.charAt(0).toUpperCase() + form.slice(1);

function build(recipe: string, form?: string) {
  const found = recipeOf(recipe);
  if (!found) throw new Error("I don't know how to make that.");
  const as = form !== undefined ? Object.keys(found.forms ?? {}).find((f) => f === form) : undefined;
  return makeThings([{ name: as ? formName(as) : found.name, make: { by: "recipe", recipe: found.id, set: settle(found, as ? found.forms![as] : {}) } }], studio.state.page === "projects" ? {} : undefined);
}

/** The things of the open project, the projects, and what can be made, with these letters in their name: those that begin
 *  with them first. */
export function studioHits(text: string): BarHit[] {
  const said = text.trim().toLowerCase();
  if (!said || !studio.state.ready) return [];
  const rank = (name: string) => (name.toLowerCase().startsWith(said) ? 0 : name.toLowerCase().split(/\s+/).some((w) => w.startsWith(said)) ? 1 : 2);
  const some = <T,>(all: T[], name: (one: T) => string, most: number) => all.filter((one) => rank(name(one)) < 2).sort((a, b) => rank(name(a)) - rank(name(b))).slice(0, most);
  const editing = studio.state.page === "editor";
  const makes = RECIPES.flatMap((r) => [{ recipe: r.id, form: undefined as string | undefined, name: r.name }, ...Object.keys(r.forms ?? {}).map((form) => ({ recipe: r.id, form: form as string | undefined, name: formName(form) }))]).filter((m, i, all) => all.findIndex((o) => o.name === m.name) === i);
  const things = editing ? some(openProject().things, (t) => t.name, 4).map((t): BarHit => ({ id: `t${t.id}`, label: t.name, detail: "In this project", icon: "thing", data: { pick: t.id } satisfies Going })) : [];
  const projects = some(inOrder().filter((p) => !editing || p.id !== openProject().id), (p) => p.name, 5).map((p): BarHit => ({ id: `p${p.id}`, label: p.name, detail: "AR project", icon: "project", data: { open: p.id } satisfies Going }));
  const made = some(makes, (m) => m.name, 4).map((m): BarHit => ({ id: `m${m.recipe}${m.form ?? ""}`, label: m.name, detail: editing && openProject().id !== HOME ? "Add it to this project" : "Make it, in a new project", icon: "add", data: { make: { recipe: m.recipe, ...(m.form ? { form: m.form } : {}) } } satisfies Going }));
  return [...things, ...projects, ...made];
}
export function goStudio(data: unknown) {
  const { open, pick: id, make } = (data ?? {}) as Going;
  if (open && projectBy(open)) openNow(open);
  else if (id) pick(id);
  else if (make) void build(make.recipe, make.form).catch((err: unknown) => studio.set({ error: err instanceof Error ? err.message : String(err) }));
}
