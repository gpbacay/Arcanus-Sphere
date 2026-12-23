// When something happens: read from plain words ("every weekday at 9", "tomorrow at 3pm", "in 20 minutes") or cron,
// kept as one short line of text, and said back in words. Pure (no imports), so when.check.ts runs it in Node. All of
// it is this device's own clock: a rule has no time zone, so "9:00" stays 9:00 across a change to summer time.

/**
 * One of:
 *   "2026-12-25"                          a day
 *   "2026-12-25T15:00"                    a moment
 *   "every 30m from 2026-12-23T09:00"     a steady step (m, h, d, w) counted from a moment
 *   "0 9 * * 1-5"                         cron: minute, hour, day of the month, month, day of the week
 */
export type Rule = string;

const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const momentOf = (d: Date) => `${dayOf(d)}T${two(d.getHours())}:${two(d.getMinutes())}`;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/;
const STEP = /^every (\d+)([mhdw]) from (\d{4}-\d{2}-\d{2}T\d{2}:\d{2})$/;

/** The time a day ("…-25", its start) or a moment stands for, or null when it is neither (or no such day: 02-30). */
export function dateOf(text: string): Date | null {
  const m = text.match(DAY) ?? text.match(MOMENT);
  if (!m) return null;
  const [, y, mo, d, h = 0, mi = 0] = m.map(Number);
  const at = new Date(y, mo - 1, d, h, mi);
  return at.getMonth() === mo - 1 && at.getDate() === d && h < 24 && mi < 60 ? at : null;
}
export const isDay = (text: string) => DAY.test(text);
/** It happens again and again, rather than once. */
export const repeats = (rule: Rule) => !dateOf(rule);

// ------------------------------------------------------------------ cron

type Cron = { minute: Set<number>; hour: Set<number>; dom: Set<number>; month: Set<number>; dow: Set<number>; anyDom: boolean; anyDow: boolean };

function field(text: string, low: number, high: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of text.split(",")) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) return null;
    const step = m[2] ? Number(m[2]) : 1;
    const [a, b] = m[1] === "*" ? [low, high] : m[1].split("-").map(Number);
    const to = b ?? (m[2] ? high : a);
    if (!step || a < low || to > high || a > to) return null;
    for (let i = a; i <= to; i += step) out.add(i);
  }
  return out;
}

function cron(text: string): Cron | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const minute = field(parts[0], 0, 59), hour = field(parts[1], 0, 23), dom = field(parts[2], 1, 31), month = field(parts[3], 1, 12), dow = field(parts[4], 0, 7);
  if (!minute || !hour || !dom || !month || !dow) return null;
  if (dow.has(7)) dow.add(0); // both are Sunday
  return { minute, hour, dom, month, dow, anyDom: parts[2] === "*", anyDow: parts[4] === "*" };
}

/** As cron has it: with both a day of the month and a day of the week given, either will do. */
const onDay = (c: Cron, d: Date) =>
  c.month.has(d.getMonth() + 1) &&
  (c.anyDom || c.anyDow ? c.dom.has(d.getDate()) && c.dow.has(d.getDay()) : c.dom.has(d.getDate()) || c.dow.has(d.getDay()));

export const validRule = (rule: Rule) => !!dateOf(rule) || (STEP.test(rule) && Number(rule.match(STEP)![1]) > 0 && !!dateOf(rule.match(STEP)![3])) || !!cron(rule);

/** The first time the rule comes round after `after`, or null when it never does again. */
export function nextAt(rule: Rule, after: Date): Date | null {
  const once = dateOf(rule);
  if (once) return once > after ? once : null;
  const step = rule.match(STEP);
  if (step) {
    const from = dateOf(step[3]);
    const n = Number(step[1]);
    if (!from || !n) return null;
    if (from > after) return from;
    if (step[2] === "m" || step[2] === "h") {
      const ms = n * (step[2] === "m" ? 60_000 : 3_600_000);
      return new Date(from.getTime() + (Math.floor((after.getTime() - from.getTime()) / ms) + 1) * ms);
    }
    // Days and weeks by the calendar, not by 24 hours: the clock time holds when the clocks change.
    const days = n * (step[2] === "w" ? 7 : 1);
    const at = (k: number) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + k * days, from.getHours(), from.getMinutes());
    let k = Math.max(0, Math.floor((after.getTime() - from.getTime()) / (days * 86_400_000)) - 1);
    while (at(k) <= after) k++;
    return at(k);
  }
  const c = cron(rule);
  if (!c) return null;
  const hours = [...c.hour].sort((a, b) => a - b), minutes = [...c.minute].sort((a, b) => a - b);
  // Eight years of days: February 29 can be that far off.
  for (let i = 0; i < 366 * 8; i++) {
    const day = new Date(after.getFullYear(), after.getMonth(), after.getDate() + i);
    if (!onDay(c, day)) continue;
    for (const h of hours)
      for (const m of minutes) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
        if (at > after && at.getHours() === h) return at; // an hour the clocks skip isn't there that day
      }
  }
  return null;
}

/** Every time the rule comes round from `from` up to, not including, `to`. ponytail: 400 at most, so a rule for every
 *  minute can't fill a month of the calendar; raise it if a real one is cut. */
export function between(rule: Rule, from: Date, to: Date, max = 400): Date[] {
  const out: Date[] = [];
  let at = nextAt(rule, new Date(from.getTime() - 1));
  while (at && at < to && out.length < max) {
    out.push(at);
    at = nextAt(rule, at);
  }
  return out;
}

// ------------------------------------------------------------------ said in words

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const UNITS: Record<string, string> = { m: "minute", h: "hour", d: "day", w: "week" };
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const list = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** A daily or weekly rule at another hour: "0 9 * * 1-5" at 10:30 is "30 10 * * 1-5". Null for a rule with no one hour. */
export const atHour = (rule: Rule, at: Date): Rule | null => (/^\d+ \d+ /.test(rule) ? rule.replace(/^\d+ \d+/, `${at.getMinutes()} ${at.getHours()}`) : null);

/** "3:00 PM". */
export const sayTime = (d: Date) => `${d.getHours() % 12 || 12}:${two(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;

/** "today", "tomorrow", "Friday" within the week, else "Friday, December 25" (with the year when it isn't this one). */
export function sayDay(d: Date, now = new Date()): string {
  const off = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  if (off === 0) return "today";
  if (off === 1) return "tomorrow";
  if (off === -1) return "yesterday";
  if (off > 1 && off < 7) return DAYS[d.getDay()];
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === now.getFullYear() ? "" : `, ${d.getFullYear()}`}`;
}

/** A rule in words: "tomorrow at 3:00 PM", "every weekday at 9:00 AM", "every 30 minutes". */
export function sayRule(rule: Rule, now = new Date()): string {
  const once = dateOf(rule);
  if (once) return isDay(rule) ? sayDay(once, now) : `${sayDay(once, now)} at ${sayTime(once)}`;
  const step = rule.match(STEP);
  if (step) {
    const n = Number(step[1]), unit = UNITS[step[2]], from = dateOf(step[3]);
    const every = n === 1 ? `every ${unit}` : `every ${n} ${unit}s`;
    return step[2] === "m" || step[2] === "h" || !from ? every : `${every}${step[2] === "w" ? ` on ${DAYS[from.getDay()]}` : ""} at ${sayTime(from)}`;
  }
  const c = cron(rule);
  if (!c) return rule;
  const [, , dom, month, dow] = rule.trim().split(/\s+/);
  if (c.minute.size === 1 && c.hour.size === 1) {
    const at = ` at ${sayTime(new Date(2026, 0, 1, [...c.hour][0], [...c.minute][0]))}`;
    if (c.anyDom && month === "*") {
      const days = [...c.dow].filter((d) => d < 7).sort((a, b) => a - b);
      if (days.length === 7) return `every day${at}`;
      if (days.join() === "1,2,3,4,5") return `every weekday${at}`;
      if (days.join() === "0,6") return `every Saturday and Sunday${at}`;
      return `every ${list(days.map((d) => DAYS[d]))}${at}`;
    }
    if (c.anyDow && /^\d+$/.test(dom)) {
      const day = Number(dom), months = [...c.month].sort((a, b) => a - b);
      if (months.length === 12) return `every month on the ${nth(day)}${at}`;
      if (months.length === 1) return `every year on ${MONTHS[months[0] - 1]} ${day}${at}`;
      if (12 % months.length === 0 && months.every((m, i) => m === months[0] + (i * 12) / months.length)) return `every ${12 / months.length} months on the ${nth(day)}${at}`;
    }
  }
  return `on the schedule ${[...rule.trim().split(/\s+/).slice(0, 4), dow].join(" ")}`;
}

// ------------------------------------------------------------------ read from words

const NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, "forty five": 45, fifty: 50, sixty: 60, ninety: 90, other: 2, "a couple of": 2, "a few": 3,
};
const NUM = String.raw`(?:\d+|a couple of|a few|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty[- ]five|forty|fifty|sixty|ninety)`;
const count = (said: string) => (/^\d/.test(said) ? Number(said) : (NUMBERS[said.toLowerCase()] ?? NaN));
const HOUR_WORD = "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve";
const FULL_DAY = "sunday|monday|tuesday|wednesday|thursday|friday|saturday";
const ANY_DAY = `${FULL_DAY}|sun|mon|tues?|wed|thurs?|thu|fri|sat`;
const MONTH = "january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec";
const dayNumber = (said: string) => DAYS.findIndex((d) => d.toLowerCase().startsWith(said.toLowerCase().slice(0, 3)));
const monthNumber = (said: string) => MONTHS.findIndex((m) => m.toLowerCase().startsWith(said.toLowerCase().slice(0, 3)));
const CLOCK = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\b\.?|p\.?m\b\.?)?`;
const PARTS: Record<string, number> = { morning: 9, noon: 12, midday: 12, afternoon: 15, evening: 19, night: 20, tonight: 20, midnight: 0 };

/** "30 minutes", "an hour and a half", "the day" (before): how many minutes that is, or null. */
export function minutesIn(said: string): number | null {
  const m = said.trim().match(new RegExp(String.raw`^(half an|the|${NUM})\s*-?(minute|min|hour|hr|day|night|week)s?(\s+and\s+a\s+half)?$`, "i"));
  if (!m) return null;
  const n = (/^half/i.test(m[1]) ? 0.5 : /^the$/i.test(m[1]) ? 1 : count(m[1])) + (m[3] ? 0.5 : 0);
  return Math.round(n * (/^m/i.test(m[2]) ? 1 : /^h/i.test(m[2]) ? 60 : /^w/i.test(m[2]) ? 10_080 : 1440));
}

type Clock = { h: number; m: number; /** AM or PM wasn't said, and the hour could be either. */ loose: boolean };

function clockOf(hour: string, minute: string | undefined, half: string | undefined): Clock | null {
  const h = /^\d/.test(hour) ? Number(hour) : count(hour), m = Number(minute ?? 0);
  if (!(h <= 24) || m > 59 || (half && (h < 1 || h > 12))) return null;
  if (half) return { h: (h % 12) + (/^p/i.test(half) ? 12 : 0), m, loose: false };
  return { h: h === 24 ? 0 : h, m, loose: h >= 1 && h <= 12 && !/^0\d/.test(hour) };
}

/** `length` in minutes, when asked for ("for an hour", "from 3 to 4pm"). `rest`: the words that weren't about time. */
export type When = { rule: Rule; allDay: boolean; /** An hour was said, or a wait ("in 20 minutes"), rather than taken for granted. */ timed: boolean; /** A day was said, or a wait: not only an hour, which is today's or tomorrow's. */ dated: boolean; length?: number; rest: string };

/**
 * The time a message names, or null when it names none. `rest` is the message without it. An hour with no AM or PM is
 * read as people mean it (1 to 6 in the afternoon, 7 to 11 in the morning), except beside "morning", "tonight" or an
 * alarm; what was read is always said back, so a wrong guess shows. `lengths`: also read how long it lasts.
 */
export function parseWhen(input: string, now = new Date(), { lengths = false } = {}): When | null {
  const quotes: string[] = [];
  // Words in quotes are a name, not a time: "watch “The Day After Tomorrow” on friday".
  let text = ` ${input.replace(/["“][^"”]+["”]/g, (q) => `\u0001${quotes.push(q) - 1}\u0001`)} `;
  const take = (source: string): RegExpMatchArray | null => {
    const m = text.match(new RegExp(source, "i"));
    if (m) text = `${text.slice(0, m.index)} ${text.slice(m.index! + m[0].length)}`;
    return m;
  };
  let length: number | undefined, clock: Clock | null = null, part = "", exact: Date | null = null, dated = false;
  const five = take(String.raw`(?:^|\s)(?:cron\s+)?((?:[\d*][\d*,/-]*\s+){4}[\d*][\d*,/-]*)(?=\s)`);
  const finish = (rule: Rule, allDay: boolean, length?: number): When => ({
    rule,
    allDay,
    dated,
    timed: !!clock || !!exact || !!five || /^every \d+[mh]/.test(rule),
    ...(length ? { length } : {}),
    rest: text
      .replace(/\u0001(\d+)\u0001/g, (_, i: string) => quotes[Number(i)])
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;!?])/g, "$1")
      .replace(/^[\s,;:-]+|[\s,;:-]+$/g, ""),
  });

  if (five) return validRule(five[1].trim()) ? finish(five[1].trim().replace(/\s+/g, " "), false) : null;

  // How long it lasts, before the times: "from 3 to 4pm" is a start and a length, not two times.
  if (lengths) {
    const span = take(String.raw`\s(?:from\s+|at\s+)?${CLOCK}\s*(?:-|–|to|until|till)\s*${CLOCK}(?=[\s,.!?])`);
    if (span) {
      const end = clockOf(span[4], span[5], span[6]);
      const start = clockOf(span[1], span[2], span[3] ?? (end && !end.loose && Number(span[1]) <= 12 ? span[6] : undefined));
      if (!start || !end) return null;
      clock = start;
      const from = settle(start, "", false), to = end.loose ? settle(end, "", false) : end;
      let minutes = to.h * 60 + to.m - (from.h * 60 + from.m);
      if (minutes <= 0) minutes += from.h >= 12 && to.h < 12 ? 1440 : 720; // "11 to 1"
      if (minutes <= 0) minutes += 720;
      length = minutes;
      clock = { ...from, loose: false };
    } else {
      const lasts = take(String.raw`\s(?:for|lasting)\s+(half an|${NUM})\s*-?(minutes?|mins?|hours?|hrs?)(\s+and\s+a\s+half)?(?=[\s,.!?])`);
      if (lasts) length = Math.round((/^half/i.test(lasts[1]) ? 0.5 : count(lasts[1]) + (lasts[3] ? 0.5 : 0)) * (/^h/i.test(lasts[2]) ? 60 : 1));
    }
  }

  // Again and again.
  type Again = { unit: "m" | "h" | "d" | "w" | "month" | "year"; n: number; days?: number[]; dom?: number };
  let again: Again | null = null;
  let m = take(String.raw`\s(?:every|each)\s+(weekday|week day|working day|workday|weekend)s?(?=[\s,.!?])`);
  if (m) again = { unit: "w", n: 1, days: /end/i.test(m[1]) ? [0, 6] : [1, 2, 3, 4, 5] };
  if (!again && (m = take(String.raw`\s(?:every|each)\s+(?:(${NUM}|other)\s+)?(minute|min|hour|hr|day|week|month|year)s?(?=[\s,.!?])`))) {
    const n = m[1] ? count(m[1]) : 1;
    const unit = m[2].toLowerCase();
    if (!(n > 0)) return null;
    again = { unit: unit.startsWith("mi") ? "m" : unit.startsWith("h") ? "h" : unit === "day" ? "d" : unit === "week" ? "w" : (unit as "month" | "year"), n };
  }
  if (!again && (m = take(String.raw`\s(?:every|each)\s+(morning|afternoon|evening|night|midnight|noon)(?=[\s,.!?])`))) [again, part] = [{ unit: "d", n: 1 }, m[1].toLowerCase()];
  const DAY_LIST = String.raw`(?:${ANY_DAY})s?(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)(?:${ANY_DAY})s?)*`;
  const EVERY_DAYS = String.raw`\s(?:(?:every|each)\s+(${DAY_LIST})|on\s+((?:${FULL_DAY})s(?:(?:\s*,\s*(?:and\s+)?|\s+and\s+)(?:${FULL_DAY})s)*))(?=[\s,.!?])`;
  // "every week on Monday", and "every Monday and Thursday".
  if ((!again || (again.unit === "w" && !again.days)) && (m = take(EVERY_DAYS))) again = { unit: "w", n: again?.n ?? 1, days: (m[1] ?? m[2]).split(/[\s,&]+/).map(dayNumber).filter((d) => d >= 0) };
  if (!again && (m = take(String.raw`\s(?:every|each)\s+(\d{1,2})(?:st|nd|rd|th)(?:\s+of\s+(?:the|every|each)\s+month)?(?=[\s,.!?])`))) again = { unit: "month", n: 1, dom: Number(m[1]) };
  if (!again && (m = text.match(new RegExp(String.raw`\s(?:every|each)\s+(?=(?:${MONTH})\s+\d)`, "i")))) {
    text = text.replace(m[0], " on ");
    again = { unit: "year", n: 1 };
  }
  // "daily" on its own is a time; in "the daily news" it is part of a name.
  if (!again && (m = take(String.raw`(?:^\s*(hourly|daily|nightly|weekly|monthly|yearly|annually)(?=\s)|\s(hourly|daily|nightly|weekly|monthly|yearly|annually)(?=\s+(?:at|on)\b|\s*[.!?]?\s*$))`))) {
    const said = (m[1] ?? m[2]).toLowerCase();
    if (said === "nightly") part = "night";
    again = { unit: said === "hourly" ? "h" : said === "weekly" ? "w" : said === "monthly" ? "month" : /^(?:yearly|annually)$/.test(said) ? "year" : "d", n: 1 };
  }

  // Which day.
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (days: number, from = today) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  const LEAD = String.raw`\s(?:(?:on|by|due|for|until|before|starting|from)\s+)?`;
  let day: Date | null = null, monthDay: number | undefined;
  if ((m = take(String.raw`\s(?:in\s+(half an|${NUM})\s*(minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)(\s+and\s+a\s+half)?|(half an|${NUM})\s+(minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?)(\s+and\s+a\s+half)?\s+from\s+now)(?=[\s,.!?])`))) {
    const said = m[1] ?? m[4], unit = (m[2] ?? m[5]).toLowerCase();
    const n = (/^half/i.test(said) ? 0.5 : count(said)) + ((m[3] ?? m[6]) ? 0.5 : 0);
    if (!(n > 0)) return null;
    if (/^(?:mi|h)/.test(unit)) exact = new Date(now.getTime() + n * (unit.startsWith("h") ? 3_600_000 : 60_000));
    else if (unit.startsWith("mo")) day = new Date(today.getFullYear(), today.getMonth() + n, today.getDate());
    else if (unit.startsWith("y")) day = new Date(today.getFullYear() + n, today.getMonth(), today.getDate());
    else day = plus(Math.round(n * (unit.startsWith("w") ? 7 : 1)));
  } else if ((m = take(String.raw`${LEAD}(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?(?=[\s,.!?])`))) {
    day = dateOf(m[1]);
    if (!day) return null;
    if (m[2]) clock = { h: Number(m[2]), m: Number(m[3]), loose: false };
  } else if ((m = take(String.raw`${LEAD}(?:the\s+|later\s+)?(day after tomorrow|today|tonight|tomorrow)(?:\s+(morning|afternoon|evening|night))?(?=[\s,.!?])`))) {
    const said = m[1].toLowerCase();
    day = plus(said.startsWith("day") ? 2 : said === "tomorrow" ? 1 : 0);
    part = m[2]?.toLowerCase() ?? (said === "tonight" ? "tonight" : part);
  } else if ((m = take(String.raw`${LEAD}(?:later\s+)?this\s+(morning|afternoon|evening)(?=[\s,.!?])`))) [day, part] = [today, m[1].toLowerCase()];
  else if ((m = take(String.raw`(?:${LEAD}(?:(this|next|coming)\s+)?(${FULL_DAY})|\s(?:on|by|due|this|next|coming)\s+(?:(next)\s+)?(${ANY_DAY}))(?:\s+(morning|afternoon|evening|night))?(?=[\s,.!?])`))) {
    const want = dayNumber(m[2] ?? m[4]);
    const next = /next/i.test(`${m[1] ?? ""}${m[3] ?? ""}`) || /^\s*next\b/i.test(m[0]);
    const ahead = (want - now.getDay() + 7) % 7;
    // "next Friday" is next week's, weeks starting on Monday; "Friday" is the first one still to come.
    day = plus(next ? ((8 - now.getDay()) % 7 || 7) + ((want + 6) % 7) : ahead);
    if (!next && ahead === 0) day = plus(7); // today's own name: a week from now, unless a time still to come says today (below)
    part = m[5]?.toLowerCase() ?? part;
    if (!next && ahead === 0) monthDay = -1;
  } else if ((m = take(String.raw`${LEAD}(?:the\s+)?(?:(${MONTH})\.?\s+(\d{1,2})(?:st|nd|rd|th)?|(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH}))(?:,?\s+(\d{4}))?(?=[\s,.!?])`))) {
    const month = monthNumber(m[1] ?? m[4]), date = Number(m[2] ?? m[3]);
    const year = m[5] ? Number(m[5]) : today.getFullYear();
    day = new Date(year, month, date);
    if (day.getMonth() !== month) return null; // February 30
    if (!m[5] && day < today) day = new Date(year + 1, month, date);
  } else if ((m = take(String.raw`${LEAD}(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?(?=[\s,.!?])`))) {
    // ponytail: month first, unless that can't be ("25/12"). Read this device's own order if a day-first user needs it.
    const [a, b] = [Number(m[1]), Number(m[2])];
    const [month, date] = a > 12 ? [b, a] : [a, b];
    const year = m[3] ? Number(m[3]) + (m[3].length === 2 ? 2000 : 0) : today.getFullYear();
    day = new Date(year, month - 1, date);
    if (day.getMonth() !== month - 1) return null;
    if (!m[3] && day < today) day = new Date(year + 1, month - 1, date);
  } else if ((m = take(String.raw`${LEAD}(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)(?:\s+of\s+(?:the|this)\s+month)?(?=[\s,.!?])`))) {
    monthDay = Number(m[1]);
    if (monthDay < 1 || monthDay > 31) return null;
    for (let i = 0; !day; i++) {
      const d: Date = new Date(today.getFullYear(), today.getMonth() + i, monthDay);
      if (d >= today && d.getDate() === monthDay) day = d;
    }
  } else if ((m = take(String.raw`${LEAD}(?:the\s+)?end of (?:the\s+|this\s+)?(week|month|year)(?=[\s,.!?])`))) {
    const said = m[1].toLowerCase();
    day = said === "week" ? plus((5 - now.getDay() + 7) % 7) : said === "month" ? new Date(today.getFullYear(), today.getMonth() + 1, 0) : new Date(today.getFullYear(), 11, 31);
  } else if ((m = take(String.raw`${LEAD}(?:(next)\s+(week|month|year)|(?:this|the)\s+weekend)(?=[\s,.!?])`))) {
    const said = m[2]?.toLowerCase();
    day = !said ? plus((6 - now.getDay() + 7) % 7) : said === "week" ? plus(7) : said === "month" ? new Date(today.getFullYear(), today.getMonth() + 1, today.getDate()) : new Date(today.getFullYear() + 1, today.getMonth(), today.getDate());
  }

  // What time.
  if (!clock) {
    m = take(String.raw`\s(?:(?:at|by|around|from|for|in|on)\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\b\.?|p\.?m\b\.?)(?=[\s,!?.])`) ?? take(String.raw`\s(?:(?:at|by|around|from)\s+)?(\d{1,2}):(\d{2})(?=[\s,!?.])`) ?? take(String.raw`\s(?:at|by|around)\s+(\d{1,2})(?:\s*o'?clock)?(?=[\s,!?.])(?!\s*(?:%|percent|km|kg|people|items|places))`);
    if (m) {
      clock = clockOf(m[1], m[2], m[3]);
      if (!clock) return null;
    } else if ((m = take(String.raw`\sat\s+(${HOUR_WORD})(?:\s+(thirty|fifteen|forty[- ]five|o'?clock))?(?:\s*(a\.?m\b\.?|p\.?m\b\.?))?(?=[\s,!?.])`))) {
      clock = clockOf(m[1], m[2] && !/^o/i.test(m[2]) ? String(count(m[2])) : undefined, m[3]);
    } else if ((m = take(String.raw`\s(?:at\s+)?(noon|midday|midnight)(?=[\s,!?.])`))) clock = { h: PARTS[m[1].toLowerCase()], m: 0, loose: false };
  }
  if ((m = take(String.raw`\s(?:in\s+the\s+(morning|afternoon|evening)|at\s+(night))(?=[\s,!?.])`))) part ||= (m[1] ?? m[2]).toLowerCase();

  if (!again && !day && !exact && !clock && !part) return null;
  take(String.raw`\slater(?=[\s,.!?])`); // "later at 10pm": the hour says when
  dated = !!day || !!exact;
  if (exact && !again) return finish(momentOf(new Date(Math.ceil(exact.getTime() / 60_000) * 60_000)), false, length);

  const waking = /\b(?:wake|alarm)\b/i.test(input);
  const at: { h: number; m: number } = clock ? settle(clock, part, waking) : { h: PARTS[part] ?? 9, m: 0 };

  if (again) {
    const { unit, n } = again;
    if (unit === "m" || unit === "h") {
      if (unit === "m" ? n > 1440 : n > 720) return null;
      const from = clock ? new Date(today.getFullYear(), today.getMonth(), today.getDate(), at.h, at.m) : new Date(Math.floor(now.getTime() / 60_000) * 60_000 + n * (unit === "m" ? 60_000 : 3_600_000));
      return finish(`every ${n}${unit} from ${momentOf(from)}`, false, length);
    }
    const time = `${at.m} ${at.h}`;
    const first = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), at.h, at.m);
    if (unit === "d") {
      if (n === 1) return finish(`${time} * * *`, false, length);
      let from = first(day ?? today);
      if (!day && from <= now) from = first(plus(1));
      return finish(`every ${n}d from ${momentOf(from)}`, false, length);
    }
    if (unit === "w") {
      const days = again.days ?? [(day ?? today).getDay()];
      if (n === 1) return finish(`${time} * * ${days.join() === "1,2,3,4,5" ? "1-5" : [...new Set(days)].sort((a, b) => a - b).join(",")}`, false, length);
      if (days.length > 1) return null; // every other Monday and Thursday: not one steady step
      let from = first(day ?? plus((days[0] - now.getDay() + 7) % 7));
      if (from <= now) from = first(plus(7, from));
      return finish(`every ${n}w from ${momentOf(from)}`, false, length);
    }
    const dom = again.dom ?? (monthDay && monthDay > 0 ? monthDay : (day ?? today).getDate());
    if (dom < 1 || dom > 31) return null;
    if (unit === "month") {
      if (n === 1) return finish(`${time} ${dom} * *`, false, length);
      if (12 % n) return null; // every 5 months doesn't come round the same each year
      const start = (day ?? today).getMonth() % n;
      return finish(`${time} ${dom} ${Array.from({ length: 12 / n }, (_, i) => start + i * n + 1).join(",")} *`, false, length);
    }
    return n === 1 ? finish(`${time} ${dom} ${(day ?? today).getMonth() + 1} *`, false, length) : null;
  }

  if (!clock && !part) return finish(dayOf(day!), true, length);
  let when = new Date((day ?? today).getFullYear(), (day ?? today).getMonth(), (day ?? today).getDate(), at.h, at.m);
  // "Friday at 5", said on a Friday morning: today.
  if (monthDay === -1 && new Date(when.getTime() - 7 * 86_400_000) > now) when = new Date(when.getFullYear(), when.getMonth(), when.getDate() - 7, at.h, at.m);
  if (when <= now) {
    // "at 9", said at noon, is nine tonight; "today at 7" after seven in the morning, seven this evening.
    const later = new Date(when.getTime() + 43_200_000);
    if (clock?.loose && !part && !waking && at.h < 12 && later > now && dayOf(later) === dayOf(when)) when = later;
    else if (!day) when = new Date(when.getFullYear(), when.getMonth(), when.getDate() + 1, at.h, at.m);
  }
  return finish(momentOf(when), false, length);
}

/** An hour said without AM or PM, as it is meant. */
function settle({ h, m, loose }: Clock, part: string, waking: boolean): { h: number; m: number } {
  if (!loose) return { h, m };
  const base = h % 12;
  if (part === "morning" || waking) return { h: base, m };
  if (part === "night" || part === "tonight" || part === "midnight") return { h: base === 0 ? 0 : base < 5 ? base : base + 12, m };
  if (part === "afternoon" || part === "evening") return { h: base + 12, m };
  return { h: h === 12 ? 12 : h < 7 ? h + 12 : h, m };
}
