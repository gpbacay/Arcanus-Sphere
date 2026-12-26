// The planner's clock: it gives reminders, runs the scheduled jobs and beats the heartbeat. It runs in the page, not in
// the Planner artifact, whose frame is gone as soon as another tab is shown. So it runs while Arcanus is open in a tab;
// what came due while it was closed is caught up when it opens: missed reminders are told in one line, and any other
// missed job runs once, late.
import { scopedKey } from "@/modules/account";
import { cloudOn, llm } from "@/modules/llm";
import { settle, thought } from "@/modules/mind";
import { scripts } from "@/modules/workspace";
import { power } from "@/shared/power";
import { errorText } from "@/shared/store";
import { daysCard, jobCard, type PlanCard } from "./card";
import { agenda, dueJobs, heartbeat, markGiven, reminders, rescheduled, sayReminders, wasLate, type Job } from "./plan";
import { boardPath, DIR, edit, load, planner, setJob, type Notice } from "./store";
import { dateOf, dayOf, momentOf, sayRule } from "./when";

/** What only the chat can do. chat/conversation.ts sets these: it imports this module, so this one can't import it. */
export const chat: {
  /** Say something in the conversation on screen, aloud when the voice is on. `from`: the conversation it came of.
   *  `card`: what it is about, with the way to it in the Planner. */
  tell(text: string, from?: string, card?: PlanCard): void;
  /** Answer `text` in a conversation of the job's own (`into`, when it has one). Returns that conversation and the reply. */
  ask(title: string, text: string, into?: string): Promise<{ chat: string; reply: string }>;
  /** The conversation whose message is being carried out, or the one on screen. */
  here(): string;
  /** Show a conversation: in the chat, or in the Automations tab when it is an agent's session. False when it is gone. */
  open(id: string): boolean;
  /** What you wrote since a time, oldest first within its conversation. */
  said(since: number): { text: string; at: number; chat: string }[];
  /** Start an automation: put agents on a task, those you name or those it needs. It has a session of its own, and as many as
   *  you like are at work at once. Returns its id, or that of the one that is on the same task or did it, unless it is to be
   *  done `anew`. */
  runTeam(task: string, agents?: string[], anew?: boolean): string;
  /** Stop an automation, or what is being written in one session. */
  stopTeam(auto: string): void;
  stopIn(session: string): void;
  /** Start a session with a role. Returns its id. */
  startAgent(role: string): string;
  /** Write to a session. It is answered there, and read, not spoken. */
  sendTo(session: string, text: string): void;
  /** Take back something you sent that still waits. */
  unsend(id: string): void;
  /** Keep the `session` store on this one ("": none). `to`: only the task with that id, and its reply. */
  watch(session: string, to?: string): void;
  /** Delete a session, or an automation with its sessions: with `runs`, every one of the same task. Undo brings them back. */
  removeSession(id: string): void;
  removeAutomation(id: string, runs?: boolean): void;
} = {
  tell: () => undefined,
  ask: () => Promise.reject(new Error("The chat isn't open yet.")),
  here: () => "",
  open: () => false,
  said: () => [],
  runTeam: () => "",
  stopTeam: () => undefined,
  stopIn: () => undefined,
  startAgent: () => "",
  sendTo: () => undefined,
  unsend: () => undefined,
  watch: () => undefined,
  removeSession: () => undefined,
  removeAutomation: () => undefined,
};

const TICK = 15_000; // ponytail: up to 15 s late, a minute in a tab behind others (browsers slow its timers). A timer set to the next time if that matters.

/** Today, as a card. */
const today = (now: Date) => {
  const [from, to] = [0, 1].map((days) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  return daysCard(dayOf(now), 1, agenda(planner.state.boards, from, to).filter((s) => !s.done));
};

/** Tell you something: in the status bar and the Planner, in the chat and aloud, and by the device when this tab is behind. */
function announce(text: string, card: PlanCard | undefined, about: Partial<Notice> = {}, from?: string) {
  planner.set({ notice: { text, at: Date.now(), ...about } });
  chat.tell(text, from, card);
  if (document.visibilityState === "visible" || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options = { body: text, tag: about.task ?? "arcanus-planner", icon: "/icon-192.png" };
  // A phone shows one only through the service worker; a page without one (development) shows it itself.
  void navigator.serviceWorker?.getRegistration().then((reg) => (reg ? reg.showNotification("Arcanus", options) : void new Notification("Arcanus", options)), () => undefined);
}

/** Give every reminder that is due: the tasks', and the jobs that only say something. */
async function remind() {
  const now = new Date();
  const { boards, jobs, seen } = planner.state;
  const says = (all: Job[]) => dueJobs(all, now).filter((j) => j.kind === "remind");
  if (!reminders(boards, now, seen).length && !says(jobs).length) return;
  // Marked first, then said: a tab closed in between says it never, not twice.
  const given = await edit((plan) => {
    const tasks = reminders(plan.boards, now, plan.seen);
    markGiven(tasks, now, plan.seen);
    const said = says(plan.jobs).map((j) => {
      const at = j.next!;
      Object.assign(j, rescheduled(j, now), { last: { at: momentOf(now), ok: true, said: j.what, ...(wasLate(at, now) ? { due: at } : {}) } });
      return { id: j.id, title: j.what || j.title, at };
    });
    return { all: [...tasks, ...said], tasks };
  });
  if (!given.all.length) return; // another tab's change got there first
  const text = sayReminders(given.all, now);
  const heard = thought("perceive", "My planner's clock", { detail: `${given.all.length} due`, results: [`${DIR}/schedule.json`] });
  thought("speak", text, { parents: [heard] });
  const [task] = given.tasks;
  const { id, title, at } = given.all[0];
  // The one appointment or job it is, or, when several are due, today.
  const card: PlanCard = given.all.length > 1 ? today(now) : task ? { view: "calendar", id, day: at.slice(0, 10), title, at, length: task.length } : { view: "schedule", id, title, at };
  announce(text, card, given.all.length === 1 && task ? { task: task.id, title: task.title } : { title: given.all[0].title });
}

/** Carry a job out and say what came of it. */
async function carryOut(job: Job): Promise<{ ok: boolean; said: string; chat?: string }> {
  if (job.kind === "remind") return { ok: true, said: job.what || job.title };
  if (job.kind === "check") return { ok: true, said: await edit((plan) => heartbeat(plan.boards, new Date(), plan.seen)) };
  if (job.kind === "ask") {
    const { chat: id, reply } = await chat.ask(job.title, job.what, job.chat);
    return { ok: !!reply, said: reply || "It was stopped before it answered.", chat: id };
  }
  const same = (s: string) => s.toLowerCase().replace(/\.js$/, "").replace(/[-_\s]+/g, " ").trim();
  const script = (await scripts()).find((s) => same(s.name) === same(job.what));
  if (!script) return { ok: false, said: `I have no script called ${job.what}.` };
  const { formatValue, runScript } = await import("@/modules/codemode"); // loaded when needed: it imports modules that import this one
  const run = await runScript(script.path);
  return { ok: !run.error, said: run.error ? `It failed: ${run.error}` : formatValue(run.result, 1500) || "It finished without a result." };
}

/** Run a job now. `due`: the time it was for, when the clock runs it; without it, you pressed Run now. */
export async function runJob(id: string, due?: string) {
  if (planner.state.running.includes(id)) return;
  planner.set({ running: [...planner.state.running, id] });
  const begun = new Date();
  try {
    // Its next time is set before it runs: closed halfway, it isn't run again at the next start.
    const job = await edit((plan) => {
      const j = plan.jobs.find((x) => x.id === id);
      if (!j || (due && j.next !== due)) return null; // removed, or run by another tab
      if (due) Object.assign(j, rescheduled(j, begun));
      return { ...j };
    });
    if (!job) return;
    const late = due && wasLate(due, begun) ? due : undefined;
    const doing = job.kind === "check" ? null : thought("execute", `Scheduled: ${job.title}`, { active: true, detail: `${sayRule(job.rule)}${late ? ", run late" : ""}`, results: [`${DIR}/schedule.json`] });
    const done = await carryOut(job).catch((err: unknown) => ({ ok: false, said: errorText(err), chat: undefined }));
    settle(doing, { failed: !done.ok, detail: done.said.replace(/\s+/g, " ").slice(0, 120) });
    await setJob(id, { last: { at: momentOf(begun), ok: done.ok, said: (done.said || "Nothing new to say.").slice(0, 400), ...(late ? { due: late } : {}) }, ...(done.chat ? { chat: done.chat } : {}) }).catch(() => undefined); // removed while it ran
    if (!done.said) return;
    if (job.kind === "check") {
      thought("retrieve", "Looked over the plan", { detail: done.said, results: planner.state.boards.map((b) => boardPath(b.id)) });
      return announce(done.said, today(new Date()));
    }
    announce(job.kind === "remind" ? done.said : `${job.title}${late ? `, due ${sayRule(late)}` : ""}: ${done.said.length > 500 ? `${done.said.slice(0, 500).trimEnd()}…` : done.said}`, jobCard(planner.state.jobs.find((j) => j.id === id) ?? job), job.kind === "remind" ? { title: job.title } : { chat: done.chat }, done.chat);
  } finally {
    planner.set({ running: planner.state.running.filter((x) => x !== id) });
  }
}

/** The language model can write, or won't load: a job that asks waits for one of the two after a start. */
const modelSettled = () => cloudOn() || llm.state.state.status === "ready" || llm.state.state.status === "error";

/** Run what is due, one job at a time: the model writes one thing at once. Switched off, Arcanus only reminds. */
async function work() {
  for (const { id } of dueJobs(planner.state.jobs)) {
    const job = planner.state.jobs.find((j) => j.id === id);
    if (!power.state.on || !job?.on || !job.next || job.kind === "remind" || (job.kind === "ask" && !modelSettled())) continue;
    if (dateOf(job.next)! <= new Date()) await runJob(id, job.next);
  }
}

/** Start the clock. One tab runs it: with Arcanus open in two, the second takes over when the first closes. Returns its stop. */
export function startClock() {
  let timer = 0, reminding = false, working = false, stopped = false;
  const quiet = (err: unknown) => planner.set({ error: errorText(err) });
  const tick = async () => {
    if (reminding || stopped) return;
    reminding = true;
    await load().then(remind).catch(quiet);
    reminding = false;
    if (working || stopped) return; // a job can take minutes: reminders go on beside it
    working = true;
    await work().catch(quiet);
    working = false;
  };
  const now = () => document.visibilityState === "visible" && void tick();
  const begin = () => {
    if (stopped) return;
    timer = window.setInterval(() => void tick(), TICK);
    document.addEventListener("visibilitychange", now);
    void tick();
  };
  let release = () => undefined as void;
  if (navigator.locks) void navigator.locks.request(scopedKey("planner_clock"), () => (begin(), stopped ? undefined : new Promise<void>((resolve) => (release = resolve))));
  else begin();
  return () => {
    stopped = true;
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", now);
    release();
  };
}
