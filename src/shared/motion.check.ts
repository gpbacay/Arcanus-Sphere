// The motion of things in an AR project: node src/shared/motion.check.ts. It also holds the AR Engine's own copy of the
// arithmetic (public/artifacts/sphere.html is sealed and can't import motion.ts) to what is here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clipFor, clipOf, endOf, framesOf, lengthOf, LONGEST, MAX_CLIPS, MAX_KEYS, motionOf, moveBy, MOVES, offsetAt, offsetOf, playAt, sayMotion, stands, turned, type Clip, type Offset, type Quat } from "./motion.ts";

const close = (a: number, b: number, what: string, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${what}: ${a} is not ${b}`);
const same = (a: Offset, b: Offset, what: string) => {
  a.p.forEach((n, i) => close(n, b.p[i], `${what}, place ${"xyz"[i]}`));
  a.q.forEach((n, i) => close(n, b.q[i], `${what}, turn ${"xyzw"[i]}`));
  close(a.s, b.s, `${what}, size`);
};
const half = Math.SQRT1_2;

// ------------------------------------------------------------------ the moves
for (const m of MOVES) {
  assert.equal(m.frames.length, 49, m.name);
  assert.ok(m.frames.flat().every(Number.isFinite), m.name);
  const [first, last] = [m.frames[0], m.frames.at(-1)!];
  // What goes on for ever ends where it began, or a full turn on; what comes in ends where it rests; what goes out starts there.
  if (m.group === "Over and over") first.forEach((n, i) => i === 4 && m.id === "spin" ? assert.equal(last[i], 1) : close(last[i], n, `${m.name} comes round`));
  if (m.group === "Coming in") last.forEach((n) => close(n, 0, `${m.name} ends where it rests`));
  if (m.group === "Going out") first.forEach((n) => close(n, 0, `${m.name} starts where it rests`));
}
assert.equal(new Set(MOVES.map((m) => m.id)).size, MOVES.length);

// ------------------------------------------------------------------ what a page or a file sends, put right
assert.equal(clipOf({ move: "teleport" }), null);
assert.equal(clipOf({ move: "keys", keys: [] }), null);
assert.equal(clipOf(null), null);
const odd = clipOf({ id: "nope", move: "spin", at: -4, length: 1e9, plays: 2.6, speed: 0, amount: 1e9 })!;
assert.match(odd.id, /^[a-f0-9]{8}$/);
assert.deepEqual([odd.at, odd.length, odd.plays, odd.speed, odd.amount], [0, LONGEST, 3, 0.1, 3600]);
const keyed = clipOf({ move: "keys", keys: [{ t: 2, p: [1, 0, 0], q: [0, 2, 0, 0], s: 2 }, { t: 0, p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 }, { t: "soon" }] })!;
assert.deepEqual(keyed.keys!.map((k) => k.t), [0, 2], "keys are in order, and one that is none is left out");
assert.deepEqual(keyed.keys![1].q, [0, 1, 0, 0], "a turn is one of length 1");
assert.equal(keyed.length, 2, "keys are as long as they go");
assert.equal(clipOf({ move: "keys", keys: Array.from({ length: 200 }, (_, t) => ({ t, p: [0, 0, 0], q: [0, 0, 0, 1], s: 1 })) })!.keys!.length, MAX_KEYS);
assert.equal(motionOf(Array.from({ length: 30 }, () => ({ move: "spin" }))).length, MAX_CLIPS);
assert.deepEqual(motionOf([{ move: "spin", at: 3 }, { move: "drop", at: 1 }, { move: "?" }]).map((c) => c.move), ["drop", "spin"], "by when they start");
const twins = motionOf([{ id: "aaaaaaaa", move: "spin" }, { id: "aaaaaaaa", move: "float" }]);
assert.notEqual(twins[0].id, twins[1].id, "no two of one name");
assert.deepEqual(motionOf("spin"), []);
assert.equal(clipFor("float", 2).amount, 0.36, "how far goes by how large the thing is");
assert.equal(clipFor("spin", 2).amount, 360, "how far round does not");
assert.throws(() => clipFor("teleport", 1));

// ------------------------------------------------------------------ where it is at a moment
const spin = clipOf({ move: "spin", length: 4 })!;
same(offsetOf([spin], 1), { p: [0, 0, 0], q: [0, half, 0, half], s: 1 }, "a quarter turn after a quarter of it");
const twice = clipOf({ move: "bounce", at: 1, length: 1, plays: 2, amount: 2 })!;
assert.deepEqual([0.5, 1.25, 2.25, 3.5].map((T) => playAt(twice, T)), [null, 0.25, 0.25, null]);
close(offsetOf([twice], 1.5).p[1], 2, "at its highest halfway");
const drop = clipOf({ move: "drop", at: 1, length: 1, amount: 3 })!;
close(offsetOf([drop], 0).p[1], 3, "it waits where it comes from");
close(offsetOf([drop], 9).p[1], 0, "and stays where it lands");
const launch = clipOf({ move: "launch", at: 1, length: 1, amount: 3 })!;
close(offsetOf([launch], 0).p[1], 0, "it is there until it goes");
close(offsetOf([launch], 9).p[1], 3, "and stays gone");
close(offsetOf([{ ...launch, hold: false }], 9).p[1], 0, "or is back");
close(offsetOf([clipOf({ move: "spin", length: 4, speed: 2 })!], 0.5).q[1], half, "twice as fast");
same(offsetOf([keyed], 1), { p: [0.5, 0, 0], q: [0, half, 0, half], s: 1.5 }, "halfway between two keys");
close(offsetOf([{ ...keyed, smooth: false }], 0.5).p[0], 0.25, "evenly");
close(offsetOf([keyed], 0.5).p[0], 0.15625, "or eased");
const both = offsetOf([drop, spin], 1);
close(both.p[1], 3, "two at once add up");
close(both.q[1], half, "two at once add up");
same({ ...stands({ p: [1, 0, 0], s: 2 }, [0, half, 0, half], { p: [0, 1, 0], q: [0, half, 0, half], s: 3 }) }, { p: [1, 1, 0], q: [0, 1, 0, 0], s: 6 }, "from where it rests");
turned([0, half, 0, half], [half, 0, 0, half]).forEach((n, i) => close(n, [0.5, 0.5, -0.5, 0.5][i], "the first turn, then about its own axis"));

// ------------------------------------------------------------------ how long it all is
assert.equal(lengthOf([]), 0);
assert.equal(lengthOf([[]]), 0);
assert.equal(endOf(twice), 3);
assert.equal(lengthOf([[twice]]), 3);
assert.equal(lengthOf([[spin], [clipOf({ move: "float", length: 3 })!]]), 12, "four and three seconds come round together after twelve");
assert.equal(lengthOf([[clipOf({ move: "drop", length: 1.2 })!, clipOf({ move: "spin", at: 1.2, length: 4 })!]]), 5.2);
assert.ok(lengthOf([[clipOf({ move: "spin", length: 7.31 })!], [clipOf({ move: "float", length: 5.77 })!]]) <= 61, "never a search without end");
const frames = framesOf({ p: [0, 0, 0], s: 1 }, [0, 0, 0, 1], [drop], 2);
assert.equal(frames.length, 61);
assert.deepEqual([frames[0].t, frames.at(-1)!.t], [0, 2]);
close(frames[0].p[1], 3, "the first frame");
close(frames.at(-1)!.p[1], 0, "the last frame", 1e-4); // a hair before the end
assert.equal(sayMotion([drop, spin, keyed, clipOf({ move: "file", clip: 1 })!], [{ name: "Idle" }, { name: "Walk" }]), "Drop in, then Spin, then Keys, then Walk");

// ------------------------------------------------------------------ the page's own copy
const page = readFileSync(new URL("../../public/artifacts/sphere.html", import.meta.url), "utf8");
const block = page.match(/\/\/ <motion>\r?\n([\s\S]*?)\/\/ <\/motion>/)?.[1];
assert.ok(block, "sphere.html has its arithmetic between <motion> and </motion>");
const theirs = new Function("moveBy", `${block}; return { playAt, offsetAt, offsetOf, endOf, lengthOf, turned };`)(moveBy) as { playAt: typeof playAt; offsetAt: typeof offsetAt; offsetOf: typeof offsetOf; endOf: typeof endOf; lengthOf: typeof lengthOf; turned: typeof turned };
let seed = 7;
const any = (least: number, most: number) => least + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (most - least);
const anyTurn = (): Quat => [any(-1, 1), any(-1, 1), any(-1, 1), any(-1, 1)];
for (let round = 0; round < 400; round++) {
  const clips = motionOf(
    Array.from({ length: 1 + Math.floor(any(0, 4)) }, () => {
      const timing = { at: any(0, 3), length: any(0.2, 6), plays: Math.floor(any(0, 4)), speed: any(0.3, 3), hold: any(0, 1) > 0.5 };
      return any(0, 1) > 0.3 ? { ...timing, move: MOVES[Math.floor(any(0, MOVES.length))].id, amount: any(-3, 3) } : { ...timing, move: "keys", smooth: any(0, 1) > 0.5, keys: Array.from({ length: 4 }, () => ({ t: any(0, 5), p: [any(-1, 1), any(-1, 1), any(-1, 1)], q: anyTurn(), s: any(0.2, 3) })) };
    }),
  ) as Clip[];
  assert.equal(theirs.lengthOf([clips]), lengthOf([clips]), JSON.stringify(clips));
  for (const c of clips) assert.equal(theirs.endOf(c), endOf(c));
  for (let i = 0; i < 6; i++) {
    const T = any(0, 12);
    for (const c of clips) assert.equal(theirs.playAt(c, T), playAt(c, T));
    same(theirs.offsetOf(clips, T), offsetOf(clips, T), `the page at ${T} s of ${JSON.stringify(clips)}`);
  }
}
console.log("motion: ok");
