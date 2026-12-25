// Automations kept, ended, deleted and read back. Run: node src/modules/planner/automations.check.ts
import assert from "node:assert/strict";
import { asAutomations, closed, goesWith, sessionsOf, withAuto, type Automation } from "./automations.ts";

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
assert.deepEqual(goesWith(over, [over, auto("b", { from: "lead-a" })]), ["c1", "c2", "c3"]);

// Read back: whole, and closed when it was cut off. What isn't one is left out.
const back = asAutomations(JSON.parse(JSON.stringify([auto("a", { parts, doing: "working", picked: ["writer"] }), auto("a"), null, { id: "x" }, { ...auto("c", { state: "done" }), parts: [{ id: "1", role: "x", state: "odd" }, 3] }])));
assert.equal(ids(back), "a c");
assert.deepEqual([back[0].state, back[0].picked, back[0].parts[1].by, back[0].parts[2].state], ["stopped", ["writer"], "1", "stopped"]);
assert.deepEqual(back[1].parts, []);
assert.deepEqual(asAutomations("no"), []);
console.log("automations ok");
