// What you may want to add to the planner next, worked out from what you did and said before, for the empty field to
// offer. Pure, so suggest.check.ts runs it in Node; suggest.worker.ts runs it beside ARC 1, and ideas.ts feeds it.
//
// Nothing is made up. A suggestion is a title you gave before, or words you said or wrote yourself, with a time only
// when you gave one or always use the same. Two places it comes from:
//   habits  what you add again and again ("Call Ana" most Fridays at 3), offered when it is about due again, or right
//           after what you usually add before it
//   heard   what you said you have to do, in the chat, in a note or on a mind map, and never put on a board
// Each is scored by its signals (SIGNALS), and the weights of those are what is learned: taking a suggestion raises the
// ones that spoke for it, passing it over lowers them. With nothing that scores over the bar, nothing is offered.
//
// `near` is how alike two titles are, 0 to 1: ARC 1's embedding, or the words they share. ARC 1 is what sees that "Phone
// Ana" is "Call Ana" (0.84), and which board something belongs on; suggest.eval.ts has the counts. But it also takes
// "Call Ben" for "Call Ana" (0.95), so it is only asked about titles that name the same thing (`covers`), and it reads
// what has to be done out of a sentence poorly (1 of 12), so rules do that (`toDo`).
import { plannerCommand } from "./command.ts"; // with its extension, for Node
import { dateOf, dayOf, isDay, momentOf, parseWhen, repeats, type When } from "./when.ts";

/** Something you added. `at`: when, "" for what was on a board before this was kept. `task`: its id there. */
export type Act = { task?: string; title: string; at: string; due?: string; length?: number; board: string; event?: boolean };
/** Something you said or wrote. `at` "": not known when. `name`: the mind map it is on. */
export type Heard = { text: string; at: string; from: "chat" | "note" | "map"; name?: string };
export type Skip = { title: string; at: string };

export const SIGNALS = ["rhythm", "follows", "habit", "moment", "fresh", "alike", "here", "refused"] as const;
export type Signals = Record<(typeof SIGNALS)[number], number>;

/** What is kept of you, in .arcanus/planner/habits.json. */
export type Habits = { added: Act[]; skipped: Skip[]; weights: Signals };
/** Everything a suggestion is worked out from. `open`: titles still to do, which are not offered again. */
export type Known = Habits & { now: string; heard: Heard[]; open: string[]; boards: { id: string; title: string }[] };
/** `day` and `time` as you would type them after the title: "friday", "3pm". */
export type Idea = { id: string; title: string; due?: string; day: string; time: string; why: string; signals: Signals };
/** The ideas for each board, by its id, best first. The calendar's are under its own id. */
export type Ideas = Record<string, Idea[]>;
export type Near = (a: string, b: string) => number;

export const CALENDAR = "calendar"; // as in store.ts, which needs a browser
/** What each signal counts for before anything is learned. */
export const WEIGHTS: Signals = { rhythm: 3, follows: 2.5, habit: 0.8, moment: 0.6, fresh: 3, alike: 0.8, here: 0.6, refused: -3 };
const BAR = 2.4;
const KEPT = { added: 400, skipped: 100, offered: 4 };
const DAY = 86_400_000;

// ------------------------------------------------------------------ words

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What tells one title from another, whatever its case and marks. */
export const idOf = plain;
const EMPTY = /^(?:an?|the|my|our|to|for|of|and|or|with|in|on|at|up|about|from|some|go|do|task)$/;
const stem = (w: string) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/(?<![su])s$/, "") : w);
const telling = (title: string) => plain(title).split(" ").filter((w) => w && !EMPTY.test(w)).map(stem);
const within = (a: string[], b: string[]) => a.length > 0 && a.every((w) => b.includes(w));

/** How alike two titles are by their words alone: the share of them both have. */
export const byWords: Near = (a, b) => {
  const [x, y] = [new Set(telling(a)), new Set(telling(b))];
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / (x.size + y.size - both) : 0;
};

/** The same with what ARC 1 read of them (`read`: its 128 numbers for each title, of length 1): whichever sees more alike. */
export const nearer = (read: Map<string, number[]>): Near => (a, b) => {
  const [x, y] = [read.get(a), read.get(b)];
  return Math.max(byWords(a, b), x && y ? x.reduce((sum, n, i) => sum + n * y[i], 0) : 0);
};

/** The same thing to do, said with a word more or less: "Water plants" and "Water the plants". */
const again = (a: string, b: string, near: Near) => {
  if (idOf(a) === idOf(b)) return true;
  const [x, y] = [telling(a), telling(b)];
  return Math.abs(x.length - y.length) < 2 && (within(x, y) || within(y, x)) && near(a, b) >= 0.45;
};
/** About the same thing, in other words too: "Phone Ana" for "Call Ana". Not enough to call it a habit. */
const covers = (a: string, b: string, near: Near) => {
  if (again(a, b, near)) return true;
  const [x, y] = [telling(a), telling(b)];
  return (within(x.slice(1), y) || within(y.slice(1), x)) && near(a, b) >= 0.45;
};

// ------------------------------------------------------------------ what was said to be done

const LEAD = String.raw`^(?:(?:so|well|ok|okay|and|but|also|oh|btw|by the way|today|tomorrow|note to self|hey|arcanus)\b[\s,:]*)*`;
const MUST = new RegExp(`${LEAD}(?:(?:i|we)\\s+(?:(?:still|really|also|just)\\s+)*(?:(?:need|have|ought)\\s+to|must|gotta|(?:'?ve|have)?\\s*got\\s+to)|(?:i|we)'ve\\s+got\\s+to|(?:please\\s+)?(?:don'?t|do not|can'?t|must not)\\s+(?:let me\\s+)?forget\\s+to|(?:must\\s+)?remember\\s+to|gotta|must|need\\s+to|to-?do\\s*:|\\[ \\])\\s*`, "i");
const MIGHT = new RegExp(`${LEAD}(?:i|we)(?:\\s+(?:still|really|also|just)\\s+)*\\s*(?:'?m (?:going|planning|supposed) to|am (?:going|planning|supposed) to|'?re going to|are going to|'?m gonna|should|want\\s+to|plan\\s+to|'?d like to)\\s+`, "i");
/** "I need to know …", "I have to say …": talk, not something to do. */
const TALK = /^(?:know|ask|say|tell|admit|be|understand|hear|see|talk|speak|find out|figure|thank|learn (?:what|how|why)|think|feel|sleep|eat|rest|go (?:home|now|to)|leave|believe|agree|have|stop|wait|try|get (?:it|this|that|up|out)|use|chat|test|check (?:if|whether))\b/i;
/** What only means something beside what was said before it. */
const POINTS = /\b(?:it|its|this|that|them|those|these|you|your|here|there|he|she|him|her|something|anything|everything|stuff)\b/i;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const trimmed = (title: string) => title.replace(/\s+(?:on|at|by|for|due|from|before|until|in|the)$/i, "").replace(/[\s,;:.!-]+$/, "").trim();

type Said = { title: string; due?: string; length?: number; event?: boolean; sure: number };

/** The time words of `text`, as they were meant when it was said. Null: they name a time that can't be told now, or that is over. */
function timed(text: string, at: string, now: Date): { rest: string; due?: string; length?: number } | null {
  const when = parseWhen(text, dateOf(at) ?? now, { lengths: true });
  if (!when) return { rest: text };
  if (!at || repeats(when.rule)) return null; // "tomorrow" in a note of no date; and what repeats is a rule of its own
  const over = when.allDay ? when.rule < dayOf(now) : dateOf(when.rule)! < now;
  return over ? null : { rest: when.rest, due: when.rule, ...(when.length ? { length: when.length } : {}) };
}

/** What a sentence says is still to be done, in its own words, or null. */
export function toDo(sentence: string, at: string, now: Date): Said | null {
  const said = sentence.replace(/’/g, "'").trim();
  if (/\?\s*$/.test(said)) return null;
  const sure = MUST.test(said) ? 1 : MIGHT.test(said) ? 0.8 : 0;
  if (!sure) return null;
  const phrase = said.replace(MUST, "").replace(MIGHT, "").split(/\s*(?:[,;:]|\b(?:but|because|since|so that|so i|and then|if|when|while|though)\b)/i)[0];
  if (TALK.test(phrase) || POINTS.test(phrase)) return null;
  const read = timed(phrase, at, now);
  const title = read && trimmed(read.rest);
  if (!title || title.length > 80 || !/^\p{L}{2,}\s+\S/u.test(title) || title.split(/\s+/).length > 10) return null;
  return { title: upper(title), sure, ...(read.due ? { due: read.due, length: read.length } : {}) };
}

/** Everything in what was heard that is something to add. A mind map's branches are things to do as they stand. */
function readHeard(heard: Heard, now: Date): Said[] {
  if (heard.from === "map") return telling(heard.text).length > 1 && !parseWhen(heard.text, now) ? [{ title: upper(heard.text.trim()), sure: 0.8 }] : [];
  const out: Said[] = [];
  for (const line of heard.text.split(/\n+|(?<=[.!?;])\s+/)) {
    const said = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "").replace(/[.!;\s]+$/, "");
    const todo = toDo(said, heard.at, now);
    if (todo) out.push(todo);
    // "I have a dentist appointment friday at 3pm", told and never kept.
    const told = !todo && heard.from === "chat" && dateOf(heard.at) ? plannerCommand(said, dateOf(heard.at)!) : null;
    const when: When | null = told?.kind === "offer" ? told.event.when : null;
    if (told?.kind === "offer" && when && !when.allDay && !repeats(when.rule) && dateOf(when.rule)! > now) out.push({ title: told.event.title, due: when.rule, length: when.length, event: true, sure: 1 });
  }
  return out;
}

// ------------------------------------------------------------------ when

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const daysTo = (from: Date, to: Date) => Math.round((startOf(to).getTime() - startOf(from).getTime()) / DAY);

/** `due` as you would type it, so that it is read back as the same time (when.ts). */
export function typed(due: string, now: Date, length?: number): { day: string; time: string } {
  const d = dateOf(due)!;
  const off = daysTo(now, d);
  const day = off === 0 ? "today" : off === 1 ? "tomorrow" : off > 1 && off < 7 ? WEEKDAYS[d.getDay()] : `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
  if (isDay(due)) return { day, time: "" };
  const time = `${d.getHours() % 12 || 12}${d.getMinutes() ? `:${String(d.getMinutes()).padStart(2, "0")}` : ""}${d.getHours() < 12 ? "am" : "pm"}`;
  const lasts = length && length !== 60 && length < 1440 ? ` for ${length % 60 ? `${length} minutes` : `${length / 60} hours`}` : "";
  return { day, time: time + lasts };
}

/** The most common of `all`, when at least `share` of them agree on it. */
function common<T>(all: T[], share: number): T | undefined {
  const count = new Map<T, number>();
  for (const x of all) count.set(x, (count.get(x) ?? 0) + 1);
  const [top] = [...count].sort((a, b) => b[1] - a[1]);
  return top && top[1] / all.length >= share ? top[0] : undefined;
}
const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor((all.length - 1) / 2)];

type Rhythm = { gap: number; last: Date; due: number };
/** How often something comes round, and how near it is to coming round again: 1 on its day, less before and after. */
function rhythm(acts: Act[], now: Date): Rhythm | null {
  const days = [...new Set(acts.map((a) => (a.due ?? a.at).slice(0, 10)).filter(Boolean))].sort().map((d) => dateOf(d)!);
  if (days.length < 2) return null;
  const gaps = days.slice(1).map((d, i) => daysTo(days[i], d));
  const gap = median(gaps), last = days.at(-1)!;
  const uneven = gaps.reduce((sum, g) => sum + Math.abs(g - gap), 0) / gaps.length / gap;
  const off = daysTo(last, now) / gap;
  const close = off <= 0 ? 0 : off < 1 ? Math.exp(-(((1 - off) / 0.35) ** 2)) : Math.exp(-(((off - 1) / 1.5) ** 2));
  return { gap, last, due: close / (1 + uneven) };
}

/** When something you do again and again would be this time: the day it always is, at the hour it always is. */
function nextTime(acts: Act[], beat: Rhythm | null, now: Date): string | undefined {
  const dues = acts.flatMap((a) => (a.due ? [a.due] : []));
  if (dues.length * 2 < acts.length || !dues.length) return undefined;
  const hour = common(dues.map((d) => d.slice(11)), 0.5);
  const at = (d: Date) => (hour ? `${dayOf(d)}T${hour}` : dayOf(d));
  const over = (d: Date) => !!hour && dateOf(at(d))! <= now;
  const today = startOf(now);
  const gap = beat?.gap ?? 0;
  const dates = dues.map((d) => dateOf(d.slice(0, 10))!);
  const weekday = gap > 4 ? common(dates.map((d) => d.getDay()), 0.6) : undefined;
  const monthday = gap > 25 && gap < 35 ? common(dates.map((d) => d.getDate()), 0.6) : undefined;
  for (let i = 0; i < 32; i++) {
    const d = plus(today, i);
    if (over(d) || (monthday !== undefined ? d.getDate() !== monthday : weekday !== undefined && d.getDay() !== weekday)) continue;
    if (monthday === undefined && weekday === undefined && beat && gap > 1 && d < plus(beat.last, gap)) continue;
    return at(d);
  }
  return undefined;
}

// ------------------------------------------------------------------ the ranking

const every = (gap: number) => (gap === 1 ? "every day" : gap === 7 ? "every week" : gap === 14 ? "every 2 weeks" : gap > 26 && gap < 33 ? "every month" : `every ${gap} days`);
const score = (signals: Signals, weights: Signals) => SIGNALS.reduce((sum, s) => sum + signals[s] * weights[s], -BAR);
const SESSION = 2 * 3_600_000;
const since = (at: string, now: Date) => (at ? Math.max(0, (now.getTime() - dateOf(at)!.getTime()) / DAY) : 7); // of no date: a week old

/** Every title ARC 1 has to know before `suggest` can ask how alike two are, the newest first. */
export function titlesIn(known: Known): string[] {
  const now = dateOf(known.now)!;
  const acts = [...known.added].reverse().map((a) => a.title);
  // ponytail: the newest 200. At about 40 ms each that is 8 s in the background, once: ARC 1 keeps what it has read.
  return [...new Set([...known.heard.flatMap((h) => readHeard(h, now).map((s) => s.title)), ...known.skipped.map((s) => s.title), ...acts, ...known.open])].slice(0, 200);
}

/** What to offer on each board and on the calendar, best first. */
export function suggest(known: Known, near: Near = byWords): Ideas {
  const now = dateOf(known.now)!;
  const today = dayOf(now);
  const heard = known.heard.flatMap((h) => readHeard(h, now).map((said) => ({ ...said, from: h })));
  const out: Ideas = {};
  for (const place of [...known.boards, { id: CALENDAR, title: "" }]) {
    const event = place.id === CALENDAR;
    const acts = known.added.filter((a) => !!a.event === event);
    const mine = acts.filter((a) => a.board === place.id).map((a) => a.title);

    // The same thing done more than once is one group, by its newest title.
    const groups: Act[][] = [];
    for (const act of acts) {
      const group = groups.find((g) => again(g.at(-1)!.title, act.title, near));
      if (group) group.push(act);
      else groups.push([act]);
    }
    const groupOf = (act: Act) => groups.find((g) => g.includes(act))!;
    const logged = acts.filter((a) => a.at).sort((a, b) => a.at.localeCompare(b.at));
    const order = new Map(logged.map((a, i) => [a, i])); // two in the same minute are still one after the other
    const last = logged.at(-1);
    const justNow = last && now.getTime() - dateOf(last.at)!.getTime() < SESSION ? last : undefined;
    /** Of the times you added what you just added, how often `group` came soon after. */
    const follows = (group: Act[]) => {
      if (!justNow) return 0;
      const before = groupOf(justNow).filter((a) => a.at && a !== justNow);
      const led = before.filter((a) => group.some((b) => order.get(b)! > order.get(a)! && dateOf(b.at)!.getTime() - dateOf(a.at)!.getTime() < SESSION)).length;
      return led > 1 ? led / before.length : 0;
    };

    /** How like the rest of this board it is: its three nearest there. */
    const alike = (title: string) => {
      const best = [...new Set(mine)].filter((t) => idOf(t) !== idOf(title)).slice(-40).map((t) => near(title, t)).sort((a, b) => b - a).slice(0, 3);
      return best.length ? Math.max(0, best.reduce((a, b) => a + b, 0) / best.length) : 0;
    };
    const refused = (title: string) => Math.max(0, ...known.skipped.filter((s) => covers(s.title, title, near)).map((s) => 0.5 ** (since(s.at, now) / 14)));
    const taken = (title: string) => known.open.some((t) => covers(t, title, near));
    const passed = (title: string, days: number) => known.skipped.some((s) => idOf(s.title) === idOf(title) && since(s.at, now) < days);

    const ideas = new Map<string, Idea>();
    const offer = (title: string, due: string | undefined, length: number | undefined, why: string, given: Partial<Signals>) => {
      const said = due ? typed(due, now, event ? length : undefined) : { day: "", time: "" };
      // Read back, it must be the same title at the same time, or what is typed for you isn't what is added.
      const line = [title, said.day, said.time].filter(Boolean).join(" ");
      const back = parseWhen(line, now, { lengths: true });
      if ((back ? back.rest : line) !== title || (back?.rule ?? undefined) !== due) return;
      const signals: Signals = { rhythm: 0, follows: 0, habit: 0, moment: 0, fresh: 0, here: 0.5, ...given, alike: alike(title), refused: refused(title) };
      const id = idOf(title);
      if (score(signals, known.weights) > (ideas.has(id) ? score(ideas.get(id)!.signals, known.weights) : 0)) ideas.set(id, { id, title, ...(due ? { due } : {}), ...said, why, signals });
    };

    for (const group of groups) {
      const beat = rhythm(group, now);
      if (!beat || dayOf(beat.last) >= today) continue;
      const { title, length } = group.at(-1)!;
      if (taken(title) || passed(title, Math.min(7, beat.gap / 2))) continue;
      const times = group.flatMap((a) => (a.at ? [dateOf(a.at)!] : []));
      const moment = times.length ? times.reduce((sum, d) => sum + (d.getDay() === now.getDay() ? 0.5 : 0) + (Math.abs(d.getHours() - now.getHours()) < 3 ? 0.5 : 0), 0) / times.length : 0;
      const after = follows(group);
      offer(title, nextTime(group, beat, now), length, after * known.weights.follows > beat.due * known.weights.rhythm ? `You often add this after “${justNow!.title}”` : `You add this about ${every(beat.gap)}`, {
        rhythm: beat.due, follows: after, habit: 1 - Math.exp(-group.length / 3), moment, here: group.filter((a) => a.board === place.id).length / group.length,
      });
    }

    for (const { title, due, length, event: appointment, sure, from } of heard) {
      if (!!appointment !== event || taken(title) || passed(title, 7) || known.added.some((a) => covers(a.title, title, near))) continue;
      const onMap = from.from === "map";
      if (onMap && idOf(from.name ?? "") !== idOf(place.title)) continue; // a map is offered on the board of its name
      offer(title, due, length, onMap ? `On your ${from.name} mind map` : from.from === "note" ? "From your notes" : "You said this in the chat", { fresh: onMap ? sure : sure * 0.5 ** (since(from.at, now) / 21), here: onMap ? 1 : 0.5 });
    }
    const best = [...ideas.values()].sort((a, b) => score(b.signals, known.weights) - score(a.signals, known.weights) || a.title.localeCompare(b.title));
    if (best.length) out[place.id] = best.slice(0, KEPT.offered);
  }
  return out;
}

// ------------------------------------------------------------------ learning

export const noHabits = (): Habits => ({ added: [], skipped: [], weights: { ...WEIGHTS } });

/** How far one answer moves the weights. A no moves them less, as the title itself is put away already, and passing one over
 *  least: you may add it next. suggest.check.ts holds what that comes to. */
const STEP = { taken: 0.3, dismissed: 0.1, passed: 0.01 };
/** With each thing you add, what was learned fades this much. What is no longer offered can't be taken, so without this a few
 *  presses of Escape would put a whole kind of suggestion away for good. */
const FADE = 0.02;

/** You added something. */
export const added = (habits: Habits, act: Act): Habits => ({
  added: [...habits.added, act].slice(-KEPT.added),
  skipped: habits.skipped,
  weights: Object.fromEntries(SIGNALS.map((s) => [s, habits.weights[s] + (WEIGHTS[s] - habits.weights[s]) * FADE])) as Signals,
});

/**
 * What came of a suggestion: taken, dismissed, or passed over for something else (which says less). One step of
 * logistic regression, so the signals that spoke for it count for more next time, or for less. No weight changes sign.
 */
export function judged(habits: Habits, idea: Idea, outcome: "taken" | "dismissed" | "passed", at: string): Habits {
  const sure = 1 / (1 + Math.exp(-score(idea.signals, habits.weights)));
  const step = ((outcome === "taken" ? 1 : 0) - sure) * STEP[outcome];
  const weights = Object.fromEntries(SIGNALS.map((s) => [s, s === "refused" ? Math.min(0, Math.max(-6, habits.weights[s] + step * idea.signals[s])) : Math.max(0, Math.min(6, habits.weights[s] + step * idea.signals[s]))])) as Signals;
  return { ...habits, weights, skipped: outcome === "dismissed" ? [...habits.skipped, { title: idea.title, at }].slice(-KEPT.skipped) : habits.skipped };
}

const isTime = (at: unknown): at is string => typeof at === "string" && !!dateOf(at);
/** The habits in the file, checked one by one: it is yours to read and edit. */
export function asHabits(data: unknown): Habits {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const list = (value: unknown) => (Array.isArray(value) ? value : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof x.title === "string" && !!x.title.trim());
  const weights = (d.weights ?? {}) as Record<string, unknown>;
  return {
    added: list(d.added).flatMap((a): Act[] =>
      isTime(a.at) ? [{ ...(typeof a.task === "string" ? { task: a.task } : {}), title: String(a.title).slice(0, 200), at: momentOf(dateOf(a.at)!), board: String(a.board ?? ""), ...(isTime(a.due) ? { due: a.due } : {}), ...(Number(a.length) > 0 ? { length: Number(a.length) } : {}), ...(a.event === true ? { event: true } : {}) }] : [],
    ).slice(-KEPT.added),
    skipped: list(d.skipped).flatMap((s): Skip[] => (isTime(s.at) ? [{ title: String(s.title).slice(0, 200), at: s.at }] : [])).slice(-KEPT.skipped),
    weights: Object.fromEntries(SIGNALS.map((s) => [s, typeof weights[s] === "number" && Number.isFinite(weights[s]) ? weights[s] : WEIGHTS[s]])) as Signals,
  };
}
