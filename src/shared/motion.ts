// How a thing in an AR project moves: the clips on its track in the AR Engine's timeline. A clip is one of the moves below
// (spin, float, drop in …), keys you recorded, or an animation a .glb of yours came with. Every clip says how far the thing
// is from where it rests, so clips add up: a rocket can drop in and go on spinning, and moving it moves all of it.
// The AR Engine's page is sealed and can't import this: it is handed the moves' samples (studio.library) and has the same
// few lines of arithmetic, which motion.check.ts holds to these. A phone (sphere/model.ts) and a saved .glb (studio/files.ts)
// use these, so the three show one thing. Pure.

type Vec = [number, number, number];
export type Quat = [number, number, number, number];
/** How far from where it rests: metres along the project's axes, a turn about its own middle foot, and times its size. */
export type Offset = { p: Vec; q: Quat; s: number };
/** One moment you recorded, `t` seconds into the clip. */
export type Key = { t: number } & Offset;

export type Clip = {
  id: string;
  /** One of MOVES, "keys" (yours) or "file" (one the .glb came with). */
  move: string;
  /** When it starts, and how long one play of it takes at its own speed: seconds. */
  at: number;
  length: number;
  /** How many times it plays, 0: over and over. */
  plays: number;
  speed: number;
  /** Over, it stays as it ended instead of going back to where it rests. */
  hold: boolean;
  /** How much: metres, degrees or a share of its size, by the move. */
  amount?: number;
  /** "keys": what was recorded, in order, and whether it eases from one to the next. */
  keys?: Key[];
  smooth?: boolean;
  /** "file": which of the file's animations, and from where in it, in seconds. */
  clip?: number;
  from?: number;
};

export const MAX_CLIPS = 8;
export const MAX_KEYS = 60;
export const LONGEST = 600; // seconds
export const STILL: Offset = { p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 };

const clamp = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));

// ------------------------------------------------------------------ the moves

type Sample = [px: number, py: number, pz: number, rx: number, ry: number, rz: number, s: number];
export type Move = {
  id: string;
  name: string;
  group: "Over and over" | "Coming in" | "Going out";
  /** What the chat takes for it (command.ts). */
  words: string;
  length: number;
  plays: number;
  hold: boolean;
  /** What `amount` is of, and how much of it it starts with: `size`, times how large the thing is. */
  unit: "m" | "°" | "×";
  amount: number;
  size?: boolean;
  most: number;
  /** One play in even steps, for an amount of 1: metres, degrees, and how much larger. How much larger goes by the amount
   *  only where that is what it is of ("×"). */
  frames: Sample[];
};

const TURN = Math.PI * 2;
const rise = (u: number) => u * u * (3 - 2 * u);
/** Falls, and bounces twice as it lands. */
const land = (u: number) => {
  const [n, d] = [7.5625, 2.75];
  if (u < 1 / d) return n * u * u;
  if (u < 2 / d) return n * (u - 1.5 / d) ** 2 + 0.75;
  if (u < 2.5 / d) return n * (u - 2.25 / d) ** 2 + 0.9375;
  return n * (u - 2.625 / d) ** 2 + 0.984375;
};
const spring = (u: number) => (u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(u * 11) * (1 - u));
const STEPS = 48;
const played = (at: (u: number) => Partial<Record<"x" | "y" | "z" | "rx" | "ry" | "rz" | "s", number>>): Sample[] =>
  Array.from({ length: STEPS + 1 }, (_, i) => {
    const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 0 } = at(i / STEPS);
    return [x, y, z, rx, ry, rz, s].map((n) => Number(n.toFixed(5)) + 0) as Sample;
  });
const loop = { group: "Over and over", plays: 0, hold: false } as const;
const enter = { group: "Coming in", plays: 1, hold: true } as const;
const leave = { group: "Going out", plays: 1, hold: true } as const;

export const MOVES: Move[] = [
  { id: "spin", name: "Spin", words: "spin(?:ning)?|rotat(?:e|ing)|turn(?:ing)? (?:round|around)|twirl(?:ing)?|revolv(?:e|ing)", ...loop, length: 4, unit: "°", amount: 360, most: 3600, frames: played((u) => ({ ry: u })) },
  { id: "float", name: "Float", words: "float(?:ing)?(?: up and down)?|hover(?:ing)?|levitat(?:e|ing)|bob(?:bing)?(?: up and down)?|(?:go(?:ing)?|move|moving) up and down", ...loop, length: 3, unit: "m", amount: 0.18, size: true, most: 20, frames: played((u) => ({ y: (1 - Math.cos(u * TURN)) / 2 })) },
  { id: "bounce", name: "Bounce", words: "bounc(?:e|ing)(?: up and down)?|hop(?:ping)?|jump(?:ing)?", ...loop, length: 0.9, unit: "m", amount: 0.35, size: true, most: 20, frames: played((u) => ({ y: 4 * u * (1 - u) })) },
  { id: "pulse", name: "Pulse", words: "puls(?:e|ate|ing|ating)|throb(?:bing)?|breath(?:e|ing)|grow(?:ing)? and shrink(?:ing)?|heart ?beat", ...loop, length: 1.4, unit: "×", amount: 0.15, most: 5, frames: played((u) => ({ s: (1 - Math.cos(u * TURN)) / 2 })) },
  { id: "sway", name: "Look around", words: "look(?:ing)? around|turn(?:ing)? (?:from )?side to side|sway(?:ing)?", ...loop, length: 4, unit: "°", amount: 40, most: 180, frames: played((u) => ({ ry: Math.sin(u * TURN) })) },
  { id: "swing", name: "Swing", words: "swing(?:ing)?|rock(?:ing)?(?: back and forth)?|wobbl(?:e|ing)|tilt(?:ing)?", ...loop, length: 2, unit: "°", amount: 12, most: 90, frames: played((u) => ({ rz: Math.sin(u * TURN) })) },
  { id: "circle", name: "Circle", words: "circl(?:e|ing)|orbit(?:ing)?|(?:go|fly|mov|travel)(?:e|ing)? (?:round )?in (?:a )?circles?", ...loop, length: 6, unit: "m", amount: 0.6, size: true, most: 50, frames: played((u) => ({ x: Math.sin(u * TURN), z: Math.cos(u * TURN) - 1 })) },
  { id: "patrol", name: "Back and forth", words: "(?:mov|driv|walk|slid|go)(?:e|ing)? (?:back and forth|side to side|left and right)|patrol(?:ling)?", ...loop, length: 4, unit: "m", amount: 0.6, size: true, most: 50, frames: played((u) => ({ x: Math.sin(u * TURN) })) },
  { id: "shake", name: "Shake", words: "shak(?:e|ing)|vibrat(?:e|ing)|trembl(?:e|ing)|rattl(?:e|ing)|jitter(?:ing)?", ...loop, length: 0.5, unit: "m", amount: 0.03, size: true, most: 5, frames: played((u) => ({ x: Math.sin(u * TURN * 3) * (1 - 0.3 * u), z: Math.sin(u * TURN * 2) * 0.4 })) },

  { id: "grow", name: "Grow in", words: "grow in|grow(?: from nothing)?|pop(?:ping)?(?: (?:in|up))?|appear(?:ing)?|zoom in|scale in", ...enter, length: 0.9, unit: "×", amount: 1, most: 1, frames: played((u) => ({ s: spring(u) - 1 })) },
  { id: "drop", name: "Drop in", words: "drop(?:ping)?(?: in| down| from (?:above|the sky))?|fall(?:ing)?(?: in| down| from (?:above|the sky))?|land(?:ing)?", ...enter, length: 1.2, unit: "m", amount: 1.6, size: true, most: 50, frames: played((u) => ({ y: 1 - land(u) })) },
  { id: "slide", name: "Slide in", words: "slid(?:e|ing) in(?: from (?:the )?(?:left|side))?|fly(?:ing)? in|come in|roll(?:ing)? in", ...enter, length: 1.2, unit: "m", amount: 2, size: true, most: 50, frames: played((u) => ({ x: -((1 - u) ** 3) })) },
  { id: "raise", name: "Rise up", words: "ris(?:e|ing)(?: up)?(?: from (?:the )?(?:floor|ground))?", ...enter, length: 1.4, unit: "m", amount: 1.05, size: true, most: 50, frames: played((u) => ({ y: rise(u) - 1 })) },
  { id: "whirl", name: "Whirl in", words: "whirl(?:ing)?(?: in)?|spiral(?:ing)?(?: in)?", ...enter, length: 1.4, unit: "°", amount: 540, most: 3600, frames: played((u) => ({ ry: rise(u) - 1, s: rise(Math.min(1, u * 1.4)) - 1 })) },

  { id: "shrink", name: "Shrink away", words: "shrink(?:ing)?(?: away)?|disappear(?:ing)?|vanish(?:ing)?|fade(?: out)?|zoom out|scale out", ...leave, length: 0.8, unit: "×", amount: 1, most: 1, frames: played((u) => ({ s: -rise(u) })) },
  { id: "launch", name: "Take off", words: "tak(?:e|ing) off|launch(?:ing)?|lift(?:ing)? off|blast(?:ing)? off|fly(?:ing)? (?:away|off|up)", ...leave, length: 2.5, unit: "m", amount: 6, size: true, most: 200, frames: played((u) => ({ y: u ** 3 })) },
  { id: "exit", name: "Slide away", words: "slid(?:e|ing) (?:away|out|off)|leav(?:e|ing)|driv(?:e|ing) (?:away|off)|roll(?:ing)? away", ...leave, length: 1.2, unit: "m", amount: 2, size: true, most: 50, frames: played((u) => ({ x: u ** 3 })) },
];
export const moveBy = (id: string) => MOVES.find((m) => m.id === id);
/** A shape that comes in is out of sight until it does; one that goes out is there until it goes. */
const waits = (clip: Clip) => clip.move === "keys" || clip.move === "file" || moveBy(clip.move)?.group === "Coming in";

// ------------------------------------------------------------------ checked

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: unknown, otherwise: number, least: number, most: number) => (finite(v) ? clamp(v, least, most) : otherwise);
const round = (n: number, places = 3) => Number(n.toFixed(places)) + 0;

function keyOf(value: unknown): Key | null {
  const { t, p, q, s } = (value ?? {}) as Partial<Key>;
  if (!finite(t) || t < 0) return null;
  const at = Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every(finite) ? (p.slice(0, 3).map((n) => round(clamp(n, -1000, 1000), 5)) as Vec) : STILL.p;
  const long = Array.isArray(q) && q.length === 4 && q.every(finite) ? Math.hypot(...q) : 0;
  return { t: round(Math.min(t, LONGEST)), p: at, q: long > 1e-6 ? (q!.map((n) => round(n / long, 6)) as Quat) : STILL.q, s: num(s, 1, 0.001, 1000) };
}

const newClipId = () => [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("");

/** A clip as a page, a file or the chat gives it, put right; null when it is no move at all. */
export function clipOf(value: unknown): Clip | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  const move = raw.move === "keys" || raw.move === "file" ? null : moveBy(String(raw.move));
  if (move === undefined) return null;
  const keys = raw.move === "keys" ? (Array.isArray(raw.keys) ? raw.keys : []).map(keyOf).filter((k): k is Key => !!k).sort((a, b) => a.t - b.t).filter((k, i, all) => k.t !== all[i + 1]?.t).slice(0, MAX_KEYS) : undefined;
  if (keys && !keys.length) return null;
  return {
    id: typeof raw.id === "string" && /^[a-f0-9]{8}$/.test(raw.id) ? raw.id : newClipId(),
    move: String(raw.move),
    at: round(num(raw.at, 0, 0, LONGEST)),
    // Recorded keys are as long as they go: the last one ends it.
    length: keys ? Math.max(0.1, keys.at(-1)!.t) : round(num(raw.length, move?.length ?? 1, 0.1, LONGEST)),
    plays: Math.round(num(raw.plays, move?.plays ?? 1, 0, 999)),
    speed: round(num(raw.speed, 1, 0.1, 10)),
    hold: typeof raw.hold === "boolean" ? raw.hold : (move?.hold ?? true),
    ...(move ? { amount: round(num(raw.amount, move.amount, -move.most, move.most), 4) } : {}),
    ...(keys ? { keys, ...(raw.smooth === false ? { smooth: false } : {}) } : {}),
    ...(raw.move === "file" ? { clip: Math.round(num(raw.clip, 0, 0, 999)), from: round(num(raw.from, 0, 0, LONGEST)) } : {}),
  };
}
export function motionOf(value: unknown): Clip[] {
  const all = (Array.isArray(value) ? value : []).slice(0, MAX_CLIPS).map(clipOf).filter((c): c is Clip => !!c);
  return all.map((c, i) => (all.findIndex((o) => o.id === c.id) === i ? c : { ...c, id: newClipId() })).sort((a, b) => a.at - b.at);
}

/** A move as it starts out on a thing this large (its largest side, in metres, as it stands). */
export function clipFor(id: string, large: number, more: Partial<Clip> = {}): Clip {
  const move = moveBy(id);
  if (!move) throw new Error("I don't know that move.");
  return clipOf({ move: id, amount: move.size ? Number((move.amount * Math.max(0.001, large)).toPrecision(2)) : move.amount, ...more })!;
}

// ------------------------------------------------------------------ where it is at a moment. The page has these too.

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const turned = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** From one turn to another, the short way round. */
function between(a: Quat, b: Quat, k: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const to = dot < 0 ? b.map((n) => -n) : b;
  dot = Math.min(1, Math.abs(dot));
  const angle = Math.acos(dot);
  const [x, y] = angle < 1e-4 ? [1 - k, k] : [Math.sin((1 - k) * angle) / Math.sin(angle), Math.sin(k * angle) / Math.sin(angle)];
  return a.map((n, i) => n * x + to[i] * y) as Quat;
}
/** Turned `degrees` about one of its own axes. */
const about = (x: number, y: number, z: number): Quat => {
  const [axis, degrees] = x ? [0, x] : y ? [1, y] : [2, z];
  const half = (degrees * Math.PI) / 360;
  const q: Quat = [0, 0, 0, Math.cos(half)];
  q[axis] = Math.sin(half);
  return q;
};

/** Where in one play a clip is, `T` seconds after everything began: 0 to its length. Null: it has no say then. */
export function playAt(clip: Clip, T: number): number | null {
  const t = (T - clip.at) * clip.speed;
  if (t < 0) return waits(clip) ? 0 : null;
  if (clip.plays && t >= clip.plays * clip.length) return clip.hold ? clip.length : null;
  return t % clip.length;
}

/** How far a clip has it from where it rests, `u` seconds into one play. */
export function offsetAt(clip: Clip, u: number): Offset {
  const { keys } = clip;
  if (keys) {
    const i = keys.findIndex((k) => k.t > u);
    if (i === 0) return keys[0];
    if (i < 0) return keys[keys.length - 1];
    const [a, b] = [keys[i - 1], keys[i]];
    const even = (u - a.t) / (b.t - a.t);
    const k = clip.smooth === false ? even : rise(even);
    return { p: a.p.map((n, j) => mix(n, b.p[j], k)) as Vec, q: between(a.q, b.q, k), s: mix(a.s, b.s, k) };
  }
  const move = moveBy(clip.move);
  if (!move) return STILL;
  const { frames, unit } = move;
  const much = clip.amount ?? move.amount;
  const at = Math.min(1, Math.max(0, u / clip.length)) * (frames.length - 1);
  const i = Math.min(frames.length - 2, Math.floor(at));
  const f = frames[i].map((n, j) => mix(n, frames[i + 1][j], at - i) * (j < 6 || unit === "×" ? much : 1));
  return { p: [f[0], f[1], f[2]], q: about(f[3], f[4], f[5]), s: Math.max(0.001, 1 + f[6]) };
}

/** All of a thing's clips together, `T` seconds after everything began. */
export function offsetOf(clips: Clip[], T: number): Offset {
  let [p, q, s]: [Vec, Quat, number] = [[0, 0, 0], [0, 0, 0, 1], 1];
  for (const clip of clips) {
    const u = playAt(clip, T);
    if (u === null) continue;
    const by = offsetAt(clip, u);
    p = [p[0] + by.p[0], p[1] + by.p[1], p[2] + by.p[2]];
    q = turned(q, by.q);
    s *= by.s;
  }
  return { p, q, s };
}

// ------------------------------------------------------------------ how long it all is

/** When a clip is over; one that goes on for ever, when it has played once. */
export const endOf = (clip: Clip) => clip.at + ((clip.plays || 1) * clip.length) / clip.speed;

/** How long the whole of it is, in seconds: until the last clip is over and, where some go on for ever, a time by which
 *  each of those has played a whole number of times, so it starts again without a jump. 0: nothing moves. */
export function lengthOf(tracks: Clip[][]): number {
  const all = tracks.flat();
  if (!all.length) return 0;
  const end = Math.max(...all.map(endOf));
  const endless = all.filter((c) => !c.plays);
  if (!endless.length) return round(end);
  const round1 = (c: Clip) => c.length / c.speed;
  const longest = Math.max(...endless.map(round1));
  const from = Math.max(...endless.map((c) => c.at));
  for (let n = 1; n * longest <= 60; n++) {
    const T = from + n * longest;
    if (T >= end - 1e-6 && endless.every((c) => { const k = (T - c.at) / round1(c); return Math.abs(k - Math.round(k)) < 0.02; })) return round(T);
  }
  return round(Math.max(end, from + longest));
}

/** A thing's whole track as frames a .glb can carry: how it stands at each moment, 30 a second at most. */
export function framesOf(rest: { p: Vec; s: number }, start: Quat, clips: Clip[], seconds: number): { t: number; p: Vec; q: Quat; s: number }[] {
  const steps = Math.min(1200, Math.max(1, Math.ceil(seconds * 30)));
  return Array.from({ length: steps + 1 }, (_, i) => {
    // The last frame is the end of it, not the first of it again.
    const t = (i / steps) * seconds;
    const by = offsetOf(clips, Math.min(t, seconds - 1e-6));
    return { t, ...stands(rest, start, by) };
  });
}
/** Where a thing stands that rests here and is that far from it. */
export const stands = (rest: { p: Vec; s: number }, start: Quat, by: Offset) => ({ p: rest.p.map((n, i) => n + by.p[i]) as Vec, q: turned(start, by.q), s: rest.s * by.s });

/** "Spin", "Drop in, then Spin": what a thing's track does, in words. */
export const sayMotion = (clips: Clip[], file: { name: string }[] = []) => clips.map((c) => (c.move === "keys" ? "Keys" : c.move === "file" ? file[c.clip ?? 0]?.name || "Its own" : moveBy(c.move)!.name)).join(", then ");
