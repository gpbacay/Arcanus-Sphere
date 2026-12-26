// Run: node src/shared/thought.check.ts
import assert from "node:assert/strict";
import { doing, failed, heading, kindOf, span, summary, timed, within, type ThoughtStep } from "./thought.ts";

assert.equal(span(400), "1s");
assert.equal(span(17_000), "17s");
assert.equal(span(125_000), "2m 5s");

const kinds: [string, string][] = [
  ["Hippocampus · chat", "think"], ["Read the message", "think"],
  ["Qwen3-0.6B wrote 12 tok/s", "write"], ["Paradee-8M spoke it", "write"],
  ["Searched DuckDuckGo", "search"], ["Checked the web: 3 sites agree", "search"], ["Looked through my scripts", "search"],
  ["From your books", "read"], ["Recalled from memory", "read"], ["Read a web page", "read"], ["From my almanac", "read"],
  ["Tool · weather", "tool"], ["Calculated", "tool"], ["Opened a tab", "tool"],
];
for (const [label, kind] of kinds) assert.equal(kindOf({ label }), kind, label);
assert.equal(kindOf({ label: "Searched the web", kind: "tool" }), "tool"); // said outright wins

assert.equal(failed({ label: "Moonshine", results: ["failed"] }), true); // a saved boot log
assert.equal(failed({ label: "x", status: "failed" }), true);
assert.equal(failed({ label: "x", results: ["ready"] }), false);

assert.deepEqual(within({ label: "x" }), { steps: 0, failures: 0 });
// A failure two steps down is counted; the one inside a step that failed itself is not counted twice.
const deep: ThoughtStep = { label: "3 agents", steps: [{ label: "a" }, { label: "b", steps: [{ label: "c", status: "failed" }] }, { label: "d", status: "failed", steps: [{ label: "e", status: "failed" }] }] };
assert.deepEqual(within(deep), { steps: 3, failures: 2 });

const steps: ThoughtStep[] = [{ label: "Hippocampus · chat" }, { label: "Not in my books", kind: "read" }, { label: "Searched DuckDuckGo" }, { label: "From your books" }, { label: "Qwen3 wrote" }];
assert.equal(summary(steps), "1 search, 2 reads");
assert.equal(summary([{ label: "Hippocampus · chat" }]), "");
assert.deepEqual(heading(steps, 6200), { verb: "Worked for", time: "6s", summary: "1 search, 2 reads" });
assert.deepEqual(heading([{ label: "Hippocampus · chat" }], 900), { verb: "Thought", time: "1s", summary: "" });
assert.deepEqual(heading([], undefined), { verb: "Thought", time: "", summary: "" });

// 200 ms is not shown; a step that already has its time keeps it.
assert.deepEqual(timed([{ label: "a" }, { label: "b" }, { label: "c", ms: 9 }], [1000, 1200, 5200], 9000).map((s) => s.ms), [undefined, 4000, 9]);
assert.deepEqual(timed([{ label: "a" }, { label: "b" }], [1000], 9000).map((s) => s.ms), [8000, undefined]); // b never showed on its own
// What it is on now: the newest step under way, in its own words.
assert.equal(doing([{ label: "a", status: "active" }, { label: "Searching", description: "for kites", status: "active" }, { label: "c", status: "pending" }]), "for kites");
assert.deepEqual([doing([{ label: "Reading", status: "active" }]), doing([{ label: "a" }])], ["Reading", "Thinking"]);
console.log("thought ok");
