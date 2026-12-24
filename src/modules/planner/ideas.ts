// What to suggest next in the Planner, kept up to date while you do other things. This gathers what is known of you on
// this device: what you added (habits.json), what is on your boards and mind maps, your notes, and what you said in the
// chat this month. suggest.worker.ts ranks it with ARC 1 in its own thread, and the answer goes in planner.state.ideas,
// which the Planner shows in its empty field. None of it leaves the device.
import { power } from "@/shared/power";
import { chat } from "./clock";
import { everyTask, type Branch } from "./plan";
import { CALENDAR, habits, planner } from "./store";
import { noHabits, type Act, type Heard, type Ideas, type Known } from "./suggest";
import { momentOf } from "./when";

const LOOK = 30_000; // how often to look at what was said since. The same as before is not ranked again.
const WAIT = 20_000; // after a start, the models you talk to load first. Opening the Planner doesn't wait.
const MONTH = 30 * 86_400_000;

const leaves = (branches: Branch[]): string[] => branches.flatMap((b) => (b.children.length ? leaves(b.children) : [b.text]));
/** When a note was kept, from its file's name ("2026-12-20-09-30-00-…", in UTC), or "". */
const keptAt = (id: string) => {
  const m = id.match(/^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})/);
  const at = m ? new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : null;
  return at && !Number.isNaN(at.getTime()) ? momentOf(at) : "";
};

async function gather(): Promise<Known> {
  const { boards, maps, notes, jobs } = planner.state;
  const mine = (await habits()) ?? noHabits();
  const logged = new Set(mine.added.map((a) => a.task));
  const tasks = everyTask(boards);
  // On a board from before what you add was kept: known by its due day, if it has one.
  const before = tasks.filter(({ task }) => !task.every && !logged.has(task.id)).map(({ task, board }): Act => ({ task: task.id, title: task.title, at: "", due: task.due, length: task.length, board: board.id, event: board.id === CALENDAR }));
  const byItself = new Set(jobs.map((j) => j.chat)); // what a scheduled job asks isn't something you said
  const heard: Heard[] = [
    ...chat.said(Date.now() - MONTH).filter((m) => !byItself.has(m.chat)).slice(-300).map((m) => ({ text: m.text, at: momentOf(new Date(m.at)), from: "chat" as const })),
    ...notes.map((n) => ({ text: n.text, at: keptAt(n.id), from: "note" as const })),
    ...maps.flatMap((m) => leaves(m.branches).map((text) => ({ text, at: "", from: "map" as const, name: m.title }))),
  ];
  return {
    ...mine,
    added: [...before, ...mine.added],
    now: momentOf(new Date()),
    heard,
    open: tasks.filter(({ task }) => !task.done).map(({ task }) => task.title),
    boards: boards.filter((b) => b.id !== CALENDAR).map(({ id, title }) => ({ id, title })),
  };
}

let look: () => void = () => undefined;
/** The Planner was opened, or its field was: look now. */
export const freshIdeas = () => look();

/** Keep the suggestions up to date. Returns its stop. */
export function startIdeas() {
  let worker: Worker | null = null;
  let begun = false, stopped = false, timer = 0, sent = "";

  const run = async () => {
    if (!begun || stopped || !power.state.on || !planner.state.ready || document.visibilityState !== "visible") return;
    const known = await gather();
    const same = JSON.stringify({ ...known, now: known.now.slice(0, 15) }); // to ten minutes: what is due moves on
    if (stopped || same === sent) return;
    sent = same;
    if (!worker) {
      worker = new Worker(new URL("./suggest.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<{ ideas: Ideas; by: string }>) => {
        if (JSON.stringify(data.ideas) !== JSON.stringify(planner.state.ideas)) planner.set({ ideas: data.ideas });
      };
      // The field goes on without a suggestion. A new worker is made for the next thing that changes.
      worker.onerror = (event) => {
        console.warn("The planner's suggestions stopped:", event.message);
        worker?.terminate();
        worker = null;
      };
    }
    worker.postMessage(known);
  };
  const soon = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void run(), 400);
  };
  const begin = () => {
    begun = true;
    soon();
  };

  look = begin;
  const first = window.setTimeout(begin, WAIT);
  const again = window.setInterval(() => void run(), LOOK);
  const off = planner.subscribe(soon);
  document.addEventListener("visibilitychange", soon);
  return () => {
    stopped = true;
    look = () => undefined;
    window.clearTimeout(first);
    window.clearTimeout(timer);
    window.clearInterval(again);
    document.removeEventListener("visibilitychange", soon);
    off();
    worker?.terminate();
    planner.set({ ideas: {} });
  };
}
