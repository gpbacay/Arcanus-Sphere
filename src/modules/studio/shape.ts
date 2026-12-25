// What an AR project is made of, and the sizes everything in it is held to. A project is a floor with things on it:
// Arcanus's orb, things Arcanus made (a recipe with its numbers, a floor plan, or a list of parts), and files you brought
// (.glb). Made things keep how they are made, never their triangles, so any of them can be changed later by its numbers.
// Pure: the page, the kernel's worker, the chat and shape.check.ts all read this one description.
//
// Two frames. Inside a thing: millimetres, Z up, standing on z = 0, as drawings and 3D printers have it. In a project:
// metres, Y up, the floor at y = 0, as three.js and a phone's camera have it. pack.ts turns the one into the other.

// eslint-disable-next-line no-restricted-imports -- Node runs studio.check.ts and can't resolve "@/"; motion.ts is pure
import { motionOf, type Clip } from "../../shared/motion.ts";

export type Vec = [number, number, number];
export type Point = [number, number];

/** How light falls on a part. */
export type Look = "matte" | "gloss" | "metal" | "glass";
export const LOOKS: Look[] = ["matte", "gloss", "metal", "glass"];

/**
 * One solid. `size`, in mm:
 *   box    wide (x), deep (y), high (z)
 *   rod    across at the foot, across at the top, high. `sides`: a prism of that many sides instead of a round
 *   ball   across x, y, z
 *   ring   across outside, thick
 *   wedge  wide, deep, high: a ramp that rises toward the back (y)
 *   slab   high: `outline` pushed up, its inner outlines holes. `twist` degrees, `taper` how large its top is
 *   lathe  none: `outline`, as [out from the middle, up], turned round the z axis. `turned`: only so many degrees
 *   pipe   across: round, along `path`
 *   text   as high as its letters are, thick
 * `at` is the middle of its foot (ball, ring: the lowest point; slab, lathe, pipe: their own origin), `turn` in degrees
 * about x, y, z there. `op`: added, cut out of everything before it, or kept only where it is.
 */
export type Part = {
  kind: "box" | "rod" | "ball" | "ring" | "wedge" | "slab" | "lathe" | "pipe" | "text";
  size?: number[];
  at?: Vec;
  turn?: Vec;
  op?: "add" | "cut" | "keep";
  color?: string;
  look?: Look;
  /** Corners rounded by this much: the upright ones, or with `soft` every one. */
  round?: number;
  soft?: boolean;
  sides?: number;
  outline?: Point[][];
  path?: Vec[];
  twist?: number;
  taper?: number;
  turned?: number;
  text?: string;
};
export const PART_KINDS: Part["kind"][] = ["box", "rod", "ball", "ring", "wedge", "slab", "lathe", "pipe", "text"];

/** The numbers and words a recipe is made with, by their id. */
export type Settings = Record<string, number | string>;

/** How a made thing is made. */
export type Making =
  | { by: "recipe"; recipe: string; set: Settings; color?: string; look?: Look }
  | { by: "plan"; plan: import("./floor.ts").Plan }
  | { by: "parts"; parts: Part[]; asked: string; writer?: string; color?: string; look?: Look };

/** Where it stands: metres, radians, and how many times its own size. */
export type Pose = { p: Vec; r: Vec; s: number };

export type Thing = {
  id: string;
  name: string;
  kind: "orb" | "made" | "file";
  make?: Making;
  /** kind "file": its name in the project's folder. */
  file?: string;
  pose: Pose;
  hidden?: boolean;
  /** Its size as made, in mm: wide, deep, high. Known once it has been built. */
  size?: Vec;
  /** How much of it is material, in cubic mm. */
  volume?: number;
  /** How it moves: its track in the timeline (motion.ts). */
  motion?: Clip[];
  /** kind "file": the animations it came with, and how long each is, in seconds. */
  clips?: { name: string; length: number }[];
};

/** How a phone holds the project: on the floor of the room, or on a printed picture. */
export type Track = "world" | "image";

export type Project = {
  id: string;
  name: string;
  about?: string;
  track: Track;
  things: Thing[];
  /** The picture a phone looks for, kept in the project's folder. */
  target?: string;
  /** When it was last put online for phones, and what it held then. */
  live?: { at: number; print: string };
  /** A small picture of it, a data: URL the page took. */
  thumb?: string;
  made: number;
  changed: number;
};

/** The first project: Arcanus's own body. It is always there, whatever else is in it. */
export const HOME = "a7ca900000000001";
/** The orb's radius in its own units, and where its middle floats over the floor when it stands alone. */
export const ORB_R = 1.45;
export const ORB_UP = 1.75;

export const MAX_THINGS = 60;
export const MAX_PARTS = 400;
export const MAX_PROJECTS = 60;
export const MAX_FILE = 24_000_000;
export const MAX_NAME = 60;
/** Smallest and largest anything may measure, in mm: a tenth of a millimetre, and 200 m. */
export const LEAST = 0.1;
export const MOST = 200_000;

// ------------------------------------------------------------------ checked

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const clamp = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));
export const nameOf = (value: unknown, otherwise = "") => (typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, MAX_NAME) : "") || otherwise;
export const validId = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{16}$/.test(value);
export const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** "#rgb", "#rrggbb", or undefined. */
export function colorOf(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const hex = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  return /^#[0-9a-f]{3}$/.test(hex) ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : undefined;
}

const vec = (value: unknown, otherwise: Vec, most: number): Vec =>
  Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every(finite) ? (value.slice(0, 3).map((n: number) => clamp(n, -most, most)) as Vec) : otherwise;

/** A pose as a page, a file or the chat gives it, held to a room's size. */
export function poseOf(value: unknown, was: Pose = { p: [0, 0, 0], r: [0, 0, 0], s: 1 }): Pose {
  const pose = (value ?? {}) as Partial<Pose>;
  return { p: vec(pose.p, was.p, 1000), r: vec(pose.r, was.r, 1000), s: finite(pose.s) && pose.s > 0 ? clamp(pose.s, 0.001, 1000) : was.s };
}

const points = (value: unknown, dims: number): number[][] | undefined => {
  if (!Array.isArray(value) || value.length < 2 || value.length > 2000) return undefined;
  const list = value.filter((p): p is number[] => Array.isArray(p) && p.length >= dims && p.slice(0, dims).every(finite)).map((p) => p.slice(0, dims).map((n) => clamp(n, -MOST, MOST)));
  return list.length === value.length ? list : undefined;
};

const SIZES: Record<Part["kind"], number> = { box: 3, rod: 3, ball: 3, ring: 2, wedge: 3, slab: 1, lathe: 0, pipe: 1, text: 2 };

/** A part read from a file or a language model: what is missing or wild is put right, and what can't be a solid is null. */
export function partOf(value: unknown): Part | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  const kind = PART_KINDS.find((k) => k === raw.kind);
  if (!kind) return null;
  const size = (Array.isArray(raw.size) ? raw.size : []).filter(finite).slice(0, 3);
  if (size.length < SIZES[kind]) return null;
  // Only a cone's tip may be nothing across.
  const held = size.map((n, i) => (kind === "rod" && i < 2 && n <= 0 ? 0 : clamp(Math.abs(n), LEAST, MOST)));
  if (kind === "rod" && held[0] + held[1] === 0) return null;
  const outline = Array.isArray(raw.outline) ? raw.outline.slice(0, 200).map((ring) => points(ring, 2)).filter((ring): ring is Point[] => !!ring && ring.length > 2) : undefined;
  if ((kind === "slab" || kind === "lathe") && !outline?.length) return null;
  const path = kind === "pipe" ? (points(raw.path, 3) as Vec[] | undefined) : undefined;
  if (kind === "pipe" && !path) return null;
  const text = kind === "text" ? nameOf(raw.text) : undefined;
  if (kind === "text" && !text) return null;
  const op = raw.op === "cut" || raw.op === "keep" ? raw.op : undefined;
  const color = colorOf(raw.color);
  const look = LOOKS.find((l) => l === raw.look);
  return {
    kind,
    ...(held.length ? { size: held } : {}),
    ...(raw.at ? { at: vec(raw.at, [0, 0, 0], MOST) } : {}),
    ...(raw.turn ? { turn: vec(raw.turn, [0, 0, 0], 3600) } : {}),
    ...(op ? { op } : {}),
    ...(color ? { color } : {}),
    ...(look ? { look } : {}),
    ...(finite(raw.round) && raw.round > 0 ? { round: raw.round } : {}),
    ...(raw.soft === true ? { soft: true } : {}),
    ...(finite(raw.sides) && raw.sides >= 3 ? { sides: Math.round(clamp(raw.sides, 3, 128)) } : {}),
    ...(outline ? { outline } : {}),
    ...(path ? { path } : {}),
    ...(finite(raw.twist) ? { twist: clamp(raw.twist, -3600, 3600) } : {}),
    ...(finite(raw.taper) ? { taper: clamp(raw.taper, 0, 10) } : {}),
    ...(finite(raw.turned) ? { turned: clamp(raw.turned, 1, 360) } : {}),
    ...(text ? { text } : {}),
  };
}
export const partsOf = (value: unknown): Part[] => (Array.isArray(value) ? value.slice(0, MAX_PARTS).map(partOf).filter((p): p is Part => !!p) : []);

function makingOf(value: unknown): Making | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  const own = { ...(colorOf(raw.color) ? { color: colorOf(raw.color) } : {}), ...(LOOKS.some((l) => l === raw.look) ? { look: raw.look as Look } : {}) };
  if (raw.by === "recipe" && typeof raw.recipe === "string") {
    const set = Object.fromEntries(Object.entries((raw.set ?? {}) as Settings).filter(([, v]) => finite(v) || typeof v === "string").slice(0, 40));
    return { by: "recipe", recipe: raw.recipe, set, ...own };
  }
  if (raw.by === "plan" && raw.plan && typeof raw.plan === "object") return raw as Making; // floor.ts holds it to a plan when it is built
  if (raw.by === "parts") {
    const parts = partsOf(raw.parts);
    return parts.length ? { by: "parts", parts, asked: nameOf(raw.asked), ...(typeof raw.writer === "string" ? { writer: raw.writer.slice(0, 80) } : {}), ...own } : null;
  }
  return null;
}

export function thingOf(value: unknown): Thing | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (!validId(raw.id)) return null;
  const kind = raw.kind === "orb" || raw.kind === "file" ? raw.kind : "made";
  const make = kind === "made" ? makingOf(raw.make) : null;
  const file = kind === "file" && typeof raw.file === "string" && /^[\w.-]{1,80}$/.test(raw.file) ? raw.file : undefined;
  if ((kind === "made" && !make) || (kind === "file" && !file)) return null;
  const size = Array.isArray(raw.size) && raw.size.length === 3 && raw.size.every(finite) ? (raw.size as Vec) : undefined;
  const clips = kind === "file" ? clipsOf(raw.clips) : [];
  const motion = motionOf(raw.motion).filter((c) => c.move !== "file" || c.clip! < clips.length);
  return {
    id: raw.id,
    name: nameOf(raw.name, kind === "orb" ? "Arcanus" : "Object"),
    kind,
    ...(make ? { make } : {}),
    ...(file ? { file } : {}),
    pose: poseOf(raw.pose),
    ...(raw.hidden === true ? { hidden: true } : {}),
    ...(size ? { size } : {}),
    ...(finite(raw.volume) ? { volume: raw.volume } : {}),
    ...(motion.length ? { motion } : {}),
    ...(clips.length ? { clips } : {}),
  };
}
/** The animations a file came with, as its project's file has them. */
const clipsOf = (value: unknown) =>
  (Array.isArray(value) ? value : []).slice(0, 100).flatMap((c: { name?: unknown; length?: unknown } | null) => (c && finite(c.length) && c.length > 0 ? [{ name: nameOf(c.name, "Animation"), length: c.length }] : []));

/** A project as its file has it, or null when the file isn't one. */
export function projectOf(value: unknown): Project | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  if (!validId(raw.id)) return null;
  const live = raw.live as Project["live"];
  const things = (Array.isArray(raw.things) ? raw.things : []).slice(0, MAX_THINGS).map(thingOf).filter((t): t is Thing => !!t);
  return {
    id: raw.id,
    name: nameOf(raw.name, "Untitled"),
    ...(nameOf(raw.about) ? { about: nameOf(raw.about) } : {}),
    track: raw.track === "image" ? "image" : "world",
    things: things.filter((t, i) => t.kind !== "orb" || things.findIndex((o) => o.kind === "orb") === i), // one orb: there is one Arcanus
    ...(typeof raw.target === "string" && /^[\w.-]{1,80}$/.test(raw.target) ? { target: raw.target } : {}),
    ...(live && finite(live.at) && typeof live.print === "string" ? { live: { at: live.at, print: live.print } } : {}),
    ...(typeof raw.thumb === "string" && /^data:image\/(?:webp|png|jpeg);base64,/.test(raw.thumb) && raw.thumb.length < 120_000 ? { thumb: raw.thumb } : {}),
    made: finite(raw.made) ? raw.made : 0,
    changed: finite(raw.changed) ? raw.changed : 0,
  };
}

/** The orb in a project of its own: as it has always stood, floating over the grid. */
export const orbAlone = (): Thing => ({ id: newId(), name: "Arcanus", kind: "orb", pose: { p: [0, ORB_UP, 0], r: [0, 0, 0], s: 1 } });
/** The orb beside other things, floating: a ball 40 cm across at chest height in a room, and as much smaller and lower as
 *  they are smaller than one, so a robot of 15 cm isn't lost under it. */
export function orbAmong(things: Thing[] = []): Thing {
  const all = things.map(reach);
  const right = Math.max(0, ...all.map((r) => r.x[1]));
  const most = Math.max(0, ...all.flatMap((r) => [r.y[1], r.x[1] - r.x[0], r.z[1] - r.z[0]]));
  const s = most ? clamp((most * 0.6) / (2 * ORB_R), 0.005, 0.14) : 0.14;
  return { id: newId(), name: "Arcanus", kind: "orb", pose: { p: [things.length ? right + s * ORB_R * 1.6 : 0, s * 8.6, 0], r: [0, 0, 0], s } };
}

// ------------------------------------------------------------------ measured

/** How far a thing reaches across the floor and up, in metres, as it stands: its box, turned about the upright only. */
export function reach(thing: Thing): { x: [number, number]; y: [number, number]; z: [number, number] } {
  const { p, r, s } = thing.pose;
  if (thing.kind === "orb") return { x: [p[0] - ORB_R * s, p[0] + ORB_R * s], y: [p[1] - ORB_R * s, p[1] + ORB_R * s], z: [p[2] - ORB_R * s, p[2] + ORB_R * s] };
  const [w, d, h] = (thing.size ?? [500, 500, 500]).map((mm) => (mm / 1000) * s);
  const [c, n] = [Math.abs(Math.cos(r[1])), Math.abs(Math.sin(r[1]))];
  const [hx, hz] = [(w * c + d * n) / 2, (w * n + d * c) / 2];
  return { x: [p[0] - hx, p[0] + hx], y: [p[1], p[1] + h], z: [p[2] - hz, p[2] + hz] };
}

/** A length as people say it: "4.5 mm", "12 cm", "1.2 m". */
export function sayLength(mm: number): string {
  const trim = (n: number, places: number) => String(Number(n.toFixed(places)));
  if (Math.abs(mm) >= 1000) return `${trim(mm / 1000, 2)} m`;
  return Math.abs(mm) >= 100 ? `${trim(mm / 10, 1)} cm` : `${trim(mm, 1)} mm`;
}
/** "120 × 60 × 75 cm": all three in the one unit that suits the largest. */
export function saySize([w, d, h]: Vec, times = 1): string {
  const all = [w, d, h].map((n) => n * times);
  const most = Math.max(...all);
  const [per, unit, places] = most >= 3000 ? [1000, "m", 2] : most >= 200 ? [10, "cm", 1] : [1, "mm", 1];
  return `${all.map((n) => Number((n / (per as number)).toFixed(places as number))).join(" × ")} ${unit}`;
}
/** "350 cm³", "1.2 litres" is not said: it is how much material, not what it holds. */
export const sayVolume = (mm3: number) => (mm3 >= 1e7 ? `${Number((mm3 / 1e9).toPrecision(2))} m³` : `${Number((mm3 / 1000).toFixed(mm3 < 1e4 ? 1 : 0))} cm³`);
