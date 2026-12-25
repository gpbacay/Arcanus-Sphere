// The lines of the Graph Engine's card (NodeCard.tsx). Its edge, at the size it is: corners cut at 45°, a step in the top, a
// notch in each side, and solid bars where they are. And the line to it from its node, at the same 45°. Pure, so
// frame.check.ts can check it.

export type Corner = [x: number, y: number];
export type Frame = { outline: Corner[]; bars: Corner[][] };

const BIG = 16; // px cut off the top left and bottom right corners
const SMALL = 8; // and off the other two
const STEP = 5; // how far the top drops, towards the right
const NOTCH = 6; // how deep a side's notch is
const THICK = 3; // a bar along the edge
const THIN = 2.5; // a bar in a notch
const HEAD = 20.5; // the middle of the card's head
const CLEAR = 120; // below the notch in its left side
const LEVEL = 12; // how far the line to the card runs level before it meets it

export function frame(w: number, h: number): Frame {
  const drop = Math.round(w * 0.6); // past the middle, where the line from a node above comes in
  const long = Math.round(Math.max(24, Math.min(96, h * 0.3)));
  const [rb, lt] = [h - BIG - 14, 48]; // the right notch ends over its corner, the left one starts under the card's head
  const [rt, lb] = [rb - long, Math.min(lt + Math.round(long * 0.7), h - SMALL - 12)];
  const cut = THICK * (Math.SQRT2 - 1); // what keeps a bar as thick round a cut corner
  return {
    outline: [
      [BIG, 0], [drop, 0], [drop + STEP, STEP], [w - SMALL, STEP], [w, STEP + SMALL],
      [w, rt], [w - NOTCH, rt + NOTCH], [w - NOTCH, rb - NOTCH], [w, rb],
      [w, h - BIG], [w - BIG, h], [SMALL, h], [0, h - SMALL],
      [0, lb], [NOTCH, lb - NOTCH], [NOTCH, lt + NOTCH], [0, lt], [0, BIG],
    ],
    bars: [
      [[0, 0], [10, 0], [0, 10]],
      [[0, BIG + 24], [0, BIG], [BIG, 0], [drop - 72, 0], [drop - 72 - THICK, THICK], [BIG + cut, THICK], [THICK, BIG + cut], [THICK, BIG + 24 - THICK]],
      [[w, h - BIG - 10], [w, h - BIG], [w - BIG, h], [w - 88, h], [w - 88 + THICK, h - THICK], [w - BIG - cut, h - THICK], [w - THICK, h - BIG - cut], [w - THICK, h - BIG - 10 + THICK]],
      [[drop + STEP + 6, 0], [w - SMALL, 0], [w - SMALL - THIN, THIN], [drop + STEP + 6 + THIN, THIN]],
      [[w, rt + NOTCH + 2], [w, rb - NOTCH - 2], [w - THIN, rb - NOTCH - 2 - THIN], [w - THIN, rt + NOTCH + 2 + THIN]],
      [[0, lt + NOTCH + 2], [0, lb - NOTCH - 2], [THIN, lb - NOTCH - 2 - THIN], [THIN, lt + NOTCH + 2 + THIN]],
    ],
  };
}

export const trace = (points: Corner[]) => `M${points.map((p) => p.join(" ")).join("L")}Z`;
/** The same, moved in half a pixel, so a line 1px wide along it is sharp. */
export const within = (points: Corner[], w: number, h: number) => points.map(([x, y]): Corner => [x < w / 2 ? x + 0.5 : x - 0.5, y < h / 2 ? y + 0.5 : y - 0.5]);

/** How far down the page a node's line meets its card: at its head, or on its side where a card made bigger reaches far
 *  above the node, so the line is still all slant. `away`: from the node's middle to the card. */
export function meets(top: number, nodeY: number, away: number) {
  const even = nodeY - away + LEVEL;
  return even > top + CLEAR ? even : top + HEAD;
}

/** The line from a corner of the mark round a node to the card's side: up (or down) if it must, then at 45°, then level in. */
export function lead([x, y]: Corner, [toX, toY]: Corner): Corner[] {
  const slant = Math.max(0, Math.min(Math.abs(toY - y), Math.abs(toX - x) - LEVEL));
  return [[x, y], [x, toY - Math.sign(toY - y) * slant], [x + Math.sign(toX - x) * slant, toY], [toX, toY]];
}
