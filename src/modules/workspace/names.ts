// Where the Graph Engine writes each name (NoteGraph.tsx): beside its node, and never over another name. A name goes
// under its node, or above, right or left of it where that is taken; one with no room left waits until there is some.
// Pure, so names.check.ts can check it without a browser.

export type Side = "below" | "above" | "right" | "left";
/** A name to write: `x`, `y` its node's middle, `gap` how far from there the name starts, `w` and `h` its size, all in
 *  px. The higher `rank` chooses first. */
export type Name<K> = { key: K; x: number; y: number; gap: number; w: number; h: number; rank: number };
/** A node as drawn: a name goes round it where it can. */
export type Disc = { x: number; y: number; r: number };
export type Box = { l: number; t: number; r: number; b: number };

const SIDES: Side[] = ["below", "above", "right", "left"];
const KEEP = 0.5; // rank a name already written has over one that is not, so two do not take turns as the view moves
const AIR = 2; // px between two names

/** From a node's middle to the top left corner of its name. */
export function offset({ gap, w, h }: Pick<Name<unknown>, "gap" | "w" | "h">, side: Side): { dx: number; dy: number } {
  if (side === "below") return { dx: -w / 2, dy: gap };
  if (side === "above") return { dx: -w / 2, dy: -gap - h };
  return { dx: side === "right" ? gap : -gap - w, dy: -h / 2 };
}

const meet = (a: Box, b: Box, air = 0) => a.l < b.r + air && b.l < a.r + air && a.t < b.b + air && b.t < a.b + air;

/** The side of every name there is room for. `last` is what this returned before: a name stays where it was if it can.
 *  `kept`: places no name goes, such as under a card. */
export function placeNames<K>(names: Name<K>[], discs: Disc[], room: { w: number; h: number }, last: Map<K, Side> = new Map(), kept: Box[] = []): Map<K, Side> {
  const nodes = discs.map(({ x, y, r }): Box => ({ l: x - r, t: y - r, r: x + r, b: y + r }));
  const taken: Box[] = [...kept];
  const sides = new Map<K, Side>();
  const claim = (n: Name<K>) => n.rank + (last.has(n.key) ? KEEP : 0);
  for (const n of [...names].sort((a, b) => claim(b) - claim(a))) {
    const was = last.get(n.key);
    let best: { side: Side; box: Box; covers: number } | null = null;
    for (const side of was ? [was, ...SIDES.filter((s) => s !== was)] : SIDES) {
      const { dx, dy } = offset(n, side);
      const box = { l: n.x + dx, t: n.y + dy, r: n.x + dx + n.w, b: n.y + dy + n.h };
      if (taken.some((t) => meet(box, t, AIR))) continue;
      // Over a node, or cut by the edge, is worse than free, and better than no name.
      const cut = box.l < 0 || box.t < 0 || box.r > room.w || box.b > room.h;
      const covers = nodes.filter((d) => meet(box, d)).length + (cut ? 1 : 0);
      if (!best || covers < best.covers) best = { side, box, covers };
      if (!covers) break;
    }
    if (!best) continue;
    taken.push(best.box);
    sides.set(n.key, best.side);
  }
  return sides;
}
