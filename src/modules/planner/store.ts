// The planner's files, and every change to them. Boards and mind maps are markdown in .arcanus/planner, one file each,
// so the File System opens them, a file search finds them and the Graph Engine draws them with their [[links]]. The
// schedule (what runs by itself, and what was already reminded of) is schedule.json beside them, and habits.json is what
// you added and which suggestions you took (suggest.ts). Notes are not here: they are Arcanus's own memory
// (.arcanus/memory), so what you write down is recalled in a reply.
//
// A change reads the files again, edits what they say and writes back only what differs, one change at a time across
// every tab. So an edit made in the editor, on disk or in another tab is never written over.
import { account, scopedKey } from "@/modules/account";
import { slug } from "@/modules/harness";
import { HOME, listFiles, memories, readFile, remember, removeFile, workspace, workspaceReady, writeFile } from "@/modules/workspace";
import { openArtifact, showWork } from "@/shared/pane";
import { Store, errorText } from "@/shared/store";
import type { View } from "./command";
import { asJobs, boardText, everyTask, finish, isDone, mapText, newBoard, newId, parseBoard, parseMap, place, reminders, rescheduled, takeOut, taskIn, type Board, type Branch, type Found, type Job, type MindMap, type Task } from "./plan";
import { added, asHabits, noHabits, type Habits, type Ideas } from "./suggest";
import { dayOf, isDay, momentOf, dateOf, nextAt, repeats, type When } from "./when";

export const PLANNER = "planner-engine.html";
export const DIR = `${HOME}/planner`;
const MAPS = `${DIR}/maps`;
const SCHEDULE = `${DIR}/schedule.json`;
const HABITS = `${DIR}/habits.json`;
const MEMORY = `${HOME}/memory`;
/** The board appointments are kept on. The calendar shows it; it is not among the boards. */
export const CALENDAR = "calendar";

export const boardPath = (id: string) => `${DIR}/${id}.md`;
export const mapPath = (id: string) => `${MAPS}/${id}.md`;

export type Note = { id: string; text: string };
/** The last thing the clock said, for the status bar and the Planner. `task`: the one it was about, to finish. `title`: what to be
 *  reminded of again. `chat`: the conversation a job's reply is in. */
export type Notice = { text: string; at: number; task?: string; title?: string; chat?: string };

export const planner = new Store({
  ready: false,
  error: "",
  boards: [] as Board[],
  maps: [] as MindMap[],
  jobs: [] as Job[],
  notes: [] as Note[],
  /** The last time each task was reminded of, and what the heartbeat has said (plan.ts). */
  seen: {} as Record<string, string>,
  /** The jobs running now. */
  running: [] as string[],
  /** Steps the language model drafted, waiting for you to keep or drop them. */
  draft: null as { goal: string; steps: string[]; /** The model that wrote them. */ by: string } | null,
  /** The goal a draft is being written for. */
  drafting: "",
  notice: null as Notice | null,
  /** What you may want to add next, for each board and the calendar, by id (ideas.ts). */
  ideas: {} as Ideas,
  /** What was removed last, to put back. */
  undo: null as { label: string; at: number } | null,
  /** Where the Planner should be: chat asks, the artifact goes. `n` is when, so the same one twice still moves it, and the Planner knows which it has followed. */
  show: { view: "board" as View, id: "", task: "", day: "", n: 0 },
});

// ------------------------------------------------------------------ the files

type Plan = { boards: Board[]; maps: MindMap[]; jobs: Job[]; seen: Record<string, string>; /** Jobs in the file that make no sense, kept as they are. */ odd: unknown[]; broken: boolean };

const MD = /\.md$/i;
const idOf = (path: string) => path.split("/").pop()!.replace(MD, "");
const named = async (dir: string) => (await listFiles(dir).catch(() => [])).filter((e) => e.kind === "file").map((e) => `${dir}/${e.name}`);

/** Every planner file's text, by path. One that can't be read is left out, and `edit` never writes over it. */
async function files() {
  await workspaceReady();
  const [top, maps] = await Promise.all([named(DIR), named(MAPS)]);
  const texts = await Promise.all([...top, ...maps].filter((p) => MD.test(p) || p === SCHEDULE).map(async (p) => [p, await readFile(p).catch(() => null)] as const));
  return new Map(texts.filter((t): t is [string, string] => t[1] !== null));
}

/** The heartbeat, there until you remove it: every half hour, and silent unless there is something new to say. */
const heart = (now = new Date()): Job => rescheduled({ id: "heartbeat", title: "Heartbeat", kind: "check", what: "", rule: `every 30m from ${dayOf(now)}T00:00`, on: true, next: null }, now);

function understand(texts: Map<string, string>): Plan {
  const boards: Board[] = [], maps: MindMap[] = [];
  for (const [path, text] of texts) {
    if (path.startsWith(`${MAPS}/`)) maps.push(parseMap(idOf(path), text));
    else if (path !== SCHEDULE) boards.push(parseBoard(idOf(path), text));
  }
  const first = (id: string) => (id === "tasks" ? 0 : 1);
  boards.sort((a, b) => first(a.id) - first(b.id) || a.title.localeCompare(b.title));
  maps.sort((a, b) => a.title.localeCompare(b.title));
  // A board to start on. It has no file until something is put on it.
  if (!boards.some((b) => b.id !== CALENDAR)) boards.unshift(newBoard("tasks", "Tasks"));
  const text = texts.get(SCHEDULE);
  if (text === undefined) return { boards, maps, jobs: [heart()], seen: {}, odd: [], broken: false };
  try {
    const data = JSON.parse(text) as { jobs?: unknown[]; seen?: Record<string, unknown> };
    const all = Array.isArray(data.jobs) ? data.jobs : [];
    const seen = Object.fromEntries(Object.entries(data.seen ?? {}).filter((e): e is [string, string] => typeof e[1] === "string"));
    return { boards, maps, jobs: asJobs(all), seen, odd: all.filter((j) => !asJobs([j]).length), broken: false };
  } catch {
    return { boards, maps, jobs: [], seen: {}, odd: [], broken: true };
  }
}
const BROKEN = `${SCHEDULE} isn't valid JSON, so nothing is scheduled. Fix it in the File System, or delete it to start over.`;

const WEEK = 7 * 86_400_000;
function written({ boards, maps, jobs, seen, odd }: Plan) {
  const tasks = new Set(everyTask(boards).map((f) => f.task.id));
  // Forgotten: what was said of a task that is gone, and a one-time job a week after it ran.
  const said = Object.fromEntries(Object.entries(seen).filter(([key]) => key === "day" || tasks.has(key.replace(/^late:/, ""))));
  const kept = jobs.filter((j) => repeats(j.rule) || j.next || !j.last || Date.now() - dateOf(j.last.at)!.getTime() < WEEK);
  return new Map([
    ...boards.map((b) => [boardPath(b.id), boardText(b)] as const),
    ...maps.map((m) => [mapPath(m.id), mapText(m)] as const),
    [SCHEDULE, `${JSON.stringify({ jobs: [...kept, ...odd], seen: said }, null, 2)}\n`] as const,
  ]);
}

let last = "";
let reading = 0;
/** Read the files into the store. What hasn't changed isn't set again, so nothing redraws for it. */
export async function load() {
  const mine = ++reading;
  try {
    const texts = await files();
    if (mine !== reading) return; // a newer read has started
    const now = JSON.stringify([...texts].sort(([a], [b]) => a.localeCompare(b)));
    if (planner.state.ready && now === last) return;
    last = now;
    const { boards, maps, jobs, seen, broken } = understand(texts);
    planner.set({ ready: true, error: broken ? BROKEN : "", boards, maps, jobs, seen });
  } catch (err) {
    planner.set({ error: errorText(err) });
  }
}

/** Your notes, as Arcanus remembers them. */
export async function loadNotes() {
  const notes = (await memories().catch(() => [])).map(({ id, text }) => ({ id, text: text.slice(0, 280) })).reverse(); // newest first: they are named by date
  if (JSON.stringify(notes) !== JSON.stringify(planner.state.notes)) planner.set({ notes });
}

let queue: Promise<unknown> = Promise.resolve();
/** One change at a time, across every tab. Without the lock (a page not served over https), across this one. */
function alone<T>(fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(scopedKey("planner"), fn) as Promise<T>;
  const run = queue.then(fn);
  queue = run.catch(() => undefined);
  return run;
}

/** Change the plan: `change` edits what the files say now, and what differs is written. */
export function edit<T>(change: (plan: Plan) => T): Promise<T> {
  return alone(async () => {
    const texts = await files();
    const plan = understand(texts);
    const before = written(plan);
    const result = change(plan);
    const after = written(plan);
    for (const [path, text] of after) {
      if (before.get(path) === text) continue;
      if (path === SCHEDULE && plan.broken) throw new Error(BROKEN);
      // There, but it couldn't be read just now: writing would lose what it holds.
      if (!texts.has(path) && (await readFile(path)) !== null) throw new Error(`I couldn't read ${path}, so I left it as it is.`);
      await writeFile(path, text);
    }
    for (const path of texts.keys()) if (before.has(path) && !after.has(path)) await removeFile(path);
    await load();
    return result;
  });
}

/** Keep the store in step with the files: whenever one changes here, and when you come back to this tab. */
export function follow() {
  let timer = 0;
  let version = workspace.state.version;
  const read = () => void (load(), loadNotes());
  const soon = () => {
    if (workspace.state.version === version) return;
    version = workspace.state.version;
    window.clearTimeout(timer);
    timer = window.setTimeout(read, 150);
  };
  const back = () => document.visibilityState === "visible" && read();
  const off = workspace.subscribe(soon);
  document.addEventListener("visibilitychange", back);
  read();
  return () => {
    off();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", back);
    if (account.state.user) return;
    last = ""; // signed out: the next account's plan is another
    planner.set({ ready: false, boards: [], maps: [], jobs: [], notes: [], seen: {}, draft: null, notice: null, undo: null, ideas: {} });
  };
}

// ------------------------------------------------------------------ undo

let putBack: (() => Promise<unknown>) | null = null;
export function undoable(label: string, back: () => Promise<unknown>) {
  putBack = back;
  planner.set({ undo: { label, at: Date.now() } });
}
export async function undo() {
  const back = putBack;
  putBack = null;
  planner.set({ undo: null });
  await back?.();
}

// ------------------------------------------------------------------ showing it

/** Put the Planner on a view, and on a board, map, note or day of it; `task`: the one to outline on a board. `front`: open it, rather than show it behind the chat. */
export function showPlanner(view: View, at: { id?: string; task?: string; day?: string } = {}, front = false) {
  planner.set({ show: { view, id: at.id ?? "", task: at.task ?? "", day: at.day ?? "", n: Math.max(Date.now(), planner.state.show.n + 1) } });
  (front ? openArtifact : showWork)(PLANNER);
}

// ------------------------------------------------------------------ tasks and appointments

/** What a time said in words means for a task: when it is due, and how it comes round. `hour`: a day alone becomes 9 in the morning, so it can be reminded of. */
export function timing(when: When, { hour = false, now = new Date() } = {}): Partial<Task> {
  const again = repeats(when.rule);
  const at = again ? nextAt(when.rule, now) : dateOf(when.rule);
  if (!at) return {};
  if (hour && !again && when.allDay) {
    const morning = new Date(at.getFullYear(), at.getMonth(), at.getDate(), 9);
    return { due: momentOf(morning > now ? morning : new Date(Math.ceil((now.getTime() + 3_600_000) / 3_600_000) * 3_600_000)), length: when.length };
  }
  const day = when.allDay || (again && !when.timed && !hour);
  return { due: day ? dayOf(at) : momentOf(at), length: when.length, ...(again ? { every: when.rule } : {}) };
}

/** After its time was set: one already gone by isn't reminded of now, and one that starts in a few minutes is at its start. */
function settle(plan: Plan, task: Task, now = new Date()) {
  const due = task.due && !isDay(task.due) ? dateOf(task.due) : null;
  if (due && due > now && task.length && task.remind === undefined && due.getTime() - now.getTime() < 600_000) task.remind = 0;
  for (const r of reminders(plan.boards, now, plan.seen)) if (r.id === task.id && dateOf(r.at)! <= now) plan.seen[r.id] = r.at;
}

export type NewTask = Partial<Task> & { title: string; board?: string; column?: string };
/** Put a task on a board (its id; the first one, if there is none of it). With `event`, an appointment on the calendar. */
export async function addTask({ board: on, column, ...task }: NewTask, event = false) {
  const made = await edit((plan) => {
    let board = plan.boards.find((b) => b.id === (event && !on ? CALENDAR : on)) ?? (event && !on ? undefined : plan.boards.find((b) => b.id !== CALENDAR));
    if (!board) plan.boards.push((board = newBoard(CALENDAR, "Calendar", ["Appointments"])));
    const made: Task = { links: [], notes: "", done: false, ...task, id: newId() };
    if (event && !made.length) made.length = made.due && isDay(made.due) ? 1440 : 60;
    place(board, made, column);
    settle(plan, made);
    return { task: made, board, column: board.columns.find((c) => c.tasks.includes(made))!.name };
  });
  const { id, title, due, length, every } = made.task;
  // One that repeats comes round by itself: there is nothing to suggest.
  if (!every) void learn((habits) => added(habits, { task: id, title, at: momentOf(new Date()), due, length, board: made.board.id, ...(made.board.id === CALENDAR ? { event: true } : {}) }));
  return made;
}

const gone = () => new Error("That task isn't there any more.");
const find = (plan: Plan, id: string): Found => {
  const found = taskIn(plan.boards, id);
  if (!found) throw gone();
  return found;
};

export const setTask = (id: string, change: Partial<Task>) =>
  edit((plan) => {
    const { task } = find(plan, id);
    Object.assign(task, change, { id, done: task.done });
    // It comes round again, but no time was given for the first: the next one there is.
    if (task.every && !task.due) task.due = momentOf(nextAt(task.every, new Date()) ?? new Date());
    if (!task.due) task.every = task.length = task.remind = undefined;
    if ("due" in change || "every" in change || "remind" in change) settle(plan, task);
    return task;
  });

/** Move a task to a column of its board or of `to`. Into a done column, one that repeats goes on to its next time instead (returned). */
export const moveTask = (id: string, column: string, before?: string, to?: string) =>
  edit((plan) => {
    const { board, task } = find(plan, id);
    const target = plan.boards.find((b) => b.id === to) ?? board;
    // It goes on to its next time, or, on a board with no done column (the calendar's), is ticked where it is.
    if (target === board && isDone(column) && !task.done && (task.every || !board.columns.some((c) => isDone(c.name)))) return finish(board, id);
    takeOut(board, id);
    place(target, task, column, before);
    return null;
  });

/** Done: into its board's done column, or on to its next time when it repeats (returned). */
export const finishTask = (id: string) => edit((plan) => finish(find(plan, id).board, id));

export async function removeTask(id: string) {
  const was = await edit((plan) => {
    const { board, column, task } = find(plan, id);
    const next = column.tasks[column.tasks.indexOf(task) + 1]?.id;
    takeOut(board, id);
    return { board: board.id, column: column.name, next, task };
  });
  undoable(`Deleted “${was.task.title}”`, () =>
    edit((plan) => {
      const { done } = was.task;
      place(plan.boards.find((b) => b.id === was.board) ?? plan.boards[0], was.task, was.column, was.next);
      was.task.done = done;
      settle(plan, was.task);
    }),
  );
  return was.task;
}

// ------------------------------------------------------------------ what you tend to add (suggest.ts)

/** What is kept of you. Null when the file is there but can't be read. */
export async function habits(): Promise<Habits | null> {
  try {
    const text = await readFile(HABITS);
    return text === null ? noHabits() : asHabits(JSON.parse(text));
  } catch {
    return null;
  }
}
/** Keep what you just did. It is never waited for, and adding a task doesn't fail with it. */
export const learn = (change: (habits: Habits) => Habits) =>
  alone(async () => {
    const was = await habits();
    if (!was) throw new Error(`${HABITS} isn't valid JSON, so it is left as it is. Fix it in the File System, or delete it to start over.`);
    await writeFile(HABITS, `${JSON.stringify(change(was), null, 2)}\n`);
    planner.set({}); // the suggestions are worked out again
  }).catch((err: unknown) => console.warn("The planner didn't learn from that:", errorText(err)));

// ------------------------------------------------------------------ boards

/** A file name for `title` that none of `taken` has. */
function free(title: string, taken: string[]) {
  const base = slug(title) || "untitled";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}
const boardIn = (plan: Plan, id: string) => {
  const board = plan.boards.find((b) => b.id === id);
  if (!board) throw new Error("That board isn't there any more.");
  return board;
};
const wanted = (title: string, what: string) => {
  const name = title.replace(/\s+/g, " ").trim().slice(0, 80);
  if (!name) throw new Error(`A ${what} needs a name.`);
  return name;
};

export const addBoard = (title: string, tasks: string[] = []) =>
  edit((plan) => {
    const board = newBoard(free(title, [CALENDAR, ...plan.boards.map((b) => b.id)]), wanted(title, "board"));
    for (const t of tasks) place(board, { id: newId(), title: t, done: false, links: [], notes: "" });
    plan.boards.push(board);
    return board;
  });
export const renameBoard = (id: string, title: string) => edit((plan) => void (boardIn(plan, id).title = wanted(title, "board")));
export async function removeBoard(id: string) {
  const board = await edit((plan) => {
    const b = boardIn(plan, id);
    plan.boards = plan.boards.filter((x) => x !== b);
    return b;
  });
  undoable(`Deleted the ${board.title} board`, () => edit((plan) => void (plan.boards = [...plan.boards.filter((b) => b.id !== board.id), board])));
}

export const addColumn = (id: string, name: string) =>
  edit((plan) => {
    const board = boardIn(plan, id), title = wanted(name, "column");
    if (board.columns.some((c) => c.name.toLowerCase() === title.toLowerCase())) throw new Error(`There is a ${title} column already.`);
    const done = board.columns.findIndex((c) => isDone(c.name));
    board.columns.splice(done < 0 ? board.columns.length : done, 0, { name: title, text: "", tasks: [] });
  });
export const renameColumn = (id: string, from: string, to: string) =>
  edit((plan) => {
    const board = boardIn(plan, id), title = wanted(to, "column");
    const column = board.columns.find((c) => c.name === from);
    if (!column) throw new Error("That column isn't there any more.");
    if (board.columns.some((c) => c !== column && c.name.toLowerCase() === title.toLowerCase())) throw new Error(`There is a ${title} column already.`);
    column.name = title;
    for (const task of column.tasks) task.done = isDone(title);
  });
/** Take a column off its board. Its tasks go to the first one left, so none is lost with it. */
export const removeColumn = (id: string, name: string) =>
  edit((plan) => {
    const board = boardIn(plan, id);
    const at = board.columns.findIndex((c) => c.name === name);
    if (at < 0) return;
    if (board.columns.length < 2) throw new Error("A board keeps at least one column.");
    const [column] = board.columns.splice(at, 1);
    for (const task of column.tasks) place(board, task, board.columns[0].name);
    if (column.text) board.columns[0].text = [board.columns[0].text, column.text].filter(Boolean).join("\n\n");
  });

// ------------------------------------------------------------------ jobs

export type NewJob = Pick<Job, "title" | "kind" | "what" | "rule">;
export const addJob = (job: NewJob) =>
  edit((plan) => {
    const made = rescheduled({ ...job, id: newId(), on: true, next: null });
    if (!made.next) throw new Error("That time has already gone by.");
    plan.jobs.push(made);
    return made;
  });
const jobIn = (plan: Plan, id: string) => {
  const job = plan.jobs.find((j) => j.id === id);
  if (!job) throw new Error("That job isn't there any more.");
  return job;
};
/** Change a job. Its next time is worked out again, except when only what it said or where it replies was kept. */
export const setJob = (id: string, change: Partial<Job>) =>
  edit((plan) => {
    const job = jobIn(plan, id);
    Object.assign(job, change, { id });
    if ("rule" in change || "on" in change) Object.assign(job, rescheduled(job));
    return job;
  });
export async function removeJob(id: string) {
  const job = await edit((plan) => {
    const j = jobIn(plan, id);
    plan.jobs = plan.jobs.filter((x) => x !== j);
    return j;
  });
  undoable(`Deleted “${job.title}”`, () => edit((plan) => void plan.jobs.push(job.next && dateOf(job.next)! > new Date() ? job : rescheduled(job))));
  return job;
}
/** Switch the heartbeat on or off, and how often it looks. It is made again if you had removed it. */
export const setHeartbeat = (on: boolean, rule?: string) =>
  edit((plan) => {
    let job = plan.jobs.find((j) => j.kind === "check");
    if (!job) plan.jobs.push((job = heart()));
    Object.assign(job, rescheduled({ ...job, on, rule: rule ?? job.rule }));
    return job;
  });

// ------------------------------------------------------------------ mind maps

export const addMap = (title: string, branches: Branch[] = []) =>
  edit((plan) => {
    const map: MindMap = { id: free(title, plan.maps.map((m) => m.id)), title: wanted(title, "mind map"), branches };
    plan.maps.push(map);
    return map;
  });
export const saveMap = (id: string, title: string, branches: Branch[]) =>
  edit((plan) => {
    const map = plan.maps.find((m) => m.id === id);
    if (!map) throw new Error("That mind map isn't there any more.");
    Object.assign(map, { title: wanted(title, "mind map"), branches });
  });
export async function removeMap(id: string) {
  const map = await edit((plan) => {
    const m = plan.maps.find((x) => x.id === id);
    plan.maps = plan.maps.filter((x) => x !== m);
    return m;
  });
  if (map) undoable(`Deleted the ${map.title} mind map`, () => edit((plan) => void (plan.maps = [...plan.maps.filter((m) => m.id !== map.id), map])));
}

// ------------------------------------------------------------------ notes, in .arcanus/memory

const notePath = (id: string) => {
  if (!/^[^/\\]+\.(?:md|txt)$/i.test(id) || id.startsWith(".")) throw new Error("That isn't one of my notes.");
  return `${MEMORY}/${id}`;
};
/** A note as its file has it: with its links and its comments. */
export const readNote = (id: string) => readFile(notePath(id));
/** Keep a note: a new one without an `id`. Returns its id. */
export async function saveNote(id: string | null, text: string, related: string[] = []) {
  if (!id) return (await remember(text, related)).split("/").pop()!;
  await writeFile(notePath(id), text.endsWith("\n") ? text : `${text}\n`);
  return id;
}
export async function removeNote(id: string) {
  const text = await readNote(id);
  await removeFile(notePath(id));
  if (text !== null) undoable("Deleted a note", () => writeFile(notePath(id), text));
}
