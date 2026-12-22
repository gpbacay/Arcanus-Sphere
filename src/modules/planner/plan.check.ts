// Run: node src/modules/planner/plan.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { agenda, asBranches, asChange, asJobs, heartbeat, jobSlots, markGiven, sayReminders, saySlots, boardText, dueJobs, findTasks, finish, late, mapText, newBoard, parseBoard, parseMap, place, reminders, rescheduled, steps, takeOut, taskIn, type Job, type Task } from "./plan.ts";

const now = new Date(2026, 11, 23, 10, 30); // Wednesday, December 23, 2026, 10:30 AM
const task = (title: string, more: Partial<Task> = {}): Task => ({ id: title.toLowerCase().replace(/\W/g, ""), title, done: false, links: [], notes: "", ...more });

// A board written down and read back is the same board.
const board = newBoard("launch", "Website launch");
board.intro = "What we said on Monday.";
place(board, task("Write the copy", { due: "2026-12-25T15:00", priority: "high", place: "Davao City", links: ["[[memory/ideas]]", "https://example.com/a"], notes: "First line.\n\n- [ ] a list of its own\nlast", remind: 0 }));
place(board, task("Standup", { due: "2026-12-24T09:00", every: "0 9 * * 1-5", length: 15 }), "doing");
place(board, task("Buy the domain"), "Done");
const text = boardText(board);
assert.deepEqual(parseBoard("launch", text), board);
assert.equal(boardText(parseBoard("launch", text)), text);
assert.ok(board.columns[2].tasks[0].done, "in Done, it is done");
assert.match(text, /- \[ \] Write the copy <!-- t:writethecopy -->\n {2}- due: 2026-12-25 15:00\n/);

// A board written by hand: no ids, words between the lines, a field that makes no sense, Windows line ends.
const hand = "# Home\r\n\r\n## Next\r\nremember the budget\r\n- [ ] Fix the tap\r\n  - due: someday\r\n- [x] Fix the tap\r\n\r\n## Someday\r\n";
const read = parseBoard("home", hand);
assert.deepEqual(read.columns.map((c) => [c.name, c.text, c.tasks.map((t) => [t.title, t.done, t.notes])]), [["Next", "remember the budget", [["Fix the tap", false, "- due: someday"], ["Fix the tap", true, ""]]], ["Someday", "", []]]);
assert.notEqual(read.columns[0].tasks[0].id, read.columns[0].tasks[1].id);
assert.deepEqual(parseBoard("home", hand), read, "the same ids at each reading");
assert.match(boardText(read), /remember the budget/);
assert.equal(parseBoard("empty", "").columns.length, 3);
// What is typed into a title can't break the file.
const odd = newBoard("odd", "Odd");
place(odd, task("one\n## Two --> <!-- t:x -->"));
assert.equal(parseBoard("odd", boardText(odd)).columns.length, 3);

// Moving and finishing.
const moved = takeOut(board, "writethecopy")!;
place(board, moved, "Done");
assert.ok(moved.done);
place(board, takeOut(board, "writethecopy")!, "To do");
assert.ok(!moved.done);
assert.equal(finish(board, "standup", now), "2026-12-25T09:00", "one that repeats moves on");
assert.equal(taskIn([board], "standup")?.column.name, "Doing");
assert.equal(finish(board, "writethecopy", now), null);
assert.equal(taskIn([board], "writethecopy")?.column.name, "Done");
const plain = newBoard("plain", "Plain", ["Ideas"]);
place(plain, task("Try it"));
finish(plain, "tryit", now);
assert.ok(plain.columns[0].tasks[0].done, "no Done column: ticked where it is");

// Which task is meant.
const b2 = newBoard("b2", "B2");
for (const t of ["Call the bank", "Call Ana", "Write the bank letter"]) place(b2, task(t));
assert.deepEqual(findTasks([b2], "call ana").map((f) => f.task.title), ["Call Ana"]);
assert.deepEqual(findTasks([b2], "bank").map((f) => f.task.title), ["Call the bank", "Write the bank letter"]);
assert.deepEqual(findTasks([b2], "letter to the bank").map((f) => f.task.title), ["Write the bank letter"]);
assert.deepEqual(findTasks([b2], "groceries"), []);

// The calendar: repeats filled in, all-day first, nothing twice.
const cal = newBoard("calendar", "Calendar");
place(cal, task("Standup", { due: "2026-12-24T09:00", every: "0 9 * * 1-5", length: 15 }));
place(cal, task("Rent", { due: "2026-12-24" }));
place(cal, task("Dentist", { due: "2026-12-24T08:00", length: 60 }));
assert.deepEqual(agenda([cal], new Date(2026, 11, 23), new Date(2026, 11, 30)).map((s) => `${s.at} ${s.title}`), [
  "2026-12-24 Rent", "2026-12-24T08:00 Dentist", "2026-12-24T09:00 Standup", "2026-12-25T09:00 Standup", "2026-12-28T09:00 Standup", "2026-12-29T09:00 Standup",
]);

// Late: an open task whose time is gone, not an appointment that is over, and not a day until it ends.
assert.ok(late(task("a", { due: "2026-12-23T10:00" }), now));
assert.ok(late(task("a", { due: "2026-12-22" }), now));
for (const t of [task("a", { due: "2026-12-23" }), task("a", { due: "2026-12-23T10:00", length: 30 }), task("a", { due: "2026-12-22", done: true }), task("a")]) assert.ok(!late(t, now));

// Reminders: 10 minutes before an appointment, at the time of a task, once each, and once for all that was missed.
const r = newBoard("r", "R");
place(r, task("Meeting", { due: "2026-12-23T10:40", length: 30 }));
place(r, task("Pills", { due: "2026-12-20T08:00", every: "0 8 * * *" }));
place(r, task("Later", { due: "2026-12-23T10:41", length: 30 }));
place(r, task("Whole day", { due: "2026-12-23" }));
const given = reminders([r], now, {});
assert.deepEqual(given.map((g) => [g.title, g.at]), [["Meeting", "2026-12-23T10:40"], ["Pills", "2026-12-23T08:00"]]);
assert.deepEqual(reminders([r], now, Object.fromEntries(given.map((g) => [g.id, g.at]))), []);

// Jobs: due when their time has come, however long ago; then on to the next time from now, not the ones missed.
const job = (rule: string, next: string | null): Job => ({ id: "j", title: "News", kind: "ask", what: "search for news", rule, on: true, next });
assert.equal(dueJobs([job("0 9 * * *", "2026-12-20T09:00"), job("0 9 * * *", "2026-12-24T09:00"), { ...job("0 9 * * *", "2026-12-20T09:00"), on: false }], now).length, 1);
assert.equal(rescheduled(job("0 9 * * *", "2026-12-20T09:00"), now).next, "2026-12-24T09:00");
assert.deepEqual([rescheduled(job("2026-12-23T10:30", "2026-12-23T10:30"), now)].map((j) => [j.next, j.on]), [[null, false]]);
assert.deepEqual(asJobs([job("0 9 * * *", null), null, { id: "x" }, { ...job("nonsense", null) }, { ...job("0 9 * * *", null), kind: "format the disk" }]).length, 1);
assert.deepEqual(asJobs("{}"), []);

// On the calendar: a daily job each day, a one-time one once, and one that runs every hour not at all.
const slots = (rule: string, next: string) => jobSlots([job(rule, next)], new Date(2026, 11, 23), new Date(2026, 11, 26)).map((s) => s.at);
assert.deepEqual(slots("0 9 * * *", "2026-12-24T09:00"), ["2026-12-24T09:00", "2026-12-25T09:00"]);
assert.deepEqual(slots("2026-12-24T09:00", "2026-12-24T09:00"), ["2026-12-24T09:00"]);
assert.deepEqual([slots("every 1h from 2026-12-23T09:00", "2026-12-23T11:00"), slots("0 * * * *", "2026-12-23T11:00")], [[], []]);

// What is said: a reminder on time, one ahead of an appointment, and those missed.
assert.equal(sayReminders(given, now), "Coming up: Meeting at 10:40 AM, in 10 minutes. You missed a reminder while I was closed: Pills (8:00 AM).");
assert.equal(sayReminders([{ id: "a", title: "Call mom", at: "2026-12-23T10:30", place: "Digos" }], now), "Reminder: Call mom, Digos.");
assert.equal(sayReminders([{ id: "a", title: "A", at: "2026-12-22T15:00" }, { id: "b", title: "B", at: "2026-12-21T09:00" }], now), "You missed 2 reminders while I was closed: A (yesterday at 3:00 PM) and B (Monday, December 21 at 9:00 AM).");
assert.equal(saySlots(agenda([r], new Date(2026, 11, 23), new Date(2026, 11, 24)).slice(0, 2), now), "Whole day and Pills at 8:00 AM");

// The heartbeat: the day once, then only what has newly run late, and never what a missed reminder just said.
const beat: Record<string, string> = {};
const h = newBoard("h", "H");
place(h, task("Rent", { due: "2026-12-22" }));
place(h, task("Call mom", { due: "2026-12-22T15:00" }));
place(h, task("Dentist", { due: "2026-12-23T15:00", length: 60 }));
place(h, task("Report", { due: "2026-12-23T10:29" }));
markGiven(reminders([h], now, beat).filter((g) => g.title === "Call mom"), now, beat);
assert.equal(heartbeat([h], now, beat), "Today: Dentist at 3:00 PM. Overdue: Rent.");
assert.equal(heartbeat([h], now, beat), "");
assert.equal(heartbeat([newBoard("e", "E")], now, {}), "", "nothing planned: nothing said");

// A change from outside is checked field by field.
assert.deepEqual(asChange({ title: " A\nb ", due: "2026-12-25 15:00", length: 30, every: "every day", remind: -1, priority: "high", place: null, links: ["x", 5], id: "stolen", done: true }), { title: "A b", due: "2026-12-25T15:00", length: 30, priority: "high", place: undefined, links: ["x"] });
assert.deepEqual([asChange("x"), asChange({ due: "2026-02-30" })], [{}, {}]);

// Mind maps.
const outline = "# Launch\n\n- Marketing\n  - Video\n    - Script\n  - Post\n- Product\n";
const map = parseMap("launch", outline);
assert.equal(map.branches[0].children[0].children[0].text, "Script");
assert.equal(mapText(map), outline);
assert.deepEqual(asBranches([{ text: "a\nb", children: [{ text: 5 }, { text: "c" }] }, "x"]), [{ text: "a b", children: [{ text: "c", children: [] }] }]);

// A drafted plan, out of what a small model writes.
assert.deepEqual(steps("Sure! Here is a plan:\n1. **Pick a date**.\n2) Book the venue\n- [ ] Invite people:\n3. pick a date\nGood luck!"), ["Pick a date", "Book the venue", "Invite people"]);
assert.deepEqual(steps("I can't do that."), []);

console.log("plan ok");
