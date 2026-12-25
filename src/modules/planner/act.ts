// What Arcanus does with a planner command from the chat (command.ts), and what it says it did. Done here, not by the
// language model, so a reminder is really set and the time said back is the one that was read. The model's one part is
// drafting a plan's steps, and those are added only once you say so.
import { llm, writerLabel } from "@/modules/llm";
import { trip } from "@/modules/location";
import { browser } from "@/modules/web";
import type { AgentTool } from "@/modules/harness";
import { ide, scripts, workspace } from "@/modules/workspace";
import { boardCard, daysCard, jobCard, jobsCard, taskCard, tasksCard, type PlanCard } from "./card";
import { chat } from "./clock";
import { awaitAnswer, awaitDraft, plannerAsked, plannerMovedOn, type PlannerCommand, type PlannerEvent } from "./command";
import { agenda, asBranches, everyTask, findTasks, jobSlots, late, saySlots, steps, taskIn, type Board, type Branch, type Found, type Task } from "./plan";
import { addBoard, addJob, addMap, addTask, boardPath, CALENDAR, DIR, finishTask, load, mapPath, moveTask, planner, removeJob, removeTask, saveMap, saveNote, setHeartbeat, setJob, setTask, showPlanner, timing } from "./store";
import { readAgent, removeAgent, saveAgent, AGENTS_FILE } from "./team";
import { atHour, dateOf, dayOf, momentOf, nextAt, repeats, sayDay, sayRule, sayTime, type When } from "./when";

export type Done = { label: string; reply: string; results?: string[]; /** Who did it, when it wasn't the planner alone. */ by?: string; /** What it was about, under the reply, and the way to it in the Planner. */ card?: PlanCard };

const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const quoted = (title: string) => `“${title}”`;
const boards = () => planner.state.boards.filter((b) => b.id !== CALENDAR);
const sayDue = (task: Pick<Task, "due" | "every">) => (task.every ? `${sayRule(task.every)}, next ${sayRule(task.due!)}` : task.due ? sayRule(task.due) : "");
/** "for tomorrow at 3:00 PM", "every weekday at 9:00 AM": a rule after what it is for. */
const sayFor = (rule: string) => (repeats(rule) ? sayRule(rule) : /^(?:today|tomorrow|yesterday)/.test(sayRule(rule)) ? sayRule(rule) : `on ${sayRule(rule)}`);

/** What an agent told only what it does will need: the search engine to look things up, the File System to keep code. */
const toolsFor = (about: string): AgentTool[] => [
  ...(/\b(?:search|research|look(?:s|ing)? up|web|internet|online|news|latest|sources?)\b/i.test(about) ? (["web"] as const) : []),
  ...(/\b(?:codes?|coding|scripts?|programs?|functions?|components?|unit tests?)\b/i.test(about) ? (["files"] as const) : []),
];
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/[.!\s]+$/, "")}.`;

const shownTeam = (card: PlanCard) => {
  showPlanner("automations");
  return card;
};

/** "add an agent called tester that writes unit tests": who is on the team, changed as the Automations tab changes it. */
async function manageAgents({ act, name, about }: Extract<PlannerCommand, { kind: "agent" }>): Promise<Done> {
  const { agents } = workspace.state;
  const card = (title: string, note: string): PlanCard => ({ view: "automations", title, note });
  const everyone = agents.map((a) => a.name).join(", ");
  if (act === "list")
    return agents.length
      ? { label: "Looked at my team", reply: `I have ${plural(agents.length, "agent")}:\n\n${agents.map((a) => `- **${a.name}**: ${a.description}`).join("\n")}\n\nThey work together when a task is heavy, or when you ask for them.`, results: [AGENTS_FILE], card: card("My agents", everyone) }
      : { label: "Looked at my team", reply: "There is no one on my team yet. Say “add an agent called tester that writes unit tests”." };
  if (act === "add") {
    if (!name) return { label: "Asked its name", reply: `What should I call it? Say “add an agent called … that ${about}”.` };
    if (!about) return { label: "Asked what it does", reply: `What should the ${name} do? Say “add an agent called ${name} that …”.` };
    const added = await saveAgent(null, { name, description: sentence(about), instructions: "", uses: toolsFor(about) });
    return { label: "Put an agent on my team", reply: `Added the ${added} to my team: ${sentence(about)} You can change its instructions in Automations.`, results: [AGENTS_FILE], card: shownTeam(card(added, sentence(about))) };
  }
  const was = await readAgent(name);
  if (!was) return { label: "Not on my team", reply: `There's no ${name} on my team.${everyone ? ` I have ${everyone}.` : ""}` };
  if (act === "remove") {
    await removeAgent(was.name);
    return { label: "Took an agent off my team", reply: `Took the ${was.name} off my team. The Planner can still undo it.`, results: [AGENTS_FILE], card: shownTeam(card("My agents", agents.filter((a) => a.name !== was.name).map((a) => a.name).join(", "))) };
  }
  // "tell it to always …" is one more instruction; "change it to …" is a new job.
  const next = act === "rename" ? { ...was, name: about } : act === "tell" ? { ...was, instructions: [was.instructions, sentence(about)].filter(Boolean).join("\n") } : { ...was, description: sentence(about), instructions: "", uses: toolsFor(about) };
  const now = await saveAgent(was.name, next);
  const reply = act === "rename" ? `The ${was.name} is called ${now} now.` : act === "tell" ? `Told the ${now}: ${sentence(about)}` : `The ${now} does this now: ${sentence(about)}`;
  return { label: "Changed an agent on my team", reply: `${reply} The Planner can still undo it.`, results: [AGENTS_FILE], card: shownTeam(card(now, next.description)) };
}
/** What "this page", "this place", "this file" or "this chat" in a task points at, as a link or place kept with it. */
function pointedAt(text: string): Partial<Task> {
  const said = (thing: string) => new RegExp(`\\b(?:this|the open|the current) (?:${thing})\\b`, "i").test(text);
  const view = browser.state.view;
  const file = ide.state.focus ? ide.state.activeRight : ide.state.active;
  const place = trip.state.current?.to.name;
  const links = [
    ...(said("page|site|article|link|website") && view?.kind === "page" && /^https?:/.test(view.page.url) ? [view.page.url] : []),
    ...(said("file|note|document") && file ? [linkTo(file)] : []),
  ];
  return { ...(links.length ? { links } : {}), ...(said("place|location|address") && place ? { place } : {}) };
}
/** A file as a [[link]] the Graph Engine follows: from .arcanus down, without ".md". */
export const linkTo = (path: string) => `[[${path.replace(/^\.arcanus\//, "").replace(/\.md$/i, "")}]]`;

const byName = <T extends { title: string }>(all: T[], said: string) => {
  const want = said.toLowerCase();
  return all.find((x) => x.title.toLowerCase() === want) ?? all.find((x) => x.title.toLowerCase().includes(want)) ?? all.find((x) => want.includes(x.title.toLowerCase()));
};

/** The one task a phrase means, or what to say when it means none or several. */
function theTask(said: string): Found | string {
  const found = findTasks(planner.state.boards, said);
  const open = found.filter((f) => !f.task.done);
  const fit = open.length ? open : found;
  if (!fit.length) return `I have no task or appointment called ${quoted(said)}. Say “what are my tasks” and I'll list them.`;
  if (fit.length > 1) return `${quoted(said)} could be ${fit.slice(0, 4).map((f) => quoted(f.task.title)).join(" or ")}. Which one?`;
  return fit[0];
}

/** The card for a task as it is now. One kept on the calendar is shown there, whatever `view` says. */
const cardOf = (id: string, view: "calendar" | "board" = "calendar") => {
  const found = taskIn(planner.state.boards, id);
  return found && taskCard(found, found.board.id === CALENDAR ? "calendar" : view);
};
/** The Planner goes where the card leads, behind the chat unless `front`. */
const shown = (card: PlanCard | undefined, front = false) => {
  if (card) showPlanner(card.view, card, front);
  return card;
};

const where = (f: { board: Board }) => (f.board.id === CALENDAR ? "your calendar" : `the ${f.board.title} board`);

async function addReminder(what: string, when: When): Promise<Done> {
  // An alarm, and anything more often than daily, only has to be said: it is a job, not something to tick off.
  if (/^every \d+[mh]/.test(when.rule) || /^(?:Alarm|Time to wake up)$/.test(what)) {
    const job = await addJob({ title: what, kind: "remind", what, rule: when.allDay ? `${when.rule}T09:00` : when.rule });
    return { label: "Set a reminder", reply: `I'll ${what === "Alarm" ? "sound your alarm" : what === "Time to wake up" ? "wake you" : `remind you: ${quoted(what)}`} ${repeats(job.rule) ? sayRule(job.rule) : sayFor(job.next!)}. Keep me open in a tab so I can.`, results: [`${what} · ${sayRule(job.rule)}`], card: jobCard(job) };
  }
  const { task, board } = await addTask({ title: what, ...timing(when, { hour: true }), ...pointedAt(what), chat: chat.here() || undefined });
  return { label: "Set a reminder", reply: `I'll remind you: ${quoted(what)}, ${sayDue(task)}. It's on ${where({ board })} too.`, results: [boardPath(board.id)], card: cardOf(task.id) };
}

/** The language model drafts the steps of a plan. They wait for your yes. */
export async function draftPlan(goal: string, guard: () => void = () => undefined): Promise<Done> {
  planner.set({ drafting: goal, draft: null });
  const stop = new AbortController();
  try {
    const written = await llm.generate(
      [
        { role: "system", content: "You break a goal into short, concrete steps. Write only a numbered list of 4 to 7 steps. Each step is one line that starts with a verb. No introduction, no explanation." },
        { role: "user", content: "Goal: a birthday party for my son" },
        { role: "assistant", content: "1. Pick a date and a place\n2. Write the guest list\n3. Send the invitations\n4. Order the cake\n5. Buy the decorations\n6. Set up the room on the day" },
        { role: "user", content: `Goal: ${goal}` },
      ],
      () => {
        try {
          guard();
        } catch {
          stop.abort(); // you stopped it: the model is free for what comes next
        }
      },
      { maxNewTokens: 160, signal: stop.signal },
    );
    guard();
    const drafted = steps(written.text);
    // A list copied from the example, or none at all, isn't a plan for this.
    const own = drafted.filter((s) => !/^(?:pick a date and a place|write the guest list|send the invitations|order the cake|buy the decorations|set up the room on the day)$/i.test(s) || /party|birthday/i.test(goal));
    const by = writerLabel();
    if (own.length < 2) return { label: "No plan came of it", reply: `I tried to break ${quoted(goal)} into steps, but ${by} didn't write a usable list. Tell me the steps and I'll put them on a board: “add a task to …”.` };
    planner.set({ draft: { goal, steps: own, by } });
    const card = shown({ view: "board", title: goal, note: `${own.length} steps drafted, none added yet` });
    awaitDraft();
    return {
      label: "Drafted a plan",
      by: `${by} wrote the steps, and my planner keeps them until you answer`,
      reply: `Here's a draft for ${quoted(goal)}, written by ${by}:\n\n${own.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nNothing is added yet. Shall I put these on a board of their own?`,
      results: own,
      card,
    };
  } finally {
    planner.set({ drafting: "" });
  }
}

/** Put a draft's steps on a new board, or on `to`. */
export async function keepDraft(chosen: string[], to?: string) {
  const draft = planner.state.draft;
  if (!draft) throw new Error("There is no draft waiting.");
  planner.set({ draft: null });
  if (!to) return addBoard(draft.goal, chosen);
  for (const title of chosen) await addTask({ title, board: to });
  return planner.state.boards.find((b) => b.id === to)!;
}

/** What to do now, in order: what is late, then the highest priority, then what is due soonest. */
const next = () =>
  everyTask(boards())
    .filter((f) => !f.task.done)
    .sort((a, b) => Number(late(b.task)) - Number(late(a.task)) || Number(b.task.priority === "high") - Number(a.task.priority === "high") || (a.task.due ?? "9").localeCompare(b.task.due ?? "9") || Number(a.task.priority === "low") - Number(b.task.priority === "low"));

const start = (day: string) => dateOf(day)!;
const plus = (d: Date, days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);

/** What a stretch of days holds, said: appointments and tasks, then what Arcanus does by itself. `front`: asked to be shown it. */
function onThe(from: string, days: number, label: string, front: boolean): Done {
  const now = new Date();
  const a = start(from), b = plus(a, days);
  const slots = agenda(planner.state.boards, a, b).filter((s) => !s.done);
  const mine = jobSlots(planner.state.jobs, a, b);
  const when = label || sayDay(a, now);
  const named = label ? when : /^(?:today|tomorrow|yesterday)$/.test(when) ? when : `on ${when}`;
  const over = from <= dayOf(now) ? everyTask(boards()).filter((f) => late(f.task, now) && f.task.due! < dayOf(now)) : [];
  const said = [
    slots.length ? `${named[0].toUpperCase()}${named.slice(1)} you have ${plural(slots.length, "thing")}: ${saySlots(slots, now, days > 1)}.` : `You have nothing planned ${named}.`,
    mine.length ? `I'll run ${saySlots(mine, now, days > 1)}.` : "",
    over.length ? `${plural(over.length, "task")} ${over.length === 1 ? "is" : "are"} overdue: ${over.slice(0, 4).map((f) => f.task.title).join(", ")}${over.length > 4 ? " and more" : ""}.` : "",
  ];
  // Today with room in it: what could fill it.
  const spare = from === dayOf(now) && slots.length < 4 ? next().filter((f) => !f.task.due).slice(0, 3) : [];
  if (spare.length) said.push(`Without a date yet: ${spare.map((f) => f.task.title).join(", ")}.`);
  return { label: "Looked at your planner", reply: said.filter(Boolean).join(" "), results: slots.slice(0, 8).map((s) => `${s.title} · ${sayRule(s.at)}`), card: shown(daysCard(from, days, slots), front) };
}

/** Ask when `c` is. A bare "10pm" answers it (command.ts). */
function askTime(c: Parameters<typeof awaitAnswer>[1], what: string): Done {
  awaitAnswer("time", c);
  return { label: "Needs a time", reply: `When? Tell me the time, like “10pm” or “tomorrow at 3pm”, and I'll ${what}.` };
}

const sayMinutes = (n: number) => (n % 1440 === 0 ? plural(n / 1440, "day") : n % 60 === 0 ? plural(n / 60, "hour") : plural(n, "minute"));

/** Remind of an appointment `nudge` minutes before it, and say when that is. */
async function remindBefore(task: Task, nudge: number): Promise<string> {
  const now = new Date();
  const at = dateOf(task.due!)!;
  if (task.due!.length <= 10) {
    // A whole day has no hour to count from: a reminder of its own, at nine, that many days before.
    const morning = [Math.floor(nudge / 1440), 0].map((days) => new Date(at.getFullYear(), at.getMonth(), at.getDate() - days, 9)).find((d) => d > now);
    if (!morning) return "";
    await addJob({ title: task.title, kind: "remind", what: `${task.title} is ${dayOf(morning) === dayOf(at) ? "today" : `on ${sayRule(dayOf(at))}`}`.replace(/on (today|tomorrow)/, "$1"), rule: momentOf(morning) });
    return ` I'll remind you ${sayRule(momentOf(morning))}. Keep me open in a tab so I can.`;
  }
  const lead = task.every || at.getTime() - nudge * 60_000 > now.getTime() ? nudge : 0; // it starts sooner than that: as it starts
  await setTask(task.id, { remind: lead });
  return ` I'll remind you ${lead ? `at ${sayTime(new Date(at.getTime() - lead * 60_000))}, ${sayMinutes(lead)} before` : "when it starts"}. Keep me open in a tab so I can.`;
}

/** The appointment already on the planner under that name, at that time. */
const onIt = (c: { title: string; when: When | null }) => {
  const { due } = c.when ? timing(c.when) : {};
  return due ? everyTask(planner.state.boards).find((f) => !f.task.done && f.task.due === due && f.task.title.toLowerCase() === c.title.toLowerCase()) : undefined;
};

/**
 * Carry out a planner command. Null: nothing to say, so the message goes to the language model as plain chat.
 * `guard` throws once the turn is over. `related`: the notes a new one bears on, which only the brain can tell.
 */
export async function plannerAction(c: PlannerCommand, guard: () => void, related: (note: string) => Promise<string[]> = async () => []): Promise<Done | null> {
  await load();
  if (!planner.state.ready) throw new Error(planner.state.error || "my files aren't open yet");
  guard();
  const { state } = planner;
  // What was asked is answered by this, or left for it. A draft stays until its own yes or no.
  const asked = plannerAsked();
  if (asked && asked.for !== "draft") plannerMovedOn();
  switch (c.kind) {
    case "remind": {
      if (!c.what) {
        awaitAnswer("what", c);
        return { label: "Needs a subject", reply: `What should I remind you of${c.when ? ` ${sayRule(c.when.rule)}` : ""}?` };
      }
      if (!c.when) {
        // "remind me about my meeting", when it is on the calendar.
        const known = findTasks(state.boards, c.what.replace(/^(?:my|the|our)\s+/i, "")).filter((f) => !f.task.done && f.task.length && f.task.due! > momentOf(new Date()));
        if (known.length === 1) return plannerAction({ kind: "nudge", what: known[0].task.title, when: null, nudge: 10 }, guard);
        return askTime(c, `remind you: ${quoted(c.what)}`);
      }
      return addReminder(c.what, c.when);
    }
    case "nudge": {
      const due = c.when && timing(c.when).due;
      const found = findTasks(state.boards, c.what).filter((f) => !f.task.done && f.task.due && (due ? f.task.due === due : f.task.due > momentOf(new Date()))).sort((a, b) => a.task.due!.localeCompare(b.task.due!))[0];
      const event: PlannerEvent = { kind: "event", title: `${c.what.charAt(0).toUpperCase()}${c.what.slice(1)}`, when: c.when, nudge: c.nudge };
      if (!found) return c.when ? plannerAction(event, guard) : { ...askTime(event, "put it on your calendar and remind you"), reply: `I have no ${quoted(c.what)} on your planner. When is it? Tell me the time, like “10pm” or “tomorrow at 3pm”.` };
      const said = await remindBefore(found.task, c.nudge);
      return { label: "Set a reminder", reply: `${quoted(found.task.title)} is ${sayFor(found.task.due!)}.${said}`, results: [boardPath(found.board.id)], card: cardOf(found.task.id) };
    }
    case "offer": {
      const { title } = c.event;
      const there = onIt(c.event);
      if (there) return { label: "Already on your calendar", reply: `${quoted(title)} is on your calendar already, ${sayDue(there.task)}.`, results: [boardPath(there.board.id)], card: cardOf(there.task.id) };
      awaitAnswer("offer", { ...c.event, nudge: 10 });
      return { label: "Offered to keep it", reply: `Shall I put ${quoted(title)} on your calendar, ${sayRule(c.event.when!.rule)}, and remind you before it starts?` };
    }
    case "unclear":
      return c.why === "several"
        ? { label: "More than one thing", reply: "I read more than one time in that, so I changed nothing. Tell me one at a time, like “I have a meeting at 10pm, mark my calendar”." }
        : { label: "Not clear", reply: "I can't tell what to change from that, so I changed nothing. Say it like “add a meeting to my calendar tomorrow at 3pm”, “move my meeting to 4pm” or “cancel my meeting”." };
    case "snooze": {
      const given = state.notice;
      if (!given) return { label: "Nothing to snooze", reply: "I haven't given you a reminder to snooze." };
      const what = given.title ?? given.text;
      const job = await addJob({ title: what, kind: "remind", what, rule: c.when.rule });
      return { label: "Snoozed", reply: `I'll remind you again ${sayRule(c.when.rule)}: ${quoted(what)}.`, card: jobCard(job) };
    }
    case "job": {
      const script = c.script && (await scripts()).find((s) => s.name.toLowerCase().replace(/[-_]/g, " ") === c.script!.toLowerCase().replace(/[-_]/g, " "));
      if (c.script && !script) return { label: "No such script", reply: `I have no script called ${c.script}, so I scheduled nothing.` };
      const rule = c.when.allDay ? `${c.when.rule}T09:00` : c.when.rule;
      const job = await addJob({ title: c.what.slice(0, 80), kind: script ? "script" : "ask", what: script ? script.name : c.what, rule });
      const card = shown(jobCard(job));
      return { label: "Scheduled a job", reply: `Scheduled: ${quoted(c.what)}, ${sayRule(rule)}.${repeats(rule) ? ` First ${sayRule(job.next!)}.` : ""} I run it while I'm open in a tab. If I'm closed at that time, I run it once when you open me again.`, results: [`${c.what} · ${sayRule(rule)}`], card };
    }
    case "heartbeat": {
      const job = await setHeartbeat(c.on, c.when?.rule);
      return { label: `Heartbeat ${c.on ? "on" : "off"}`, reply: c.on ? `My heartbeat is on: I look over your plan ${sayRule(job.rule)} and speak up only when something is new.` : "My heartbeat is off. Reminders and scheduled jobs still run.", card: jobCard(job) };
    }
    case "event": {
      if (!c.title) {
        awaitAnswer("what", c);
        return { label: "Needs a title", reply: c.when ? `What is it, ${sayRule(c.when.rule)}?` : "What should I put on your calendar, and when? Like “a meeting with Ana at 10pm”." };
      }
      if (!c.when) return askTime(c, `put ${quoted(c.title)} on your calendar${c.nudge === undefined ? "" : " and remind you"}`);
      const there = onIt(c);
      if (there) return { label: "Already on your calendar", reply: `${quoted(there.task.title)} is on your calendar already, ${sayDue(there.task)}.${c.nudge === undefined ? "" : await remindBefore(there.task, c.nudge)}`, results: [boardPath(there.board.id)], card: cardOf(there.task.id) };
      const { task } = await addTask({ title: c.title, ...timing(c.when), ...pointedAt(c.title), ...(c.place ? { place: c.place } : {}), chat: chat.here() || undefined }, true);
      const at = dateOf(task.due!)!;
      const reminding = c.nudge === undefined ? "" : await remindBefore(task, c.nudge);
      const card = shown(cardOf(task.id));
      // What it runs into, said now rather than on the day.
      const end = new Date(at.getTime() + (task.length ?? 0) * 60_000);
      const clash = task.due!.length > 10 ? agenda(planner.state.boards, plus(start(dayOf(at)), -1), end).find((s) => s.id !== task.id && s.length && s.at.length > 10 && dateOf(s.at)!.getTime() + s.length * 60_000 > at.getTime()) : undefined;
      return {
        label: "Added an appointment",
        reply: `${quoted(task.title)} is on your calendar, ${task.length && task.length < 1440 ? `${sayDue(task).replace(/ at (?=\S+ [AP]M$)/, " from ")} to ${sayTime(end)}` : sayDue(task)}${task.place ? `, at ${task.place}` : ""}.${reminding}${clash ? ` It overlaps ${quoted(clash.title)} at ${sayTime(dateOf(clash.at)!)}.` : ""}`,
        results: [boardPath(CALENDAR)],
        card,
      };
    }
    case "task": {
      if (!c.title) {
        awaitAnswer("what", c);
        return { label: "Needs a title", reply: "What is the task?" };
      }
      const on = c.board ? byName(boards(), c.board) : boards()[0];
      if (!on) return { label: "No such board", reply: `I have no board called ${quoted(c.board)}. My boards: ${boards().map((b) => b.title).join(", ")}. Say “create a project called ${c.board}” to make it.` };
      const { task, board, column } = await addTask({ title: c.title, board: on.id, ...(c.when ? timing(c.when, { hour: c.nudge !== undefined }) : {}), ...(c.high ? { priority: "high" as const } : {}), ...pointedAt(c.title), chat: chat.here() || undefined });
      const card = shown(cardOf(task.id, "board"));
      return { label: "Added a task", card, reply: `Added ${quoted(task.title)} to ${column} on the ${board.title} board${task.due ? `, due ${sayDue(task)}` : ""}${task.priority === "high" ? ", high priority" : ""}.`, results: [boardPath(board.id)] };
    }
    case "move": {
      const found = theTask(c.task);
      if (typeof found === "string") return { label: "Which task?", reply: found };
      const { task, board } = found;
      const same = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
      if (/^(?:done|completed?|finished)$/i.test(c.column)) {
        const again = await finishTask(task.id);
        const card = shown(cardOf(task.id, "board"));
        const left = boards().flatMap((b) => (b.id === board.id ? b.columns.flatMap((x) => x.tasks) : [])).filter((t) => !t.done).length;
        return { label: "Finished a task", card, reply: again ? `Done for now. ${quoted(task.title)} comes round again ${sayRule(again)}.` : `${quoted(task.title)} is done.${board.id !== CALENDAR && left ? ` ${plural(left, "task")} left on ${board.title}.` : ""}`, results: [boardPath(board.id)] };
      }
      const column = board.columns.find((x) => same(x.name) === same(c.column)) ?? (/progress/i.test(c.column) ? board.columns.find((x) => same(x.name) === "doing") : undefined);
      if (!column) return { label: "No such column", reply: `The ${board.title} board has no ${quoted(c.column)} column. It has ${board.columns.map((x) => x.name).join(", ")}.` };
      await moveTask(task.id, column.name);
      const card = shown(cardOf(task.id, "board"));
      return { label: "Moved a task", card, reply: `Moved ${quoted(task.title)} to ${column.name}.`, results: [boardPath(board.id)] };
    }
    case "reschedule": {
      const said = [c.what, c.what.replace(/\s+(?:task|appointment|meeting|event|reminder|job)$/i, "")].map(theTask);
      const found = said.find((f): f is Found => typeof f !== "string");
      const at = dateOf(c.when.rule);
      const hourOnly = c.when.timed && !c.when.dated && at; // "to 1pm": the day it is on stays
      if (!found) {
        const job = byName(state.jobs, c.what.replace(/\s+job$/i, ""));
        if (!job) return { label: "Which one?", reply: said[0] as string };
        const moved = await setJob(job.id, { rule: (hourOnly && atHour(job.rule, at)) || (c.when.allDay ? `${c.when.rule}T09:00` : c.when.rule), on: true });
        return { label: "Rescheduled a job", reply: `${quoted(job.title)} now runs ${sayRule(moved.rule)}.`, card: jobCard(moved) };
      }
      const { task, board } = found;
      const to = timing(c.when);
      const every = hourOnly && task.every ? atHour(task.every, at) : null;
      const old = task.due ?? "";
      // "to friday" keeps its hour, and "to 1pm" keeps its day, unless that day is over.
      if (every) Object.assign(to, { every, due: momentOf(nextAt(every, new Date())!) });
      else if (c.when.allDay && old.length > 10) to.due += old.slice(10);
      else if (hourOnly && old.slice(0, 10) >= dayOf(new Date())) to.due = `${old.slice(0, 10)}T${momentOf(at).slice(11)}`;
      if (!to.length) delete to.length; // as long as it was
      const moved = await setTask(task.id, to);
      const card = shown(cardOf(task.id));
      return { label: "Rescheduled", card, reply: `Moved ${quoted(task.title)} to ${sayDue(moved)}.`, results: [boardPath(board.id)] };
    }
    case "remove": {
      const ofJob = /job|reminder|alarm/.test(c.of);
      const full = `${c.what} ${c.of}`;
      const jobFor = () => byName(state.jobs.filter((j) => j.kind !== "check"), c.what);
      const task = [theTask(full), theTask(c.what)].find((f): f is Found => typeof f !== "string");
      const job = jobFor();
      if (job && (ofJob || !task)) {
        await removeJob(job.id);
        return { label: "Removed a job", reply: `Removed ${quoted(job.title)} from my schedule. The Planner can still undo it.`, card: { view: "schedule", title: job.title, note: "Removed from my schedule" } };
      }
      if (!task) return { label: "Which one?", reply: theTask(c.what) as string };
      await removeTask(task.task.id);
      const from: PlanCard = { title: task.task.title, note: `Removed from ${where(task)}`, ...(task.board.id === CALENDAR ? { view: "calendar", day: task.task.due?.slice(0, 10) } : { view: "board", id: task.board.id }) };
      return { label: "Removed it from the planner", card: shown(from), reply: `Removed ${quoted(task.task.title)} from ${where(task)}. The Planner can still undo it.` };
    }
    case "when": {
      const fit = [c.what, c.what.replace(/\s+(?:appointment|meeting|event|reminder|task)$/i, "")].flatMap((said) => findTasks(state.boards, said)).filter((f) => !f.task.done && f.task.due);
      if (!fit.length) return null; // a question for the rest of me: "when is my birthday" may be in my notes
      const { task, board } = fit[0];
      const said = sayRule(task.due!);
      return { label: "Looked at your planner", card: shown(cardOf(task.id)), reply: `${quoted(task.title)} is ${/^(?:today|tomorrow|yesterday)/.test(said) ? said : `on ${said}`}${task.every ? `, and ${sayRule(task.every)}` : ""}${task.place ? `, at ${task.place}` : ""}.`, results: [boardPath(board.id)] };
    }
    case "agenda": {
      return onThe(c.from, c.days, c.label, c.open);
    }
    case "tasks": {
      const now = new Date();
      const open = next();
      if (c.which === "late") {
        const over = open.filter((f) => late(f.task, now));
        return { label: "Looked for overdue tasks", card: tasksCard("Overdue", over), reply: over.length ? `${plural(over.length, "task")} overdue: ${over.slice(0, 6).map((f) => `${f.task.title} (${sayRule(f.task.due!)})`).join(", ")}.` : "Nothing is overdue.", results: over.map((f) => f.task.title) };
      }
      if (c.which === "next") {
        if (!open.length) return null; // no plan to answer from: it is a question for the model
        const { task, board } = open[0];
        const why = late(task, now) ? `it's overdue since ${sayRule(task.due!)}` : task.priority === "high" ? `it's high priority${task.due ? ` and due ${sayRule(task.due)}` : ""}` : task.due ? `it's due ${sayRule(task.due)}` : "it's first on the list";
        return { label: "Looked at your tasks", card: cardOf(task.id, "board"), reply: `Next is ${quoted(task.title)} on the ${board.title} board: ${why}.${open[1] ? ` After that, ${quoted(open[1].task.title)}.` : ""}`, results: open.slice(0, 5).map((f) => f.task.title) };
      }
      const card = shown(tasksCard("Open tasks", open));
      if (!open.length) return { label: "Looked at your tasks", card, reply: "You have no open tasks. Say “add a task to …” to start." };
      return { label: "Looked at your tasks", card, reply: `You have ${plural(open.length, "open task")}: ${open.slice(0, 8).map((f) => `${f.task.title}${f.task.due ? ` (${sayRule(f.task.due)})` : ""}`).join(", ")}${open.length > 8 ? `, and ${open.length - 8} more` : ""}.`, results: open.slice(0, 8).map((f) => `${f.board.title} · ${f.task.title}`) };
    }
    case "jobs": {
      const on = state.jobs.filter((j) => j.on);
      const timed = everyTask(state.boards).filter((f) => !f.task.done && f.task.due && f.task.due.length > 10 && f.task.due > momentOf(new Date())).sort((a, b) => a.task.due!.localeCompare(b.task.due!));
      const card = shown(jobsCard(on));
      const said = [
        on.length ? `By myself I run ${on.slice(0, 6).map((j) => `${quoted(j.title)} ${sayRule(j.rule)}`).join(", ")}${on.length > 6 ? ` and ${on.length - 6} more` : ""}.` : "I have no scheduled jobs.",
        timed.length ? `I'll also remind you of ${timed.slice(0, 5).map((f) => `${f.task.title} (${sayRule(f.task.due!)})`).join(", ")}${timed.length > 5 ? ` and ${timed.length - 5} more` : ""}.` : "",
      ];
      return { label: "Read my schedule", card, reply: said.filter(Boolean).join(" "), results: [`${DIR}/schedule.json`] };
    }
    case "agent":
      return manageAgents(c);
    case "open":
      showPlanner(c.view, {}, true);
      return { label: "Opened the Planner", reply: { board: "Opened your boards.", calendar: "Opened your calendar.", schedule: "Opened my schedule.", automations: "Opened automations: my agents, and what they are working on.", notes: "Opened your notes.", map: "Opened your mind maps." }[c.view] };
    case "board": {
      const board = await addBoard(c.title);
      return { label: "Made a board", card: shown(boardCard(board)), reply: `Made the ${board.title} board, with ${board.columns.map((x) => x.name).join(", ")}. Say “add a task to … to the ${board.title} board”.`, results: [boardPath(board.id)] };
    }
    case "note": {
      const id = await saveNote(null, c.text, await related(c.text).catch(() => []));
      return { label: "Kept a note", card: shown({ view: "notes", id, title: c.text, note: "In my memory" }), reply: `Noted: ${c.text.replace(/[.!?]*$/, "")}. I'll remember it.`, results: [`.arcanus/memory/${id}`] };
    }
    case "map": {
      const about = c.about || "New mind map";
      const branches = await mapOf(about);
      const map = await addMap(about, branches);
      return { label: "Made a mind map", card: shown({ view: "map", id: map.id, title: map.title, note: "Mind map" }), reply: branches.length ? `Made a mind map of ${quoted(about)} from its board, with ${plural(branches.length, "branch").replace("branchs", "branches")}.` : `Made a mind map called ${quoted(about)}. Say “add … to the ${about} mind map”, or write on it in the Planner.`, results: [mapPath(map.id)] };
    }
    case "branch": {
      const map = c.map ? byName(state.maps, c.map) : (state.maps.find((m) => m.id === state.show.id) ?? (state.maps.length === 1 ? state.maps[0] : undefined));
      if (!map) return { label: "Which mind map?", reply: state.maps.length ? `Which mind map? I have ${state.maps.map((m) => m.title).join(", ")}.` : "There is no mind map yet. Say “make a mind map about …”." };
      await saveMap(map.id, map.title, [...map.branches, ...asBranches([{ text: c.text, children: [] }])]);
      return { label: "Added a branch", card: shown({ view: "map", id: map.id, title: map.title, note: `Mind map, now with ${quoted(c.text)}` }), reply: `Added ${quoted(c.text)} to the ${map.title} mind map.`, results: [mapPath(map.id)] };
    }
    case "draft":
      return draftPlan(c.goal, guard);
    case "answer": {
      const draft = state.draft;
      plannerMovedOn();
      if (asked && asked.for !== "draft") return c.yes ? plannerAction(asked.command, guard) : { label: "Left it", reply: "All right, I added nothing." };
      if (!draft) return { label: "Nothing waiting", reply: "There is no draft waiting any more." };
      if (!c.yes) {
        planner.set({ draft: null });
        return { label: "Dropped the draft", reply: "Dropped. Nothing was added." };
      }
      const board = await keepDraft(draft.steps);
      return { label: "Added the plan", card: shown({ ...boardCard(board), note: plural(draft.steps.length, "task") }), reply: `Added ${plural(draft.steps.length, "task")} to a new ${board.title} board.`, results: [boardPath(board.id)] };
    }
  }
}

/** A mind map of something there is a board for starts with that board: a branch for each column, its tasks under it. */
async function mapOf(about: string): Promise<Branch[]> {
  const board = boards().find((b) => b.title.toLowerCase() === about.toLowerCase().replace(/^the\s+/, "").replace(/\s+(?:board|project)$/, ""));
  return board ? board.columns.filter((c) => c.tasks.length).map((c) => ({ text: c.name, children: c.tasks.map((t) => ({ text: t.title, children: [] })) })) : [];
}

const ABOUT = /\b(?:plans?|planner|planned|planning|tasks?|to-?dos?|calendar|schedule[ds]?|agenda|appointments?|meetings?|deadlines?|overdue|due|reminders?|project|projects|priorit(?:y|ies|ize)|busy|free time|workload|today|tonight|tomorrow|this week|this weekend|next week)\b/i;

/** Your plan, for a reply to a message that bears on it: what is late, what today and the week hold, and the open tasks. "" otherwise. */
export function planNote(message: string): string {
  if (!ABOUT.test(message) || !planner.state.ready) return "";
  const now = new Date();
  const today = start(dayOf(now));
  const line = (label: string, slots: ReturnType<typeof agenda>, days = false) => (slots.length ? `${label}: ${saySlots(slots, now, days)}.` : "");
  const live = agenda(planner.state.boards, today, plus(today, 7)).filter((s) => !s.done);
  const tasks = next();
  const over = tasks.filter((f) => late(f.task, now));
  const undated = tasks.filter((f) => !f.task.due);
  return [
    over.length ? `Overdue: ${over.slice(0, 5).map((f) => f.task.title).join(", ")}.` : "",
    line("Today", live.filter((s) => s.at.slice(0, 10) === dayOf(now))),
    line("The next days", live.filter((s) => s.at.slice(0, 10) > dayOf(now)), true),
    undated.length ? `Tasks without a date: ${undated.slice(0, 8).map((f) => `${f.task.title} (${f.board.title}, ${f.column.name})`).join(", ")}${undated.length > 8 ? ` and ${undated.length - 8} more` : ""}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
