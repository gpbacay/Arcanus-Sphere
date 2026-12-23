// Run: node src/modules/planner/when.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { atHour, between, dateOf, minutesIn, momentOf, nextAt, parseWhen, sayRule, validRule } from "./when.ts";

const now = new Date(2026, 11, 23, 10, 30); // Wednesday, December 23, 2026, 10:30 AM
const read = (text: string, opts?: { lengths?: boolean }) => {
  const w = parseWhen(text, now, opts);
  return w && [w.rule, w.rest, ...(w.length ? [w.length] : [])];
};

// Once.
for (const [text, rule, rest] of [
  ["call mom tomorrow at 3pm", "2026-12-24T15:00", "call mom"],
  ["call mom tomorrow", "2026-12-24", "call mom"],
  ["call mom at 3", "2026-12-23T15:00", "call mom"],
  ["call mom at 9", "2026-12-23T21:00", "call mom"], // nine in the morning has passed
  ["call mom at 9am", "2026-12-24T09:00", "call mom"],
  ["standup today at 11", "2026-12-23T11:00", "standup"],
  ["take the pills in 20 minutes", "2026-12-23T10:50", "take the pills"],
  ["stretch in half an hour", "2026-12-23T11:00", "stretch"],
  ["stretch in an hour and a half", "2026-12-23T12:00", "stretch"],
  ["pay rent in 2 weeks", "2027-01-06", "pay rent"],
  ["submit the report by friday", "2026-12-25", "submit the report"],
  ["submit the report friday at 5pm", "2026-12-25T17:00", "submit the report"],
  ["gym on wednesday", "2026-12-30", "gym"], // today is Wednesday
  ["gym wednesday at 6pm", "2026-12-23T18:00", "gym"], // still to come today
  ["review next friday", "2027-01-01", "review"],
  ["party on december 31 at 8pm", "2026-12-31T20:00", "party"],
  ["file taxes by april 15", "2027-04-15", "file taxes"],
  ["trip on the 3rd of january 2028", "2028-01-03", "trip"],
  ["dentist 1/15 at 2:30 pm", "2027-01-15T14:30", "dentist"],
  ["launch 25/12", "2026-12-25", "launch"],
  ["pay the bill on the 5th", "2027-01-05", "pay the bill"],
  ["dinner tonight at 8", "2026-12-23T20:00", "dinner"],
  ["dinner tonight", "2026-12-23T20:00", "dinner"],
  ["run tomorrow morning", "2026-12-24T09:00", "run"],
  ["run tomorrow at 6 in the morning", "2026-12-24T06:00", "run"],
  ["wake me up at 6", "2026-12-24T06:00", "wake me up"],
  ["lunch at noon", "2026-12-23T12:00", "lunch"],
  ["call at three thirty", "2026-12-23T15:30", "call"],
  ["meet 2026-12-29 14:00", "2026-12-29T14:00", "meet"],
  ["finish by the end of the month", "2026-12-31", "finish"],
  ["watch “The Day After Tomorrow” on friday", "2026-12-25", "watch “The Day After Tomorrow”"],
  ["submit the report by 5pm", "2026-12-23T17:00", "submit the report"],
  ["meeting later in 10pm", "2026-12-23T22:00", "meeting"],
  ["meeting later today at 5", "2026-12-23T17:00", "meeting"],
  ["call mom later tonight", "2026-12-23T20:00", "call mom"],
] as const)
  assert.deepEqual(read(text), [rule, rest], text);

// Again and again.
for (const [text, rule, rest] of [
  ["every day at 9am check the news", "0 9 * * *", "check the news"],
  ["every morning at 8 search for news", "0 8 * * *", "search for news"],
  ["every weekday at 9 standup", "0 9 * * 1-5", "standup"],
  ["every monday and thursday at 3pm gym", "0 15 * * 1,4", "gym"],
  ["gym on mondays at 6am", "0 6 * * 1", "gym"],
  ["every week on friday review", "0 9 * * 5", "review"],
  ["every 30 minutes stretch", "every 30m from 2026-12-23T11:00", "stretch"],
  ["every hour drink water", "every 1h from 2026-12-23T11:30", "drink water"],
  ["every other day at 7am water the plants", "every 2d from 2026-12-24T07:00", "water the plants"],
  ["every 2 weeks on friday at 4pm payroll", "every 2w from 2026-12-25T16:00", "payroll"],
  ["pay rent every month on the 1st at 8am", "0 8 1 * *", "pay rent"],
  ["pay rent every 5th", "0 9 5 * *", "pay rent"],
  ["backup every 3 months on the 1st", "0 9 1 1,4,7,10 *", "backup"],
  ["ana's birthday every year on march 4", "0 9 4 3 *", "ana's birthday"],
  ["standup daily at 9:15 am", "15 9 * * *", "standup"],
  ["cron 5 4 * * 0 clean up", "5 4 * * 0", "clean up"],
  ["*/15 9-17 * * 1-5", "*/15 9-17 * * 1-5", ""],
  ["backup every night at 11", "0 23 * * *", "backup"],
] as const)
  assert.deepEqual(read(text), [rule, rest], text);

// How long, for appointments only.
assert.deepEqual(read("meeting with ana friday from 3 to 4pm", { lengths: true }), ["2026-12-25T15:00", "meeting with ana", 60]);
assert.deepEqual(read("meeting friday 11-1", { lengths: true }), ["2026-12-25T11:00", "meeting", 120]);
assert.deepEqual(read("call tomorrow at 2pm for half an hour", { lengths: true }), ["2026-12-24T14:00", "call", 30]);
assert.deepEqual(read("call tomorrow at 2pm for an hour and a half", { lengths: true }), ["2026-12-24T14:00", "call", 90]);
assert.deepEqual(read("meditate for 10 minutes at 7pm"), ["2026-12-23T19:00", "meditate for 10 minutes"]);

// Nothing about time, or no such time.
for (const text of ["buy milk", "read the daily news", "look at the sun", "may I ask", "buy 2 apples", "march on", "meet at 45:00"]) assert.equal(parseWhen(text, now), null, text);
for (const bad of ["2026-02-30", "61 9 * * *", "0 9 * *", "every 0m from 2026-12-23T09:00", "soon", "0 25 * * *"]) assert.equal(validRule(bad), false, bad);

// When it next comes round.
const next = (rule: string, after = now) => {
  const at = nextAt(rule, after);
  return at && momentOf(at);
};
assert.equal(next("0 9 * * *"), "2026-12-24T09:00");
assert.equal(next("0 9 * * 1-5", new Date(2026, 11, 25, 9, 0)), "2026-12-28T09:00"); // Friday at nine exactly: Monday
assert.equal(next("0 0 29 2 *"), "2028-02-29T00:00");
assert.equal(next("0 0 31 2 *"), null);
assert.equal(next("0 9 13 * 5"), "2026-12-25T09:00"); // the 13th or a Friday, as cron has it
assert.equal(next("every 30m from 2026-12-23T09:00"), "2026-12-23T11:00");
assert.equal(next("every 2d from 2026-12-01T07:00"), "2026-12-25T07:00");
assert.equal(next("2026-12-23T10:30"), null);
assert.equal(between("0 9 * * *", new Date(2026, 11, 1), new Date(2027, 0, 1)).length, 31);
assert.equal(between("* * * * *", new Date(2026, 11, 1), new Date(2027, 0, 1)).length, 400); // capped
assert.equal(dateOf("2026-12-23 10:30")?.getTime(), now.getTime());

// Said back.
for (const [rule, words] of [
  ["2026-12-23T15:00", "today at 3:00 PM"], ["2026-12-24", "tomorrow"], ["2026-12-25T09:05", "Friday at 9:05 AM"], ["2027-01-15T14:30", "Friday, January 15, 2027 at 2:30 PM"],
  ["0 9 * * 1-5", "every weekday at 9:00 AM"], ["0 15 * * 1,4", "every Monday and Thursday at 3:00 PM"], ["0 0 * * *", "every day at 12:00 AM"],
  ["0 8 1 * *", "every month on the 1st at 8:00 AM"], ["0 9 4 3 *", "every year on March 4 at 9:00 AM"], ["0 9 1 1,4,7,10 *", "every 3 months on the 1st at 9:00 AM"],
  ["every 30m from 2026-12-23T11:00", "every 30 minutes"], ["every 2w from 2026-12-25T16:00", "every 2 weeks on Friday at 4:00 PM"], ["*/15 9-17 * * 1-5", "on the schedule */15 9-17 * * 1-5"],
] as const)
  assert.equal(sayRule(rule, now), words, rule);

assert.deepEqual([parseWhen("1pm", now)?.dated, parseWhen("friday at 1pm", now)?.dated], [false, true]);
assert.deepEqual([atHour("0 9 * * 1-5", new Date(2026, 0, 1, 10, 30)), atHour("*/5 * * * *", now)], ["30 10 * * 1-5", null]);
assert.deepEqual(["30 minutes", "half an hour", "an hour and a half", "the day", "2 days", "a while"].map(minutesIn), [30, 30, 90, 1440, 2880, null]);
console.log("when ok");
