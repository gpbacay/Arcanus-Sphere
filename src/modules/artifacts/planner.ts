// The Planner Engine's own bridge: the "plan" topic it draws from, and the "planner.*" calls it makes. Only the
// Planner gets them (bridge.ts checks the artifact's name), because a job added here acts as you would in the chat: it
// is a message Arcanus answers by itself, later. A page Arcanus or you made must not be able to leave one behind.
// What the artifact sends is checked here, field by field: its frame is sealed, and its file is yours to edit.
import { AGENT_TOOLS } from "@/modules/harness";
import { MAP, showPlace, trip } from "@/modules/location";
import { AGENTS_FILE, agenda, automations, asBranches, asChange, dateOf, draftPlan, forgetLesson, freshIdeas, ideaOf, jobSlots, judged, keepDraft, lessonBook, LINES, linkTo, momentOf, moveAgent, nextAt, parseWhen, planner, plannerChat, plans, readAgent, readAutomations, removeAgent, repeats, runJob, saveAgent, sayLesson, sayRule, session, setSwarmAuto, swarmAuto, taskKey, team, toldTo, validRule, writing, type JobKind } from "@/modules/planner";
import { engine, runSearch } from "@/modules/search";
import { browser, go, SEARCH } from "@/modules/web";
import { ide, openFile, openNote, scripts, shortPath, workspace } from "@/modules/workspace";
import { online } from "@/shared/net";
import { CHAT, chatLine, GRAPH, openArtifact, openPane } from "@/shared/pane";
import { power } from "@/shared/power";

const text = (value: unknown, max = 200) => String(value ?? "").trim().slice(0, max);
const optional = (value: unknown, max = 200) => (typeof value === "string" && value.trim() ? text(value, max) : undefined);

/** What the Planner draws: everything on it, with every rule in words. */
export function planTopic() {
  const { ready, error, boards, maps, jobs, notes, running, draft, drafting, notice, undo, show, ideas } = planner.state;
  const rules = new Set([...jobs.map((j) => j.rule), ...boards.flatMap((b) => b.columns.flatMap((c) => c.tasks.flatMap((t) => t.every ?? [])))]);
  return {
    ready, error, maps, jobs, notes, running, draft, drafting, notice, undo, show,
    boards: boards.map(({ id, title, columns }) => ({ id, title, columns: columns.map(({ name, tasks }) => ({ name, tasks })) })),
    calendar: plans.CALENDAR,
    ideas: Object.fromEntries(Object.entries(ideas).map(([place, list]) => [place, list.map(({ id, title, due, day, time, why }) => ({ id, title, due, day, time, why }))])),
    said: Object.fromEntries([...rules].map((r) => [r, sayRule(r)])),
    notify: typeof Notification === "undefined" ? "unsupported" : Notification.permission,
  };
}
export const planStores = [planner];

/** The team, for the Automations tab: the agents in AGENTS.md and their sessions. `auto`: the chat puts them on a heavy task
 *  by itself. Apart from the plan, which is far larger, as this one is sent again and again while an agent writes. */
export const teamTopic = () => {
  const { agents, book } = team.state;
  if (!book && workspace.state.agents.length) void lessonBook(); // read once, then kept up to date by each run
  return {
    agents,
    on: power.state.on,
    auto: swarmAuto(),
    file: AGENTS_FILE,
    /** `learned`: what each is told because of how its earlier work went (planner lessons.ts). */
    roles: workspace.state.agents.map(({ name, description, beside, uses }) => ({
      name,
      description,
      beside: beside ?? false,
      uses: uses ?? [],
      learned: book ? toldTo(book, name).map((l) => ({ kind: l.kind, line: LINES[l.kind], trial: l.state === "trial", why: sayLesson(l) })) : [],
    })),
  };
};
export const teamStores = [team, workspace, power];

/** What the agents are on, and were on. Those of before are read when the tab first asks. `key`: the same for the runs of one
 *  task, which the tab shows as one. */
export const automationsTopic = () => {
  if (!automations.state.ready) void readAutomations();
  return { ...automations.state, all: automations.state.all.map((a) => ({ ...a, key: taskKey(a.task) || a.id })) };
};
export const automationsStores = [automations, workspace]; // tried again once there is a workspace to read them from
/** The session open in the tab, and what is being written in it. */
export const sessionTopic = () => session.state;
export const sessionStores = [session];
export const writingTopic = () => writing.state;
export const writingStores = [writing];

/** A time typed in words ("every weekday at 9", "friday 3pm", or cron), read, said back, and its next three times. */
function when(said: unknown) {
  const read = parseWhen(text(said));
  if (!read) return null;
  const rule = read.allDay ? `${read.rule}T09:00` : read.rule; // a job on a day runs at nine
  const next: string[] = [];
  for (let at = nextAt(rule, new Date()); at && next.length < (repeats(rule) ? 3 : 1); at = nextAt(rule, at)) next.push(at.toISOString());
  return { rule, said: sayRule(rule), next, rest: read.rest };
}

const KINDS: JobKind[] = ["remind", "ask", "script", "check"];
function job(data: unknown) {
  const d = (data ?? {}) as Record<string, unknown>;
  const kind = KINDS.find((k) => k === d.kind);
  const rule = text(d.rule, 120);
  if (d.rule !== undefined && !validRule(rule)) throw new Error("I can't read that time. Try “every weekday at 9” or “friday at 3pm”.");
  return { ...(optional(d.title) ? { title: text(d.title, 80) } : {}), ...(kind ? { kind } : {}), ...(typeof d.what === "string" ? { what: text(d.what, 2000) } : {}), ...(d.rule !== undefined ? { rule } : {}), ...(typeof d.on === "boolean" ? { on: d.on } : {}) };
}

/** Open what a task, a note or a job points at, in the artifact or pane it belongs to. */
async function open(data: unknown) {
  const { kind, value: raw } = (data ?? {}) as { kind?: string; value?: unknown };
  const value = text(raw, 500);
  if (!value) return;
  switch (kind) {
    case "file": {
      const link = value.match(/^\[\[([^\]|]+)(?:\|[^\]]*)?\]\]$/)?.[1];
      return link ? openNote(link, `${plans.DIR}/tasks.md`) : openFile(value).then(() => undefined);
    }
    case "graph":
      // The Graph Engine faces and lights the file that is open.
      await openFile(value);
      return openArtifact(GRAPH);
    case "web": {
      if (!/^https?:\/\//i.test(value)) throw new Error(`${value} isn't a web address.`);
      openArtifact(SEARCH);
      return void go(value).catch(() => undefined); // its error shows in the search engine
    }
    case "search":
      openArtifact(SEARCH);
      engine.set({ query: value });
      return void runSearch();
    case "place": {
      openArtifact(MAP);
      if (!(await showPlace(value))) throw new Error(`I couldn't find a place called ${value}${online() ? "" : " in the cities I keep offline"}.`);
      return;
    }
    case "chat":
      if (!plannerChat.open(value)) throw new Error("That conversation was deleted.");
      return;
    case "ask":
      openPane(CHAT);
      return void chatLine.send(value);
    default:
      throw new Error("I can't open that from the Planner.");
  }
}

/** The suggestion that was in the field, if it was one of Arcanus's. */
const idea = (id: unknown, place: unknown) => planner.state.ideas[text(place)]?.find((i) => i.id === id);

/** Text and a time in one line, as you would say it: "Call Ana friday 3pm" is a task called "Call Ana", due then. `idea`:
 *  the suggestion you saw as you wrote it. Adding that or something else is what the next ones are learned from. */
async function quick(line: unknown, to: unknown) {
  const { board, column, event, day, idea: seen } = (to ?? {}) as { board?: string; column?: string; event?: boolean; day?: string; idea?: string };
  const said = text(line, 300);
  if (!said) throw new Error("Write what it is first.");
  const read = parseWhen(said, new Date(), { lengths: true });
  const title = (read?.rest || said).replace(/\s+(?:on|at|by|for|due|from)$/i, "");
  // A day picked on the calendar is the day, and an hour typed is its hour.
  const picked = day && dateOf(day) ? day.slice(0, 10) : undefined;
  const timed = read ? plans.timing(read) : {};
  if (picked && read && !read.dated && !repeats(read.rule) && timed.due) timed.due = `${picked}${timed.due.slice(10)}`;
  const shown = idea(seen, event === true ? plans.CALENDAR : board);
  const { task } = await plans.addTask({ title, ...(read ? timed : picked ? { due: day } : {}), board: optional(board), column: optional(column) }, event === true);
  if (shown) void plans.learn((habits) => judged(habits, shown, ideaOf(title) === shown.id ? "taken" : "passed", momentOf(new Date())));
  return task.id;
}

/** An agent as the form sends it. What is wrong with it (no name, one that is taken) is said by withAgent. */
function agent(data: unknown) {
  const d = (data ?? {}) as Record<string, unknown>;
  const uses = Array.isArray(d.uses) ? d.uses : [];
  return { name: text(d.name, 40), description: text(d.description, 300), instructions: text(d.instructions, 6000), beside: d.beside === true, uses: AGENT_TOOLS.filter((tool) => uses.includes(tool)) };
}

type Call = (...args: never[]) => unknown;

/**
 * `onGesture`: the call runs only right after a press or a key in the Planner. It holds for whatever acts by itself
 * later, reaches out, or removes something. Moving a card and saving what you type don't wait for one: a drag, or a
 * save a moment after the last key, can come after the browser stops counting it as a press.
 */
export const plannerCalls = (onGesture: <A extends unknown[], R>(fn: (...args: A) => R) => (...args: A) => R): Record<string, Call> => ({
  "planner.quick": quick,
  "planner.when": when,
  /** You are about to add something: work out what to suggest now, not at the next look. */
  "planner.ideas": () => freshIdeas(),
  "planner.idea.skip": (id: string, place: string) => {
    const shown = idea(id, place);
    if (shown) return plans.learn((habits) => judged(habits, shown, "dismissed", momentOf(new Date())));
  },
  "planner.agenda": (from: string, to: string) => {
    const [a, b] = [dateOf(text(from)), dateOf(text(to))];
    if (!a || !b || b.getTime() - a.getTime() > 62 * 86_400_000) throw new Error("That isn't a stretch of days.");
    return { slots: agenda(planner.state.boards, a, b), jobs: jobSlots(planner.state.jobs, a, b) };
  },
  /** What is open elsewhere in Arcanus, to link to a task or a note. */
  "planner.here": () => {
    const view = browser.state.view;
    const file = ide.state.focus ? ide.state.activeRight : ide.state.active;
    const page = view?.kind === "page" && /^https?:/.test(view.page.url) ? { title: view.page.title, value: view.page.url } : null;
    return { page, file: file ? { title: shortPath(file), value: linkTo(file) } : null, place: trip.state.current?.to.name ?? null };
  },
  "planner.scripts": async () => (await scripts()).map((s) => ({ name: s.name, description: s.description })),
  "planner.open": onGesture(open),
  "planner.undo": () => plans.undo(),

  "planner.task.set": (id: string, change: unknown) => plans.setTask(text(id), asChange(change)).then(() => undefined),
  "planner.task.move": (id: string, column: string, before?: string, board?: string) => plans.moveTask(text(id), text(column), optional(before), optional(board)),
  "planner.task.remove": onGesture((id: string) => plans.removeTask(text(id)).then(() => undefined)),

  "planner.board.add": onGesture((title: string, tasks?: unknown) => plans.addBoard(text(title, 80), (Array.isArray(tasks) ? tasks : []).slice(0, 100).map((t) => text(t)).filter(Boolean)).then((b) => b.id)),
  "planner.board.rename": (id: string, title: string) => plans.renameBoard(text(id), text(title, 80)),
  "planner.board.remove": onGesture((id: string) => plans.removeBoard(text(id))),
  "planner.column.add": (board: string, name: string) => plans.addColumn(text(board), text(name, 80)),
  "planner.column.rename": (board: string, from: string, to: string) => plans.renameColumn(text(board), text(from, 200), text(to, 80)),
  "planner.column.remove": onGesture((board: string, name: string) => plans.removeColumn(text(board), text(name, 200))),

  "planner.job.add": onGesture((data: unknown) => {
    const { title, kind, what, rule } = job(data);
    if (!kind || !rule || (!what && kind !== "check")) throw new Error("A job needs something to do and a time.");
    return plans.addJob({ title: title ?? what!.slice(0, 80), kind, what: what ?? "", rule }).then((j) => j.id);
  }),
  "planner.job.set": onGesture((id: string, change: unknown) => plans.setJob(text(id), job(change)).then(() => undefined)),
  "planner.job.remove": onGesture((id: string) => plans.removeJob(text(id)).then(() => undefined)),
  "planner.job.run": onGesture((id: string) => runJob(text(id))),

  "planner.team.run": onGesture((task: string, chosen?: unknown, anew?: boolean) => {
    const said = text(task, 1900);
    if (!said) throw new Error("Write what the agents should do first.");
    const names = (Array.isArray(chosen) ? chosen : []).filter((name) => workspace.state.agents.some((a) => a.name === name));
    return plannerChat.runTeam(said, names.length ? names : undefined, anew === true);
  }),
  "planner.team.stop": onGesture((id: string) => plannerChat.stopTeam(text(id))),
  "planner.team.remove": onGesture((id: string, runs?: boolean) => plannerChat.removeAutomation(text(id), runs === true)),
  "planner.session.start": onGesture((role: string) => {
    const known = workspace.state.agents.find((a) => a.name === role);
    if (!known) throw new Error("That agent isn't on the team any more.");
    return plannerChat.startAgent(known.name);
  }),
  // Not a press of yours: the one that was open is shown again when the tab comes back.
  "planner.session.show": (id: string, to?: string) => plannerChat.watch(text(id), text(to)),
  "planner.session.send": onGesture((id: string, said: string) => plannerChat.sendTo(text(id), text(said, 2000))),
  "planner.session.unsend": onGesture((id: string) => plannerChat.unsend(text(id))),
  "planner.session.stop": onGesture((id: string) => plannerChat.stopIn(text(id))),
  "planner.session.remove": onGesture((id: string) => plannerChat.removeSession(text(id))),
  "planner.team.auto": onGesture((on: boolean) => setSwarmAuto(on === true)),
  "planner.agent.read": (name: string) => readAgent(text(name)),
  // What an agent is told is what the model will do for you later, by itself too: only ever by your own hand.
  "planner.agent.save": onGesture((was: string | null, data: unknown) => saveAgent(was ? text(was) : null, agent(data))),
  "planner.agent.remove": onGesture((name: string) => removeAgent(text(name))),
  "planner.agent.forget": onGesture((name: string, kind: string) => forgetLesson(text(name), text(kind, 40)).then(() => undefined)),
  "planner.agent.move": onGesture((name: string, by: number) => moveAgent(text(name), Number(by) < 0 ? -1 : 1)),

  "planner.draft": onGesture((goal: string) => draftPlan(text(goal, 300)).then(({ reply }) => (planner.state.draft ? null : reply))),
  "planner.draft.keep": onGesture((steps: unknown, board?: string) => keepDraft((Array.isArray(steps) ? steps : []).slice(0, 20).map((s) => text(s)).filter(Boolean), optional(board)).then((b) => b.id)),
  "planner.draft.drop": () => planner.set({ draft: null }),

  "planner.note.read": (id: string) => plans.readNote(text(id)),
  "planner.note.save": (id: string | null, body: string) => plans.saveNote(id ? text(id) : null, String(body ?? "").slice(0, 100_000)),
  "planner.note.remove": onGesture((id: string) => plans.removeNote(text(id))),
  "planner.map.add": onGesture((title: string, branches?: unknown) => plans.addMap(text(title, 80), asBranches(branches)).then((m) => m.id)),
  "planner.map.save": (id: string, title: string, branches: unknown) => plans.saveMap(text(id), text(title, 80), asBranches(branches)),
  "planner.map.remove": onGesture((id: string) => plans.removeMap(text(id))),

  /** Ask the browser to let Arcanus show a reminder while its tab is behind others. */
  "planner.notify": onGesture(async () => {
    if (typeof Notification === "undefined") throw new Error("This browser shows no notifications.");
    const said = await Notification.requestPermission();
    planner.set({}); // the topic carries what you answered
    return said;
  }),
});
