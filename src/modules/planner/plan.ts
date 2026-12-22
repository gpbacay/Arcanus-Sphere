// What the planner keeps, and how it is written down. Pure, so plan.check.ts runs it in Node; store.ts reads and writes
// the files. A board is a markdown file you can read and edit anywhere: a "## " heading for each column and a
// "- [ ]" line for each task, with what is known of the task in the lines under it:
//
//   # Website launch
//
//   ## To do
//
//   - [ ] Write the copy <!-- t:k3f9a2 -->
//     - due: 2026-12-25 15:00
//     - priority: high
//     - place: Davao City
//     - link: [[memory/launch-ideas]]
//     Anything else written here is the task's notes.
//
// A mind map is a markdown list, its branches indented. The jobs (what runs by itself) are JSON: a program writes those.
import { between, dateOf, dayOf, isDay, momentOf, nextAt, repeats, sayDay, sayTime, validRule, type Rule } from "./when.ts"; // with its extension, for Node

export type Priority = "high" | "low";
export type Task = {
  id: string;
  title: string;
  done: boolean;
  /** A day or a moment (when.ts). With `every`, the next time it comes round. */
  due?: string;
  /** Minutes: an appointment, with a start and an end, rather than something to finish by then. */
  length?: number;
  every?: Rule;
  /** Minutes before `due` to remind. Not set: 10 for an appointment, 0 for a task with a time. */
  remind?: number;
  priority?: Priority;
  place?: string;
  /** Web addresses, and files as [[links]], so the Graph Engine draws them. */
  links: string[];
  /** The conversation it came from. */
  chat?: string;
  notes: string;
};
/** `text`: whatever else is written under the heading, kept as it is. */
export type Column = { name: string; text: string; tasks: Task[] };
/** `id`: its file's name, without ".md". `intro`: what the file says before its first column. */
export type Board = { id: string; title: string; intro: string; columns: Column[] };

export const COLUMNS = ["To do", "Doing", "Done"];
export const isDone = (column: string) => /^(?:done|complete[d]?|finished|shipped|closed)$/i.test(column.trim());
export const newBoard = (id: string, title: string, columns = COLUMNS): Board => ({ id, title, intro: "", columns: columns.map((name) => ({ name, text: "", tasks: [] })) });

const oneLine = (text: string) => text.replace(/<!--|-->/g, "").replace(/\s+/g, " ").trim();
const hash = (text: string) => ([...text].reduce((h, c) => (h * 33) ^ c.charCodeAt(0), 5381) >>> 0).toString(36);
export const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 8);

// ------------------------------------------------------------------ a board as markdown

const FIELD = /^- (due|length|every|remind|priority|place|link|chat): (.+)$/;

/** Read one "- due: …" line into the task. False when it isn't one, or says nothing sensible: then it is a note. */
function field(task: Task, line: string): boolean {
  const m = line.match(FIELD);
  if (!m) return false;
  const value = m[2].trim();
  const minutes = Number(value.match(/^(\d+)(?: min\b.*)?$/)?.[1] ?? NaN);
  switch (m[1]) {
    case "due": {
      const at = dateOf(value);
      if (at) task.due = isDay(value) ? value : momentOf(at);
      return !!at;
    }
    case "every":
      if (validRule(value) && repeats(value)) return !!(task.every = value);
      return false;
    case "length":
      return minutes > 0 && !!(task.length = minutes);
    case "remind":
      if (minutes >= 0) task.remind = minutes;
      return minutes >= 0;
    case "priority":
      return (value === "high" || value === "low") && !!(task.priority = value);
    case "place":
      return !!(task.place = value);
    case "chat":
      return !!(task.chat = value);
    default:
      task.links.push(value);
      return true;
  }
}

export function parseBoard(id: string, text: string): Board {
  const board: Board = { id, title: id, intro: "", columns: [] };
  const intro: string[] = [];
  let column: Column | null = null, task: Task | null = null, titled = false, notes: string[] = [], loose: string[] = [];
  const ids = new Set<string>();
  const endTask = () => {
    if (task) task.notes = notes.join("\n").trim();
    [task, notes] = [null, []];
  };
  const endColumn = () => {
    endTask();
    if (column) column.text = loose.join("\n").trim();
    loose = [];
  };
  for (const line of text.replace(/\r/g, "").split("\n")) {
    const title: RegExpMatchArray | null = !titled && !column ? line.match(/^# (.+)$/) : null;
    if (title) {
      [board.title, titled] = [title[1].trim(), true];
      continue;
    }
    const head = line.match(/^## (.+)$/);
    if (head) {
      endColumn();
      column = { name: head[1].trim(), text: "", tasks: [] };
      board.columns.push(column);
      continue;
    }
    if (!column) {
      intro.push(line);
      continue;
    }
    const item = line.match(/^[-*] \[([ xX])\] (.*)$/);
    if (item) {
      endTask();
      const kept = item[2].match(/<!-- t:([\w-]+) -->/)?.[1];
      const name = oneLine(item[2].replace(/<!--[\s\S]*?-->/g, "")) || "Untitled";
      // A line typed by hand has no id: one made from its words and place, so it is the same at each reading until it is saved.
      let own = kept && !ids.has(kept) ? kept : `x${hash(`${column.name}/${name}`)}`;
      for (let n = 2; ids.has(own); n++) own = `x${hash(`${column.name}/${name}/${n}`)}`;
      ids.add(own);
      task = { id: own, title: name, done: item[1] !== " ", links: [], notes: "" };
      column.tasks.push(task);
      continue;
    }
    if (task && (/^\s/.test(line) || !line.trim())) {
      const inner = line.replace(/^(?: {2}|\t)/, "");
      if (notes.length || !field(task, inner.trimEnd())) notes.push(inner.trimEnd());
      while (notes.length && !notes[0]) notes.shift(); // the blank line after a task is not its notes
    } else {
      endTask();
      loose.push(line);
    }
  }
  endColumn();
  board.intro = intro.join("\n").trim();
  if (!board.columns.length) board.columns = newBoard(id, "").columns;
  return board;
}

export function boardText(board: Board): string {
  const lines = [`# ${oneLine(board.title) || board.id}`, ""];
  if (board.intro) lines.push(board.intro, "");
  for (const column of board.columns) {
    lines.push(`## ${oneLine(column.name)}`, "");
    if (column.text) lines.push(column.text, "");
    for (const t of column.tasks) {
      lines.push(`- [${t.done ? "x" : " "}] ${oneLine(t.title) || "Untitled"} <!-- t:${t.id} -->`);
      const put = (name: string, value?: string | number) => value !== undefined && value !== "" && lines.push(`  - ${name}: ${typeof value === "string" ? oneLine(value) : value}`);
      put("due", t.due?.replace("T", " "));
      put("length", t.length && `${t.length} min`);
      put("every", t.every);
      put("remind", t.remind !== undefined ? `${t.remind} min before` : undefined);
      put("priority", t.priority);
      put("place", t.place);
      for (const link of t.links) put("link", link);
      put("chat", t.chat);
      if (t.notes.trim()) lines.push(...t.notes.trim().split("\n").map((l) => (l.trim() ? `  ${l}` : "")));
    }
    if (column.tasks.length) lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

// ------------------------------------------------------------------ changing a board (each edits the board it is given)

export type Found = { board: Board; column: Column; task: Task };
export const everyTask = (boards: Board[]): Found[] => boards.flatMap((board) => board.columns.flatMap((column) => column.tasks.map((task) => ({ board, column, task }))));
export const taskIn = (boards: Board[], id: string) => everyTask(boards).find((f) => f.task.id === id);

/** Put a task in a column, before the task `before` or at the end. In a done column it is done, and out of one it isn't. */
export function place(board: Board, task: Task, columnName?: string, before?: string) {
  const column = board.columns.find((c) => c.name.toLowerCase() === columnName?.toLowerCase()) ?? board.columns.find((c) => !isDone(c.name)) ?? board.columns[0];
  const at = before ? column.tasks.findIndex((t) => t.id === before) : -1;
  column.tasks.splice(at < 0 ? column.tasks.length : at, 0, task);
  task.done = isDone(column.name);
}

export function takeOut(board: Board, id: string): Task | undefined {
  for (const column of board.columns) {
    const at = column.tasks.findIndex((t) => t.id === id);
    if (at >= 0) return column.tasks.splice(at, 1)[0];
  }
}

/** Finish a task: one that repeats moves on to its next time instead. Returns that time, or null when it is done for good. */
export function finish(board: Board, id: string, now = new Date()): string | null {
  const task = board.columns.flatMap((c) => c.tasks).find((t) => t.id === id);
  if (!task) return null;
  const from = task.due ? dateOf(task.due) : null;
  // Done early, it moves past the time it was for; done late, past now.
  const next = task.every ? nextAt(task.every, from && from > now ? from : now) : null;
  if (next) return (task.due = task.due && isDay(task.due) ? dayOf(next) : momentOf(next));
  takeOut(board, id);
  place(board, task, board.columns.find((c) => isDone(c.name))?.name);
  task.done = true; // a board with no Done column: ticked where it is
  return null;
}

const words = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 1 && !/^(?:the|my|to|an|for|of|and|task|with)$/.test(w)));

/** The tasks a phrase means: the one with that title, else those holding it, else those holding every word of it. Open ones first. */
export function findTasks(boards: Board[], said: string): Found[] {
  const want = said.toLowerCase().replace(/\s+/g, " ").trim();
  if (!want) return [];
  const all = everyTask(boards).sort((a, b) => Number(a.task.done) - Number(b.task.done));
  const title = (f: Found) => f.task.title.toLowerCase();
  const exact = all.filter((f) => title(f) === want);
  if (exact.length) return exact.slice(0, 1);
  const holds = all.filter((f) => title(f).includes(want));
  if (holds.length) return holds;
  const asked = words(want);
  return asked.size ? all.filter((f) => [...asked].every((w) => words(f.task.title).has(w))) : [];
}

// ------------------------------------------------------------------ the calendar

/** One time something is on. `at`: a day or a moment. */
export type Slot = { id: string; board: string; title: string; at: string; length?: number; done: boolean; repeats: boolean; place?: string; priority?: Priority };

/** Everything with a date from `from` up to, not including, `to`, in order: a day's all-day ones first. */
export function agenda(boards: Board[], from: Date, to: Date): Slot[] {
  const out: Slot[] = [];
  for (const { board, task } of everyTask(boards)) {
    const due = task.due ? dateOf(task.due) : null;
    if (!task.due || !due) continue;
    const slot = (at: string): Slot => ({ id: task.id, board: board.id, title: task.title, at, length: task.length, done: task.done, repeats: !!task.every, place: task.place, priority: task.priority });
    if (due >= from && due < to) out.push(slot(task.due));
    if (task.every && !task.done && due < to) {
      const day = isDay(task.due);
      const after = new Date(Math.max(from.getTime(), due.getTime() + (day ? 86_400_000 : 60_000)));
      for (const at of between(task.every, after, to)) out.push(slot(day ? dayOf(at) : momentOf(at)));
    }
  }
  return out.sort((a, b) => a.at.slice(0, 10).localeCompare(b.at.slice(0, 10)) || Number(isDay(b.at)) - Number(isDay(a.at)) || a.at.localeCompare(b.at));
}

/** Open, with its time gone by. An appointment isn't late: it is over. A day is late once it has ended. */
export function late(task: Task, now = new Date()): boolean {
  if (task.done || task.length || !task.due) return false;
  return isDay(task.due) ? task.due < dayOf(now) : dateOf(task.due)! < now;
}

// ------------------------------------------------------------------ what is due

export type Reminder = { id: string; title: string; at: string; place?: string; length?: number };

/**
 * The reminders to give now: every open task with a time, `remind` minutes before it. `seen` holds the last time each
 * was reminded of, so none is given twice, and one missed while Arcanus was closed is given once, its latest time only.
 */
export function reminders(boards: Board[], now: Date, seen: Record<string, string>): Reminder[] {
  return everyTask(boards).flatMap(({ task }): Reminder[] => {
    const due = task.due && !isDay(task.due) && !task.done ? dateOf(task.due) : null;
    if (!due) return [];
    const limit = new Date(now.getTime() + (task.remind ?? (task.length ? 10 : 0)) * 60_000);
    if (due > limit) return [];
    // A repeating one still open is at its latest time, not every one since. ponytail: looks 31 days back.
    const latest = (days: number) => between(task.every!, new Date(Math.max(due.getTime(), limit.getTime() - days * 86_400_000)), new Date(limit.getTime() + 1), 50_000).at(-1);
    const last = (task.every && (latest(1) ?? latest(31))) || due;
    const at = momentOf(last);
    return seen[task.id] === at ? [] : [{ id: task.id, title: task.title, at, place: task.place, length: task.length }];
  });
}

/** Reminders given: none is given again, and one that was missed is not also told as overdue by the heartbeat. */
export function markGiven(given: Reminder[], now: Date, seen: Record<string, string>) {
  for (const r of given) {
    seen[r.id] = r.at;
    if (wasLate(r.at, now)) seen[`late:${r.id}`] = r.at;
  }
}

/** remind: say `what`. ask: send `what` to Arcanus as a message. script: run the script `what`. check: the heartbeat,
 *  a look at the plan that speaks up only about something new. */
export type JobKind = "remind" | "ask" | "script" | "check";
export type Job = {
  id: string;
  title: string;
  kind: JobKind;
  what: string;
  rule: Rule;
  on: boolean;
  /** When it runs next. Kept, so a time that passed while Arcanus was closed is known. Null: never again. */
  next: string | null;
  last?: { at: string; ok: boolean; said: string; /** The time it was for, when it ran late. */ due?: string };
  /** The conversation its replies go in. */
  chat?: string;
};
const KINDS: unknown[] = ["remind", "ask", "script", "check"];

/** The jobs in the file, checked one by one: it may have been edited by hand. One that makes no sense is left out. */
export function asJobs(data: unknown): Job[] {
  return (Array.isArray(data) ? data : []).flatMap((j: Partial<Job> | null): Job[] => {
    if (!j || typeof j.id !== "string" || typeof j.rule !== "string" || !validRule(j.rule) || !KINDS.includes(j.kind)) return [];
    const last = j.last && typeof j.last.at === "string" ? { at: j.last.at, ok: j.last.ok !== false, said: String(j.last.said ?? "").slice(0, 400), ...(typeof j.last.due === "string" ? { due: j.last.due } : {}) } : undefined;
    return [
      {
        id: j.id,
        title: String(j.title ?? "").slice(0, 120) || "Untitled",
        kind: j.kind!,
        what: String(j.what ?? "").slice(0, 2000),
        rule: j.rule,
        on: j.on !== false,
        next: typeof j.next === "string" && dateOf(j.next) ? j.next : null,
        ...(last ? { last } : {}),
        ...(typeof j.chat === "string" ? { chat: j.chat } : {}),
      },
    ];
  });
}

/** `job` with its next time worked out from `now`. One with no time left is switched off. */
export function rescheduled(job: Job, now = new Date()): Job {
  const next = nextAt(job.rule, now);
  return { ...job, next: next && momentOf(next), on: job.on && !!next };
}
export const dueJobs = (jobs: Job[], now = new Date()) =>
  jobs.filter((j) => j.on && j.next && dateOf(j.next)! <= now).sort((a, b) => a.next!.localeCompare(b.next!));

/** Ran over two minutes after its time: Arcanus was closed, or busy. */
export const wasLate = (due: string, now = new Date()) => now.getTime() - dateOf(due)!.getTime() > 120_000;

// ------------------------------------------------------------------ mind maps

export type Branch = { text: string; children: Branch[] };
export type MindMap = { id: string; title: string; branches: Branch[] };

export function parseMap(id: string, text: string): MindMap {
  const map: MindMap = { id, title: id, branches: [] };
  const open: { depth: number; children: Branch[] }[] = [{ depth: -1, children: map.branches }];
  for (const line of text.replace(/\r/g, "").replace(/\t/g, "  ").split("\n")) {
    const title = line.match(/^# (.+)$/);
    if (title) map.title = title[1].trim();
    const item = line.match(/^( *)[-*+] (.+)$/);
    if (!item) continue;
    while (open.length > 1 && open.at(-1)!.depth >= item[1].length) open.pop();
    const branch: Branch = { text: item[2].trim(), children: [] };
    open.at(-1)!.children.push(branch);
    open.push({ depth: item[1].length, children: branch.children });
  }
  return map;
}

export function mapText(map: MindMap): string {
  const lines = (branches: Branch[], depth: number): string[] => branches.flatMap((b) => [`${"  ".repeat(depth)}- ${oneLine(b.text) || "Untitled"}`, ...lines(b.children, depth + 1)]);
  return `# ${oneLine(map.title) || map.id}\n\n${lines(map.branches, 0).join("\n")}`.trimEnd() + "\n";
}

/** Branches from outside (the artifact), checked. ponytail: 500 of them, 12 deep: past that a map can't be read anyway. */
export function asBranches(data: unknown, room = { left: 500 }, depth = 0): Branch[] {
  if (!Array.isArray(data) || depth > 12) return [];
  return data.flatMap((b: Partial<Branch> | null): Branch[] => {
    if (!b || typeof b.text !== "string" || room.left-- <= 0) return [];
    return [{ text: oneLine(b.text).slice(0, 200) || "Untitled", children: asBranches(b.children, room, depth + 1) }];
  });
}

// ------------------------------------------------------------------ a drafted plan

/** The steps in what the language model wrote: its list, without numbers, bold or repeats. Eight at most. */
export function steps(reply: string): string[] {
  const out: string[] = [];
  for (const line of reply.replace(/\r/g, "").split("\n")) {
    const m = line.match(/^\s*(?:\d{1,2}[.):]|[-*•+]|step \d+[:.)])\s+(.+)$/i);
    const step = m && oneLine(m[1].replace(/\*\*|__|`|^\[[ x]\]\s*/gi, "")).replace(/[.:;]+$/, "");
    if (step && step.length <= 140 && !out.some((s) => s.toLowerCase() === step.toLowerCase())) out.push(step);
  }
  return out.slice(0, 8);
}

// ------------------------------------------------------------------ what comes in from outside

/** A change to a task as the artifact or a script sends it, checked field by field. Null clears one; what isn't sensible is left out. */
export function asChange(data: unknown): Partial<Task> {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const out: Partial<Task> = {};
  const text = (key: string, max: number) => (typeof d[key] === "string" ? (d[key] as string).trim().slice(0, max) : undefined);
  const minutes = (key: string, least: number) => (Number.isInteger(d[key]) && (d[key] as number) >= least && (d[key] as number) <= 44_640 ? (d[key] as number) : undefined);
  const put = <K extends keyof Task>(key: K, value: Task[K] | undefined) => {
    if (d[key] === null || d[key] === "") out[key] = undefined;
    else if (value !== undefined) out[key] = value;
  };
  const title = oneLine(text("title", 200) ?? "");
  if (title) out.title = title;
  const due = typeof d.due === "string" ? dateOf(d.due) : null;
  put("due", due ? (isDay(d.due as string) ? dayOf(due) : momentOf(due)) : undefined);
  put("every", typeof d.every === "string" && validRule(d.every) && repeats(d.every) ? d.every : undefined);
  put("length", minutes("length", 1));
  put("remind", minutes("remind", 0));
  put("priority", d.priority === "high" || d.priority === "low" ? d.priority : undefined);
  put("place", oneLine(text("place", 120) ?? "") || undefined);
  if (typeof d.notes === "string") out.notes = d.notes.slice(0, 5000);
  if (Array.isArray(d.links)) out.links = d.links.filter((l): l is string => typeof l === "string" && !!l.trim()).map((l) => oneLine(l).slice(0, 500)).slice(0, 20);
  return out;
}

/** When each job runs from `from` up to `to`, for the calendar. One that runs over three times a day is left out: it would fill it. */
export function jobSlots(jobs: Job[], from: Date, to: Date): (Slot & { kind: JobKind })[] {
  return jobs.flatMap((j) => {
    const next = j.on && j.next ? dateOf(j.next) : null;
    if (!next || next >= to) return [];
    const again = repeats(j.rule);
    if (again && between(j.rule, next, new Date(next.getTime() + 86_400_000), 4).length > 3) return [];
    const times = again ? between(j.rule, next > from ? next : from, to) : next >= from ? [next] : [];
    return times.map((d) => ({ id: j.id, board: "", title: j.title, at: momentOf(d), done: false, repeats: again, kind: j.kind }));
  });
}

// ------------------------------------------------------------------ said aloud

const joined = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
/** A time as it is said beside a title: "at 3:00 PM" today, "yesterday at 3:00 PM" otherwise. */
const saidAt = (at: string, now: Date) => {
  const d = dateOf(at)!;
  const day = sayDay(d, now);
  return isDay(at) ? day : day === "today" ? `at ${sayTime(d)}` : `${day} at ${sayTime(d)}`;
};

/** Reminders as Arcanus gives them. Those over two minutes past their time were missed, and are said to be. */
export function sayReminders(all: Reminder[], now = new Date()): string {
  const past = all.filter((r) => wasLate(r.at, now)), fresh = all.filter((r) => !wasLate(r.at, now));
  const lines = fresh.map((r) => {
    const ahead = Math.round((dateOf(r.at)!.getTime() - now.getTime()) / 60_000);
    const where = r.place ? `, ${r.place}` : "";
    return ahead > 1 ? `Coming up: ${r.title} at ${sayTime(dateOf(r.at)!)}, in ${ahead >= 120 ? `${Math.round(ahead / 60)} hours` : `${ahead} minutes`}${where}.` : r.length ? `Starting now: ${r.title}${where}.` : `Reminder: ${r.title}${where}.`;
  });
  if (past.length) lines.push(`You missed ${past.length === 1 ? "a reminder" : `${past.length} reminders`} while I was closed: ${joined(past.slice(0, 6).map((r) => `${r.title} (${saidAt(r.at, now).replace(/^at /, "")})`))}${past.length > 6 ? `, and ${past.length - 6} more` : ""}.`);
  return lines.join(" ");
}

/** What is on, as one line: "Dentist at 3:00 PM, Standup at 9:15 AM and Rent, all day". Days are named when `days` is over 1. */
export function saySlots(slots: Slot[], now = new Date(), days = false): string {
  const said = slots.slice(0, 8).map((s) => {
    const d = dateOf(s.at)!;
    const time = isDay(s.at) ? "" : ` at ${sayTime(d)}`;
    return `${s.title}${days ? ` ${/^(?:today|tomorrow|yesterday)$/.test(sayDay(d, now)) ? "" : "on "}${sayDay(d, now)}` : ""}${time}`;
  });
  return joined(slots.length > 8 ? [...said, `${slots.length - 8} more`] : said);
}

/**
 * The heartbeat: what is worth saying about the plan now, or "" when nothing is. The first look of a day says what the
 * day holds; after that, only a task that has newly run late. `seen` is marked, so nothing is said twice.
 */
export function heartbeat(boards: Board[], now: Date, seen: Record<string, string>): string {
  const lines: string[] = [];
  const start = dateOf(dayOf(now))!;
  if (seen.day !== dayOf(now)) {
    seen.day = dayOf(now);
    const today = agenda(boards, start, new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1)).filter((s) => !s.done && (isDay(s.at) || dateOf(s.at)! > now));
    if (today.length) lines.push(`Today: ${saySlots(today, now)}.`);
  }
  // A day late, not a minute: a task with a time has its own reminder, and one that was missed was just told (markGiven).
  const fresh = everyTask(boards).filter(({ task }) => late(task, now) && !task.every && task.due! < dayOf(now) && seen[`late:${task.id}`] !== task.due);
  for (const { task } of fresh) seen[`late:${task.id}`] = task.due!;
  if (fresh.length) lines.push(`${fresh.length === 1 ? "Overdue" : `${fresh.length} overdue`}: ${joined([...fresh.slice(0, 5).map(({ task }) => task.title), ...(fresh.length > 5 ? [`${fresh.length - 5} more`] : [])])}.`);
  return lines.join(" ");
}
