// Run: node src/modules/planner/suggest.check.ts   (Node 22.18+ strips the types)
// What the empty field offers, by words alone: what ARC 1 adds is measured in suggest.eval.ts.
import assert from "node:assert/strict";
import { added, asHabits, byWords, CALENDAR, judged, noHabits, suggest, titlesIn, toDo, typed, WEIGHTS, type Act, type Known } from "./suggest.ts";

const now = new Date(2026, 11, 23, 10, 30); // Wednesday, December 23, 2026, 10:30 AM
const at = "2026-12-23T10:30";
const known = (more: Partial<Known> = {}): Known => ({ ...noHabits(), now: at, heard: [], open: [], boards: [{ id: "tasks", title: "Tasks" }, { id: "launch", title: "Website launch" }], ...more });
const act = (title: string, when: string, more: Partial<Act> = {}): Act => ({ title, at: when, board: "tasks", ...more });
const line = (i?: { title: string; day: string; time: string }) => (i ? [i.title, i.day, i.time].filter(Boolean).join(" ") : undefined);
const lines = (k: Known, place = "tasks") => (suggest(k)[place] ?? []).map(line);
const chat = (text: string, when = "2026-12-22T09:00") => ({ text, at: when, from: "chat" as const });

// Nothing known: nothing offered. Nor for what was done once.
assert.deepEqual(suggest(known()), {});
assert.deepEqual(suggest(known({ added: [act("Call Ana", "2026-12-16T10:00", { due: "2026-12-18T15:00" })] })), {});

// ------------------------------------------------------------------ habits

// Called every Friday at three: offered for this Friday at three, and why.
const calls = [act("Call Ana", "2026-12-02T10:00", { due: "2026-12-04T15:00" }), act("Call Ana", "2026-12-09T10:10", { due: "2026-12-11T15:00" }), act("call Ana", "2026-12-16T09:50", { due: "2026-12-18T15:00" })];
const [call] = suggest(known({ added: calls })).tasks;
assert.equal(line(call), "call Ana friday 3pm");
assert.equal(call.why, "You add this about every week");
// Not when it is on a board already, in these words or others, nor when it was added for a day still to come.
assert.deepEqual(lines(known({ added: calls, open: ["Call Ana"] })), []);
assert.deepEqual(lines(known({ added: [...calls, act("Call Ana", "2026-12-23T09:00", { due: "2026-12-25T15:00" })] })), []);
// Ben is not Ana.
assert.deepEqual(lines(known({ added: calls, open: ["Call Ben"] })), ["call Ana friday 3pm"]);
// Long before it is due again it stays quiet: every two weeks, last done yesterday.
assert.deepEqual(lines(known({ added: [act("Send the invoice", "2026-11-24T09:00"), act("Send the invoice", "2026-12-08T09:00"), act("Send the invoice", "2026-12-22T09:00")] })), []);
// Without a time when you give it none. A word more or less is the same thing.
assert.deepEqual(lines(known({ added: [act("Water plants", "2026-12-09T08:00"), act("Water the plants", "2026-12-16T08:00")] })), ["Water the plants"]);
// By hand on the calendar, for the calendar.
const gym = ["14", "16", "18", "21"].map((d) => act("Gym", `2026-12-${d}T07:00`, { due: `2026-12-${d}T18:00`, event: true, length: 45, board: CALENDAR }));
assert.deepEqual(lines(known({ added: gym }), CALENDAR), ["Gym today 6pm for 45 minutes"]);
assert.deepEqual(lines(known({ added: gym })), [], "an appointment is not a task");

// What you add after something, right after it.
const pairs = ["01", "05", "17"].flatMap((d) => [act("Draft the newsletter", `2026-12-${d}T09:00`), act("Proofread the newsletter", `2026-12-${d}T09:05`)]);
const after = suggest(known({ added: [...pairs, act("Draft the newsletter", "2026-12-23T10:28")] })).tasks;
assert.equal(after[0].title, "Proofread the newsletter");
assert.equal(after[0].why, "You often add this after “Draft the newsletter”");

// ------------------------------------------------------------------ what was said

const read = (said: string) => { const t = toDo(said, at, now); return t && [t.title, t.due].filter(Boolean).join(" | "); };
for (const [said, want] of [
  ["I need to renew my passport before March", "Renew my passport before March"],
  ["don't forget to pay the rent on friday", "Pay the rent | 2026-12-25"],
  ["I have to call mom tomorrow at 5pm", "Call mom | 2026-12-24T17:00"],
  ["We still need to book the venue, because it fills up", "Book the venue"],
  ["remember to send Mark the invoice", "Send Mark the invoice"],
  ["Also, I should back up the laptop", "Back up the laptop"],
  ["I'm going to paint the fence", "Paint the fence"],
  ["TODO: rotate the keys", "Rotate the keys"],
  ["[ ] Order the cake", "Order the cake"],
] as const) assert.equal(read(said), want, said);
for (const talk of [
  "I need to know what time it is", "I have to say that was good", "I need to do it", "Do I need to renew my passport?", "I want to be a pilot", "I have to go", "Ana prefers mornings", "I already called mom",
  "you need to call me back", "I want to talk about the launch", "I have to submit the report every friday", "I need to find that file", "need", "I must admit it works", "I should have called mom",
]) assert.equal(read(talk), null, talk);

// Said in the chat and never added: offered on every board, with the time that was meant when it was said.
assert.deepEqual(lines(known({ heard: [chat("I need to send Mark the invoice tomorrow at 4pm")] })), ["Send Mark the invoice today 4pm"]);
assert.equal(suggest(known({ heard: [chat("I need to send Mark the invoice")] })).tasks[0].why, "You said this in the chat");
// Not once its time is over, once it is on a board or was, or months later.
assert.deepEqual(lines(known({ heard: [chat("I need to send Mark the invoice today")] })), []);
assert.deepEqual(lines(known({ heard: [chat("I need to send Mark the invoice")], open: ["Send Mark the invoice"] })), []);
assert.deepEqual(lines(known({ heard: [chat("I need to send Mark the invoice")], added: [act("Send the invoice to Mark", "2026-12-22T09:01")] })), []);
assert.deepEqual(lines(known({ heard: [chat("I need to send Mark the invoice", "2026-09-01T09:00")] })), []);
// An appointment told in passing is the calendar's.
assert.deepEqual(lines(known({ heard: [chat("I have a dentist appointment on friday at 3pm")] }), CALENDAR), ["Dentist appointment friday 3pm"]);
assert.deepEqual(lines(known({ heard: [chat("I have a dentist appointment on friday at 3pm")] })), []);
// A note's own to-dos, and a map's branches on the board of its name only.
assert.deepEqual(lines(known({ heard: [{ text: "# Trip\n- [ ] Book the hotel\n- [x] Buy tickets\nAna prefers mornings.", at: "2026-12-20T09:00", from: "note" }] })), ["Book the hotel"]);
const map = known({ heard: [{ text: "Record a demo", at: "", from: "map", name: "Website launch" }] });
assert.deepEqual([lines(map), lines(map, "launch")], [[], ["Record a demo"]]);

// ------------------------------------------------------------------ what is typed is what is added

for (const [due, want] of [["2026-12-23", "today"], ["2026-12-24T09:00", "tomorrow 9am"], ["2026-12-27T12:30", "sunday 12:30pm"], ["2026-12-30", "december 30"], ["2027-01-04T00:00", "january 4 2027 12am"]]) {
  const t = typed(due, now);
  assert.equal([t.day, t.time].filter(Boolean).join(" "), want);
}
// A title the field would read a time out of isn't offered: it would be added as something else.
assert.deepEqual(lines(known({ added: [act("Plan May 4 party", "2026-12-09T08:00"), act("Plan May 4 party", "2026-12-16T08:00")] })), []);

// ------------------------------------------------------------------ learning

// Dismissed: it stays away, and what spoke for it counts for less. Taken: for more.
const skipped = judged({ ...noHabits(), added: calls }, call, "dismissed", at);
assert.deepEqual(lines(known(skipped)), []);
assert.ok(skipped.weights.rhythm < WEIGHTS.rhythm);
const took = judged({ ...noHabits(), added: calls }, call, "taken", at);
assert.ok(took.weights.rhythm > WEIGHTS.rhythm && took.skipped.length === 0);
// Someone who never takes what follows from habit stops being offered it; what they say is still offered.
let bored = noHabits();
for (let i = 0; i < 40; i++) bored = judged(bored, call, "dismissed", at);
assert.ok(Object.values(bored.weights).every(Number.isFinite) && bored.weights.rhythm >= 0);
assert.deepEqual(lines(known({ ...bored, skipped: [], added: calls })), []);
assert.deepEqual(lines(known({ ...bored, skipped: [], added: calls, heard: [chat("I need to send Mark the invoice")] })), ["Send Mark the invoice"]);
// But not after a few, nor by adding other things past it, and not for good.
const after3 = [1, 2, 3].reduce((h) => judged(h, call, "dismissed", at), noHabits());
assert.deepEqual(lines(known({ ...after3, skipped: [], added: calls })), ["call Ana friday 3pm"]);
const other = act("Something else", "2026-12-01T09:00");
let past = noHabits(), back = bored;
for (let i = 0; i < 200; i++) past = added(judged(past, call, "passed", at), other);
for (let i = 0; i < 100; i++) back = added(back, other);
for (const h of [past, back]) assert.deepEqual(lines(known({ ...h, skipped: [], added: calls })), ["call Ana friday 3pm"]);

// The file is yours to edit: what makes no sense in it is left out.
assert.deepEqual(asHabits(null), noHabits());
assert.deepEqual(asHabits({ added: [{ title: "Gym", at: "2026-12-01T09:00", board: "tasks", due: "someday" }, { title: 4 }, "x", { title: "No date" }], skipped: [{ title: "Run", at: "never" }], weights: { rhythm: "lots", habit: 2 } }), {
  added: [{ title: "Gym", at: "2026-12-01T09:00", board: "tasks" }], skipped: [], weights: { ...WEIGHTS, habit: 2 },
});
let long = noHabits();
for (let i = 0; i < 500; i++) long = added(long, act(`Task ${i}`, at));
assert.equal(long.added.length, 400);

// ARC 1 is asked to read each title once, the newest first.
assert.deepEqual(titlesIn(known({ added: calls, heard: [chat("I need to send Mark the invoice")] })), ["Send Mark the invoice", "call Ana", "Call Ana"]);
assert.equal(byWords("Call Ana", "Phone the bank"), 0);

// Fast enough to run whenever something changes: a full history, in the worker.
const names = ["Call", "Write", "Send", "Fix", "Plan"].flatMap((v) => ["report", "invoice", "slides", "garden", "budget", "website", "menu", "trip"].map((n) => `${v} the ${n}`));
const full = known({ added: Array.from({ length: 400 }, (_, i) => act(names[(i * 7) % names.length], `2026-${String(9 + Math.floor(i / 110)).padStart(2, "0")}-${String(1 + Math.floor((i % 110) / 4)).padStart(2, "0")}T09:00`)), open: names.slice(0, 10) });
const began = performance.now();
suggest(full);
assert.ok(performance.now() - began < 1500, `a full history took ${Math.round(performance.now() - began)} ms`);
console.log("suggest: ok");
