// Where a new thing stands: beside what is there without touching it, on top of a table, or round one, facing it.
// In a project's own frame: metres, Y up, the floor at y = 0. A thing's front is its +z side there. Pure.
import { reach, type Pose, type Thing, type Vec } from "./shape.ts";

/** What to stand by, and how. */
export type By = { how: "on" | "round" | "beside"; thing: Thing };

const GAP = 0.12; // room to walk between things, for a person-sized one; less between small ones
const TUCKED = 0.16; // how far a chair is pushed in under its table

type Foot = { x: [number, number]; z: [number, number] };
const apart = (a: Foot, b: Foot, gap: number) => a.x[0] - gap >= b.x[1] || b.x[0] - gap >= a.x[1] || a.z[0] - gap >= b.z[1] || b.z[0] - gap >= a.z[1];
const foot = (x: number, z: number, w: number, d: number): Foot => ({ x: [x - w / 2, x + w / 2], z: [z - d / 2, z + d / 2] });
const pose = (x: number, y: number, z: number, turn = 0): Pose => ({ p: [round(x), round(y), round(z)], r: [0, turn, 0], s: 1 });
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The nearest free place to (x, z), looking right, left, in front and behind, then further out. */
function free(taken: Foot[], x: number, z: number, w: number, d: number): [number, number] {
  const gap = Math.min(GAP, Math.max(w, d) * 0.25);
  const clear = (at: [number, number]) => taken.every((t) => apart(foot(at[0], at[1], w, d), t, gap * 0.98));
  if (clear([x, z])) return [x, z];
  // Against the side of something there is where the nearest free places are.
  const spots = taken.flatMap((t): [number, number][] => {
    const [right, left, front, back] = [t.x[1] + gap + w / 2, t.x[0] - gap - w / 2, t.z[1] + gap + d / 2, t.z[0] - gap - d / 2];
    const [mx, mz] = [(t.x[0] + t.x[1]) / 2, (t.z[0] + t.z[1]) / 2];
    return [[right, mz], [right, z], [left, mz], [left, z], [mx, front], [x, front], [mx, back], [x, back]];
  });
  // Beside before in front or behind, and right before left, when they are as near.
  const far = ([a, b]: [number, number]) => Math.hypot(a - x, (b - z) * 1.6) + (a < x ? 0.001 : 0) + (b < z ? 0.0005 : 0);
  return spots.filter(clear).sort((a, b) => far(a) - far(b))[0] ?? [Math.max(...taken.map((t) => t.x[1])) + gap + w / 2, z];
}

/** Seats round a table: along its long sides first, one at each end next; all round it when it is round. */
function seats(table: Thing, n: number, size: Vec): Pose[] {
  const [w, d] = [size[0] / 1000, size[1] / 1000];
  const { x: tx, z: tz } = reach({ ...table, pose: { ...table.pose, r: [0, 0, 0] } });
  const [cx, , cz] = table.pose.p;
  const [hw, hd] = [(tx[1] - tx[0]) / 2, (tz[1] - tz[0]) / 2];
  const turn = table.pose.r[1];
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  /** From the table's own frame to the room's, turned to face it. */
  const at = (x: number, z: number, faceX: number, faceZ: number): Pose => pose(cx + x * cos + z * sin, table.pose.p[1], cz - x * sin + z * cos, Math.atan2(faceX, faceZ) + turn);
  const recipe = table.make?.by === "recipe" ? table.make.set : {};
  if (recipe.round || (n > 4 && Math.abs(hw - hd) < 0.05 && Math.max(hw, hd) < 0.5)) {
    const r = Math.max(hw, hd, (n * w * 1.05) / (2 * Math.PI)) + d / 2 - TUCKED;
    return Array.from({ length: n }, (_, i) => {
      const u = Math.PI / 2 + (2 * Math.PI * i) / n;
      return at(r * Math.cos(u), r * Math.sin(u), -Math.cos(u), -Math.sin(u));
    });
  }
  const side = [0, 0, 0, 0]; // front, back, left, right
  const holds = [Math.max(1, Math.floor((hw * 2) / (w * 1.08))), Math.max(1, Math.floor((hw * 2) / (w * 1.08))), Math.max(1, Math.floor((hd * 2) / (w * 1.25))), Math.max(1, Math.floor((hd * 2) / (w * 1.25)))];
  // A square table seats one at each side before two at any.
  const order = hw / hd < 1.35 ? [0, 1, 2, 3] : [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 2, 3];
  for (let left = n, i = 0; left > 0; i++) {
    const s = order[i % order.length];
    if (side[s] >= holds[s] && i <= 60) continue;
    side[s]++;
    left--;
  }
  const spread = (many: number, long: number) => Array.from({ length: many }, (_, i) => -long + (2 * long * (i + 0.5)) / many);
  return [
    ...spread(side[0], hw).map((x) => at(x, hd + d / 2 - TUCKED, 0, -1)),
    ...spread(side[1], hw).map((x) => at(x, -hd - d / 2 + TUCKED, 0, 1)),
    ...spread(side[2], hd).map((z) => at(-hw - d / 2 + TUCKED, z, 1, 0)),
    ...spread(side[3], hd).map((z) => at(hw + d / 2 - TUCKED, z, -1, 0)),
  ];
}

/** Where `count` things of one size (mm: wide, deep, high) stand among `things`. */
export function stand(things: Thing[], size: Vec, count: number, by?: By): Pose[] {
  const [w, d] = [size[0] / 1000, size[1] / 1000];
  if (by?.how === "round") return seats(by.thing, count, size);
  const out: Pose[] = [];
  const top = by?.how === "on" ? reach(by.thing).y[1] : 0;
  // On a table only what is on it is in the way; on the floor, everything whose foot is lower than this is tall.
  const near = things.filter((t) => t !== by?.thing || by.how !== "on").map(reach).filter((r) => (by?.how === "on" ? Math.abs(r.y[0] - top) < 0.02 : r.y[0] < size[2] / 1000 && r.y[1] > 0));
  const taken: Foot[] = near.map(({ x, z }) => ({ x, z }));
  const from = by?.thing.pose.p ?? [0, 0, 0];
  const start: [number, number] = by || !taken.length ? [from[0], from[2]] : [(Math.min(...taken.map((t) => t.x[0])) + Math.max(...taken.map((t) => t.x[1]))) / 2, (Math.min(...taken.map((t) => t.z[0])) + Math.max(...taken.map((t) => t.z[1]))) / 2];
  for (let i = 0; i < count; i++) {
    const [x, z] = free(taken, start[0], start[1], w, d);
    out.push(pose(x, top, z));
    taken.push(foot(x, z, w, d));
  }
  return out;
}

/** Things whose foot is on `under`: they go up and down, and along, with it. */
export function restingOn(things: Thing[], under: Thing): Thing[] {
  if (under.kind === "orb") return [];
  const at = reach(under);
  return things.filter((t) => t.id !== under.id && t.kind !== "orb" && Math.abs(reach(t).y[0] - at.y[1]) < 0.01 && at.y[1] > 0.01 && t.pose.p[0] > at.x[0] && t.pose.p[0] < at.x[1] && t.pose.p[2] > at.z[0] && t.pose.p[2] < at.z[1]);
}
