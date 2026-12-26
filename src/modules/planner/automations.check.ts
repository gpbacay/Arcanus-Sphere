// Automations kept, ended, deleted and read back. Run: node src/modules/planner/automations.check.ts
import assert from "node:assert/strict";
import { asAutomations, closed, goesWith, printOf, ranBefore, sessionsOf, taskKey, withAuto, type Automation } from "./automations.ts";

const auto = (id: string, more: Partial<Automation> = {}): Automation => ({ id, task: `Task ${id}`, from: `lead-${id}`, to: "m", own: true, at: 1, state: "working", parts: [], ...more });
const ids = (all: Automation[]) => all.map((a) => a.id).join(" ");

// Several at once: a new one comes first, and one that moves on stays in its place.
const two = withAuto(withAuto([], auto("a")), auto("b"));
assert.equal(ids(two), "b a");
assert.equal(ids(withAuto(two, auto("a", { doing: "joining" }))), "b a");
assert.equal(withAuto(two, auto("a", { doing: "joining" }))[1].doing, "joining");
// The oldest that ended go; one at work never does, however many come after it.
let many = [auto("busy")];
for (let i = 0; i < 80; i++) many = withAuto(many, auto(`n${i}`, { state: "done" }));
assert.equal(many.length, 61);
assert.ok(many.some((a) => a.id === "busy") && many[0].id === "n79" && !many.some((a) => a.id === "n0"));

const parts: Automation["parts"] = [
  { id: "1", role: "researcher", what: "x", stage: 1, chat: "c1", state: "done" },
  { id: "1.1", role: "researcher", what: "Notion", stage: 1, by: "1", chat: "c2", state: "done" },
  { id: "2", role: "writer", what: "x", stage: 2, chat: "c3", state: "working", now: "Writing" },
  { id: "3", role: "reviewer", what: "x", stage: 3, state: "waiting" },
];
const over = closed(auto("a", { parts, doing: "working" }), "stopped", 9);
assert.deepEqual(over.parts.map((p) => p.state), ["done", "done", "stopped", "waiting"], "what was at work was stopped, what never began didn't");
assert.deepEqual([over.state, over.ended, over.doing, over.parts[2].now], ["stopped", 9, undefined, undefined]);

// Its sessions: a sub-agent's too, and the one its reply is in, unless that is a conversation of the chat's.
assert.deepEqual(sessionsOf(over), ["c1", "c2", "c3", "lead-a"]);
assert.deepEqual(sessionsOf({ ...over, own: undefined }), ["c1", "c2", "c3"]);
// Two asked for in one session: it stays for the other.
assert.deepEqual(goesWith([over], [over, auto("b", { from: "lead-a" })]), ["c1", "c2", "c3"]);
// Both deleted: it goes with them, once.
assert.deepEqual(goesWith([over, auto("b", { from: "lead-a" })], [over, auto("b", { from: "lead-a" })]), ["c1", "c2", "c3", "lead-a"]);

// The same task, however it is typed. Other words, or the same in another order, are another task.
const TASK = "Compare Notion and Obsidian for note-taking in a short report";
for (const same of ["compare notion and obsidian for note taking in a short report.", "Please compare Notion and Obsidian, for note-taking, in a short report!", "/agents Can you compare  Notion and Obsidian for note-taking in a short report", "Hey Arcanus, compare Notion and Obsidian for note-taking in short report please"]) assert.equal(taskKey(same), taskKey(TASK), same);
for (const other of ["Compare Notion and Evernote for note-taking in a short report", "Compare Notion and Obsidian for note-taking in a long report", "Compare Notion and Obsidian for note-taking", "Don't compare Notion and Obsidian for note-taking in a short report"]) assert.notEqual(taskKey(other), taskKey(TASK), other);
for (const [a, b] of [["convert Word to PDF", "convert PDF to Word"], ["learn C++", "learn C#"], ["a plan for $10", "a plan for €10"], ["use v1.5", "use v15"], ["compare vitamin A and D", "compare vitamin and D"]]) assert.notEqual(taskKey(a), taskKey(b));

// What a new run would only do over: one at work on it, else the last that did all of it.
const NOW = new Date(2026, 11, 26, 20, 0).getTime(), HOUR = 3_600_000;
const ran = (id: string, more: Partial<Automation> = {}) => auto(id, { task: TASK, state: "done", at: NOW - HOUR, ended: NOW - HOUR, parts: [{ ...parts[0] }], ...more });
const found = (all: Automation[], ask: Partial<Automation> = {}, now = NOW) => ranBefore(all, { task: TASK, made: "m1", ...ask }, now)?.id;
assert.equal(found([ran("new"), ran("old")]), "new");
assert.equal(found([ran("new"), ran("old", { state: "working" })]), "old", "one at work comes first");
assert.equal(found([ran("x", { task: "Something else" })]), undefined);
assert.equal(found([ran("cut", { state: "stopped" }), ran("bad", { state: "failed" }), ran("ok")]), "ok", "one that was stopped, or failed, did nothing to go by");
assert.equal(found([ran("half", { parts: [parts[0], { ...parts[2], state: "failed" }] })]), undefined, "nor one an agent of which didn't finish");
assert.equal(found([ran("sub", { parts: [parts[0], { ...parts[1], state: "failed" }] })]), "sub", "one that was only called on doesn't count");
assert.equal(found([ran("file", { bound: true })]), undefined, "it was about a file that came with it");
assert.deepEqual([found([ran("a", { made: "m1" })]), found([ran("a", { made: "m2" })]), found([ran("a")])], ["a", undefined, "a"], "another team or model would make something else of it. One from before that was kept counts");
assert.deepEqual([found([ran("a", { picked: ["writer", "coder"] })], { picked: ["coder", "writer"] }), found([ran("a", { picked: ["writer"] })])], ["a", undefined]);
assert.deepEqual([6, 8].map((days) => found([ran("a", { ended: NOW - days * 24 * HOUR })])), ["a", undefined], "for a week");
const NEWS = { task: "Research the latest AI news and write a report" };
const news = (hours: number, now = NOW) => found([ran("a", { ...NEWS, ended: now - hours * HOUR })], NEWS, now);
assert.deepEqual([news(0.5), news(2), news(0.5, new Date(2026, 11, 26, 0, 10).getTime())], ["a", undefined, undefined], "what changes by the day, for an hour of the same day");
assert.ok(printOf(["a"]) === printOf(["a"]) && printOf(["a"]) !== printOf(["b"]));

// Read back: whole, and closed when it was cut off. What isn't one is left out.
const back = asAutomations(JSON.parse(JSON.stringify([auto("a", { parts, doing: "working", picked: ["writer"] }), auto("a"), null, { id: "x" }, { ...auto("c", { state: "done" }), parts: [{ id: "1", role: "x", state: "odd" }, 3] }])));
assert.equal(ids(back), "a c");
assert.deepEqual([back[0].state, back[0].picked, back[0].parts[1].by, back[0].parts[2].state], ["stopped", ["writer"], "1", "stopped"]);
assert.deepEqual(back[1].parts, []);
const kept = asAutomations(JSON.parse(JSON.stringify([ran("k", { made: "123", bound: true })])))[0];
assert.deepEqual([kept.made, kept.bound], ["123", true]);
assert.deepEqual(asAutomations("no"), []);
console.log("automations ok");
