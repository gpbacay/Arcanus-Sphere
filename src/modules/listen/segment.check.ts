// Run: node src/modules/listen/segment.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { covers, detectorFree, FRAME, Loudness, Segmenter } from "./segment.ts";

const run = (probs: number[], strict = false) => {
  const seg = new Segmenter();
  return probs.map((p, i) => seg.push(new Float32Array(FRAME).fill(i), p, strict)).flatMap((out, i) => (out ? [[i, out] as const] : []));
};
const s = (n: number, p: number) => Array<number>(n).fill(p);

// 1 s quiet, 1 s speech, 1 s quiet: one start, then one clip of the speech with ~0.3 s either side.
const events = run([...s(31, 0), ...s(31, 0.9), ...s(31, 0)]);
assert.deepEqual(events.map(([, out]) => (typeof out === "string" ? out : "clip")), ["start", "pause", "clip"]);
assert.deepEqual(events[0], [36, "start"]);
const clip = events[2][1] as Float32Array;
assert.equal(clip.length / FRAME, 9 + 31 + 9);
assert.equal(clip[0], 22); // the first frame kept is 9 before the speech
assert.equal(clip[clip.length - 1], 70); // the last is 9 after it

// At "pause", clip() is already the clip the pause will end with, so it can be written down early.
const seg = new Segmenter();
const probs = [...s(31, 0), ...s(31, 0.9), ...s(31, 0)];
let early: Float32Array | null = null;
for (const [i, p] of probs.entries()) if (seg.push(new Float32Array(FRAME).fill(i), p) === "pause") early = seg.clip();
assert.deepEqual(early, clip);

// A 0.3 s hesitation mid-sentence: "pause", then "resume", and the turn goes on to one clip.
const hesitant = run([...s(10, 0.9), ...s(10, 0), ...s(10, 0.9), ...s(31, 0)]).map(([, out]) => (typeof out === "string" ? out : "clip"));
assert.deepEqual(hesitant, ["start", "pause", "resume", "pause", "clip"]);

// A 0.1 s blip is not speech; a dip mid-sentence (above OFF) doesn't end it.
assert.equal(run([...s(10, 0), ...s(3, 0.9), ...s(40, 0)]).length, 0);
assert.equal(run([...s(10, 0.9), ...s(30, 0.4), ...s(10, 0.9)]).length, 1);

// While Arcanus speaks, middling probabilities (its echo) never start an utterance; clear speech does.
assert.equal(run(s(60, 0.7), true).length, 0);
assert.equal(run(s(60, 0.95), true)[0][1], "start");
// Room noise flickering between OFF and ON after speech still ends the turn.
assert.ok(run([...s(10, 0.9), ...Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.45 : 0.1))]).at(-1)![1] instanceof Float32Array);

// With a speech model scoring (fast): the turn starts and ends sooner, with the same thresholds.
const quick = (probs: number[], strict = false) => {
  const seg = new Segmenter();
  seg.fast = true;
  return probs.map((p) => seg.push(new Float32Array(FRAME), p, strict)).flatMap((out, i) => (out ? [[i, out] as const] : []));
};
assert.equal(quick([...s(31, 0), ...s(31, 0.9), ...s(31, 0)])[0][0], 34, "starts after 4 speech frames, not 6");
assert.equal(quick(s(10, 0.95), true)[0][0], 7, "over Arcanus: 8 frames, not 12");
assert.ok(quick([...s(31, 0.9), ...s(31, 0)]).at(-1)![0] < run([...s(31, 0.9), ...s(31, 0)]).at(-1)![0], "the turn ends sooner");
assert.equal(quick([...s(10, 0), ...s(3, 0.9), ...s(40, 0)]).length, 0, "a 3-frame blip is still not speech");

// With a turn detector (judge): each pause asks it once, and its answer decides how long the pause must be.
// `answer(quiet)` is what it says, and when (frames into the pause); returns each event and the frame it came at.
const judged = (probs: number[], answer: (asked: number) => [at: number, done: boolean | null] | null) => {
  const seg = new Segmenter();
  seg.judge = true;
  seg.fast = true; // Silero scores the frames: the turn detector only runs beside it
  const out: [number, string][] = [];
  let reply: { id: number; at: number; done: boolean | null } | null = null;
  probs.forEach((p, i) => {
    const event = seg.push(new Float32Array(FRAME).fill(i), p);
    if (event) out.push([i, typeof event === "string" ? event : `clip ${event.length / FRAME}`]);
    if (event === "ask") {
      const a = answer(seg.asking);
      if (a) reply = { id: seg.asking, at: i + a[0], done: a[1] };
    }
    if (reply && i === reply.at) {
      const clip = seg.verdict(reply.id, reply.done);
      if (clip) out.push([i, `clip ${clip.length / FRAME}`]);
      reply = null;
    }
  });
  return out;
};
const said = [...s(10, 0), ...s(31, 0.9)]; // speech from frame 10 to 40; the clip is it with 9 frames either side
// Done, answered 2 frames after asking: the turn ends at 9 frames of quiet, not 16, with the same clip.
assert.deepEqual(judged([...said, ...s(40, 0)], () => [2, true]), [[13, "start"], [46, "ask"], [49, "clip 49"]]);
// Done, answered late (12 frames into the pause): it ends the moment the answer comes, still with the same clip.
assert.deepEqual(judged([...said, ...s(40, 0)], () => [6, true]), [[13, "start"], [46, "ask"], [49, "pause"], [52, "clip 49"]]);
// Not done: the turn waits ~2 s, so speech 1 s into the pause is the same message.
assert.deepEqual(
  judged([...said, ...s(31, 0), ...s(20, 0.9), ...s(60, 0)], (id) => (id === 1 ? [2, false] : [2, true])).map(([, e]) => e),
  ["start", "ask", "pause", "resume", "ask", "clip 100"],
);
// Not done and nothing more said: it still ends, at 63 frames of quiet.
assert.deepEqual(judged([...said, ...s(70, 0)], () => [2, false]).at(-1), [103, "clip 49"]);
// No answer yet: it holds up to 19 frames, then ends anyway. No answer at all (null): the plain 16-frame pause.
assert.deepEqual(judged([...said, ...s(40, 0)], () => null).at(-1), [59, "clip 49"]);
assert.deepEqual(judged([...said, ...s(40, 0)], () => [2, null]).at(-1), [56, "clip 49"]);
// An answer about a pause that speech already ended changes nothing: the next pause asks again and decides.
assert.deepEqual(
  judged([...said, ...s(7, 0), ...s(10, 0.9), ...s(40, 0)], (id) => (id === 1 ? [3, true] : [2, true])).map(([, e]) => e),
  ["start", "ask", "ask", "clip 66"],
);

// Words written at the ask are the whole turn when only its quiet follows; not when a soft last word does.
{
  const early = (soft: number) => {
    const seg = new Segmenter();
    seg.fast = seg.judge = true;
    let from = 0;
    for (const p of [...said, ...s(6, 0), ...s(soft, 0.45), ...s(40, 0)]) {
      const out = seg.push(new Float32Array(FRAME), p);
      if (out === "ask") from = seg.samples;
      if (out instanceof Float32Array) return covers(from, out.length);
    }
  };
  assert.equal(early(0), true);
  assert.equal(early(2), true);
  assert.equal(early(8), false);
}

// Loudness: a quiet room scores as silence, a voice 30 dB over it as speech, and back to quiet as silence again.
const loud = new Loudness();
const tone = (amp: number) => Float32Array.from({ length: FRAME }, (_, i) => amp * Math.sin(i / 3));
const quiet = tone(0.001);
const feed = (frame: Float32Array, n: number) => Array.from({ length: n }, () => loud.score(frame)).at(-1)!;
assert.ok(feed(quiet, 20) < 0.35);
assert.ok(loud.score(tone(0.05)) < 0.5, "one loud frame (a click) is not speech");
assert.ok(feed(tone(0.05), 5) >= 0.8);
assert.ok(feed(tone(0.05), 60) >= 0.5, "talking must not lift the floor to itself");
assert.ok(feed(quiet, 10) < 0.35);
// A fan switched on: loud at first, then the new floor within ~5 s, so it can't hold the mic open.
assert.ok(feed(tone(0.01), 10) >= 0.5);
assert.ok(feed(tone(0.01), 200) < 0.35);
// Digital silence (a muted mic) doesn't drag the floor down, or the room would score as speech after it.
feed(new Float32Array(FRAME), 30);
assert.ok(loud.score(tone(0.01)) < 0.35);
assert.equal(detectorFree(0, true), true);
assert.equal(detectorFree(1, true), false, "a frame already in flight must not queue another");
assert.equal(detectorFree(0, false), false);
console.log("segment ok");
