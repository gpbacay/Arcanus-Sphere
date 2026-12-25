// What the team learns from its own work: the loop around the swarm, without a browser. Inspired by MASH (arXiv
// 2611.38998): do the task, trace what went wrong to one cause, change the harness for that cause alone, and keep the
// change only if the work gets better by it. MASH has a large model write the changes and runs thousands of tasks to try
// them. Arcanus has your tasks and a small model, so here:
//   - what went wrong is found by the checks of each run (chat/contract.ts), not by a model;
//   - a change is one line from the list below, never words from a task or a page, so nothing it read can leave an
//     instruction behind;
//   - it is screened from cheap to dear: is it new and for someone on the team (free), did the same thing go wrong twice
//     (free), then a trial on your next tasks, one at a time so it is known what did it. It is kept, or dropped for good.
// It is worked out after the reply, and takes no model. Pure, so lessons.check.ts runs it in Node.
//
// Then "Harnesses That Improve Themselves" (arXiv 2611.22299), whose experiments weigh what to change: rules added to the
// prompt made a model do worse, and code in its harness did what the rules asked for, more so the smaller the model. So
// a lesson is a switch in the swarm's code wherever it can be (CODED), which costs the prompt nothing, and else one short
// "don't". What helps one model can hurt another, so each is learned by the model it is for. A change that makes the
// work slower isn't kept, and one that stops helping is dropped again.

/** Something a run lacked, traced to where it first went missing: in one agent's work (node), between two (edge), or in how
 *  the work was shared out (graph). `role`: whose it was. MASH's D, R, I and M, by name. */
export type Gap = { level: "node" | "edge" | "graph"; role: string; kind: string; decision: string; required: string; received: string; missing: string };
/** One run, as much of it as is learned from. `score`: the share of its checks that held. */
export type RunNote = { at: string; /** Who wrote: "Qwen3-0.6B", or a cloud model's name. */ model: string; /** How long it took. */ ms: number; roles: string[]; gaps: { role: string; kind: string }[]; score: number };
/** A line an agent is told with its part. `before` and `after`: how often it went wrong, out of how many runs. */
export type Lesson = { role: string; kind: string; model: string; state: "trial" | "kept" | "dropped"; at: string; before: [number, number]; after: [number, number]; /** The score of the runs before it, to hold it to. */ score: number; sum: number; /** The time they took, and its own runs in all. */ ms: number; took: number };
export type Book = { runs: RunNote[]; lessons: Lesson[] };
export const noBook = (): Book => ({ runs: [], lessons: [] });

/** What the swarm does differently itself (chat/conversation.ts). Nothing is said of it to the agent. */
export const CODED = new Set(["not-found", "cut", "echo"]);
/** What is done about each thing that goes wrong: by the swarm, or told the agent. */
export const LINES: Record<string, string> = {
  "not-found": "Each item the task names is looked up by itself, from the start.",
  cut: "It has more room to write, so its code isn't cut off.",
  echo: "It is handed only the newest notes, so there is less to say over.",
  "no-code": "Don't give code outside one fenced code block.",
  broken: "Don't leave a bracket open or a name undeclared.",
  uncovered: "Don't leave out any item the task names.",
  dropped: "Don't leave out what you found about an item the task names.",
  lost: "Don't put anything before what the task names.",
  unbacked: "Don't give a figure that isn't in your notes.",
  "no-steps": "Don't write the plan as prose: number its steps.",
  "no-table": "Don't give the comparison as prose: make a Markdown table.",
  "no-sources": "Don't give a fact without its site.",
  "too-long": "Don't go over the length the task gives.",
  refused: "Don't say what you can't do: do the part you can.",
};

const RUNS = 60, LOOK_BACK = 12; // runs kept, and how many of them say how often something goes wrong
const TWICE = 2; // the same thing, wrong this often, is no accident
const TRIAL = 4; // runs a change is tried for
const PER_AGENT = 3; // lines an agent is told: every one is read before each reply
const SLOWER = 1.5; // times as long, and a change isn't worth it

const same = (a: { role: string; kind: string }, b: { role: string; kind: string }) => a.role === b.role && a.kind === b.kind;
const mean = (all: number[]) => (all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0);

/** What an agent learned with a `model`, kept or on trial. With none named, with any of them. */
export const toldTo = (book: Book, role: string, model?: string): Lesson[] => book.lessons.filter((l) => l.role === role && l.state !== "dropped" && LINES[l.kind] && (!model || l.model === model)).slice(model ? -PER_AGENT : 0);

/** The book after a run: the change on trial is judged by it, and when none is on trial, the next one may start. */
export function learned(book: Book, run: RunNote, team: string[]): Book {
  const runs = [...book.runs, run].slice(-RUNS);
  const lessons = book.lessons.map((l) => ({ ...l }));
  // Its own model's alone, from here on: what goes wrong with one says nothing of another.
  const mine = lessons.filter((l) => l.model === run.model);
  const trial = mine.find((l) => l.state === "trial");
  if (trial && !team.includes(trial.role)) trial.state = "dropped"; // no longer on the team
  else if (trial && run.roles.includes(trial.role)) {
    trial.after = [trial.after[0] + (run.gaps.some((g) => same(g, trial)) ? 1 : 0), trial.after[1] + 1];
    trial.sum += run.score;
    trial.took += run.ms;
    const [wrong, of] = trial.after;
    // Wrong again the first two times: it doesn't help, and more of your tasks needn't be spent on it.
    if (wrong === of && of >= 2) trial.state = "dropped";
    // Better at what it is for, and no worse at the rest.
    else if (of >= TRIAL) trial.state = wrong / of < trial.before[0] / trial.before[1] && trial.sum / of >= trial.score - 0.05 && trial.took / of <= trial.ms * SLOWER ? "kept" : "dropped";
  }
  // Kept once isn't kept for good: tasks change, and a line that no longer helps is only more to read.
  for (const l of mine) {
    const since = runs.filter((r) => r.model === l.model && r.at > l.at && r.roles.includes(l.role)).slice(-6);
    if (l.state === "kept" && since.filter((r) => r.gaps.some((g) => same(g, l))).length >= 3) l.state = "dropped";
  }
  // One change at a time: with two, there is no telling which of them did it.
  if (!mine.some((l) => l.state === "trial")) {
    const recent = runs.filter((r) => r.model === run.model).slice(-LOOK_BACK);
    const wrong = new Map<string, { role: string; kind: string; times: number }>();
    for (const r of recent) for (const key of new Set(r.gaps.map((g) => `${g.role} ${g.kind}`))) {
      const [role, kind] = key.split(" ");
      wrong.set(key, { role, kind, times: (wrong.get(key)?.times ?? 0) + 1 });
    }
    const next = [...wrong.values()]
      .filter((w) => w.times >= TWICE && LINES[w.kind] && team.includes(w.role) && !mine.some((l) => same(l, w)) && mine.filter((l) => l.role === w.role && l.state === "kept").length < PER_AGENT)
      .sort((a, b) => b.times - a.times)[0];
    if (next) {
      const its = recent.filter((r) => r.roles.includes(next.role));
      lessons.push({ role: next.role, kind: next.kind, model: run.model, state: "trial", at: run.at, before: [next.times, its.length], after: [0, 0], score: mean(its.map((r) => r.score)), sum: 0, ms: mean(its.map((r) => r.ms)), took: 0 });
    }
  }
  return { runs, lessons };
}

/** Forget a line, so the agent isn't told it, nor tried with it again. */
export const forgotten = (book: Book, role: string, kind: string): Book => ({ ...book, lessons: book.lessons.map((l) => (same(l, { role, kind }) ? { ...l, state: "dropped" as const } : l)) });
/** An agent renamed keeps what it learned. */
export const renamedIn = (book: Book, was: string, now: string): Book => {
  const to = <T extends { role: string }>(x: T): T => (x.role === was ? { ...x, role: now } : x);
  return { runs: book.runs.map((r) => ({ ...r, roles: r.roles.map((x) => (x === was ? now : x)), gaps: r.gaps.map(to) })), lessons: book.lessons.map(to) };
};

/** How a lesson came to be, in words: "With Qwen3-0.6B, it went wrong in 3 of 5 runs. On trial: 1 of 2 so far." */
export function sayLesson({ state, before, after, model }: Lesson): string {
  const was = `With ${model}, it went wrong in ${before[0]} of ${before[1]} runs`;
  if (state === "trial") return after[1] ? `${was}. On trial: ${after[0]} of ${after[1]} so far.` : `${was}. On trial from the next one.`;
  return `${was}, and in ${after[0]} of ${after[1]} once told this.`;
}

/** The book read back from its file, checked field by field: it is yours to edit. */
export function asBook(data: unknown): Book {
  const d = (data ?? {}) as { runs?: unknown; lessons?: unknown };
  const text = (v: unknown) => (typeof v === "string" && v.length < 80 ? v : "");
  const time = (v: unknown) => (typeof v === "number" && v >= 0 && Number.isFinite(v) ? v : 0);
  const share = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : 0);
  const pair = (v: unknown): [number, number] => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0) ? [v[0], v[1]] : [0, 0]);
  const gapsOf = (v: unknown) => (Array.isArray(v) ? v : []).flatMap((g) => (text(g?.role) && text(g?.kind) ? [{ role: text(g.role), kind: text(g.kind) }] : []));
  return {
    runs: (Array.isArray(d.runs) ? d.runs : []).slice(-RUNS).flatMap((r) => (r && typeof r === "object" ? [{ at: text(r.at), model: text(r.model), ms: time(r.ms), roles: (Array.isArray(r.roles) ? r.roles : []).map(text).filter(Boolean), gaps: gapsOf(r.gaps), score: share(r.score) }] : [])),
    lessons: (Array.isArray(d.lessons) ? d.lessons : []).flatMap((l) =>
      // Only lines of the list above: a file can't put words of its own in an agent's part.
      l && text(l.role) && Object.hasOwn(LINES, String(l.kind)) && ["trial", "kept", "dropped"].includes(l.state)
        ? [{ role: text(l.role), kind: String(l.kind), model: text(l.model), state: l.state as Lesson["state"], at: text(l.at), before: pair(l.before), after: pair(l.after), score: share(l.score), sum: time(l.sum), ms: time(l.ms), took: time(l.took) }]
        : [],
    ),
  };
}
