// Floor plans: "a floor plan for a 2 bedroom house, 10 by 8 m" becomes rooms that fill the size, with walls, a front door,
// a door into every room and windows on the outside. The rules are a small architect's: what everyone uses is in front,
// bedrooms and baths behind it off a hallway, nobody walks through a bathroom, and a kitchen opens onto the living room.
// The same plan is built in 3D (planParts) and drawn as a blueprint (drawing.ts). Pure; floor.check.ts runs it in Node.
// ponytail: one storey, and straight rows of rooms. An L-shaped house or a second floor needs a real layout solver.
import { clamp, type Part, type Point, type Vec } from "./shape.ts";

/** A room's inside, in mm from the plan's front left corner: x to the right, y to the back. */
export type Room = { name: string; x: number; y: number; w: number; d: number };
/** A hole in a wall. `at` its middle, `side` the way the wall runs. `into`: which way a door swings (1 back or right). */
export type Opening = { kind: "door" | "front" | "window" | "gap" | "garage"; at: Point; side: "x" | "y"; wide: number; into: 1 | -1 };
export type Plan = { w: number; d: number; h: number; outer: number; inner: number; rooms: Room[]; openings: Opening[] };

type Kind = { name: string; words: string; area: number; zone: "front" | "back" };
const ROOMS: Kind[] = [
  { name: "Living room", words: "living ?rooms?|lounge|sala|family rooms?|sitting rooms?", area: 24, zone: "front" },
  { name: "Kitchen", words: "kitchens?|kitchenette", area: 12, zone: "front" },
  { name: "Dining room", words: "dining(?: ?rooms?| area)?", area: 12, zone: "front" },
  { name: "Master bedroom", words: "master(?: bed ?)?(?:room)?", area: 17, zone: "back" },
  { name: "Bedroom", words: "bed ?rooms?|guest rooms?|br|kids'? rooms?", area: 12, zone: "back" },
  { name: "Bathroom", words: "bath ?rooms?|baths?|ensuites?|cr|shower rooms?", area: 5, zone: "back" },
  { name: "Toilet", words: "toilets?|powder rooms?|wc|rest ?rooms?", area: 2.8, zone: "back" },
  { name: "Office", words: "(?:home )?offices?|study|studies|work ?rooms?", area: 10, zone: "back" },
  { name: "Laundry", words: "laundry(?: rooms?)?|utility(?: rooms?)?", area: 5, zone: "back" },
  { name: "Closet", words: "(?:walk-?in )?closets?|dressing rooms?", area: 4, zone: "back" },
  { name: "Storage", words: "storage(?: rooms?)?|store ?rooms?|pantr(?:y|ies)", area: 5, zone: "back" },
  { name: "Garage", words: "garages?|car ?ports?", area: 19, zone: "front" },
  { name: "Reception", words: "receptions?|lobb(?:y|ies)|waiting (?:rooms?|areas?)|foyers?", area: 16, zone: "front" },
  { name: "Meeting room", words: "(?:meeting|conference|board) ?rooms?", area: 15, zone: "back" },
  { name: "Open office", words: "open (?:office|plan)s?|work ?spaces?|desks? area", area: 34, zone: "front" },
  { name: "Classroom", words: "class ?rooms?", area: 42, zone: "front" },
  { name: "Shop", words: "shops?|showrooms?|store|sales floor", area: 40, zone: "front" },
  { name: "Gym", words: "gyms?|fitness rooms?", area: 20, zone: "back" },
];
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (word: string | undefined) => (!word ? 1 : /^\d+$/.test(word) ? Number(word) : Math.max(1, NUMBERS.indexOf(word.toLowerCase())));

/** The rooms asked for, in words: "2 bedrooms, a kitchen and a bath". What isn't said is what such a place has anyway. */
export function roomsIn(text: string): string[] {
  let left = ` ${text.toLowerCase()} `;
  const found: string[] = [];
  // The longer names first, so "master bedroom" isn't also a bedroom and "open office" isn't an office.
  for (const kind of [...ROOMS].sort((a, b) => b.words.length - a.words.length || 0).sort((a, b) => Number(/Master|Open|Meeting/.test(b.name)) - Number(/Master|Open|Meeting/.test(a.name)))) {
    left = left.replace(new RegExp(`(?:\\b(\\d{1,2}|${NUMBERS.slice(1).join("|")})[- ]?(?:small |big |large )?)?\\b(?:${kind.words})\\b`, "g"), (_whole, n?: string) => {
      for (let i = 0; i < Math.min(12, count(n)); i++) found.push(kind.name);
      return " , ";
    });
  }
  const has = (name: string) => found.includes(name);
  const said = found.length;
  if (/\bstudio\b/.test(left)) return ["Studio", ...(has("Bathroom") ? [] : ["Bathroom"]), ...found];
  const beds = has("Bedroom") || has("Master bedroom");
  // "A 2 bedroom house" names only its bedrooms; a plan that lists its rooms has the rooms it lists.
  if (/\b(?:office|company|clinic|workplace)\b/i.test(text) && !beds && said < 2) return ["Reception", "Open office", "Meeting room", "Office", "Toilet", ...found.filter((r) => r !== "Office")];
  if (!said) return ["Living room", "Kitchen", "Bedroom", "Bedroom", "Bathroom"];
  if (beds && !has("Living room") && !has("Kitchen")) found.unshift("Living room", "Kitchen");
  if (beds && !has("Bathroom") && !has("Toilet")) found.push("Bathroom");
  return found.slice(0, 16);
}

const areaOf = (name: string) => (name === "Studio" ? 26 : (ROOMS.find((r) => r.name === name)?.area ?? 10));
const inFront = (name: string) => name === "Studio" || ROOMS.find((r) => r.name === name)?.zone === "front";
const isBath = (name: string) => /^(?:Bathroom|Toilet)/.test(name);

type Cell = { name: string; x: number; y: number; w: number; d: number };

/** Rooms side by side across `w`, each as wide as its share. */
function row(names: string[], x: number, y: number, w: number, d: number): Cell[] {
  const all = names.reduce((sum, n) => sum + areaOf(n) ** 0.85, 0);
  let at = x;
  return names.map((name) => {
    const wide = (w * areaOf(name) ** 0.85) / all;
    const cell = { name, x: at, y, w: wide, d };
    at += wide;
    return cell;
  });
}

/** Rooms in two rows when there are too many for one: the small ones share a column. */
function rows(names: string[], x: number, y: number, w: number, d: number): Cell[] {
  const small = names.filter((n) => areaOf(n) < 6);
  if (names.length < 5 || small.length < 2 || w / names.length > 2800) return row(names, x, y, w, d);
  // Two small rooms, one over the other, take the place of one.
  const pairs: string[][] = [];
  for (let i = 0; i + 1 < small.length; i += 2) pairs.push([small[i], small[i + 1]]);
  const paired = pairs.flat();
  const alone = names.filter((name) => {
    const at = paired.indexOf(name);
    if (at >= 0) paired.splice(at, 1);
    return at < 0;
  });
  const cells = row([...alone, ...pairs.map(() => "Laundry")], x, y, w, d);
  return cells.flatMap((cell, i) => {
    const pair = pairs[i - alone.length];
    return pair ? pair.map((name, k): Cell => ({ ...cell, name, y: cell.y + (k * d) / 2, d: d / 2 })) : [cell];
  });
}

/** Lay the rooms out in `w` by `d` mm, or in the size they need. */
export function layout(names: string[], size: { w?: number; d?: number; h?: number } = {}): Plan {
  const [outer, inner] = [200, 100];
  const need = names.reduce((sum, n) => sum + areaOf(n), 0) * 1.18 * 1e6;
  const front = names.filter(inFront);
  const back = names.filter((n) => !inFront(n));
  const shape = back.length > 1 && front.length ? 1.3 : 1.45;
  let w = size.w ?? (size.d ? need / size.d : Math.sqrt(need * shape));
  let d = size.d ?? need / w;
  if (!size.w) w = Math.round(w / 100) * 100;
  if (!size.d) d = Math.round(d / 100) * 100;
  [w, d] = [clamp(w, 2000, 80_000), clamp(d, 2000, 80_000)];
  const [iw, id] = [w - 2 * outer, d - 2 * outer];
  // One back room needs no hallway: it opens onto the front one.
  const hall = back.length > 1 && id > 5200 ? clamp(id * 0.13, 1000, 1500) : 0;
  const share = (list: string[]) => list.reduce((sum, n) => sum + areaOf(n), 0);
  let cells: Cell[];
  // Side by side, with no front and back: rooms of one kind, or a studio and its bath.
  if (!front.length || !back.length || (names.length < 4 && back.length === 1 && isBath(back[0]))) cells = names.length > 3 ? [...row(names.slice(0, Math.ceil(names.length / 2)), 0, 0, iw, id / 2), ...row(names.slice(Math.ceil(names.length / 2)), 0, id / 2, iw, id / 2)] : row(names, 0, 0, iw, id);
  else {
    const deep = (id - hall) * clamp(share(front) / (share(front) + share(back)), 0.36, 0.64);
    cells = [...row(front, 0, 0, iw, deep), ...(hall ? [{ name: "Hallway", x: 0, y: deep, w: iw, d: hall }] : []), ...rows(back, 0, deep + hall, iw, id - deep - hall)];
  }
  // Two of a kind are numbered, as a plan's list of rooms does.
  const seen = new Map<string, number>();
  for (const cell of cells) {
    const n = (seen.get(cell.name) ?? 0) + 1;
    seen.set(cell.name, n);
    if (cells.filter((c) => c.name.replace(/ \d+$/, "") === cell.name).length > 1) cell.name = `${cell.name} ${n}`;
  }
  // Walls stand on the lines between cells: half a wall off every side that has a neighbour, the outer ones already off.
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const rooms = cells.map(({ name, x, y, w: cw, d: cd }): Room => {
    const [l, r, f, b] = [near(x, 0) ? 0 : inner / 2, near(x + cw, iw) ? 0 : inner / 2, near(y, 0) ? 0 : inner / 2, near(y + cd, id) ? 0 : inner / 2];
    return { name, x: outer + x + l, y: outer + y + f, w: cw - l - r, d: cd - f - b };
  });
  const openings = holes(rooms, w, d, outer, inner);
  return { w, d, h: clamp(size.h ?? 2400, 300, 6000), outer, inner, rooms, openings };
}

/** The doors, the windows and the way in. */
function holes(rooms: Room[], w: number, d: number, outer: number, inner: number): Opening[] {
  const out: Opening[] = [];
  const open = (r: Room) => /^(?:Living|Kitchen|Dining|Hallway|Reception|Open)/.test(r.name);
  /** Where two rooms share a wall: its middle, how long it is, and how it runs. */
  const between = (a: Room, b: Room) => {
    const [x0, x1] = [Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w)];
    const [y0, y1] = [Math.max(a.y, b.y), Math.min(a.y + a.d, b.y + b.d)];
    const touch = (p: number, q: number) => Math.abs(Math.abs(p - q) - inner) < 2;
    if (x1 - x0 > 800 && (touch(a.y + a.d, b.y) || touch(b.y + b.d, a.y))) return { side: "x" as const, long: x1 - x0, from: x0, at: a.y < b.y ? b.y - inner / 2 : a.y - inner / 2, up: a.y < b.y };
    if (y1 - y0 > 800 && (touch(a.x + a.w, b.x) || touch(b.x + b.w, a.x))) return { side: "y" as const, long: y1 - y0, from: y0, at: a.x < b.x ? b.x - inner / 2 : a.x - inner / 2, up: a.x < b.x };
    return null;
  };
  // In at the front: a hall, a reception or the living room, whichever is there.
  const atFront = rooms.filter((r) => Math.abs(r.y - outer) < 1);
  const first = [/^Reception/, /^(?:Living|Studio)/, /^(?:Hallway|Open|Shop|Classroom)/, /./].map((re) => atFront.find((r) => re.test(r.name) && !isBath(r.name) && r.name !== "Garage")).find(Boolean) ?? atFront[0];
  const doorX = first.x + Math.min(first.w / 2, Math.max(first.w * 0.22, 750));
  out.push({ kind: "front", at: [doorX, outer / 2], side: "x", wide: Math.min(950, first.w * 0.7), into: 1 });
  // Then a door from what is already reached into each room beside it, the hallway and the shared rooms first.
  const reached = [first];
  const wait = new Set(rooms.filter((r) => r !== first));
  const rank = (r: Room) => (/^Hallway/.test(r.name) ? 0 : open(r) || r.name === "Studio" ? 1 : isBath(r.name) ? 9 : 4);
  while (wait.size) {
    const ways = reached.flatMap((from) => [...wait].flatMap((to) => { const wall = between(from, to); return wall ? [{ from, to, wall }] : []; }));
    if (!ways.length) break; // a room nothing touches: only in a plan too small to have doors
    ways.sort((a, b) => rank(a.from) - rank(b.from) || rank(a.to) - rank(b.to) || b.wall.long - a.wall.long);
    const { from, to, wall } = ways[0];
    const wide = open(from) && open(to) && wall.long > 2200;
    const width = Math.min(wide ? Math.min(2400, wall.long * 0.55) : isBath(to.name) ? 700 : 800, wall.long - 160);
    // A door stands near a corner, so it opens against the wall; a wide opening is in the middle.
    const at = wide ? wall.from + wall.long / 2 : wall.from + width / 2 + 120;
    out.push({ kind: wide ? "gap" : "door", at: wall.side === "x" ? [at, wall.at] : [wall.at, at], side: wall.side, wide: width, into: wall.up ? 1 : -1 });
    wait.delete(to);
    reached.push(to);
  }
  // Light from every outside wall, a small high one in a bath, and a way in for the car.
  for (const room of rooms) {
    if (room.name === "Garage") {
      if (Math.abs(room.y - outer) < 1) out.push({ kind: "garage", at: [room.x + room.w / 2, outer / 2], side: "x", wide: Math.min(2600, room.w * 0.85), into: 1 });
      continue;
    }
    if (/^(?:Hallway|Closet|Storage)/.test(room.name)) continue;
    const walls = [
      { on: Math.abs(room.y - outer) < 1, side: "x" as const, long: room.w, from: room.x, at: outer / 2 },
      { on: Math.abs(room.y + room.d - (d - outer)) < 1, side: "x" as const, long: room.w, from: room.x, at: d - outer / 2 },
      { on: Math.abs(room.x - outer) < 1, side: "y" as const, long: room.d, from: room.y, at: outer / 2 },
      { on: Math.abs(room.x + room.w - (w - outer)) < 1, side: "y" as const, long: room.d, from: room.y, at: w - outer / 2 },
    ].filter((wall) => wall.on && wall.long > 1100);
    for (const wall of isBath(room.name) ? walls.slice(0, 1) : walls) {
      const wide = isBath(room.name) ? 600 : Math.min(1800, wall.long * 0.45);
      let at = wall.from + wall.long / 2;
      if (room === first && wall.side === "x" && wall.at < outer) {
        const clear = doorX + 950 / 2 + 350;
        if (room.x + room.w - clear < wide + 200) continue; // the front door has that wall
        at = (clear + room.x + room.w) / 2;
      }
      out.push({ kind: "window", at: wall.side === "x" ? [at, wall.at] : [wall.at, at], side: wall.side, wide, into: 1 });
    }
  }
  return out;
}

/** A plan as a file has it, held to one that can be built, or null. */
export function planOf(value: unknown): Plan | null {
  const raw = (value ?? {}) as Partial<Plan>;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 100_000;
  if (![raw.w, raw.d, raw.h, raw.outer, raw.inner].every(ok) || !Array.isArray(raw.rooms) || !Array.isArray(raw.openings)) return null;
  const rooms = raw.rooms.filter((r) => r && typeof r.name === "string" && [r.x, r.y, r.w, r.d].every(ok) && r.w > 0 && r.d > 0).slice(0, 40);
  const openings = raw.openings.filter((o) => o && Array.isArray(o.at) && o.at.every(ok) && ok(o.wide) && (o.side === "x" || o.side === "y")).slice(0, 200);
  return rooms.length ? { ...(raw as Plan), rooms, openings } : null;
}

/** The hole an opening makes in its wall: middle, wide, through, from, high. */
export function holeOf(plan: Plan, o: Opening): { x: number; y: number; w: number; d: number; z: number; h: number } {
  const through = plan.outer * 1.5;
  const [w, d] = o.side === "x" ? [o.wide, through] : [through, o.wide];
  const top = Math.min(o.kind === "gap" ? 2250 : 2050, plan.h * 0.88);
  const small = o.kind === "window" && o.wide <= 600;
  const sill = o.kind === "window" ? Math.min(small ? 1400 : 900, plan.h * 0.4) : 0;
  return { x: o.at[0], y: o.at[1], w, d, z: sill, h: top - sill };
}

const FLOORS: [RegExp, string][] = [[/^(?:Bath|Toilet|Laundry)/, "#9db8c4"], [/^Kitchen/, "#cfc4b0"], [/^(?:Garage|Storage|Hallway)/, "#a7a9ab"], [/./, "#c39a6b"]];

/** The plan in 3D, its roof off: floors, walls with their holes, doors standing open, glass, and each room's name on its floor. */
export function planParts(plan: Plan): Part[] {
  const at = (x: number, y: number, z = 0): Vec => [x - plan.w / 2, y - plan.d / 2, z];
  const base = 120;
  return [
    { kind: "box", size: [plan.w, plan.d, plan.h], at: at(plan.w / 2, plan.d / 2, base), color: "#ece8df" },
    ...plan.rooms.map((r): Part => ({ kind: "box", size: [r.w, r.d, plan.h * 2], at: at(r.x + r.w / 2, r.y + r.d / 2, base - 10), op: "cut" })),
    ...plan.openings.map((o): Part => { const hole = holeOf(plan, o); return { kind: "box", size: [hole.w, hole.d, hole.h], at: at(hole.x, hole.y, base + hole.z), op: "cut" }; }),
    { kind: "box", size: [plan.w + 200, plan.d + 200, base], at: at(plan.w / 2, plan.d / 2), color: "#8a8780" },
    ...plan.rooms.map((r): Part => ({ kind: "box", size: [r.w, r.d, 24], at: at(r.x + r.w / 2, r.y + r.d / 2, base - 2), color: FLOORS.find(([re]) => re.test(r.name))![1] })),
    ...plan.openings.flatMap((o): Part[] => {
      const hole = holeOf(plan, o);
      const flat = o.side === "x";
      if (o.kind === "window") return [{ kind: "box", size: flat ? [hole.w, 30, hole.h] : [30, hole.d, hole.h], at: at(hole.x, hole.y, base + hole.z), color: "#8fc4dd", look: "glass" }];
      if (o.kind === "garage") return [{ kind: "box", size: [hole.w, 40, hole.h * 0.35], at: at(hole.x, hole.y, base + hole.h * 0.65), color: "#b9bec4" }];
      if (o.kind === "gap") return [];
      // The leaf, hinged at the side nearest the corner and standing open.
      const hinge = o.wide / 2;
      const leaf: Vec = flat ? at(hole.x - hinge + 25, hole.y + (o.into * o.wide) / 2, base) : at(hole.x + (o.into * o.wide) / 2, hole.y - hinge + 25, base);
      return [{ kind: "box", size: flat ? [40, o.wide, hole.h - 20] : [o.wide, 40, hole.h - 20], at: leaf, color: o.kind === "front" ? "#7a4a33" : "#a9805a" }];
    }),
    ...plan.rooms.flatMap((r): Part[] => {
      const high = Math.min(420, r.d * 0.2, (r.w * 0.82 * 1.5) / r.name.length);
      return high < 60 ? [] : [{ kind: "text", size: [high, 14], text: r.name, at: at(r.x + r.w / 2, r.y + r.d / 2 - high / 2, base + 21), color: "#33373d" }];
    }),
  ];
}

/** A plan's rooms in one line: "Living room 21 m², Kitchen 11 m²". */
export const sayRooms = (plan: Plan) => plan.rooms.map((r) => `${r.name} ${((r.w * r.d) / 1e6).toFixed(1).replace(/\.0$/, "")} m²`).join(", ");
/** The space inside, in square metres. */
export const floorArea = (plan: Plan) => plan.rooms.reduce((sum, r) => sum + r.w * r.d, 0) / 1e6;
