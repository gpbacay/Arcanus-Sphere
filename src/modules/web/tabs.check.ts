// Run: node src/modules/web/tabs.check.ts   (Node 22.18+ strips the types)
// The order of the browser's tabs, the one shown after a close, and what a tab is called.
import assert from "node:assert/strict";
import { MAX_TABS, afterClose, opened, tabTitle } from "./tabs.ts";

// A new tab goes after the one that opened it, else at the end.
assert.deepEqual(opened(["a", "b", "c"], "x", "b"), ["a", "b", "x", "c"]);
assert.deepEqual(opened(["a", "b", "c"], "x", "c"), ["a", "b", "c", "x"]);
assert.deepEqual(opened(["a", "b"], "x"), ["a", "b", "x"]);
assert.deepEqual(opened(["a", "b"], "x", "gone"), ["a", "b", "x"]);
assert.deepEqual(opened([], "x"), ["x"]);

// Closing the tab shown shows its right neighbour, else its left; closing another leaves the one shown alone.
assert.deepEqual(afterClose(["a", "b", "c"], "b", "b"), { order: ["a", "c"], active: "c" });
assert.deepEqual(afterClose(["a", "b", "c"], "c", "c"), { order: ["a", "b"], active: "b" });
assert.deepEqual(afterClose(["a", "b", "c"], "a", "a"), { order: ["b", "c"], active: "b" });
assert.deepEqual(afterClose(["a", "b", "c"], "a", "c"), { order: ["b", "c"], active: "c" });
assert.deepEqual(afterClose(["a"], "a", "a"), { order: [], active: "" });
assert.deepEqual(afterClose(["a", "b"], "zzz", "a"), { order: ["a", "b"], active: "a" });

// A tab is called by what loads, then by its page, then by its results, else "New tab".
assert.equal(tabTitle({}), "New tab");
assert.equal(tabTitle({ loading: "https://www.youtube.com/results?search_query=x" }), "youtube.com");
assert.equal(tabTitle({ loading: "search:tides of the sea" }), "tides of the sea");
assert.equal(tabTitle({ loading: "localhost:3001" }), "localhost:3001");
assert.equal(tabTitle({ live: "Tides - Wikipedia", page: "Tides" }), "Tides - Wikipedia"); // the live browser follows the page
assert.equal(tabTitle({ page: "Tides" }), "Tides");
assert.equal(tabTitle({ query: "ocean" }), "ocean");
assert.equal(tabTitle({ loading: "https://example.com/a", live: "Old", page: "Old" }), "example.com"); // what loads, not what was
assert.equal(tabTitle({ live: "  ", page: "", query: "" }), "New tab");
assert.ok(MAX_TABS >= 2 && MAX_TABS <= 30);
console.log("tabs ok");
