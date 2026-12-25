// Arcanus's System 1. Hippocampus (remembered phrasings) with Occipital (letter-level recall, for typos) decides which
// skill a message needs, in well under a millisecond (routes.ts). Skills (skills.ts) answer what they can without the
// language model. ARC 1 chooses the tool and reads its arguments (arc1.ts). In live voice the result is spoken as it
// is. SmolLM2 is called only for an open question, and then for one sentence.
//
// Hippocampus learns as it is used: from claims (a link, a sum: certain, so worth remembering how they were worded)
// and from /teach, a correction. What it learned is kept in .arcanus/routing.json, which you can read and edit.
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { Store, IDLE, errorText, type Engine, type LoadState } from "@/shared/store";
import { HOME, madeMovedOn, readFile, scripts, workspace, writeFile } from "@/modules/workspace";
import { listTools, toolPhrasings } from "@/modules/harness";
import { movedOn } from "@/modules/device";
import { plannerMovedOn, type PlanCard } from "@/modules/planner";
import { noteStudio, type StudioCard } from "@/modules/studio";
import { soughtMovedOn, type FoundRow } from "@/modules/search";
import type { MapCard } from "@/modules/location";
import type { Result } from "@/shared/html";
import type { Hippocampus, Example } from "gpbacay-arcane/hippocampus";
import { syncShelf } from "./library";
import { arc1 } from "./arc1";
import { ASK_WEB, FORECASTED, GO, LINK, decide, rememberTrip, routerMemory, toMe } from "./routes";
import { asksAgain, lastSubject, setSubject, withSubject } from "./context";

/** The route the last message took, so a follow-up on a web search searches again. */
let lastRoute: string | null = null;

// ponytail: what a follow-up points back to ("it", "there", a waiting yes or no) is one set, held for one conversation:
// another starts clean, so its "yes" can't answer this one's question. A set per conversation if coming back needs it.
let talkingIn = "";
export function enter(conversation: string) {
  if (conversation === talkingIn) return;
  talkingIn = conversation;
  lastRoute = null;
  setSubject(null);
  rememberTrip(null);
  movedOn();
  madeMovedOn();
  plannerMovedOn();
  soughtMovedOn();
}
import { selfNotes } from "./knowledge";
import { CHAT, SKILLS } from "./skills";

export interface Plan {
  /** A skill's route, or "chat". */
  route: string;
  trace: ThoughtStep[];
  /** Set when Arcanus answered without the language model. */
  reply?: string;
  /** Recalled knowledge for the language model. */
  facts?: string[];
  /** Where `facts` came from, when not Arcanus's own notes. */
  source?: string;
  /** What the reply used the world map for, shown under it. */
  map?: MapCard;
  /** What it was about in the Planner, shown under it. */
  planner?: PlanCard;
  /** What it made or changed in the AR Engine, shown under it. */
  studio?: StudioCard;
  /** What was found on this computer, listed under it as rows to open. */
  listed?: FoundRow[];
  /** The page it opened, read or found, shown as a card; and the sites behind what it says. */
  link?: Result;
  sources?: Result[];
  /** Opens the link the reply gives, so you needn't press it. The chat calls it, unless no one is there to see it. */
  open?: () => void;
}

const LEARNED = `${HOME}/routing.json`;
const norm = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
const SEEDS = new Set(SKILLS.flatMap((s) => s.seeds.map(norm)));

let router: Promise<Hippocampus> | null = null;

/** What Hippocampus learned before, from .arcanus/routing.json. Never waits long on the workspace, never throws. */
async function learned(): Promise<Example[]> {
  try {
    const text = await Promise.race([readFile(LEARNED), new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500))]);
    const data: unknown = JSON.parse(text ?? "[]");
    return Array.isArray(data) ? data.filter((e): e is Example => typeof e?.text === "string" && typeof e?.label === "string") : [];
  } catch {
    return [];
  }
}

/** The router memory: every skill's seeds and what it learned. Built once; it needs no model. */
function loadRouter() {
  router ??= learned().then((examples) => routerMemory(SKILLS, examples));
  return router;
}

// A connected tool's phrasings (harness toolPhrasings), taught to the router for as long as the tool is there: this
// session. Not saved, or a tool gone after a reload would still pull messages to the tool route.
const taughtTools = new Set<string>();
const TOOL_SEEDS = new Set<string>();

function teachTools(memory: Hippocampus) {
  for (const tool of listTools()) {
    if (taughtTools.has(tool.name)) continue;
    taughtTools.add(tool.name);
    for (const phrasing of toolPhrasings(tool)) {
      memory.remember(phrasing, "tool");
      TOOL_SEEDS.add(norm(phrasing));
    }
  }
}

// A script's phrasings (its description and "// ask:" lines), taught the same way and for the same reason. Read again
// whenever the files change, so a script you write is asked for at once. A script you delete leaves its phrasings
// until a reload; a message they draw finds no script and goes to chat (skills.ts).
const SCRIPT_SEEDS = new Set<string>();
let scriptsAt = -1;
let teachingScripts: Promise<void> = Promise.resolve();

function teachScripts(memory: Hippocampus) {
  if (scriptsAt === workspace.state.version) return teachingScripts;
  scriptsAt = workspace.state.version;
  teachingScripts = scripts().then(
    (all) => {
      for (const phrasing of all.flatMap((s) => [s.description, ...s.asks])) {
        if (!phrasing || SCRIPT_SEEDS.has(norm(phrasing))) continue;
        memory.remember(phrasing, "script");
        SCRIPT_SEEDS.add(norm(phrasing));
      }
    },
    () => undefined,
  );
  return teachingScripts;
}

/** Keep what Hippocampus learned (not the seeds, which live in routes.ts) in .arcanus/routing.json. */
async function save(memory: Hippocampus) {
  const kept = memory.toJSON().filter((e) => !SEEDS.has(norm(e.text)) && !TOOL_SEEDS.has(norm(e.text)) && !SCRIPT_SEEDS.has(norm(e.text)));
  await writeFile(LEARNED, `${JSON.stringify(kept, null, 2)}\n`).catch(() => undefined);
}

/** Teach Hippocampus that `text` needed `route`: a correction, kept for good. Returns false for an unknown route. */
export async function teach(text: string, route: string) {
  if (!SKILLS.some((s) => s.route === route)) return false;
  const memory = await loadRouter();
  memory.remember(text, route);
  await save(memory);
  return true;
}

/** The routes /teach accepts. */
export const routeNames = () => SKILLS.map((s) => s.route);

const state = new Store<LoadState>(IDLE);

// The boot log shows Hippocampus: it decides every message and needs no model. ARC 1 (5.5 MB) only reads arguments
// (a city, an MCP tool's fields), so it loads the first time a message needs it rather than at every boot.
export const brainEngine: Engine = {
  name: "Hippocampus",
  detail: "decides what a message needs",
  state,
  start() {
    if (state.state.status !== "idle" && state.state.status !== "error") return;
    state.set({ status: "loading", error: undefined });
    void syncShelf().catch(() => undefined); // index the books now, in their worker, so the first question finds them
    void arc1().catch(() => undefined); // warm ARC 1 now, so a live tool call does not wait on its first load
    loadRouter().then(
      (memory) => (state.set({ status: "ready" }), void teachScripts(memory)),
      (err) => state.set({ status: "error", error: errorText(err) })
    );
  },
};

const read = (text: string): ThoughtStep => ({ label: "Read the message", description: text.length > 140 ? `${text.slice(0, 140)}…` : text });

/**
 * Decide what `text` needs. Never throws: if a skill fails, the message goes to the language model.
 * `local`: the question is about a file or artifact already open, so the web skill is not run.
 * `stale`: this turn was stopped or replaced; the skill's guard then refuses to act (see `guard` below).
 */
export async function think(text: string, opts?: { local?: boolean; stale?: () => boolean; conversation?: string }): Promise<Plan> {
  const t0 = performance.now();
  const memory = await loadRouter();
  teachTools(memory);
  // ponytail: waits at most 500 ms for the scripts to be read, so a slow first open of the files never holds a reply.
  await Promise.race([teachScripts(memory), new Promise((resolve) => setTimeout(resolve, 500))]);
  const said = text;
  let decided = await decide(memory, text, SKILLS);
  // A follow-up that only points back ("how far is it", "who founded it") is read with the last subject put back in:
  // taken when that wording is claimed outright, or, right after a web search, when it asks something again.
  const about = (!decided.claimed || decided.claimed === FORECASTED) && !opts?.local ? withSubject(text, lastSubject()) : null;
  let followed = false;
  if (about) {
    const again = await decide(memory, about, SKILLS);
    if (again.claimed) [decided, text, followed] = [again, about, true];
    else if (lastRoute === "web" && asksAgain(said)) [decided, text, followed] = [{ ...decided, route: "web", claimed: "a follow-up on the last search" }, about, true];
  }
  lastRoute = decided.route;
  if (decided.route !== "location") rememberTrip(null); // the talk moved on: "how long will it take" is no longer about that trip
  if (decided.route !== "device") movedOn(); // a question left open ("Shall I click Delete?") is dropped, not answered by a later yes
  if (decided.route !== "make") madeMovedOn(); // and so is "Shall I create …?", and what "it" was
  if (decided.route !== "planner") plannerMovedOn(); // and a drafted plan waiting for a yes
  noteStudio({ talk: decided.route === "studio" }); // whether "make it taller" and "undo" are about what the AR Engine just made
  if (decided.route !== "files" && decided.route !== "device" && decided.route !== "make") soughtMovedOn(); // and what "find it" and "open the second one" are about
  if (decided.route !== "location" && decided.route !== "web") setSubject(null); // the skills that run set the next one
  const ms = Math.max(0, Math.round(performance.now() - t0));
  let skill = SKILLS.find((s) => s.route === decided.route) ?? CHAT;
  // A claim is certain: remember how it was worded, so similar requests are routed without one. Not math: its claims
  // are bare expressions, whose only words are numbers, and numbers would vote math for any message holding them. Not
  // device or source: they are decided by their claim alone (routes.ts). Not a follow-up: its words came from before.
  if (decided.claimed && decided.claimed !== FORECASTED && !followed &&decided.route !== "math" && decided.route !== "text" && decided.route !== "device" && decided.route !== "source" && decided.route !== "artifact" && decided.route !== "location" && decided.route !== "script" && decided.route !== "make" && decided.route !== "files" && decided.route !== "planner" && decided.route !== "studio") void memory.observe(text, decided.route).then((id) => (id ? save(memory) : undefined), () => undefined);
  const voters = decided.neighbors.slice(0, 3);
  const why = decided.claimed
    ? ` · ${decided.claimed}, so ${decided.route}`
    : decided.label && decided.route !== decided.label
      ? " · too unsure, so chat"
      : !decided.label
        ? " · nothing similar, so chat"
        : "";
  const trace: ThoughtStep[] = [
    followed ? { ...read(said), description: `${read(said).description} → read as: ${text}` } : read(text),
    {
      label: `Hippocampus · ${decided.route}`,
      description: `${Math.round(decided.confidence * 100)}% of the vote · ${ms} ms${why}`,
      steps: [
        voters.length
          ? { label: "Remembered phrasings voted", description: "Word + Occipital letter match", results: voters.map((n) => `${n.label}: ${n.text}`) }
          : { label: "Nothing similar remembered", description: "/teach <route> after a reply teaches it" },
      ],
    },
  ];
  // Voted for the web, but the question is about a file or artifact already open. "search the web", "go to" and a
  // link still search.
  if (opts?.local && skill.route === "web" && !ASK_WEB.test(text) && !GO.test(text) && !LINK.test(text)) {
    trace.push({ label: "Open files", description: "This is about a file or artifact already open, so the web was not searched" });
    skill = CHAT;
  }
  // Voted for the web by its words ("internet", "search"), but said to me: "do you have access to the internet" is
  // asked of Arcanus, and searching it found pages about other things. Only "search the web …" or a link still search.
  if (skill.route === "web" && !decided.claimed && toMe(text)) {
    trace.push({ label: "Asked of me", description: "You asked me, not the web, so I didn't search it" });
    skill = SKILLS.find((s) => s.route === "about") ?? CHAT;
  }
  // One turn guard for every action, as in Nod: a skill calls it just before it acts. If "stop", or a newer message,
  // ended this turn while the skill waited (on ARC 1, a dialog, the device), the click or call doesn't happen.
  const guard = () => {
    if (opts?.stale?.()) throw new Error("Stopped before it ran");
  };
  let outcome = null;
  try {
    guard();
    outcome = (await skill.run?.(text, guard)) ?? null;
  } catch (err) {
    trace.push({ label: `The ${skill.route} skill failed`, description: errorText(err) });
  }
  // What the skill left to point back to is this conversation's, though another was entered while it ran.
  if (opts?.conversation) talkingIn = opts.conversation;
  if (outcome) {
    trace.push(outcome.step);
    return { route: skill.route, trace, reply: outcome.reply, facts: outcome.facts, source: outcome.source, map: outcome.map, planner: outcome.planner, studio: outcome.studio, listed: outcome.listed, link: outcome.link, sources: outcome.sources, open: outcome.open };
  }
  // Answered as chat. A question about Arcanus that missed the "about" route is still grounded in its own notes, so
  // the model answers from them instead of inventing a self.
  if (decided.aboutSelf || skill.route === "about") {
    const notes = selfNotes(text);
    if (notes.length) {
      trace.push({ label: "About Arcanus: grounded in its notes", results: notes.map((k) => k.title) });
      return { route: "chat", trace, facts: notes.map((k) => k.content) };
    }
  }
  return { route: "chat", trace };
}
