// What Arcanus does with a request for the AR Engine from the chat (command.ts), and what it says it did. The things are
// built by rules and by the solid modeller, not by the language model, so a table asked for 120 cm wide is 120 cm wide.
// The model's one part is a thing the library hasn't, which it writes as a list of solids (writer.ts), and the reply says so.
import { cloudOn, llm, writerLabel } from "@/modules/llm";
import { clipFor, endOf, moveBy, sayMotion, type Clip } from "@/shared/motion";
import { AR_ENGINE, openArtifact, showAr, showWork as showArtifact } from "@/shared/pane";
import { readSettings, type Ask, type Change, type Many, type StudioCommand } from "./command";
import { writeDxf, writeSvg, type Sheet } from "./drawing";
import { floorArea, layout, sayRooms } from "./floor";
import { modeller } from "./maker";
import { sayMaking } from "./making";
import { sayDoes, type Doing } from "./moves";
import { GROUPS, RECIPES, recipeOf, settle, type Recipe } from "./recipes";
import { clamp, HOME, ORB_R, reach, sayLength, saySize, sayVolume, type Making, type Pose, type Project, type Settings, type Thing, type Vec } from "./shape";
import { changeThings, copyProject, copyThing, inOrder, makeThings, newProject, openNow, openProject, playNow, projectBy, redo, removeProject, removeThings, renameProject, showProjects, sources, studio, studioReady, undo, type Draft, type Patch } from "./store";
import { isLive } from "./publish";
import { isOwn, modelTurns, readParts } from "./writer";

/** The AR Engine in small, under a reply that used it. Pressed, it opens there: the project, that thing, its blueprint. */
export type StudioCard = { project: string; title: string; note: string; thing?: string; view?: "blueprint" | "phone" | "projects" };
export type Done = { label: string; reply: string; results?: string[]; by?: string; card?: StudioCard };

/** Show what was done, if the reply stays in view beside it: the open project's own page, or all of them. */
function showWork(page: "editor" | "projects" = "editor") {
  if (page === "projects") showProjects();
  else studio.set({ page });
  showArtifact(AR_ENGINE);
}

const quoted = (name: string) => `“${name}”`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const lower = (name: string) => (/^[A-Z][a-z]/.test(name) && name !== "Arcanus" ? name.charAt(0).toLowerCase() + name.slice(1) : name);
/** "the table", but "my pyramid" and "Arcanus" as they are: a file or a project of yours can be called anything. */
const the = (name: string) => (name === "Arcanus" || /^(?:the|an?|my|your|our|his|her|their|this|that)\b/i.test(name) ? lower(name) : `the ${lower(name)}`);
const upper = (line: string) => line.charAt(0).toUpperCase() + line.slice(1);
/** The first of them, and how many more there are. */
const some = (things: { name: string }[], most: number) => (things.length > most ? `${things.slice(0, most).map((t) => lower(t.name)).join(", ")} and ${things.length - most} more` : listed(things.map((t) => lower(t.name))));
const an = (name: string) => `${/^(?:[aeiou]|[LS]-| L )/i.test(name) && !/^(?:un|us|eu)/i.test(name) ? "an" : "a"} ${lower(name)}`;
const listed = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const sized = (thing: Thing) => (thing.kind === "orb" ? `${sayLength(ORB_R * 2000 * thing.pose.s)} across` : thing.size ? saySize(thing.size, thing.pose.s) : "");

/** A saved card, as the chat's own storage has it. */
export function savedStudioCard(value: unknown): StudioCard | undefined {
  const { project, title, note, thing, view } = (value ?? {}) as Partial<StudioCard>;
  if (typeof project !== "string" || typeof title !== "string" || typeof note !== "string") return undefined;
  return { project, title: title.slice(0, 120), note: note.slice(0, 200), ...(typeof thing === "string" ? { thing } : {}), ...(view === "blueprint" || view === "phone" || view === "projects" ? { view } : {}) };
}
/** Go to what a card is about. False: it isn't there any more. */
export async function showCard({ project, thing, view }: StudioCard): Promise<boolean> {
  await studioReady();
  openArtifact(AR_ENGINE);
  if (view === "projects") showProjects();
  if (view === "projects") return true;
  if (!projectBy(project)) return false;
  if (studio.state.open !== project) openNow(project);
  else studio.set({ page: "editor" });
  const there = openProject().things.some((t) => t.id === thing);
  studio.set({ picked: there ? thing! : "", hand: there ? [thing!, ...studio.state.hand.filter((h) => h !== thing)] : studio.state.hand, sheet: view === "blueprint" ? (there ? thing! : "") : null });
  showAr(view === "phone");
  return true;
}

const cardOf = (project: Project, thing?: Thing, view?: StudioCard["view"]): StudioCard => ({
  project: project.id,
  title: thing?.name ?? project.name,
  note: thing ? [sized(thing), thing.name === project.name ? "" : project.name].filter(Boolean).join(" · ") : `${plural(project.things.length, "object")}, ${project.track === "image" ? "on a picture" : "in your room"}`,
  ...(thing ? { thing: thing.id } : {}),
  ...(view ? { view } : {}),
});

// ------------------------------------------------------------------ changes, read against what they are for

/** A recipe's lengths, all or those of one direction, times this. `null`: it hasn't any of those. */
function scaled(recipe: Recipe, set: Settings, times: number, dim?: "w" | "d" | "h"): Settings | null {
  const now = settle(recipe, set);
  const ids = recipe.params.filter((p) => !p.is && (!dim || p.id === dim || (p.id === "a" && dim !== "h"))).map((p) => p.id);
  if (!ids.length) return null;
  const next = Object.fromEntries(ids.map((id) => [id, (now[id] as number) * times]));
  // Past what a recipe can be, its thing is drawn larger as a whole instead (the caller's pose).
  return !dim && ids.some((id) => { const p = recipe.params.find((q) => q.id === id)!; return next[id] > (p.most ?? Infinity) || next[id] < (p.least ?? 0); }) ? null : next;
}

function settingsOf(ask: Ask): Settings {
  const recipe = recipeOf(ask.recipe)!;
  const bigger = ask.times ? scaled(recipe, {}, ask.times) : null;
  return { ...bigger, ...ask.set };
}

/** What a change comes to for one thing. Throws, in words, when it can't be done to that one. */
function patchFor(thing: Thing, change: Change): Patch {
  const patch: Patch = {};
  const pose: Pose = { ...thing.pose };
  const make = thing.make;
  const recipe = make?.by === "recipe" ? recipeOf(make.recipe) : undefined;
  if (change.name) patch.name = change.name;
  if (change.hidden !== undefined) patch.hidden = change.hidden;
  if (change.color || change.look) {
    if (thing.kind === "orb") throw new Error("My orb keeps its own gold.");
    if (thing.kind === "file") throw new Error(`${quoted(thing.name)} is a file of yours: its colours are its own, so I can't paint it.`);
    if (make?.by === "plan") throw new Error("A floor plan keeps its own colours: each floor shows what the room is.");
    if (change.color) patch.color = change.color;
    if (change.look) patch.look = change.look;
  }
  if (change.words) {
    const read = readSettings(recipe ?? RECIPES[0], change.words);
    if (recipe) {
      patch.set = read.set;
      // "Make it round": a circle, not the oval its two lengths would make.
      if (read.set.round === 1 && Object.values(recipe.forms ?? {}).some((form) => form.round === 1) && !("w" in read.set) && !("d" in read.set) && make?.by === "recipe") {
        const { w, d } = settle(recipe, make.set) as Record<string, number>;
        const across = Math.round((w + d) / 100) * 50;
        patch.set = { ...read.set, w: across, d: across };
      }
    } else {
      // No numbers of its own: it is sized as a whole, by the direction that was said.
      const [id, mm] = Object.entries(read.set).find(([k]) => ["w", "d", "h"].includes(k)) ?? [];
      const now = thing.kind === "orb" ? ORB_R * 2000 : thing.size?.[["w", "d", "h"].indexOf(id ?? "")];
      if (!id || typeof mm !== "number" || !now) throw new Error(`I can only size ${quoted(thing.name)} as a whole: say how wide, deep or tall it should be.`);
      pose.s = mm / now;
      patch.pose = pose;
    }
  }
  const times = change.times ?? (recipe ? undefined : change.grow?.times);
  if (times) {
    const set = recipe && make?.by === "recipe" ? scaled(recipe, make.set, times) : null;
    if (set) patch.set = { ...patch.set, ...set };
    else patch.pose = { ...(patch.pose ?? pose), s: clamp(pose.s * times, 0.001, 1000) };
  }
  if (change.grow && recipe && make?.by === "recipe") {
    const set = scaled(recipe, make.set, change.grow.times, change.grow.dim);
    if (set) patch.set = { ...patch.set, ...set };
    else patch.pose = { ...pose, s: pose.s * change.grow.times };
  }
  if (change.move || change.turn) {
    const next = patch.pose ?? pose;
    const p = [...next.p] as Vec;
    if (change.move) {
      const { x, z } = reach(thing);
      const by = change.move.mm / 1000 || clamp(Math.max(x[1] - x[0], z[1] - z[0]) / 2, 0.05, 2);
      const [axis, sign] = { left: [0, -1], right: [0, 1], up: [1, 1], down: [1, -1], forward: [2, 1], back: [2, -1] }[change.move.way];
      p[axis] += by * sign;
    }
    patch.pose = { ...next, p, r: [next.r[0], next.r[1] + ((change.turn ?? 0) * Math.PI) / 180, next.r[2]] };
  }
  return patch;
}

/** "120 × 60 × 80 cm, red": what a change made of it. */
function sayChange(change: Change, was: Thing, now: Thing): string {
  if (change.name) return `${quoted(was.name)} is called ${quoted(now.name)} now.`;
  if (change.hidden !== undefined) return change.hidden ? `Hid ${the(now.name)}. It is still in the project: say “show ${the(now.name)}”.` : `${upper(the(now.name))} shows again.`;
  if (change.move) return `Moved ${the(now.name)} ${sayLength(Math.hypot(...now.pose.p.map((v, i) => v - was.pose.p[i])) * 1000)} ${{ left: "to the left", right: "to the right", up: "up", down: "down", forward: "forward", back: "back" }[change.move.way]}.`;
  if (change.turn) return `Turned ${the(now.name)} ${Math.abs(change.turn)}° ${change.turn < 0 ? "clockwise" : "counterclockwise"}.`;
  const parts: string[] = [];
  const recipe = now.make?.by === "recipe" ? recipeOf(now.make.recipe) : undefined;
  if (recipe && now.make?.by === "recipe" && was.make?.by === "recipe" && change.words) {
    const [before, after] = [settle(recipe, was.make.set), settle(recipe, now.make.set)];
    for (const p of recipe.params) {
      if (before[p.id] === after[p.id]) continue;
      const v = after[p.id];
      parts.push(p.is === "yes" ? `${v ? `with ${an(p.label)}` : `without ${p.label.toLowerCase()}`}` : p.is === "count" ? `${p.label.toLowerCase()} ${v}` : p.is === "angle" ? `${p.label.toLowerCase()} ${v}°` : p.is === "text" ? `it says ${quoted(String(v))}` : p.is === "color" ? `a new colour for the ${p.label.toLowerCase()}` : `${p.label.toLowerCase()} ${sayLength(v as number)}`);
    }
  }
  if (change.color || change.look) parts.push("painted");
  if (change.words && !parts.length && was.pose.s === now.pose.s) return `${upper(the(now.name))} already is: ${sized(now)}.`;
  return `Changed ${the(now.name)}${parts.length ? `: ${listed(parts)}` : ""}. It is ${sized(now)} now.`;
}

// ------------------------------------------------------------------ what is meant

function meant(what: string | undefined, many?: Many): Thing[] {
  const { things } = openProject();
  const { hand } = studio.state;
  const held = hand.map((id) => things.find((t) => t.id === id)).filter((t): t is Thing => !!t);
  if (many === "all") return things;
  if (many === "last") return held.length ? held : things.slice(-1);
  const named = what === undefined ? undefined : things.find((t) => t.name === what);
  if (many === "kind" && named?.make?.by === "recipe") {
    const { recipe } = named.make;
    return things.filter((t) => t.make?.by === "recipe" && t.make.recipe === recipe);
  }
  const one = what === undefined ? (held[0] ?? things.at(-1)) : named;
  return one ? [one] : [];
}

/** With all the projects on screen none of them is "this one": what is made then is a project of its own. */
const apart = () => (studio.state.page === "projects" ? {} : undefined);

/** A thing's track with one more move on it, or the same one done another way. What comes in replaces what came in, and what
 *  goes out waits for what is to be over first. */
function withMove(thing: Thing, { move, plays, speed, length, at, mm, degrees }: Doing): Clip[] {
  const kind = moveBy(move)!;
  const { x, y, z } = reach(thing);
  const large = Math.max(x[1] - x[0], y[1] - y[0], z[1] - z[0]);
  const rest = (thing.motion ?? []).filter((c) => c.move !== move && !(kind.group !== "Over and over" && moveBy(c.move)?.group === kind.group));
  const over = Math.max(0, ...rest.filter((c) => c.plays).map(endOf));
  const amount = mm !== undefined && kind.unit === "m" ? mm / 1000 : degrees !== undefined ? degrees : undefined;
  return [...rest, clipFor(move, large, { at: at ?? (kind.group === "Going out" ? over : 0), ...(plays !== undefined ? { plays } : {}), ...(speed ? { speed } : {}), ...(length ? { length } : {}), ...(amount !== undefined ? { amount } : {}) })];
}
const withMoves = (thing: Thing, moves: Doing[]): Clip[] => moves.reduce((motion, does) => withMove({ ...thing, motion }, does), thing.motion ?? []);
/** "spins and bounces": each move asked for, once. */
const sayAll = (moves: Doing[], many: boolean) => listed([...new Set(moves.map((m) => sayDoes(m.move, many)))]);

const NOTHING: Done = { label: "Nothing there yet", reply: "There is nothing in this project yet. Ask me for something: “make a 3D table 120 cm wide with 4 chairs”." };

function findProject(name: string): Project | Project[] {
  const all = inOrder();
  const said = name.toLowerCase();
  const exact = all.find((p) => p.name.toLowerCase() === said);
  if (exact) return exact;
  const near = all.filter((p) => p.name.toLowerCase().includes(said) || said.includes(p.name.toLowerCase()));
  return near.length === 1 ? near[0] : near;
}
const sayProjects = (all: Project[]) => all.map((p) => `- **${p.name}**: ${p.id === HOME ? "my own body, the orb" : p.things.length ? some(p.things, 4) : "empty"}${p.live ? ", on your phone too" : ""}`).join("\n");

const today = () => new Date().toISOString().slice(0, 10);
export async function sheetOf(project: Project, things: Thing[]): Promise<Sheet> {
  const solid = things.filter((t) => t.kind !== "orb" && !t.hidden);
  if (!solid.length) throw new Error("There is nothing here to draw yet: my orb is light, not a solid.");
  return modeller("sheet", { things: await sources(project, solid), name: solid.length === 1 ? solid[0].name : project.name, date: today() });
}

const FILES = { stl: "model/stl", glb: "model/gltf-binary", svg: "image/svg+xml", dxf: "application/dxf" };
/** One thing, or the whole project, as a file on this device. Returns its name. */
export async function exportAs(as: keyof typeof FILES, project: Project, things: Thing[]): Promise<string> {
  const shown = things.filter((t) => !t.hidden);
  const drawn = as === "svg" || as === "dxf" ? await sheetOf(project, shown) : null;
  const data = drawn ? (as === "svg" ? writeSvg(drawn) : writeDxf(drawn)) : as === "stl" ? await modeller("stl", { things: await sources(project, shown.filter((t) => t.kind !== "orb")) }) : await modeller("pack", { things: await sources(project, shown), name: project.name, bake: true });
  const called = things.length === 1 ? things[0].name : project.name;
  const name = `${called.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "model"}${drawn ? "-blueprint" : ""}.${as}`;
  const url = URL.createObjectURL(new Blob([data], { type: FILES[as] }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return name;
}

// ------------------------------------------------------------------ carried out

const abilities = (): Done => ({
  label: "What I can make in 3D",
  reply: `I can make ${RECIPES.length} kinds of things to the sizes you say, floor plans, and the blueprint of any of them:\n\n${GROUPS.map((g) => `- **${g}**: ${RECIPES.filter((r) => r.group === g).map((r) => lower(r.name)).join(", ")}`).join("\n")}\n\nTry “make a 3D table 120 cm wide with 4 chairs”, “a floor plan for a 2 bedroom house”, or “show the blueprint”. They go in an AR project, and you can stand them in your room with your phone.`,
  card: { ...cardOf(openProject()), view: "projects", title: "AR Engine", note: `${plural(studio.state.projects.length, "project")} on this device` },
});

/** Builds what was asked, and says it: what, how large, where, and what of it I left out. */
async function make(drafts: Draft[], opts: { into?: { name?: string }; guard: () => void; label: string; by?: string; after?: string[]; then?: Doing[] }): Promise<Done> {
  opts.guard();
  const { then } = opts;
  const { project, things, fresh } = await makeThings(then ? drafts.map((d) => ({ ...d, moves: (thing: Thing) => withMoves(thing, then) })) : drafts, opts.into);
  showWork();
  if (then) playNow();
  const many = things.flat().length > 1;
  const said = drafts.map((d, i) => {
    const [first, ...more] = things[i];
    const size = things.length > 4 ? "" : `, ${sized(first)}${more.length ? " each" : ""}`;
    const at = d.place?.how === "on" ? ` on ${the(typeof d.place.what === "string" ? d.place.what : drafts[d.place.what].name)}` : d.place?.how === "round" ? ` round ${the(typeof d.place.what === "string" ? d.place.what : drafts[d.place.what].name)}` : "";
    return `${more.length ? `${more.length + 1} ${lower(d.name)}${/s$/i.test(d.name) ? "" : "s"}` : an(d.name)}${at}${size}`;
  });
  const where = fresh ? ` It is in a new AR project, ${quoted(project.name)}.` : ` Added to ${quoted(project.name)}.`;
  return {
    label: opts.label,
    by: opts.by,
    reply: [`Made ${listed(said)}.${drafts.length > 1 || things[0].length > 1 ? where.replace("It is", "They are") : where}`, then ? `${many ? "They" : "It"} ${sayAll(then, many)}: the ${many || then.length > 1 ? "clips are" : "clip is"} on the timeline.` : "", ...(opts.after ?? [])].filter(Boolean).join(" "),
    results: things.flat().slice(0, 12).map((t) => `${t.name} · ${sized(t)}`),
    card: cardOf(project, things[0][0]),
  };
}

/** A thing the library hasn't, put together from solids by the language model that is chosen. */
async function modelled(what: string, near: Ask[] | undefined, into: { name?: string } | undefined, guard: () => void, then?: Doing[]): Promise<Done> {
  const name = sentence(what.replace(/^(?:an? |the |some )/i, "")).slice(0, 60);
  const instead = near?.length ? ` The nearest I can make exactly is ${an(near[0].name)}: say “make a 3D ${lower(near[0].name)}”.` : "";
  const size = llm.size();
  // Measured: the SmolLM2 models write a line or two of nonsense for this, or the example back. Saying so is quicker.
  if (!cloudOn() && size !== "qwen")
    return { label: "Not one I know", reply: `I don't have ${what} among the ${RECIPES.length} things I build by rule, and ${writerLabel()} is too small to put one together from solids.${instead} Choose Qwen3 or your own cloud model in Settings and I'll try it, or describe it from shapes: “a 3D sphere on a cylinder”. You can also drop a .glb of it on the AR Engine.` };
  const stop = new AbortController();
  studio.set({ making: name });
  try {
    guard();
    const written = await llm.generate(modelTurns(what), () => {
      try {
        guard();
      } catch {
        stop.abort(); // you stopped it: the model is free for what comes next
      }
    }, { ...(cloudOn() ? {} : { maxNewTokens: 700 }), signal: stop.signal });
    guard();
    const by = writerLabel();
    const parts = readParts(written.text);
    if (!isOwn(parts, what)) return { label: "No model came of it", reply: `I asked ${by} to put ${what} together from solids, but it didn't write a usable one.${instead || " Describe it from shapes, or drop a .glb of it on the AR Engine."}` };
    const making: Making = { by: "parts", parts, asked: what, writer: by };
    return await make([{ name, make: making }], { into, guard, then, label: "Modelled it from solids", by: `${by} wrote ${plural(parts.length, "solid")}, and the modeller joined them`, after: [`${by} put it together from ${plural(parts.length, "solid")}, so take it as a sketch. Say what to change, like “make it red” or “make it 2 m tall”.`] });
  } finally {
    studio.set({ making: "" });
  }
}

const UNITS: Record<string, string> = { mm: "millimetres", cm: "centimetres", m: "metres" };

/** `guard` throws once the turn is over: called right before anything changes. */
export async function studioAction(command: StudioCommand, guard: () => void): Promise<Done> {
  await studioReady();
  switch (command.kind) {
    case "abilities":
      showArtifact(AR_ENGINE);
      return abilities();

    case "make": {
      const drafts = command.asks.map((ask): Draft => ({ name: ask.name, count: ask.count, place: ask.place, make: { by: "recipe", recipe: ask.recipe, set: settle(recipeOf(ask.recipe)!, settingsOf(ask)), ...(ask.color ? { color: ask.color } : {}), ...(ask.look ? { look: ask.look } : {}) } }));
      // What was asked past what a recipe can be: said, not made smaller in silence.
      const held = command.asks.flatMap((ask) => recipeOf(ask.recipe)!.params.filter((p) => !p.is && typeof ask.set[p.id] === "number" && ((ask.set[p.id] as number) > (p.most ?? 1e6) || (ask.set[p.id] as number) < (p.least ?? 0))).map((p) => `${p.label.toLowerCase()} ${sayLength((ask.set[p.id] as number) > (p.most ?? 1e6) ? p.most! : p.least!)}`));
      const done = await make(drafts, {
        into: command.project ?? (command.adds ? undefined : apart()),
        guard,
        then: command.then,
        label: "Built it in the AR Engine",
        after: [
          command.guessed ? `I took the sizes as ${UNITS[command.guessed]}.` : "",
          held.length ? `That is as far as it goes: ${listed(held)}.` : "",
          command.left.length ? `I couldn't do ${listed(command.left.map((l) => quoted(l)))}, so I left that out.` : "",
          command.blueprint ? "Its blueprint is open beside it." : "",
        ],
      });
      if (!command.blueprint) return done;
      studio.set({ sheet: studio.state.hand.length > 1 ? "" : studio.state.hand[0] });
      return { ...done, reply: done.reply.replace("Its blueprint is open beside it.", "Here is its blueprint: say “export it as SVG” or “as DXF” to keep it."), card: { ...done.card!, view: "blueprint" } };
    }

    case "plan": {
      const plan = layout(command.rooms, command.size);
      const done = await make([{ name: command.name, make: { by: "plan", plan } }], { into: command.project ?? apart(), guard, label: "Drew the floor plan" });
      const thing = openProject().things.find((t) => t.id === studio.state.hand[0]);
      studio.set({ sheet: thing?.id ?? null });
      return { ...done, reply: `Drew ${an(command.name)}, ${sayLength(plan.w)} by ${sayLength(plan.d)}, ${Math.round(floorArea(plan))} m² inside: ${sayRooms(plan)}. The blueprint is open, and the model of it in 3D is behind it, in ${quoted(openProject().name)}.${command.size.w ? "" : " I chose the size from the rooms: say “a floor plan … 12 by 9 m” for yours."}`, results: plan.rooms.map((r) => `${r.name} · ${sayLength(r.w)} × ${sayLength(r.d)}`), card: { ...done.card!, view: "blueprint" } };
    }

    case "model":
      return modelled(command.what, command.near, command.project ?? apart(), guard, command.then);

    case "change": {
      const things = meant(command.what, command.many).filter((t) => command.many !== "all" || t.kind !== "orb" || !(command.change.color || command.change.look));
      if (!things.length) return NOTHING;
      const changes = things.map((thing) => ({ id: thing.id, patch: { ...patchFor(thing, command.change), ...(command.then ? { motion: withMoves(thing, command.then) } : {}) } }));
      guard();
      const now = await changeThings(changes);
      showWork();
      const project = openProject();
      if (now.length === 1) studio.set({ picked: now[0].id });
      if (command.then) playNow();
      const does = command.then ? ` ${now.length > 1 ? "They" : "It"} ${sayAll(command.then, now.length > 1)} now.` : "";
      return {
        label: "Changed it in the AR Engine",
        reply: `${now.length === 1 ? sayChange(command.change, things[0], now[0]) : `Changed ${plural(now.length, "object")} in ${quoted(project.name)}: ${some(now, 5)}.`}${does}`,
        results: now.slice(0, 12).map((t) => `${t.name} · ${sized(t)}`),
        card: cardOf(project, now.length === 1 ? now[0] : undefined),
      };
    }

    case "animate": {
      const things = meant(command.what, command.many);
      if (!things.length) return NOTHING;
      guard();
      const now = await changeThings(things.map((t) => ({ id: t.id, patch: { motion: withMoves(t, [command.do, ...(command.then ?? [])]) } })));
      showWork();
      playNow();
      const clip = now[0].motion!.find((c) => c.move === command.do.move)!;
      const many = now.length > 1;
      if (command.then) return { label: "Animated it in the AR Engine", reply: `${many ? upper(some(now, 5)) : upper(the(now[0].name))} ${sayAll([command.do, ...command.then], many)} now. The clips are on the timeline: drag one to start it later, or its end to slow it down.`, results: now.slice(0, 12).map((t) => `${t.name} · ${sayMotion(t.motion ?? [], t.clips)}`), card: cardOf(openProject(), many ? undefined : now[0]) };
      const how = [clip.plays ? (clip.plays > 1 ? `${clip.plays} times` : "") : "over and over", clip.at ? `from ${clip.at} s on` : ""].filter(Boolean).join(", ");
      return {
        label: "Animated it in the AR Engine",
        reply: `${many ? `${upper(some(now, 5))} ${sayDoes(clip.move, true)}` : `${upper(the(now[0].name))} ${sayDoes(clip.move)}`} now${how ? `, ${how}` : ""}. ${many ? "Their clips are on the timeline: drag one to start it later" : "Its clip is on the timeline: drag it to start later"}, or its end to slow it down. Say “stop the animation” to take ${many ? "them" : "it"} off.`,
        results: now.slice(0, 12).map((t) => `${t.name} · ${sayMotion(t.motion ?? [], t.clips)}`),
        card: cardOf(openProject(), many ? undefined : now[0]),
      };
    }

    case "still": {
      const moves = (t: Thing) => !!t.motion?.some((c) => !command.move || c.move === command.move);
      // "Stop the animation" with nothing named: of the one in hand if it moves, else of whatever does.
      const said = meant(command.what, command.many).filter(moves);
      const things = said.length || command.what || command.many ? said : openProject().things.filter(moves);
      if (!things.length) return { label: "Nothing moves", reply: `Nothing ${command.move ? `${sayDoes(command.move)}` : "is animated"} there.` };
      guard();
      await changeThings(things.map((t) => ({ id: t.id, patch: { motion: command.move ? t.motion!.filter((c) => c.move !== command.move) : [] } })));
      showWork();
      return { label: "Took the animation off", reply: `${upper(listed(things.slice(0, 5).map((t) => the(t.name))))}${things.length > 5 ? ` and ${things.length - 5} more` : ""} ${things.length > 1 ? "stand" : "stands"} still${things.length === 1 && command.move && things[0].motion!.length > 1 ? `, apart from this: ${lower(sayMotion(things[0].motion!.filter((c) => c.move !== command.move), things[0].clips))}` : ""}. Say “undo” to have it back.`, card: cardOf(openProject(), things.length === 1 ? things[0] : undefined) };
    }

    case "pace": {
      const { move } = command;
      const moves = (c: Clip) => !move || c.move === move;
      const said = meant(command.what, command.many);
      const moving = said.filter((t) => t.motion?.some(moves));
      const things = moving.length || command.what ? moving : openProject().things.filter((t) => t.motion?.some(moves));
      // "Spin it faster", of something that stands still: it spins, and fast.
      if (!things.length && move && said.length) return studioAction({ kind: "animate", ...(command.what ? { what: command.what } : {}), ...(command.many ? { many: command.many } : {}), do: { move, speed: command.times } }, guard);
      if (!things.length) return { label: "Nothing moves", reply: "Nothing is animated there yet. Say what it should do, like “make it spin” or “make it bounce twice”." };
      guard();
      const now = await changeThings(things.map((t) => ({ id: t.id, patch: { motion: t.motion!.map((c) => (moves(c) ? { ...c, speed: clamp(c.speed * command.times, 0.1, 10) } : c)) } })));
      showWork();
      playNow();
      return { label: "Changed its pace", reply: `${upper(listed(now.slice(0, 5).map((t) => the(t.name))))} ${move ? sayDoes(move, now.length > 1) : now.length > 1 ? "move" : "moves"} ${command.times > 1 ? "faster" : "slower"} now, at ${Number(now[0].motion!.find(moves)!.speed.toFixed(2))} times the usual speed.`, card: cardOf(openProject(), now.length === 1 ? now[0] : undefined) };
    }

    case "play": {
      const project = openProject();
      const moving = project.things.filter((t) => t.motion?.length && !t.hidden);
      if (!moving.length) return { label: "Nothing moves yet", reply: "Nothing in this project is animated yet. Say what should move, like “make it spin”, “make it drop in” or “make it bounce twice”." };
      showWork();
      playNow();
      return { label: "Played it", reply: `Playing ${quoted(project.name)}: ${listed(moving.slice(0, 5).map((t) => `${the(t.name)} (${lower(sayMotion(t.motion!, t.clips))})`))}${moving.length > 5 ? ` and ${moving.length - 5} more` : ""}.`, card: cardOf(project) };
    }

    case "remove": {
      const home = openProject().id === HOME;
      const things = meant(command.what, command.many).filter((t) => !(home && command.many === "all" && t.kind === "orb"));
      if (!things.length) return NOTHING;
      guard();
      removeThings(things.map((t) => t.id));
      showWork();
      return { label: "Took it out", reply: `Took out ${things.length > 5 ? plural(things.length, "object") : listed(things.map((t) => the(t.name)))}. Say “undo” to have ${things.length > 1 ? "them" : "it"} back.`, results: things.slice(0, 12).map((t) => t.name), card: cardOf(openProject()) };
    }

    case "copy": {
      const [thing] = meant(command.what);
      if (!thing) return NOTHING;
      guard();
      const copy = copyThing(thing.id);
      showWork();
      return { label: "Made a copy", reply: `Made another ${lower(thing.name.replace(/ \d+$/, ""))} beside it: ${quoted(copy.name)}.`, card: cardOf(openProject(), copy) };
    }

    case "size": {
      const things = meant(command.what, command.many);
      if (!things.length) return NOTHING;
      const card = cardOf(openProject(), things.length === 1 ? things[0] : undefined);
      if (things.length > 1) return { label: "Measured them", reply: `${things.slice(0, 8).map((t) => `${t.name}: ${sized(t)}`).join("; ")}${things.length > 8 ? "; and more" : ""}.`, card };
      const [thing] = things;
      return { label: "Measured it", reply: `${upper(the(thing.name))} is ${sized(thing)}${thing.kind === "orb" ? "" : " (wide, deep, high)"}${thing.volume ? `, ${sayVolume(thing.volume * thing.pose.s ** 3)} of material` : ""}.`, card };
    }

    case "things": {
      const project = openProject();
      showWork();
      return project.things.length
        ? { label: "Looked at the project", reply: `${quoted(project.name)} has ${plural(project.things.length, "object")}:\n\n${project.things.slice(0, 20).map((t) => `- **${t.name}**: ${[sized(t), t.make && t.make.by !== "recipe" ? sayMaking(t.make) : "", t.hidden ? "hidden" : ""].filter(Boolean).join(", ")}`).join("\n")}${project.things.length > 20 ? `\n\nAnd ${project.things.length - 20} more.` : ""}`, card: cardOf(project) }
        : NOTHING;
    }

    case "undo":
    case "redo": {
      guard();
      const back = command.kind === "undo";
      const project = back ? undo() : redo();
      if (!project) return { label: back ? "Nothing to undo" : "Nothing to redo", reply: back ? "There is nothing to undo in the AR Engine." : "There is nothing to redo in the AR Engine." };
      showWork();
      const gone = !projectBy(project.id);
      return { label: back ? "Took it back" : "Did it again", reply: gone ? `${back ? "Undone" : "Done again"}: ${quoted(project.name)} is gone.` : `${back ? "Undone" : "Done again"}, in ${quoted(project.name)}.`, ...(gone ? {} : { card: cardOf(projectBy(project.id)!) }) };
    }

    case "projects": {
      showWork("projects");
      const all = inOrder();
      return { label: "Looked at the AR projects", reply: `You have ${plural(all.length, "AR project")}:\n\n${sayProjects(all)}\n\nSay “open the … AR project” or “create a new AR project called …”.`, card: { project: openProject().id, title: "AR projects", note: `${plural(all.length, "project")} on this device`, view: "projects" } };
    }

    case "blueprint": {
      const project = openProject();
      const things = command.what === undefined && !studio.state.hand.length ? project.things : meant(command.what);
      const sheet = await sheetOf(project, things);
      guard();
      studio.set({ sheet: things.length === 1 ? things[0].id : "", picked: things.length === 1 ? things[0].id : "" });
      showWork();
      return { label: "Drew the blueprint", reply: `Here is the blueprint of ${things.length === 1 ? the(things[0].name) : quoted(project.name)}, at ${sheet.scale} on A3. Say “export it as SVG” to print it, or “as DXF” for a CAD program.`, card: { ...cardOf(project, things.length === 1 ? things[0] : undefined), view: "blueprint" } };
    }

    case "export": {
      const project = openProject();
      const things = command.what !== undefined ? meant(command.what) : studio.state.picked ? meant(undefined) : project.things;
      if (!things.length) return NOTHING;
      guard();
      const name = await exportAs(command.as, project, things);
      const moves = command.as === "glb" && things.some((t) => t.motion?.length);
      const what = { stl: "for a 3D printer, in millimetres", glb: "for any other 3D program", svg: "the blueprint, ready to print", dxf: "the blueprint, for a CAD program" }[command.as];
      return { label: "Exported it", reply: `Saved **${name}** to your downloads: ${what}${moves ? ", with its animation" : ""}.`, results: [name], card: cardOf(project, things.length === 1 ? things[0] : undefined) };
    }

    case "project":
      return aboutProject(command, guard);
  }
}

async function aboutProject(command: Extract<StudioCommand, { kind: "project" }>, guard: () => void): Promise<Done> {
  if (command.act === "new") {
    guard();
    const project = newProject(command.name, { track: command.track });
    showWork();
    return { label: "Started an AR project", reply: `Started ${quoted(project.name)}, ${project.track === "image" ? "for a picture: choose the one your phone looks for in View in AR" : "for your room"}. It is empty: tell me what goes in it, like “add a 3D sofa 2 m wide”.`, card: cardOf(project) };
  }
  const found = command.name === undefined ? openProject() : findProject(command.name);
  if (Array.isArray(found)) {
    const all = found.length ? found : inOrder();
    return { label: "Which AR project?", reply: `${found.length ? `More than one is like ${quoted(command.name!)}` : `I have no AR project called ${quoted(command.name!)}`}. These are ${found.length ? "they" : "the ones I have"}:\n\n${sayProjects(all)}`, card: { project: openProject().id, title: "AR projects", note: `${plural(studio.state.projects.length, "project")} on this device`, view: "projects" } };
  }
  switch (command.act) {
    case "open":
      guard();
      openNow(found.id);
      showWork();
      return { label: "Opened it", reply: `Opened ${quoted(found.name)}: ${found.things.length ? some(found.things, 5) : "nothing in it yet"}.`, card: cardOf(found) };
    case "rename": {
      if (!command.to) return { label: "Asked its name", reply: `What should I call it? Say “rename the project to …”.` };
      guard();
      renameProject(found.id, command.to);
      return { label: "Renamed it", reply: `${quoted(found.name)} is called ${quoted(projectBy(found.id)!.name)} now.`, card: cardOf(projectBy(found.id)!) };
    }
    case "copy": {
      guard();
      const copy = await copyProject(found.id);
      showWork();
      return { label: "Copied it", reply: `Made a copy of ${quoted(found.name)}: ${quoted(copy.name)}. It is open.`, card: cardOf(copy) };
    }
    case "delete":
      guard();
      removeProject(found.id);
      showWork("projects");
      return { label: "Deleted it", reply: `Deleted ${quoted(found.name)}${found.live ? ", and its link stops working" : ""}. Say “undo” to have it back.`, card: { project: openProject().id, title: "AR projects", note: `${plural(studio.state.projects.length, "project")} on this device`, view: "projects" } };
    default:
      guard();
      if (studio.state.open !== found.id) openNow(found.id);
      showAr(true);
      return { label: "Opened View in AR", reply: `View in AR is open for ${quoted(found.name)}. ${isLive(found) === "yes" ? "Scan" : "Put it on your phone there, then scan"} the code with the phone's camera${found.track === "image" ? " and point it at the picture" : ""}.`, card: cardOf(found, undefined, "phone") };
  }
}
