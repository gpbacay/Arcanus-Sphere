// Run: node src/modules/planner/card.check.ts   (Node 22.18+ strips the types)
// The card under a planner reply: where it leads, what it says, and what is left of one read back from storage.
import assert from "node:assert/strict";
import * as cards from "./card.ts";
import { newBoard, type Found, type Job, type Slot, type Task } from "./plan.ts";

const { daysCard, jobCard, savedPlanCard, taskCard, tasksCard } = cards;
const now = new Date(2026, 11, 24, 9); // a Thursday
// A time and its AM or PM are held together by a space that doesn't break. Here it is written as any other.
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const cardWords = (...of: Parameters<typeof cards.cardWords>) => { const { title, note } = cards.cardWords(...of); return { title, note: plain(note) }; };
const lineWhen = (...of: Parameters<typeof cards.lineWhen>) => plain(cards.lineWhen(...of));
const task = (title: string, more: Partial<Task> = {}): Task => ({ id: "t1", title, done: false, links: [], notes: "", ...more });
const on = (id: string, title: string, t: Task): Found => {
  const board = newBoard(id, title, id === "calendar" ? ["Appointments"] : undefined);
  board.columns[0].tasks.push(t);
  return { board, column: board.columns[0], task: t };
};

// An appointment leads to the calendar, on its day, with it outlined.
const meeting = taskCard(on("calendar", "Calendar", task("Meeting", { due: "2026-12-24T22:00", length: 60 })), "calendar");
assert.deepEqual([meeting.view, meeting.id, meeting.day], ["calendar", "t1", "2026-12-24"]);
assert.deepEqual(cardWords(meeting, now), { title: "Meeting", note: "Today, 10:00 – 11:00 PM" });
// Read the next day, it isn't "today" any more.
assert.equal(cardWords(meeting, new Date(2026, 11, 25, 9)).note, "Yesterday, 10:00 – 11:00 PM");
const late = taskCard(on("calendar", "Calendar", task("Party", { due: "2026-12-25T23:30", length: 60, place: "Ana's" })), "calendar");
assert.equal(cardWords(late, now).note, "Tomorrow, 11:30 PM – 12:30 AM · Ana's");

// A task leads to its board, with the task outlined there; on the calendar only when it has a day.
const call = on("tasks", "Tasks", task("Call Ana", { due: "2026-12-25T15:00" }));
assert.deepEqual([taskCard(call, "board").view, taskCard(call, "board").id, taskCard(call, "board").task], ["board", "tasks", "t1"]);
assert.equal(cardWords(taskCard(call, "board"), now).note, "Tomorrow, 3:00 PM · To do on Tasks");
assert.equal(taskCard(call, "calendar").view, "calendar");
assert.equal(taskCard(on("tasks", "Tasks", task("Buy milk")), "calendar").view, "board");
assert.equal(cardWords(taskCard(on("tasks", "Tasks", task("Stretch", { due: "2026-12-25T08:00", every: "0 8 * * 1-5" })), "calendar"), now).note, "Every weekday at 8:00 AM, next tomorrow");

// A day, and a stretch of them.
const slot = (title: string, at: string, length?: number): Slot => ({ id: title, board: "calendar", title, at, length, done: false, repeats: false });
const day = daysCard("2026-12-24", 1, [slot("Rent", "2026-12-24"), slot("Meeting", "2026-12-24T22:00", 60)]);
assert.deepEqual(cardWords(day, now), { title: "Today", note: "2 things" });
assert.deepEqual(day.lines!.map((l) => lineWhen(l, true, now)), ["All day", "10:00 – 11:00 PM"]);
const week = daysCard("2026-12-28", 7, Array.from({ length: 8 }, (_, i) => slot(`Thing ${i}`, "2026-12-29T09:15")));
assert.deepEqual(cardWords(week, now), { title: "Dec 28 – Jan 3", note: "8 things" });
assert.deepEqual([week.lines!.length, week.more], [5, 3]);
assert.equal(lineWhen(week.lines![0], false, now), "Tue, 9:15 AM");
assert.equal(lineWhen({ title: "", at: "2026-12-20" }, false, now), "Dec 20");
assert.equal(lineWhen({ title: "", at: "2026-12-25T15:00" }, false, now), "Tomorrow, 3:00 PM");
assert.deepEqual(cardWords(daysCard("2026-12-24", 7, []), now), { title: "Dec 24 – 30", note: "Nothing planned" });
assert.equal(tasksCard("Open tasks", [call]).lines!.length, 1);

// A job leads to the schedule.
const job: Job = { id: "j1", title: "Stretch", kind: "remind", what: "Stretch", rule: "every 30m from 2026-12-24T00:00", on: true, next: "2026-12-24T09:30" };
assert.deepEqual([jobCard(job).view, jobCard(job).id, cardWords(jobCard(job), now).note], ["schedule", "j1", "Every 30 minutes"]);
assert.equal(cardWords(jobCard({ ...job, on: false, next: null }), now).note, "Off");

// Kept in a conversation and read back the same; one that was edited, or leads nowhere, can't break the thread.
for (const card of [meeting, day, week, jobCard(job)]) assert.deepEqual(JSON.parse(JSON.stringify(savedPlanCard(JSON.parse(JSON.stringify(card))))), JSON.parse(JSON.stringify(card)));
for (const bad of [undefined, null, 3, "x", {}, { title: "x" }, { title: "x", view: "toString" }, { view: "calendar" }]) assert.equal(savedPlanCard(bad), undefined);
assert.deepEqual(JSON.parse(JSON.stringify(savedPlanCard({ view: "calendar", title: "x", at: "nonsense", day: 7, length: -1, lines: [null, { title: 2 }], more: "many" }))), { view: "calendar", title: "x" });
console.log("planner cards ok");
