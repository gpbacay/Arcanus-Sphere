// Run: node src/shared/tab-order.check.ts
import assert from "node:assert/strict";
import { arranged, beside, kept, movedTo, nudged, openNow } from "./tab-order.ts";

const tabs = ["chat", "sphere.html", "search-engine.html", "world-map.html"];
// Nothing dragged yet: as Arcanus lays them out.
assert.deepEqual(arranged(tabs, []), tabs);

// Dragged before another tab, to the end, and onto its own place.
const mapFirst = movedTo(tabs, "world-map.html", "chat");
assert.deepEqual(mapFirst, ["world-map.html", "chat", "sphere.html", "search-engine.html"]);
assert.deepEqual(movedTo(tabs, "chat", null).at(-1), "chat");
assert.equal(movedTo(tabs, "chat", "sphere.html"), tabs);
assert.equal(movedTo(tabs, "chat", "chat"), tabs);
assert.equal(movedTo(tabs, "gone.html", "chat"), tabs);
assert.deepEqual(arranged(tabs, mapFirst), mapFirst);

// One place at a time, from the keyboard and the menu, stopping at both ends.
assert.deepEqual(nudged(tabs, "chat", 1), ["sphere.html", "chat", "search-engine.html", "world-map.html"]);
assert.deepEqual(nudged(tabs, "world-map.html", -1), ["chat", "sphere.html", "world-map.html", "search-engine.html"]);
assert.deepEqual(nudged(tabs, "search-engine.html", 1).at(-1), "search-engine.html");
assert.equal(nudged(tabs, "chat", -1), tabs);
assert.equal(nudged(tabs, "world-map.html", 1), tabs);

// A tab it doesn't know (the code editor, in an order kept before it had one) goes to the end; one that left leaves no gap.
assert.deepEqual(arranged([...tabs, "editor", "settings"], mapFirst), [...mapFirst, "editor", "settings"]);
assert.deepEqual(arranged(["chat", "world-map.html"], mapFirst), ["world-map.html", "chat"]);

// An artifact turned off keeps its place for when it is back; Settings doesn't.
const off = kept(["chat", "sphere.html", "search-engine.html"], ["chat", "world-map.html", "settings", "sphere.html", "search-engine.html"]);
assert.deepEqual(off, ["chat", "world-map.html", "sphere.html", "search-engine.html"]);
assert.deepEqual(kept(["chat"], ["world-map.html", "chat"]), ["world-map.html", "chat"]);

// The conversations open as tabs: the one in use is always there, a deleted one isn't.
const open = ["a", "b"];
assert.equal(openNow(open, "b", ["a", "b", "c"]), open);
assert.deepEqual(openNow(open, "c", ["a", "b", "c"]), ["a", "b", "c"]);
assert.deepEqual(openNow(open, "b", ["b", "c"]), ["b"]);
assert.deepEqual(openNow([], "", ["a"]), []);

// Closed: the next one is shown, or the one before it when it was the last. Alone, there is none.
assert.deepEqual([beside(["a", "b", "c"], "b"), beside(["a", "b", "c"], "c"), beside(["a"], "a")], ["c", "b", undefined]);

console.log("tab order ok");
