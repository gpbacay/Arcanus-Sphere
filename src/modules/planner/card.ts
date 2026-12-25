// The card under a reply that used the planner: what it was about, when, and the way to it in the Planner. An appointment
// opens the calendar on its day, a task its board, a job the schedule. It keeps days, not words, so "Today" is still
// right when you read the conversation tomorrow. Pure, so card.check.ts runs it in Node.
import type { View } from "./command.ts"; // with their extensions, for Node
import type { Board, Found, Job, Slot } from "./plan.ts";
import { dateOf, dayOf, isDay, repeats, sayDay, sayRule, sayTime, type Rule } from "./when.ts";

/** One thing on it. `at`: its day or moment. `every`: how it comes round. `note`: whatever else there is to say of it. */
export type CardLine = { title: string; at?: string; length?: number; every?: Rule; note?: string };
export type PlanCard = CardLine & {
  /** Where the Planner goes when it is pressed: a view, what to show there (a board, an appointment, a job, a note or
   *  a mind map), the task to outline on a board, and the calendar's day. */
  view: View;
  id?: string;
  task?: string;
  day?: string;
  /** A stretch of days from `day`, named by its dates. */
  days?: number;
  /** What is on it: the first few, and how many more there are. */
  lines?: CardLine[];
  more?: number;
};

const FEW = 5;
const some = (lines: CardLine[]) => (lines.length ? { lines: lines.slice(0, FEW), ...(lines.length > FEW ? { more: lines.length - FEW } : {}) } : {});
const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ made

/** A task or an appointment: on the calendar at its time, or on its board when it has none or `view` says so. */
export function taskCard({ board, column, task }: Found, view: "calendar" | "board"): PlanCard {
  const about = { title: task.title, at: task.due, length: task.length, every: task.every };
  if (view === "calendar" && task.due) return { ...about, view, id: task.id, day: task.due.slice(0, 10), note: task.place };
  return { ...about, view: "board", id: board.id, task: task.id, note: `${column.name} on ${board.title}` };
}

/** What a day, or a stretch of them, holds. */
export const daysCard = (day: string, days: number, slots: Slot[]): PlanCard => ({
  view: "calendar",
  day,
  days,
  title: "",
  note: slots.length ? plural(slots.length, "thing") : "Nothing planned",
  ...some(slots.map(({ title, at, length }) => ({ title, at, length }))),
});

export const tasksCard = (title: string, found: Found[]): PlanCard => ({
  view: "board",
  title,
  note: found.length ? plural(found.length, "task") : "Nothing open",
  ...some(found.map(({ task }) => ({ title: task.title, at: task.due }))),
});

export const jobCard = (job: Job): PlanCard => ({ view: "schedule", id: job.id, title: job.title, ...(job.on && job.next ? { at: job.next, every: repeats(job.rule) ? job.rule : undefined } : { note: "Off" }) });
export const jobsCard = (jobs: Job[]): PlanCard => ({ view: "schedule", title: "What I do by myself", note: jobs.length ? plural(jobs.length, "job") : "Nothing scheduled", ...some(jobs.map((j) => ({ title: j.title, note: sayRule(j.rule) }))) });
export const boardCard = (board: Board): PlanCard => ({ view: "board", id: board.id, title: board.title, note: board.columns.map((c) => c.name).join(", ") });

// ------------------------------------------------------------------ said

const clock = (d: Date) => sayTime(d).replace(" ", "\u00a0"); // "12:00 AM" stays on one line
/** "10:00 PM", or "10:00 – 11:00 PM" for something with an end. */
function span(at: Date, length = 0): string {
  const from = clock(at);
  if (!length || length >= 1440) return from;
  const to = clock(new Date(at.getTime() + length * 60_000));
  return `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} – ${to}`;
}

/** Beside a line's title, short: "10:00 – 11:00 PM" on a card of one day (`alone`), else its day too. */
export function lineWhen({ at, length, note }: CardLine, alone: boolean, now = new Date()): string {
  const d = at ? dateOf(at) : null;
  if (!d) return note ?? "";
  if (alone) return isDay(at!) ? "All day" : span(d, length);
  const off = Math.round((dateOf(dayOf(d))!.getTime() - dateOf(dayOf(now))!.getTime()) / 86_400_000);
  const day = off === 0 ? "Today" : off === 1 ? "Tomorrow" : d.toLocaleDateString("en-US", off > 0 && off < 7 ? { weekday: "short" } : { month: "short", day: "numeric" });
  return isDay(at!) ? day : `${day}, ${clock(d)}`;
}

/** The first line of the card, and the one under it. */
export function cardWords(card: PlanCard, now = new Date()): { title: string; note: string } {
  const { at, every, length, day, days = 1 } = card;
  const first = day ? dateOf(day) : null;
  if (!card.title && first) {
    const last = new Date(first.getFullYear(), first.getMonth(), first.getDate() + days - 1);
    const on = (d: Date, month = true) => d.toLocaleDateString("en-US", { ...(month ? { month: "short" } : {}), day: "numeric" });
    return { title: days > 1 ? `${on(first)} – ${on(last, last.getMonth() !== first.getMonth())}` : capital(sayDay(first, now)), note: card.note ?? "" };
  }
  const d = at ? dateOf(at) : null;
  const often = every && /^every \d+[mh]/.test(every); // "every 30 minutes": when it is next goes without saying
  const when = !d ? "" : every ? `${capital(sayRule(every, now))}${often ? "" : `, next ${sayDay(d, now)}`}` : `${capital(sayDay(d, now))}${isDay(at!) ? "" : `, ${span(d, length)}`}`;
  return { title: card.title, note: [when, card.note].filter(Boolean).join(" · ") };
}

export const OPENS: Record<View, string> = { board: "Open board", calendar: "Open calendar", schedule: "Open schedule", automations: "Open automations", notes: "Open note", map: "Open mind map" };

// ------------------------------------------------------------------ read back

const text = (v: unknown, max = 200) => (typeof v === "string" && v ? v.slice(0, max) : undefined);
const count = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : undefined);
function asLine(value: unknown): CardLine | undefined {
  const line = value as Partial<CardLine> | null | undefined;
  if (!line || typeof line !== "object" || typeof line.title !== "string") return undefined;
  const at = text(line.at);
  return { title: line.title.slice(0, 300), at: at && dateOf(at) ? at : undefined, length: count(line.length), every: text(line.every), note: text(line.note, 300) };
}

/** A card read back from a saved conversation, checked field by field; undefined when it leads nowhere. */
export function savedPlanCard(value: unknown): PlanCard | undefined {
  const card = value as Partial<PlanCard> | null | undefined;
  const line = asLine(card);
  if (!line || !card || !Object.hasOwn(OPENS, String(card.view))) return undefined;
  const day = text(card.day);
  const lines = (Array.isArray(card.lines) ? card.lines : []).slice(0, FEW).flatMap((l) => asLine(l) ?? []);
  return { ...line, view: card.view!, id: text(card.id), task: text(card.task), day: day && dateOf(day) ? day : undefined, days: count(card.days), ...(lines.length ? { lines } : {}), more: count(card.more) };
}
