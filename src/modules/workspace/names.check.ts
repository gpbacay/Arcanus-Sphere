// Run: node src/modules/workspace/names.check.ts
import assert from "node:assert/strict";
import { offset, placeNames, type Name, type Side } from "./names.ts";

const room = { w: 1000, h: 600 };
const at = (key: string, x: number, y: number, rank = 0): Name<string> => ({ key, x, y, gap: 10, w: 80, h: 16, rank });
const box = (n: Name<string>, side: Side) => {
  const { dx, dy } = offset(n, side);
  return { l: n.x + dx, t: n.y + dy, r: n.x + dx + n.w, b: n.y + dy + n.h };
};
const overlaps = (names: Name<string>[], sides: Map<string, Side>) => {
  const boxes = names.filter((n) => sides.has(n.key)).map((n) => box(n, sides.get(n.key)!));
  return boxes.some((a, i) => boxes.some((b, j) => i < j && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b));
};

// Alone, a name is under its node.
assert.equal(placeNames([at("a", 500, 300)], [], room).get("a"), "below");

// Two nodes side by side: both are named, not over each other, and the higher rank has the first choice.
const pair = [at("low", 500, 300), at("high", 530, 300, 1)];
const both = placeNames(pair, [], room);
assert.equal(both.size, 2);
assert.equal(both.get("high"), "below");
assert.equal(overlaps(pair, both), false);

// A crowd: no name is ever over another, and the most important one is always written.
const crowd = Array.from({ length: 60 }, (_, i) => at(`n${i}`, 480 + ((i * 37) % 90), 280 + ((i * 53) % 70), i === 41 ? 9 : 0));
const some = placeNames(crowd, [], room);
assert.ok(some.size > 0 && some.size < crowd.length);
assert.ok(some.has("n41"));
assert.equal(overlaps(crowd, some), false);

// It goes round a node under it, and off the edge of the view; with every side over a node it is still written.
assert.equal(placeNames([at("a", 500, 300)], [{ x: 500, y: 320, r: 8 }], room).get("a"), "above");
assert.equal(placeNames([at("a", 500, 590)], [], room).get("a"), "above");
assert.equal(placeNames([at("a", 500, 300)], [{ x: 500, y: 300, r: 200 }], room).get("a"), "below");

// Nothing is written under a card: beside it if there is room, or not at all.
assert.equal(placeNames([at("a", 500, 300)], [], room, new Map(), [{ l: 440, t: 305, r: 560, b: 500 }]).get("a"), "above");
assert.equal(placeNames([at("a", 500, 300)], [], room, new Map(), [{ l: 300, t: 100, r: 700, b: 500 }]).size, 0);

// What is written stays: its side while that is free, and its place before a newcomer of nearly the same rank.
assert.equal(placeNames([at("a", 500, 300)], [], room, new Map([["a", "right" as Side]])).get("a"), "right");
const same = [at("new", 500, 300, 0.2), at("old", 500, 300)];
assert.equal(placeNames(same, [], room, new Map([["old", "below" as Side]])).get("old"), "below");

console.log("names: ok");
