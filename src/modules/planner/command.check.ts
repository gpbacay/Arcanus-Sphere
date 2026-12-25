// Run: node src/modules/planner/command.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { awaitAnswer, awaitDraft, claimsPlanWork, plannerCommand, plannerMovedOn } from "./command.ts";
import { spelled } from "./spell.ts";

const now = new Date(2026, 11, 23, 10, 30); // Wednesday, December 23, 2026, 10:30 AM
/** The command as one line: its kind, then what it names, with a time as its rule. */
const line = (c: Record<string, unknown>): string => {
  const { kind, when, nudge, event, ...rest } = c as { kind: string; when?: { rule: string; length?: number } | null; nudge?: number; event?: object };
  if (event) return `${kind} | ${line(event as Record<string, unknown>)}`;
  return [kind, ...Object.values(rest).filter((v) => v !== "" && v !== false), ...(when ? [when.rule, ...(when.length ? [when.length] : [])] : when === null ? ["?"] : []), ...(nudge === undefined ? [] : [`${nudge} min before`])].join(" | ");
};
const read = (text: string) => {
  const c = plannerCommand(text, now) as Record<string, unknown> | null;
  return c && line(c);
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
is("open the schedule", "open | schedule");
is("open automations", "open | automations");
is("show my agents", "open | automations");
is("open the automations tab", "open | automations");
is("go to the agents section of the planner engine", "open | automations");
is("open the calendar tab", "open | calendar");
is("open a new tab", null);

// Notes, maps and plans.
is("take a note: the wifi password is on the fridge", "note | The wifi password is on the fridge");
is("note that Ana prefers mornings", "note | Ana prefers mornings");
is("make a mind map about the product launch", "map | The product launch");
is("add pricing to the product launch mind map", "branch | pricing | product launch");
is("make a plan for the product launch", "draft | Product launch");
is("plan a birthday party for Ana", "draft | Birthday party for Ana");
is("break the website redesign into tasks", "draft | Website redesign");
is("plan a meeting with Ana for friday at 3", "event | Meeting with Ana | 2026-12-25T15:00");

// Told, not asked for: what is coming up, with "mark my calendar" or "remind me" said beside it, typos and all.
const MEETING = "event | Meeting | 2026-12-23T22:00 | 10 min before";
is("I have a meeting later in 10pm mark my claendar and remin me later", MEETING);
is("i have a meeting later at 10pm, mark my calendar and remind me later", MEETING);
is("Mark my calendar, I have a meeting at 10pm. Remind me.", MEETING);
is("mark my calendar for a meeting at 10pm and remind me", MEETING);
is("schedule a meeting at 10pm and remind me", MEETING);
is("remind me i have a meeting at 10pm", MEETING);
is("I have a dentist appointment tomorrow at 9am, remind me an hour before", "event | Dentist appointment | 2026-12-24T09:00 | 60 min before");
is("I have a meeting at 10pm, remind me at 9pm", "event | Meeting | 2026-12-23T22:00 | 60 min before");
is("i have an exam on friday, remind me the day before", "event | Exam | 2026-12-25 | 1440 min before");
is("my meeting is at 10pm, add it to my calendar", "event | Meeting | 2026-12-23T22:00");
is("there's a party on saturday at 7pm, put it on my calendar", "event | Party | 2026-12-26T19:00");
is("I'm meeting Ana tomorrow at 3, put it in my calendar", "event | Meeting Ana | 2026-12-24T15:00");
is("put it in my planner that i have a meeting with Ana at 10pm", "event | Meeting with Ana | 2026-12-23T22:00");
is("add to my calendar: meeting with Ana friday from 2 to 4pm", "event | Meeting with Ana | 2026-12-25T14:00 | 120");
is("mark my calendar: dentist friday 3pm", "event | Dentist | 2026-12-25T15:00");
is("save the date: wedding on june 5", "event | Wedding | 2027-06-05");
is("block my calendar friday from 2 to 4pm", "event | Blocked | 2026-12-25T14:00 | 120");
is("I have a meeting, mark my calendar", "event | Meeting | ?");
is("mark my calendar", "event | ?");
is("add this to my calendar", "event | ?");
is("I need to call Ana tomorrow at 3pm, remind me", "remind | Call Ana | 2026-12-24T15:00");
is("I need to buy milk, add it to my list", "task | Buy milk | ?");
is("add a task to pay the rent on friday and remind me", "task | Pay the rent | 2026-12-25 | 10 min before");
// More than one time in it: it is asked about, not kept with half of it in the title.
is("I have a meeting at 10pm and dinner at 7pm, mark my calendar", "unclear | several");
// Nobody asked for it to be kept, so it is offered.
is("i have a meeting at 10pm", "offer | event | Meeting | 2026-12-23T22:00");
is("We have a team meeting tomorrow at 3pm.", "offer | event | Team meeting | 2026-12-24T15:00");
is("meeting with Ana tomorrow 3pm", "offer | event | Meeting with Ana | 2026-12-24T15:00");
is("I have a meeting later", "event | Meeting | ?");
// Other ways of asking.
is("my flight is on friday at 6am, dont let me forget", "event | Flight | 2026-12-25T06:00 | 10 min before");
is("schedule me a haircut on saturday 11am", "event | Haircut | 2026-12-26T11:00");
is("do i have a meeting later", "agenda | 2026-12-23 | 1");
is("what time is my meeting later", "when | meeting");
is("cancel my meeting", "remove | meeting | meeting");
is("cancel my meeting at 10pm", "remove | meeting | meeting");
is("don't let me forget to pay the rent on friday", "remind | Pay the rent | 2026-12-25");
is("notify me at 5pm to leave", "remind | Leave | 2026-12-23T17:00");
is("set reminder for 5pm to call mom", "remind | Call mom | 2026-12-23T17:00");
is("reminder: call mom at 5pm", "remind | Call mom | 2026-12-23T17:00");
is("remind me later to call Ana", "remind | Call Ana | ?");
is("remind me later at 10pm about the meeting", "remind | The meeting | 2026-12-23T22:00");
is("remind me 30 minutes before my meeting", "nudge | meeting | ? | 30 min before");
is("remind me an hour before my meeting at 10pm", "nudge | meeting | 2026-12-23T22:00 | 60 min before");
is("set a meeting at 10 pm", "event | Meeting | 2026-12-23T22:00");
is("add meeting with Ana at 10pm", "event | Meeting with Ana | 2026-12-23T22:00");
// Misspelled.
is("shedule a meating tommorow at 3pm", "event | Meeting | 2026-12-24T15:00");
is("remind me tommorow at 8 to call mom", "remind | Call mom | 2026-12-24T08:00");
is("put gym on my calender every monday at 6am", "event | Gym | 0 6 * * 1");
is("what's on my calender tmrw", "agenda | 2026-12-24 | 1");
assert.equal(spelled("remin me of the appt on wendsday, pls"), "remind me of the appointment on wednesday, please");
for (const kept of ["the ice is melting", "the remainder of the plan", "rewind it", "I planned it", "call Frida", "open calendly", "reminders", "“claendar”", "a greeting"]) assert.equal(spelled(kept), kept);
// About the planner, and not clear enough to act on: said so, instead of left to the language model.
is("change my calendar please", "unclear");
is("put the thing we said into my planner", "task | The thing we said | ?");

// Other routes' messages, and plain talk.
for (const text of [
  "remind me what we talked about last month", "make a timer artifact", "build me a todo list artifact", "open the world map", "open youtube", "open the calendar app",
  "create a folder called Projects", "move notes.txt to the Archive folder", "delete the Hello World folder", "delete the last line", "write a note about who created you in notepad",
  "what do people do every day", "show me what people eat every day", "how many days in a year", "what time is it in tokyo", "when is christmas", "what day is it", "when is the best time to plant rice", "what's the date tomorrow", "will it rain tomorrow",
  "how do I plan a party", "what's the plan", "tell me a joke", "search the web for calendars", "every day I go to the gym", "make a call", "start the music", "what do I have to do to get a visa",
  "how far is Tagum from here", "I finished the book", "run the workspace summary script", "add 10 and 15", "yes", "no", "what is a kanban board", "take notes for me", "what is the meaning of life",
  "I have an interview tomorrow, any tips?", "I have a meeting tomorrow and I'm nervous", "I have a question", "I have a meeting", "how do I mark my calendar", "what is a calendar", "do I look ready for my meeting at 10pm",
  "I had a meeting yesterday at 3pm", "my birthday is on june 5", "write a poem and save it", "I have to go", "I have a dog", "I'm going to the gym", "is there a way to add it to my calendar", "write a poem about my calendar",
  "I have an idea for the party tomorrow night", "we have a great team at the school event", "translate i have a meeting at 10pm into spanish", "tell ana i have a meeting at 10pm", "I have a meeting at 10pm. What should I wear?", "write an email about my meeting tomorrow at 3pm", "i will call you later", "it's a date",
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

// What Arcanus asked, answered in a few words.
const when = null;
awaitAnswer("offer", { kind: "event", title: "Meeting", when });
for (const yes of ["yes", "yes please", "sure, add it", "put it on my calendar", "mark my calendar and remind me later"]) is(yes, "answer | true");
is("no", "answer");
is("what time is it in tokyo", null);
awaitAnswer("time", { kind: "remind", what: "Call Ana", when });
is("tomorrow at 3pm", "remind | Call Ana | 2026-12-24T15:00");
is("10pm", "remind | Call Ana | 2026-12-23T22:00");
is("at 5", "remind | Call Ana | 2026-12-23T17:00");
is("never mind", "answer");
is("remind me to buy milk at 6pm", "remind | Buy milk | 2026-12-23T18:00");
is("tell me a joke", null);
awaitAnswer("what", { kind: "remind", what: "", when });
is("call Ana at 5pm", "remind | Call Ana | 2026-12-23T17:00");
is("to check the oven", "remind | Check the oven | ?");
is("how are you?", null);
is("tell me a joke", null);
awaitAnswer("what", { kind: "event", title: "", when });
is("a meeting with Ana at 10pm", "event | Meeting with Ana | 2026-12-23T22:00");
plannerMovedOn();
is("10pm", null);

// The language model can't touch the planner: what it says it did there, it didn't.
for (const said of ["I've added the meeting to your calendar, Sir.", "I'll remind you at 10 PM.", "I have scheduled your appointment.", "Your reminder has been set.", "I will set a reminder for you."]) assert.equal(claimsPlanWork(said), true, said);
for (const said of ["You have a meeting at 10:00 PM.", "I can remind you, if you give me a time.", "You added a task yesterday.", "A calendar shows the days of a month.", "Shall I remind you?"]) assert.equal(claimsPlanWork(said), false, said);

assert.equal(wrong.length, 0, `${wrong.length} read wrong:\n  ${wrong.join("\n  ")}`);
// Who is on the team.
for (const [said, act, name, about] of [
  ["add an agent called tester that writes unit tests", "add", "tester", "writes unit tests"],
  ["Create a new AI agent named fact checker to verify every claim.", "add", "fact checker", "verify every claim"],
  ["add a translator agent that translates my text to Tagalog", "add", "translator", "translates my text to Tagalog"],
  ["hire a translator agent", "add", "translator", ""],
  ["make an agent that translates to Tagalog", "add", "", "translates to Tagalog"],
  ["remove the reviewer agent", "remove", "reviewer", ""],
  ["delete the agent called tester", "remove", "tester", ""],
  ["fire the coder agent from your team", "remove", "coder", ""],
  ["rename the coder agent to developer", "rename", "coder", "developer"],
  ["change the reviewer agent to check grammar only", "change", "reviewer", "check grammar only"],
  ["tell the writer agent to always use short sentences", "tell", "writer", "always use short sentences"],
  ["list your agents", "list", "", ""],
  ["who's on your team?", "list", "", ""],
  ["what agents do you have", "list", "", ""],
] as const) assert.deepEqual(plannerCommand(said, now), { kind: "agent", act, name, about }, said);
// Code, work for an agent, and people.
for (const said of ["build an AI agent in python", "create an AI agent in python that scrapes sites", "ask the reviewer agent to check this", "add an event listener", "make a travel agency website", "how do AI agents work", "remove the user agent header", "call my insurance agent", "use your agents to build a page", "tell the coder agent to build a page"]) assert.equal(plannerCommand(said, now)?.kind === "agent", false, said);
assert.equal(plannerCommand("every monday at 9 research AI news and write a report", now)?.kind, "job");
assert.equal(plannerCommand("every friday at 4 use your agents to write the weekly report", now)?.kind, "job");

console.log("planner command ok");
