// Run: node src/modules/workspace/split.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { splitInto, splitMark } from "./split.ts";

const t = (id: number, group = id) => ({ id, group });
// Splitting 1 puts the new terminal beside it, before the next group, and in 1's group.
let terms = splitInto([t(1), t(2)], 1, t(3));
assert.deepEqual(terms, [t(1), t(3, 1), t(2)]);
// A second split of the same group goes after its last member.
terms = splitInto(terms, 3, t(4));
assert.deepEqual(terms, [t(1), t(3, 1), t(4, 1), t(2)]);
assert.deepEqual(terms.map((x) => splitMark(terms, x)), ["┌", "├", "└", ""]);
// Splitting with no terminal to split from: a group of its own, at the end.
assert.deepEqual(splitInto([t(1)], 9, t(5)), [t(1), t(5)]);
console.log("split ok");
