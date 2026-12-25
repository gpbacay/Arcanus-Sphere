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

/** What goes with an automation that is deleted: its sessions, but those another one still has. */
export function goesWith(auto: Automation, all: Automation[]): string[] {
  const others = new Set(all.filter((a) => a.id !== auto.id).flatMap(sessionsOf));
  return sessionsOf(auto).filter((id) => !others.has(id));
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
      at, ended: time(a.ended), state: STATES.find((s) => s === a.state) ?? "stopped", parts,
    };
    return [auto.state === "working" ? closed(auto, "stopped", auto.ended ?? at) : auto];
  });
}
