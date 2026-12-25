// Run: node src/modules/workspace/frame.check.ts
import assert from "node:assert/strict";
import { frame, lead, meets, trace, within, type Corner } from "./frame.ts";

const area = (p: Corner[]) => p.reduce((sum, [x, y], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2;
for (const [w, h] of [[320, 420], [320, 200], [228, 140], [700, 150]]) {
  const { outline, bars } = frame(w, h);
  // Inside the card, most of it, and never folded over itself: down the right side, up the left.
  for (const [x, y] of [...outline, ...bars.flat()]) assert.ok(x >= 0 && x <= w && y >= 0 && y <= h, `${x},${y} of ${w}x${h}`);
  assert.ok(area(outline) > w * h * 0.9);
  const right = outline.filter(([x]) => x > w - 7).map(([, y]) => y);
  const left = outline.filter(([x]) => x < 7).map(([, y]) => y);
  assert.deepEqual(right, [...right].sort((a, b) => a - b), `the right of ${w}x${h}`);
  assert.deepEqual(left, [...left].sort((a, b) => b - a), `the left of ${w}x${h}`);
  for (const bar of bars) assert.ok(Math.abs(area(bar)) > 5);
}
assert.equal(trace([[0, 0], [2, 0], [2, 2]]), "M0 0L2 0L2 2Z");
assert.deepEqual(within([[0, 0], [10, 8]], 10, 8), [[0.5, 0.5], [9.5, 7.5]]);

// To the card: its slant is always 45°, whichever way it goes and however little room there is, and it ends level.
for (const [from, to] of [[[0, 0], [56, -44]], [[0, 0], [56, -160]], [[0, 0], [-100, -40]], [[0, 0], [30, 25]], [[0, 0], [8, -50]]] as [Corner, Corner][]) {
  const [a, b, c, d] = lead(from, to);
  assert.deepEqual([a, d], [from, to]);
  assert.equal(a[0], b[0]);
  assert.equal(Math.abs(c[0] - b[0]), Math.abs(c[1] - b[1]), `45° to ${to}`);
  assert.equal(c[1], d[1]);
  assert.ok((d[0] - c[0]) * Math.sign(to[0]) >= 0, "never back on itself");
}

// It meets a card at its head; one that reaches far above its node on the side, clear of the notches, with no way up first.
assert.equal(meets(327, 424, 89), 347.5);
assert.equal(meets(8, 424, 89), 347);
for (const h of [394, 440, 832]) {
  const at = meets(424 - h / 2, 424, 89) - (424 - h / 2);
  const notches = frame(396, h).outline.filter(([x]) => x === 0 || x === 396).map(([, y]) => y).sort((a, b) => a - b);
  assert.ok(at === 20.5 || (at > 48 + 0.7 * 96 && at < h - 126), `${at} of ${h}: ${notches}`);
}
assert.deepEqual(lead([32, 392], [89, meets(8, 424, 89)]).slice(0, 2), [[32, 392], [32, 392]]);

console.log("frame: ok");
