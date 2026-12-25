// Where the minimap's mark goes, and what a press on it scrolls to. The map is the file as the editor lays it out, an eighth
// the size, so both come from the same lengths and the mark is over what is on screen. Pure: minimap.check.ts runs it in Node.

/** How much smaller the map is than the file. */
export const SCALE = 1 / 8;

/** The file in the editor, in px: how tall it is, how much of it shows, how far down it is, and how tall the map is. */
export type Page = { total: number; view: number; scroll: number; height: number };

/** `from`: where in the file the map starts, for one too long for it. `top` and `size`: the mark, on the map. */
export function placed({ total, view, scroll, height }: Page) {
  const most = Math.max(0, total - view); // as far down as it goes
  const at = Math.max(0, Math.min(most, scroll)); // not past the ends, as a touch screen's bounce does
  const from = most ? (Math.max(0, total - height / SCALE) * at) / most : 0;
  return { from, top: (at - from) * SCALE, size: Math.min(view, total) * SCALE };
}

/** How far down the file is with the mark's top at `top` on the map: placed(), the other way round. */
export function scrollFor(top: number, { total, view, height }: Page) {
  const room = Math.min(height, total * SCALE) - Math.min(view, total) * SCALE; // what the mark moves in
  return room > 0 ? (Math.max(0, Math.min(room, top)) / room) * Math.max(0, total - view) : 0;
}

/** Where each row of a wrapped line starts: `cols` to a row, broken after a space where there is one, `rows` at most. */
export function rowStarts(text: string, cols: number, rows: number): number[] {
  const starts = [0];
  while (starts.length < rows && text.length - starts.at(-1)! > cols) {
    const start = starts.at(-1)!;
    const space = text.lastIndexOf(" ", start + cols - 1);
    starts.push(space >= start ? space + 1 : start + cols);
  }
  return starts;
}
