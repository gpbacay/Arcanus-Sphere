// Run: node src/modules/planner/command.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { awaitDraft, plannerCommand, plannerMovedOn } from "./command.ts";

const now = new Date(2026, 11, 23, 10, 30); // Wednesday, December 23, 2026, 10:30 AM
/** The command as one line: its kind, then what it names, with a time as its rule. */
const read = (text: string) => {
  const c = plannerCommand(text, now) as Record<string, unknown> | null;
  if (!c) return null;
  const { kind, when, ...rest } = c as { kind: string; when?: { rule: string; length?: number } | null };
  return [kind, ...Object.values(rest).filter((v) => v !== "" && v !== false), ...(when ? [when.rule, ...(when.length ? [when.length] : [])] : when === null ? ["?"] : [])].join(" | ");
};
const wrong: string[] = [];
const is = (text: string, want: string | null) => {
  const got = read(text);
  if (got !== want) wrong.push(`${text}\n    got  ${got}\n    want ${want}`);
};

// Reminders.
is("remind me to call mom tomorrow at 3pm", "remind | Call mom | 2026-12-24T15:00");
is("Remind me in 20 minutes to check the oven.", "remind | Check the oven | 2026-12-23T10:50");
is("can you remind me every day at 8am to take my pills?", "remind | Take my pills | 0 8 * * *");
is("remind me about the rent on the 1st", "remind | The rent | 2027-01-01");
is("remind me to buy milk", "remind | Buy milk | ?");
is("set a reminder to stretch every 30 minutes", "remind | Stretch | every 30m from 2026-12-23T11:00");
is("set an alarm for 7am", "remind | Alarm | 2026-12-24T07:00");
is("wake me up at 6", "remind | Time to wake up | 2026-12-24T06:00");
is("snooze", "snooze | 2026-12-23T10:40");
is("snooze it for an hour", "snooze | 2026-12-23T11:30");
is("remind me again in 5 minutes", "snooze | 2026-12-23T10:35");
is("cancel my alarm", "remove | alarm | alarm");
is("stop reminding me to stretch", "remove | stretch | reminder");

// What Arcanus does by itself.
is("every morning at 7 what's the weather in Cebu", "job | What's the weather in Cebu | 0 7 * * *");
is("every weekday at 8 search the web for AI news", "job | Search the web for AI news | 0 8 * * 1-5");
is("search the web for AI news every morning at 8", "job | Search the web for AI news | 0 8 * * *");
is("every hour tell me a joke", "job | Tell me a joke | every 1h from 2026-12-23T11:30");
is("run the recent notes script every night at 11", "job | Run the recent notes script | recent notes | 0 23 * * *");
is("tomorrow at 9am open spotify", "job | Open spotify | 2026-12-24T09:00");
is("schedule a job to summarize my notes every friday at 5pm", "job | Summarize my notes | 0 17 * * 5");
is("0 9 * * 1 search for new papers", "job | Search for new papers | 0 9 * * 1");
is("check my tasks every hour", "heartbeat | true | every 1h from 2026-12-23T11:30");
is("turn off the heartbeat", "heartbeat | ?");

// Appointments.
is("schedule a meeting with Ana tomorrow at 3", "event | Meeting with Ana | 2026-12-24T15:00");
is("schedule a meeting with Ana friday from 3 to 4:30pm", "event | Meeting with Ana | 2026-12-25T15:00 | 90");
is("add a dentist appointment on january 5 at 10am in Davao City", "event | Dentist appointment | Davao City | 2027-01-05T10:00");
is("put lunch with Sam on my calendar friday at noon", "event | Lunch with Sam | 2026-12-25T12:00");
is("schedule standup every weekday at 9:15 for 15 minutes", "event | Standup | 15 9 * * 1-5 | 15");
is("add an event called Launch day on january 9", "event | Launch day | 2027-01-09");
is("book an appointment with the dentist", "event | Appointment with the dentist | ?");
is("reschedule the dentist appointment to friday at 3", "reschedule | dentist appointment | 2026-12-25T15:00");
is("move lunch with Sam to 1pm", "reschedule | lunch with Sam | 2026-12-23T13:00");
is("cancel my dentist appointment", "remove | dentist | appointment");

// Tasks.
is("add a task to buy milk", "task | Buy milk | ?");
is("add a task: write the report by friday", "task | Write the report | 2026-12-25");
is("add an urgent task to fix the login", "task | Fix the login | true | ?");
is("new task: call the bank tomorrow at 10am", "task | Call the bank | 2026-12-24T10:00");
is("create a task to draft the copy in the website launch project", "task | Draft the copy | website launch | ?");
is("add milk to my to-do list", "task | Milk | ?");
is("put review the budget on my to-do list for friday", "task | Review the budget | 2026-12-25");
is("mark buy milk as done", "move | buy milk | done");
is("move the task write the report to doing", "move | write the report | doing");
is("move write the report to the QA column", "move | write the report | QA");
is("finish the task buy milk", "move | buy milk | done");
is("start the task write the report", "move | write the report | doing");
is("delete the task buy milk", "remove | buy milk | task");
is("create a project called Website launch", "board | Website launch");

// Questions.
is("what's on my calendar today", "agenda | 2026-12-23 | 1");
is("what's on this week?", "agenda | 2026-12-23 | 5 | this week");
is("what's on tomorrow", "agenda | 2026-12-24 | 1");
is("what's on", null);
is("what's on netflix tonight", null);
is("what is today", null);
is("what do I have tomorrow?", "agenda | 2026-12-24 | 1");
is("what's my schedule for friday", "agenda | 2026-12-25 | 1");
is("do I have any meetings this week", "agenda | 2026-12-23 | 5 | this week");
is("what do I have next week", "agenda | 2026-12-28 | 7 | next week");
is("am I free on friday", "agenda | 2026-12-25 | 1");
is("plan my day", "agenda | 2026-12-23 | 1 | today");
is("show me my calendar", "agenda | 2026-12-23 | 1 | today | true");
is("what are my tasks", "tasks | open");
is("what's overdue", "tasks | late");
is("what should I do next", "tasks | next");
is("show me my reminders", "jobs");
is("what are you scheduled to do", "jobs");
is("when is my dentist appointment?", "when | dentist appointment");
is("what time is the meeting with Ana", "when | meeting with Ana");
is("open the planner", "open | board");
is("open my kanban board", "open | board");
is("open my calendar", "open | calendar");
is("open my mind maps", "open | map");

// Notes, maps and plans.
is("take a note: the wifi password is on the fridge", "note | The wifi password is on the fridge");
is("note that Ana prefers mornings", "note | Ana prefers mornings");
is("make a mind map about the product launch", "map | The product launch");
is("add pricing to the product launch mind map", "branch | pricing | product launch");
is("make a plan for the product launch", "draft | Product launch");
is("plan a birthday party for Ana", "draft | Birthday party for Ana");
is("break the website redesign into tasks", "draft | Website redesign");
is("plan a meeting with Ana for friday at 3", "event | Meeting with Ana | 2026-12-25T15:00");

// Other routes' messages, and plain talk.
for (const text of [
  "remind me what we talked about last month", "make a timer artifact", "build me a todo list artifact", "open the world map", "open youtube", "open the calendar app",
  "create a folder called Projects", "move notes.txt to the Archive folder", "delete the Hello World folder", "delete the last line", "write a note about who created you in notepad",
  "what do people do every day", "show me what people eat every day", "how many days in a year", "what time is it in tokyo", "when is christmas", "what day is it", "when is the best time to plant rice", "what's the date tomorrow", "will it rain tomorrow",
  "how do I plan a party", "what's the plan", "tell me a joke", "search the web for calendars", "every day I go to the gym", "make a call", "start the music", "what do I have to do to get a visa",
  "how far is Tagum from here", "I finished the book", "run the workspace summary script", "add 10 and 15", "yes", "no", "what is a kanban board", "take notes for me", "what is the meaning of life",
  "in 1969 who landed on the moon", "write a story about a meeting", "set up a date picker in react", "note", "at least tell me why", "find a flight to Cebu", "go to youtube and search asmr",
])
  is(text, null);

// A yes or a no is about a draft only while one waits.
awaitDraft();
is("yes", "answer | true");
is("add them to my planner", "answer | true");
is("no thanks", "answer");
plannerMovedOn();
is("yes", null);

assert.equal(wrong.length, 0, `${wrong.length} read wrong:\n  ${wrong.join("\n  ")}`);
console.log("planner command ok");
