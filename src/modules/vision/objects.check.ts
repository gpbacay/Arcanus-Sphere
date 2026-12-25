// Reading what the object model found: which things, their outlines, and how they are said.
// Run: node src/modules/vision/objects.check.ts
import assert from "node:assert/strict";
import { inWords, KNOWN, namedIn, outline, readThings, several, type Thing } from "./objects.ts";

assert.equal(KNOWN.length, 80, "COCO's 80 kinds");

// ---- outlines
const SIZE = 78;
/** A mask of values above 0 inside `is`. */
const mask = (is: (x: number, y: number) => number) => Float32Array.from({ length: SIZE * SIZE }, (_, i) => is(i % SIZE, Math.floor(i / SIZE)));
const area = (loop: number[]) => {
  let sum = 0;
  for (let i = 0; i < loop.length; i += 2) sum += loop[i] * loop[(i + 3) % loop.length] - loop[(i + 2) % loop.length] * loop[i + 1];
  return Math.abs(sum / 2);
};

const disc = outline(mask((x, y) => 20 - Math.hypot(x - 39, y - 39)), SIZE, SIZE);
assert.equal(disc.length, 1, "a disc is one closed line");
assert.ok(Math.abs(area(disc[0]) - (Math.PI * 20 ** 2) / SIZE ** 2) < 0.004, `the disc keeps its size (${area(disc[0])})`);
assert.ok(disc[0].length < 120, `in few points (${disc[0].length / 2})`);
for (let i = 0; i < disc[0].length; i += 2) {
  const off = Math.hypot(disc[0][i] * SIZE - 39.5, disc[0][i + 1] * SIZE - 39.5);
  assert.ok(Math.abs(off - 20) < 0.5, `and every one is on its edge (${off})`);
}

const two = outline(mask((x, y) => Math.max(10 - Math.hypot(x - 20, y - 20), 6 - Math.hypot(x - 60, y - 60))), SIZE, SIZE);
assert.equal(two.length, 2, "two parts are two lines");
assert.ok(area(two[0]) > area(two[1]), "the largest first");

const ring = outline(mask((x, y) => 8 - Math.abs(Math.hypot(x - 39, y - 39) - 20)), SIZE, SIZE);
assert.equal(ring.length, 2, "a hole has a line of its own");

const whole = outline(mask(() => 1), SIZE, SIZE);
assert.equal(whole.length, 1, "a thing that runs off the picture is closed at its edge");
assert.ok(area(whole[0]) > 0.98 && whole[0].every((v) => v >= 0 && v <= 1), "and stays inside it");

assert.deepEqual(outline(mask((x, y) => (x === 5 && y === 5 ? 1 : -1)), SIZE, SIZE), [], "a speck is no thing");
assert.deepEqual(outline(mask(() => -1), SIZE, SIZE), []);
// Corners that touch only diagonally: the lines still close (nothing left over, no endless loop).
assert.equal(outline(mask((x, y) => ((x < 30 && y < 30) || (x >= 30 && y >= 30) ? 1 : -1)), SIZE, SIZE).length, 2);

// ---- which things
const KINDS = 91;
const finds = (list: { kind: number; logit: number; box: number[] }[]) => {
  const logits = new Float32Array(list.length * KINDS).fill(-8);
  list.forEach(({ kind, logit }, q) => (logits[q * KINDS + kind] = logit));
  const masks = new Float32Array(list.length * 16).fill(1);
  return { boxes: Float32Array.from(list.flatMap((l) => l.box)), logits, masks, queries: list.length, kinds: KINDS, mw: 4, mh: 4 };
};
const read = readThings(
  finds([
    { kind: 17, logit: 1, box: [0.3, 0.5, 0.2, 0.4] },
    { kind: 18, logit: 3, box: [0.7, 0.5, 0.2, 0.4] },
    { kind: 17, logit: 0.5, box: [0.7, 0.5, 0.2, 0.41] }, // the dog again, guessed a cat
    { kind: 17, logit: -1, box: [0.1, 0.1, 0.1, 0.1] }, // unsure
    { kind: 12, logit: 6, box: [0.5, 0.5, 0.1, 0.1] }, // a number that names nothing
    { kind: 1, logit: 2, box: [0.95, 0.5, 0.3, 0.4] }, // runs off the right edge
  ]),
);
assert.deepEqual(read.map((t) => t.name), ["dog", "person", "cat"], "the surest first, one thing once, nothing unsure");
assert.deepEqual(read[0].box, [0.6, 0.3, 0.2, 0.4]);
assert.ok(Math.abs(read[1].box[0] + read[1].box[2] - 1) < 1e-6, "a box ends at the picture's edge");

// ---- in words
const things = (names: string) => names.split(" ").map((name): Thing => ({ name, score: 1, box: [0, 0, 1, 1], outline: [] }));
assert.equal(inWords(things("cat remote cat remote couch")), "two cats, two remotes and one couch");
assert.equal(inWords(things("person person")), "two people");
assert.equal(inWords(things("cat dog bird"), 2), "one cat, one dog and more");
assert.equal(inWords([]), "");
assert.equal(several(12, "bus"), "12 buses");
assert.equal(several(0, "knife"), "no knives");

const names = (text: string) => namedIn(text).sort();
assert.deepEqual(names("How many dogs are there?"), ["dog"]);
assert.deepEqual(names("outline the hot dog"), ["hot dog"], "a hot dog is no dog");
assert.deepEqual(names("where's the teddy bear and the woman"), ["person", "teddy bear"]);
assert.deepEqual(names("is there a sofa or a TV"), ["couch", "tv"]);
assert.deepEqual(names("count the vehicles").length, 8);
assert.deepEqual(names("how many windows are there"), []);
assert.deepEqual(names("what does the carton say"), [], "a carton is no car");

console.log("Objects: outlines close and keep their shape; things are read, counted and named.");
