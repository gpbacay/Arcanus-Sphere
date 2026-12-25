// Run: node src/modules/workspace/minimap.check.ts
import assert from "node:assert/strict";
import { placed, rowStarts, SCALE, scrollFor } from "./minimap-place.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
// A file the map shows whole, one far too long for it, one that fits the screen, and a pane a few lines high.
for (const page of [{ total: 3000, view: 640, height: 640 }, { total: 90_000, view: 640, height: 640 }, { total: 400, view: 640, height: 640 }, { total: 5000, view: 48, height: 48 }]) {
  const most = Math.max(0, page.total - page.view);
  for (const part of [0, 0.13, 0.5, 0.87, 1]) {
    const scroll = most * part;
    const { from, top, size } = placed({ ...page, scroll });
    // The mark covers what is on screen: its ends, taken back to the file, are the first and the last px that show.
    near(from + top / SCALE, scroll);
    near(from + (top + size) / SCALE, scroll + Math.min(page.view, page.total));
    // It is on the map, whole, and held there it scrolls to where it is.
    assert.ok(top >= 0 && top + size <= page.height + 0.01);
    near(scrollFor(top, { ...page, scroll }), scroll);
  }
  // Dragged past an end, or bounced past it on a touch screen, it stops there.
  near(scrollFor(-50, { ...page, scroll: 0 }), 0);
  near(scrollFor(page.height + 50, { ...page, scroll: 0 }), most);
  assert.equal(placed({ ...page, scroll: -30 }).top, 0);
}

assert.deepEqual(rowStarts("one two three four", 9, 9), [0, 8, 14]); // after a space
assert.deepEqual(rowStarts("abcdefghij", 4, 9), [0, 4, 8]); // no space to break at
assert.deepEqual(rowStarts("abcdefghij", 4, 2), [0, 4]); // no more rows than the line has
assert.deepEqual(rowStarts("", 4, 3), [0]);
console.log("minimap ok");
