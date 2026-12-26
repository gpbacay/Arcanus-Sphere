// Automations: the tasks my agents are on, and were on. Several are at work at once. Each has one agent or many, an agent
// has a session (a conversation) for each part it is given, and may call on others for its own part: its sub-agents.
// The chat runs them and keeps them with its conversations (chat/store.ts); the Planner's Automations tab shows them.
// Pure, so automations.check.ts runs it in Node.

const PART_STATES = ["waiting", "working", "done", "failed", "stopped"] as const;
const STATES = ["working", "done", "failed", "stopped"] as const;

/** One agent's part of a task. Parts of the same `stage` are worked on at the same time, and get the work of the stages
 *  before. `by`: the part that called on it, when it is a sub-agent. `chat`: its session, once it has begun. `now`: what it
 *  is doing. `note`: what checking its work came to: "Put right: it left out Obsidian". */
export type TeamPart = { id: string; role: string; what: string; stage: number; by?: string; chat?: string; state: (typeof PART_STATES)[number]; now?: string; note?: string; ms?: number };

export type Automation = {
  id: string;
  task: string;
  /** The conversation the reply is written in, and the message it answers. */
  from: string;
  to: string;
  /** Started here, or by an agent: that conversation is a session too, and not one of the chat's. */
  own?: true;
  /** The agents you chose for it. None: those the task needs. */
  picked?: string[];
  /** The agents and the model it was made by, as a print of them: another team would make something else of it. */
  made?: string;
  /** It rests on a file, a page or words that came with it, so the same task said later can be about something else. */
  bound?: true;
  at: number;
  ended?: number;
  state: (typeof STATES)[number];
  /** The lead's own part of it, while it works. */
  doing?: "splitting" | "working" | "joining";
  parts: TeamPart[];
};

const KEPT = 60; // ended ones; those at work are always kept

/** With `auto` put in: in its place when it is there, else as the newest. */
export function withAuto(all: Automation[], auto: Automation): Automation[] {
  const next = all.some((a) => a.id === auto.id) ? all.map((a) => (a.id === auto.id ? auto : a)) : [auto, ...all];
  let ended = 0;
  return next.filter((a) => a.state === "working" || ++ended <= KEPT);
}

/** An automation that is over. What was still at work in it was stopped; what never began stays as it was. */
export const closed = (auto: Automation, state: Exclude<Automation["state"], "working">, at: number): Automation => ({
  ...auto,
  state,
  ended: at,
  doing: undefined,
  parts: auto.parts.map((p) => (p.state === "working" ? { ...p, state: "stopped", now: undefined } : p)),
});

/** The sessions that are its own: its agents', and the one its reply is in when that is no conversation of the chat's. */
export const sessionsOf = (auto: Automation): string[] => [...auto.parts.flatMap((p) => p.chat ?? []), ...(auto.own ? [auto.from] : [])];

/** What goes with automations that are deleted: their sessions, but those another one still has. */
export function goesWith(gone: Automation[], all: Automation[]): string[] {
  const others = new Set(all.filter((a) => !gone.some((g) => g.id === a.id)).flatMap(sessionsOf));
  return [...new Set(gone.flatMap(sessionsOf))].filter((id) => !others.has(id));
}

// ------------------------------------------------------------------ the same task again

const POLITE = /^(?:(?:please|kindly|hey|arcanus|(?:can|could|would|will) you|i want you to|i need you to|i'd like you to|help me)[\s,]+)+/;
/** A task by what it asks for: "Please compare Notion and Obsidian." and "compare notion and obsidian" are one. The words that
 *  are left must be the same ones in the same order, as "Word to PDF" isn't "PDF to Word": to do a task twice costs less
 *  than to answer it with the result of another. */
export const taskKey = (task: string) =>
  task
    .replace(/[’‘]/g, "'")
    .replace(/^\s*\/agents\s+/i, "")
    .replace(/(?<![\p{L}\p{N}])(?:an?|the)(?=\s)/gu, " ") // in small letters only: "vitamin A" keeps its own
    .toLowerCase()
    .trim()
    .replace(POLITE, "")
    .replace(/(?<=\p{L})[-–—](?=\p{L})/gu, " ") // "note-taking" and "note taking"
    .split(/[\s,;:!?()"“”*`]+/)
    .map((word) => word.replace(/\.+$/, ""))
    .filter((word) => word && !/^(?:please|kindly|me|[-–—•])$/.test(word))
    .join(" ");

/** A short print of anything, to tell whether it changed. */
export const printOf = (value: unknown) => String([...JSON.stringify(value)].reduce((h, c) => (h * 33) ^ c.codePointAt(0)!, 5381) >>> 0);

const HOUR = 3_600_000;
const CHANGES = /\b(?:latest|newest|current(?:ly)?|today|tonight|now|recent(?:ly)?|news|prices?|pricing|stocks?|weather|trending|trends?|scores?|this (?:week|month|morning|evening|year))\b/i;
/** Whether what was found out for a task still holds: a week, or for what changes by the day an hour of the same day. */
const holds = (task: string, at: number, now: number) => (CHANGES.test(task) ? now - at < HOUR && new Date(at).toDateString() === new Date(now).toDateString() : now - at < 7 * 24 * HOUR);

/** The automation a new one would only do over: one at work on the same task, else the last that did all of it and still
 *  holds. Null: there is none, or it had other agents, or it was about something handed over with it. */
export function ranBefore(all: Automation[], { task, picked, made }: Pick<Automation, "task" | "picked" | "made">, now: number): Automation | null {
  const key = taskKey(task), who = (some?: string[]) => [...(some ?? [])].sort().join();
  const same = all.filter((a) => !a.bound && (!a.made || a.made === made) && who(a.picked) === who(picked) && taskKey(a.task) === key);
  return same.find((a) => a.state === "working") ?? same.find((a) => a.state === "done" && a.parts.every((p) => p.by || p.state === "done") && holds(task, a.ended ?? a.at, now)) ?? null;
}

const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Read back from storage, field by field. One that was at work when Arcanus was closed was stopped by it. */
export function asAutomations(data: unknown): Automation[] {
  const seen = new Set<string>();
  return (Array.isArray(data) ? data : []).flatMap((a: Partial<Automation> | null): Automation[] => {
    if (!a || typeof a !== "object" || !text(a.id, 80) || !text(a.task, 2000) || typeof a.from !== "string" || seen.has(a.id!)) return [];
    seen.add(a.id!);
    const parts = (Array.isArray(a.parts) ? a.parts : []).flatMap((p: Partial<TeamPart> | null): TeamPart[] => {
      const state = PART_STATES.find((s) => s === p?.state);
      if (!p || !state || !text(p.id, 80) || !text(p.role, 80)) return [];
      return [{ id: p.id!, role: text(p.role, 80), what: text(p.what, 2000), stage: time(p.stage) ?? 1, by: text(p.by, 80) || undefined, chat: text(p.chat, 80) || undefined, state, note: text(p.note, 300) || undefined, ms: time(p.ms) }];
    });
    const at = time(a.at) ?? 0;
    const auto: Automation = {
      id: a.id!, task: text(a.task, 2000), from: a.from, to: text(a.to, 80), own: a.own === true || undefined,
      picked: Array.isArray(a.picked) && a.picked.length ? a.picked.filter((r): r is string => typeof r === "string").slice(0, 12) : undefined,
      made: text(a.made, 20) || undefined, bound: a.bound === true || undefined,
      at, ended: time(a.ended), state: STATES.find((s) => s === a.state) ?? "stopped", parts,
    };
    return [auto.state === "working" ? closed(auto, "stopped", auto.ended ?? at) : auto];
  });
}
