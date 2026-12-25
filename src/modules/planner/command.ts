// The pure part of Arcanus's planner in the chat: which messages ask it to remind, schedule, add, move, finish, find or
// plan something, and what they name. No browser, so command.check.ts runs it in Node and the router (brain/routes.ts)
// imports it. Strict on purpose, like workspace/command.ts: a message it can't carry out exactly is left to the others.
import { spelled } from "./spell.ts"; // with its extension, for Node
import { dayOf, minutesIn, parseWhen, repeats, type When } from "./when.ts";

export type View = "board" | "calendar" | "schedule" | "automations" | "notes" | "map";
export type PlannerCommand =
  /** `when` null: no time was said, so it is asked for. */
  | { kind: "remind"; what: string; when: When | null }
  /** Something Arcanus does by itself: a message to itself, or a script by name. */
  | { kind: "job"; what: string; when: When; script?: string }
  | { kind: "heartbeat"; on: boolean; when: When | null }
  /** `nudge`: a reminder was asked for too, this many minutes before. `title` "": not said, so it is asked for. */
  | { kind: "event"; title: string; when: When | null; place?: string; nudge?: number }
  /** `board` "": none said. */
  | { kind: "task"; title: string; when: When | null; board: string; high: boolean; nudge?: number }
  /** To be reminded of something so many minutes before it. `when`: the time it is at, when that was said. */
  | { kind: "nudge"; what: string; when: When | null; nudge: number }
  /** Something coming up that was told, not asked to be kept: whether to keep it is asked. */
  | { kind: "offer"; event: PlannerEvent }
  /** About the planner, but not what to do there. Said so: the language model would make up that it did it. */
  | { kind: "unclear"; why: "several" | "" }
  | { kind: "move"; task: string; column: string }
  | { kind: "reschedule"; what: string; when: When }
  | { kind: "remove"; what: string; of: string }
  /** Nothing of that name on the planner: left to the chat. */
  | { kind: "when"; what: string }
  | { kind: "agenda"; from: string; days: number; label: string; open: boolean }
  | { kind: "tasks"; which: "open" | "late" | "next" }
  | { kind: "jobs" }
  | { kind: "open"; view: View }
  | { kind: "board"; title: string }
  | { kind: "note"; text: string }
  | { kind: "map"; about: string }
  | { kind: "branch"; text: string; map: string }
  /** The language model drafts the steps; nothing is added until you say so. */
  | { kind: "draft"; goal: string }
  /** Who is on the team (AGENTS.md). `about`: what the agent does, or its new name. "": not said, so it is asked for. */
  | { kind: "agent"; act: "add" | "remove" | "change" | "tell" | "rename" | "list"; name: string; about: string }
  | { kind: "answer"; yes: boolean }
  | { kind: "snooze"; when: When };

export type PlannerEvent = Extract<PlannerCommand, { kind: "event" }>;
/** A command short of something: a yes ("offer"), its time, or what it is. */
type Unfinished = Extract<PlannerCommand, { kind: "event" | "remind" | "task" }>;
type Asked = { for: "draft" } | { for: "offer" | "time" | "what"; command: Unfinished };

let asked: Asked | null = null, askedAt = 0;
const ASK_MS = 120_000;
/** Arcanus showed a draft and asked whether to add it: for two minutes, a yes or a no is about that. */
export const awaitDraft = () => void ([asked, askedAt] = [{ for: "draft" }, Date.now()]);
/** Arcanus asked whether to keep `command`, when it is or what it is: for two minutes, a few words can answer that. */
export const awaitAnswer = (want: "offer" | "time" | "what", command: Unfinished) => void ([asked, askedAt] = [{ for: want, command }, Date.now()]);
export const plannerAsked = () => asked;
export const plannerMovedOn = () => void (asked = null);
/** Whether a message sent at `sentAt` came before the question now waiting, so it can't be its answer. */
export const draftSentTooSoon = (sentAt: number) => !!asked && sentAt < askedAt;
const YES = /^(?:yes|yeah|yep|sure|ok|okay|go ahead|do it|(?:yes )?(?:please )?(?:(?:yes|yeah|sure|ok|okay) )?(?:add|keep|use|save|approve|put) (?:it|them|those|these|all(?: of them)?|the (?:plan|tasks|steps|draft)))(?: (?:please|do it|go ahead|(?:to|on|in) my (?:planner|board|tasks|to-?do list|calendar)))?$/i;
const NO = /^(?:no|nope|don'?t|cancel|never ?mind|(?:no )?(?:discard|drop|forget) (?:it|them|the (?:plan|draft)))(?: (?:please|thanks|thank you|don'?t))?$/i;

const ASKED = /^(?:(?:please|kindly|arcanus|hey|hi|hey arcanus|can you|could you|would you|will you|i want you to|i need you to|now|also|and|then)[,\s]+)+/i;
const DO =
  /^(?:please\s+)?(?:search|look|check|find|tell|give|show|read|open|run|start|execute|launch|summari[sz]e|say|list|play|write|browse|go to|review|update|get|make|create|send|ask|report|calculate|count|google|pull|commit|save|draw|research|compare|use (?:your|the) (?:ai )?(?:agents|team))\b/i;
const EVENT = "meeting|appointment|event|call|interview|class|lesson|session|visit|lunch|dinner|breakfast|brunch|date|standup|stand-up|sync|party|reservation|check-?up|webinar|demo|flight|rehearsal|practice|game|birthday|anniversary";
const COLUMN = "to-?\\s?do|doing|in progress|done|complete|completed|finished|backlog|review|in review|testing|blocked|waiting|next|someday|later|ideas";
const MINE = "(?:my|the|your|our)";

const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "");
const unquoted = (text: string) => tidy(text).replace(/^["“'‘]+|["”'’]+$/g, "").trim();
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** What is left of a title once its time is out: no "to", "called" or "for" hanging at either end. */
const titled = (text: string): string => unquoted(tidy(text).replace(/^(?:to|that|about|of|called|named|titled|saying|that says|for me to|for)\s+/i, "").replace(/\s+(?:on|at|by|for|to|due|in|from|starting)$/i, ""));

/** The stretch of days a question is about, and the question without it. Today when none is said. */
function range(text: string, now: Date): { from: string; days: number; label: string; rest: string; said: boolean } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const at = (offset: number) => dayOf(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));
  const m = text.match(/\s*\b(?:for |on |in )?(?:(?:the )?(?:rest of )?(this|next|the) (week|month|weekend)|(?:the )?(?:next|coming) (\d+|few|couple of) days|(?:over )?the next (?:7 days|week))\b/i);
  if (m) {
    const rest = tidy(text.replace(m[0], " "));
    const unit = m[2]?.toLowerCase(), next = /next/i.test(m[1] ?? "");
    const toMonday = (8 - now.getDay()) % 7 || 7; // weeks start on Monday
    if (unit === "week") return { from: at(next ? toMonday : 0), days: next ? 7 : toMonday, label: next ? "next week" : "this week", rest, said: true };
    if (unit === "weekend") return { from: at(((6 - now.getDay() + 7) % 7) + (next ? 7 : 0)), days: 2, label: next ? "next weekend" : "this weekend", rest, said: true };
    if (unit === "month") {
      const first = next ? new Date(today.getFullYear(), today.getMonth() + 1, 1) : today;
      const end = new Date(first.getFullYear(), first.getMonth() + 1, 1);
      return { from: dayOf(first), days: Math.round((end.getTime() - first.getTime()) / 86_400_000), label: next ? "next month" : "this month", rest, said: true };
    }
    const n = /^\d+$/.test(m[3] ?? "") ? Math.min(Number(m[3]), 90) : m[3] ? 3 : 7;
    return { from: at(0), days: n, label: `the next ${n} days`, rest, said: true };
  }
  const when = parseWhen(text, now);
  if (!when || repeats(when.rule)) return { from: at(0), days: 1, label: "today", rest: tidy(text), said: false };
  const from = when.rule.slice(0, 10);
  return { from, days: 1, label: "", rest: when.rest, said: true };
}

const THINGS = "calendar|schedule|agenda|planner|plans?|plate|appointments?|meetings?|events?";
const AGENDA = [
  new RegExp(`^what(?:'s|’s|s| is| are)(?: on)? my (?:${THINGS})(?: (?:look|looking) like)?(?: for)?$`, "i"),
  new RegExp(`^(?:what|how) (?:does|do|is) my (?:day|week|weekend|month|${THINGS}) (?:look(?: like)?|looking)$`, "i"),
  new RegExp(`^(?:show|tell|give|read|list)(?: me)? (?:what(?:'s|’s| is) on )?my (?:${THINGS})(?: for)?$`, "i"),
  /^what (?:do i have|have i got|am i doing)(?: (?:to do|on|planned|scheduled|coming up|going on))?(?: for)?$/i,
  /^(?:do i have|have i got) (?:anything|something|(?:any|an?|my) (?:meetings?|appointments?|events?|plans|tasks|reminders))(?: (?:planned|scheduled|on|to do|coming up))?(?: for)?$/i,
  /^am i (?:free|busy|available)$/i,
  /^(?:please )?plan my (?:day|week)$/i,
];
/** Without "my", only with a day said: "what's on this week". */
const ON = /^what(?:'s|’s|s| is) (?:on|planned|scheduled|coming up|due)\b/i;

function agendaAsk(asking: string, now: Date): PlannerCommand | null {
  const text = asking.replace(/\s+later(?: today)?$/i, " today");
  const { from, days, label, rest, said } = range(text, now);
  const asked = AGENDA.some((re) => re.test(rest)) || (said && ON.test(text) && /^what\S*(?: is)?(?: (?:on|planned|scheduled|coming up|due))?$/i.test(rest)) ? rest : AGENDA.some((re) => re.test(text)) ? text : null;
  if (!asked) return null;
  const week = /\bmy week\b/i.test(asked) && days === 1;
  return { kind: "agenda", from, days: week ? 7 : days, label: week ? "the next 7 days" : label, open: /^(?:show|open)\b/i.test(text) };
}

const VIEWS: [RegExp, View][] = [
  [/^(?:planner(?: engine)?|kanban(?: board)?|(?:task |project )?boards?|to-?do list|projects)$/i, "board"],
  [/^calendar$/i, "calendar"],
  [/^(?:scheduler?|cron jobs|scheduled jobs)$/i, "schedule"],
  [/^(?:automations?|(?:ai )?agents|(?:ai |agent )?team)$/i, "automations"],
  [/^(?:mind ?maps?)$/i, "map"],
];

// ------------------------------------------------------------------ the team

const AGENT = "(?:ai )?agent";
/** "add an agent called tester that writes unit tests", "remove the reviewer agent": who is on Arcanus's team. Not "build an
 *  AI agent in python", which is code, nor "ask the reviewer agent to check this", which is work for it. */
function agentAsk(text: string): PlannerCommand | null {
  let m: RegExpMatchArray | null;
  const is = (act: Extract<PlannerCommand, { kind: "agent" }>["act"], name = "", about = ""): PlannerCommand => ({ kind: "agent", act, name: unquoted(name), about: unquoted(about) });
  const whose = "(?:(?:the|my|your|our)\\s+)?";
  const team = "(?:\\s+(?:to|on|from|in|off) (?:the|my|your|our) team)?";
  if ((m = text.match(new RegExp(`^(?:add|create|make|new|hire)\\s+(?:me\\s+)?(?:an?\\s+|another\\s+)?(?:new\\s+)?(?:((?!ai\\b)[\\w-]+(?:\\s+(?!ai\\b)[\\w-]+)?)\\s+)?${AGENT}${team}(?:\\s+(?:called|named)\\s+(["“']?[\\w-]+(?:\\s+(?!that\\b|who\\b|which\\b|to\\b|for\\b|and\\b)[\\w-]+){0,2}["”']?))?${team}(?:\\s*[,:]?\\s*(?:(?:and|that|who|which|to|for)(?:\\s+(?:should|can|will|it should))?)\\s+(.+))?$`, "i"))) && (m[1] || m[2] || m[3])) return is("add", m[2] ?? m[1], m[3]);
  if ((m = text.match(new RegExp(`^(?:remove|delete|fire|drop|dismiss)\\s+${whose}(?:([\\w -]+?)\\s+${AGENT}|${AGENT}\\s+(?:called\\s+|named\\s+)?(["“']?[\\w-]+(?: [\\w-]+){0,2}["”']?))${team}$`, "i")))) return is("remove", m[1] ?? m[2]);
  if ((m = text.match(new RegExp(`^rename\\s+${whose}(?:([\\w -]+?)\\s+${AGENT}|${AGENT}\\s+([\\w-]+))\\s+(?:to|as)\\s+(.+)$`, "i")))) return is("rename", m[1] ?? m[2], m[3]);
  if ((m = text.match(new RegExp(`^(?:change|update|edit|set)\\s+${whose}([\\w -]+?)\\s+${AGENT}(?:'s (?:job|role|instructions?|task))?\\s+(?:to|so (?:that )?it|and have it)\\s+(.+)$`, "i")))) return is("change", m[1], m[2]);
  if ((m = text.match(new RegExp(`^tell\\s+${whose}([\\w -]+?)\\s+${AGENT}\\s+to\\s+((?:always|never|also|not)\\s+.+)$`, "i")))) return is("tell", m[1], m[2]);
  if (/^(?:list|who are|what are|which are|name)\s+(?:all\s+)?(?:of\s+)?(?:your|the|my)\s+(?:ai\s+)?agents$|^who(?:'s| is) on (?:your|the|my) (?:agent )?team$|^(?:what|which|how many) (?:ai )?agents (?:do you have|are there|are on (?:your|the|my) team)$/i.test(text)) return is("list");
  return null;
}

// ------------------------------------------------------------------ told, rather than asked for
// "I have a meeting at 10pm, mark my calendar and remind me later": what is coming up is told, and what to do with it is
// said beside it. The rules below read one request that starts with its verb, so such a message matched none of them and
// went to the language model, which can't touch the planner and made something up.

const UPCOMING = `${EVENT}|exam|quiz|wedding|concert|workshop|conference|seminar|training|trip|surgery|consultation|presentation|deadline|graduation|reunion`;
const CALENDARS = "calendar|schedule|agenda|planner|diary";
const LISTS = "to-?dos?(?:\\s+list)?|tasks?(?:\\s+list)?|list|backlog";
const DAY_WORD = "later|today|tonight|tomorrow|this|next|every|noon|midnight|(?:mon|tues|wednes|thurs|fri|satur|sun)day";
/** What such a message can open with before it says anything. */
const OPENING = String.raw`^(?:(?:so|well|ok|okay|btw|by the way|and|that|because|since|remember|about)\b[,\s]+)*`;
const TODO = new RegExp(`${OPENING}(?:i|we)(?:(?:'?ve got| have got| got| have| need| want| plan| ought|'?m supposed| am supposed|'?m going| am going|'?re going) to|'?m gonna| gotta| must| should|'?ll| will)\\s+(?!have\\b)`, "i");
const DOING = new RegExp(`${OPENING}(?:i|we)(?:'?m| am|'?re| are)\\s+(?!having\\b)(?=[a-z]+ing\\b)`, "i");
const HAVE = new RegExp(`${OPENING}(?:(?:i|we)(?:'?ve got| have got| got|'?ll have| will have|'?m having| am having|'?re having|'?ve| have)|there(?:'?s| is|'?ll be| will be)|it'?s)\\s+(?!to\\b)`, "i");
const IS_AT = new RegExp(`${OPENING}(?:my|our|the)\\s+(.+?)\\s+(?:is|starts|begins|will be)\\s+(?:set\\s+|scheduled\\s+)?(?=(?:(?:for|at|on|in|by|from)\\s|\\d|(?:${DAY_WORD})\\b))`, "i");

const AND = String.raw`(?:^|[\s,;.!-]+)(?:(?:and|then|so|also|but|please|just|can you|could you|would you|will you|i want you to|i need you to)\s+)*`;
const ENDS = String.raw`(?:\s+(?:please|for me|too|as well|then|now))*(?=\s*(?:$|[,;.!]|(?:and|then|also|please)\b))`;
const BEFORE = String.raw`((?:half an|an?|the|\w+)\s+(?:minute|min|hour|hr|day|night|week)s?(?:\s+and\s+a\s+half)?)\s+(?:before(?:hand)?|earlier|early|ahead|prior|in advance)`;
const REMIND = "(?:remind|notify|alert|ping)\\s+me";
/** "mark my calendar", "put it on my schedule": keep what I just told you. 1: a calendar, 2: a calendar or a list. */
const KEEP_IT = new RegExp(`${AND}(?:(?:mark|block)\\s+(?:(?:it|this|that)\\s+(?:on|in)\\s+)?${MINE}\\s+(${CALENDARS})|(?:put|add|save|mark|note|log|write|set|include|place)\\s+(?:it|this|that|them)(?:\\s+down)?\\s+(?:to|on|in|into)\\s+${MINE}\\s+(${CALENDARS}|${LISTS})|save the date)${ENDS}`, "i");
/** "remind me later", "remind me an hour before": of what I just told you. 1: how long before. */
const REMIND_IT = new RegExp(`${AND}(?:${REMIND}|don'?t let me forget)(?:\\s+(?:about|of)\\s+(?:it|that|this)|\\s+it)?(?:\\s+(?:later|then|on time|when it(?:'s| is) (?:near|close|time)|(?:at\\s+least\\s+)?${BEFORE}|before)(?:\\s+(?:it|that|then)(?:\\s+(?:starts|begins))?)?)*${ENDS}`, "i");
const REMIND_AT = new RegExp(`${AND}${REMIND}\\s+(?:(?:about|of)\\s+(?:it|that|this)\\s+)?((?:at|by|on|in|around|tomorrow|tonight|this)\\b[^,;]*)$`, "i");
/** "mark my calendar for …", "add to my calendar: …": the same, with what to keep after it. */
const KEEP_THIS = new RegExp(`^(?:(?:(mark|block(?:\\s+(?:off|out))?)\\s+${MINE}\\s+(?:${CALENDARS})|save the date)\\s*(?:[:,-]|(?:for|that|with|as)\\b)?|(?:add|put|save|note|log|write)\\s+(?:(?:it|this|down)\\s+)*(?:to|on|in|into)\\s+${MINE}\\s+(?:(${CALENDARS})|${LISTS})\\s*(?:[:,-]|that\\b)?)\\s*(.+)$`, "i");
const BEFORE_AN_EVENT = 10;

/** `text` without the "mark my calendar" and "remind me" said beside it, and what those asked. */
function asides(text: string, now: Date): { rest: string; keep: "" | "calendar" | "list"; blocked: boolean; nudge?: number; at?: When } {
  let rest = text, keep: "" | "calendar" | "list" = "", blocked = false, nudge: number | undefined, at: When | undefined;
  const without = (m: RegExpMatchArray) => tidy(`${rest.slice(0, m.index)} , ${rest.slice(m.index! + m[0].length)}`).replace(/\s+,/g, ",");
  let m = rest.match(REMIND_AT);
  const when = m?.index ? parseWhen(m[1], now) : null;
  if (when && !when.rest && !repeats(when.rule)) [rest, at] = [without(m!), when];
  for (let i = 0; i < 2 && (m = rest.match(KEEP_IT)); i++) [rest, keep] = [without(m), m[2] && new RegExp(`^(?:${LISTS})$`, "i").test(m[2]) ? "list" : "calendar"];
  if ((m = rest.match(REMIND_IT)) && !(m[1] && minutesIn(m[1]) === null)) [rest, nudge] = [without(m), m[1] ? minutesIn(m[1])! : BEFORE_AN_EVENT];
  if ((m = rest.match(KEEP_THIS))) [keep, blocked, rest] = [m[1] || m[2] || /^save/i.test(m[0]) ? "calendar" : "list", /^block/i.test(m[1] ?? ""), m[3]];
  return { rest: tidy(rest), keep, blocked, nudge, at };
}

const QUESTION = /^(?:what|when|where|which|who|whose|how|why|do|does|did|is|are|am|was|were|can|could|will|would|should|any)\b/i;

/** An appointment as it was said: "a meeting with Ana friday from 3 to 4 at the Marco Polo Hotel". */
function appointment(said: string, now: Date): PlannerEvent {
  const when = parseWhen(said, now, { lengths: true });
  let title = titled((when?.rest ?? said).replace(/^(?:me\s+)?(?:an?|another|my|the)\s+(?:new\s+)?/i, "").replace(/^event\s+(?=called|named|for|titled|about)/i, ""));
  title = title.replace(/^(?:called|named|titled)\s+/i, "");
  if (/^(?:it|this|that|them|these|something)$/i.test(title)) title = "";
  // "in Davao City", "at the Marco Polo Hotel": a place is said with a capital.
  const where = title.match(/^(.+?)\s+(?:at|in)\s+((?:the\s+)?[A-Z][\w'.-]*(?:\s+(?:[A-Z][\w'.-]*|of|de|the|and))*)$/);
  return { kind: "event", title: upper(unquoted(where?.[1] ?? title)), when, ...(where ? { place: where[2] } : {}) };
}

/** What a statement says is coming up. `how` "": it isn't put as one ("dentist friday 3pm"). */
function told(said: string, now: Date): { how: "todo" | "doing" | "have" | ""; event: PlannerEvent } {
  const how = TODO.test(said) ? "todo" : DOING.test(said) ? "doing" : HAVE.test(said) || IS_AT.test(said) ? "have" : "";
  // The sentence that tells it: what comes after is about something else.
  const first = said.replace(/(?<=\p{L}{3}|[ap]m|\d)[.;!?]\s[^]*$/iu, "");
  return { how, event: appointment(first.replace(how === "todo" ? TODO : how === "doing" ? DOING : HAVE, "").replace(IS_AT, "$1 "), now) };
}

const several = (title: string, now: Date) => !!parseWhen(title, now)?.timed;

/** What was told, with what to do with it said beside it. Null: no such thing beside it, or nothing told. */
function toldAndAsked(text: string, now: Date): PlannerCommand | null {
  const { rest, keep, blocked, nudge, at } = asides(text, now);
  if (!keep && nudge === undefined && !at) return null;
  if (!rest) return keep === "calendar" ? { kind: "event", title: "", when: null, ...(nudge === undefined ? {} : { nudge }) } : null;
  if (QUESTION.test(rest)) return null;
  const before = (when: When | null) => {
    const lead = at && when && !when.allDay && !repeats(when.rule) ? Math.round((Date.parse(when.rule) - Date.parse(at.allDay ? `${at.rule}T09:00` : at.rule)) / 60_000) : undefined;
    const minutes = lead !== undefined && lead >= 0 ? lead : at ? BEFORE_AN_EVENT : nudge;
    return minutes === undefined ? {} : { nudge: minutes };
  };
  const own = read(rest, now);
  if (own?.kind === "event" || own?.kind === "task") return own.kind === "event" && several(own.title, now) ? { kind: "unclear", why: "several" } : { ...own, ...before(own.when) };
  if (own) return own.kind === "remind" ? own : null;
  const { how, event } = told(rest, now);
  if (keep === "list") return { kind: "task", title: event.title, when: event.when, board: "", high: false, ...before(event.when) };
  const named = new RegExp(`\\b(?:${UPCOMING})\\b`, "i").test(event.title);
  if (!event.when && !keep && !named && how !== "todo") return null;
  if (several(event.title, now)) return { kind: "unclear", why: "several" };
  if (!keep && (how === "todo" || !named)) return { kind: "remind", what: event.title, when: at ?? event.when };
  return { ...event, title: event.title || (blocked ? "Blocked" : ""), ...before(event.when) };
}

/** Something coming up, told and no more: "I have a meeting at 10pm". Only that, with a day or an hour, is offered to be kept. */
function toldOnly(text: string, now: Date): PlannerCommand | null {
  if (QUESTION.test(text) || DO.test(text)) return null;
  const soon = /\s+(?:later|soon)$/i;
  const { how, event } = told(text.replace(soon, ""), now);
  const { title, when } = event;
  // "I have a meeting later": when it is, is asked.
  if (when ? repeats(when.rule) || (how !== "have" && (how || !when.timed)) : how !== "have" || !soon.test(text)) return null;
  // Of a kind that goes on a calendar, and nothing said after it ("… and I'm nervous"). A birthday is remembered instead.
  const plain = new RegExp(`^(?:(?!(?:for|about|of|with|to|at|in|on|from|the|an?|my)\\b)[\\w'-]+\\s+){0,${how ? 3 : 1}}(?:${UPCOMING})(?:\\s+(?:with|for|about|at|in|on)\\s.+)?$`, "i").test(title);
  if (!plain || /[,;.!?]|\b(?:and|but|because|so|any|if|that|which|i|you|me|i'm|birthday|anniversary)\b/i.test(title) || title.split(" ").length > 9) return null;
  return when ? { kind: "offer", event } : event;
}

/** What a few words answer, when Arcanus asked for a time or for what something is. */
function answered({ for: want, command }: Extract<Asked, { command: unknown }>, text: string, now: Date): PlannerCommand | null {
  const said = asides(text, now).rest.replace(/^(?:it's|it is|make it|let's say|say|maybe)\s+/i, "");
  if (want === "time") {
    const when = parseWhen(/^\d{1,2}$/.test(said) ? `at ${said}` : said, now, { lengths: command.kind === "event" });
    return when && !when.rest ? { ...command, when } : null;
  }
  // Not a question, nor a request of its own.
  if (want !== "what" || !said || QUESTION.test(said) || /^(?:tell|show|give|play|open|search|google)\b/i.test(said) || said.split(/\s+/).length > 14) return null;
  const { event } = told(said, now);
  if (!event.title) return null;
  const when = command.when ?? event.when;
  return command.kind === "event" ? { ...event, when, ...(command.nudge === undefined ? {} : { nudge: command.nudge }) } : command.kind === "task" ? { ...command, title: event.title, when } : { ...command, what: event.title, when };
}

/** Asks for something on the planner, whatever that is. */
const UNREAD = new RegExp(`^(?:mark|put|add|set|block|book|schedule|cancel|remove|delete|move|update|change|edit|clear|arrange|organi[sz]e)\\b.*\\b${MINE}\\s+(?:calendar|planner|agenda|to-?do list|reminders?)$`, "i");

/** The planner command in `input`, or null when it asks nothing of the kind. */
export function plannerCommand(input: string, now = new Date()): PlannerCommand | null {
  const bare = spelled(input.trim().replace(/[.!?]+$/, "").replace(/’/g, "'").replace(/@\s?(?=\d)/g, "at "));
  const waiting = asked && Date.now() - askedAt < ASK_MS ? asked : null;
  if (waiting) {
    const said = bare.replace(/,/g, "");
    if (NO.test(said)) return { kind: "answer", yes: false };
    if ((waiting.for === "draft" || waiting.for === "offer") && YES.test(said)) return { kind: "answer", yes: true };
    if (waiting.for === "offer" && !asides(bare, now).rest) return { kind: "answer", yes: true }; // "mark my calendar and remind me"
  }
  if (/\bartifact\b/i.test(bare)) return null; // the artifact route's
  const text = bare.replace(ASKED, "").replace(/\s+please$/i, "").trim();
  const command = toldAndAsked(text, now) ?? read(text, now);
  if (command) return command;
  const answer = waiting && waiting.for !== "draft" && waiting.for !== "offer" ? answered(waiting, text, now) : null;
  if (answer) return answer;
  if (/\?\s*$/.test(input)) return null;
  return toldOnly(text, now) ?? (UNREAD.test(text) ? { kind: "unclear", why: "" } : null);
}

const CLAIMS = /\bI(?:(?:'ve|’ve| have)?\s+(?:(?:now|just|already|also|successfully)\s+)*(?:added|scheduled|set(?: up)?|booked|marked|created|put|made)\b|(?:'ll|’ll| will)\s+(?:(?:now|also)\s+)?(?:add|schedule|set(?: up)?|book|mark|create|put|make)\b)[^.!?\n]{0,60}\b(?:calendar|planner|reminders?|appointment|meeting|alarm|to-?do list|schedule)\b|\bI(?:'ll|’ll| will)\s+(?:be sure to\s+)?(?:remind|notify|alert) you\b|\b(?:reminder|appointment|meeting|alarm|event)\b[^.!?\n]{0,40}\bhas been (?:added|set|scheduled|created|booked)\b/i;
/** Whether a reply says something was put on the planner. The language model can't do that, so from it, it is made up. */
export const claimsPlanWork = (reply: string) => CLAIMS.test(reply);

/** One request, that starts with what to do. */
function read(text: string, now: Date): PlannerCommand | null {
  let m: RegExpMatchArray | null;

  // ---- the team, before "remove the …" and "add …" take it for a task's
  const agent = agentAsk(text);
  if (agent) return agent;

  // ---- again in a while
  if ((m = text.match(/^(?:snooze(?: it| that| this)?|remind me again)(?:\s+(.+))?$/i))) {
    const said = m[1]?.replace(/^for\s+/i, "") ?? "10 minutes";
    const when = parseWhen(/^\d|^(?:an?|half|\w+ (?:minutes?|hours?))\b/i.test(said) ? `in ${said}` : said, now);
    return when && !when.rest && !repeats(when.rule) ? { kind: "snooze", when } : null;
  }

  // ---- remind me. Not "remind me what we talked about": that asks for what was said (brain/context.ts).
  if ((m = text.match(/^(?:(?:remind|notify|alert|ping) me|don'?t let me forget|(?:set|create|add|make|give)(?: me)?(?: (?:a|an|another))? (?:reminder|alarm)|reminder(?=\s*:)|wake me(?: up)?)\b(.*)$/i)) && !/^\s*(?:of |about )?(?:what|who|whom|how|where|why|which|when|whether|if)\b/i.test(m[1])) {
    // "an hour before my meeting at 10pm": the time is the meeting's.
    const early = m[1].match(new RegExp(`^\\s*(?:(?:later|at least)\\s+)?(?:${BEFORE}|before)\\s+(?:my|our|the)\\s+(?!end\\b)(.+)$`, "i"));
    const minutes = early?.[1] ? minutesIn(early[1]) : BEFORE_AN_EVENT;
    if (early && minutes !== null) {
      const { title, when } = appointment(early[2], now);
      return { kind: "nudge", what: title.charAt(0).toLowerCase() + title.slice(1), when, nudge: minutes };
    }
    // "remind me I have a meeting at 10pm": before it, not as it starts.
    const coming = HAVE.test(m[1].trim()) ? told(m[1].trim(), now).event : null;
    if (coming?.when && new RegExp(`\\b(?:${UPCOMING})\\b`, "i").test(coming.title)) return { ...coming, nudge: BEFORE_AN_EVENT };
    const when = parseWhen(/^wake/i.test(text) ? `wake ${m[1]}` : m[1], now);
    const what = titled((when?.rest ?? m[1]).replace(/^\s*(?:wake|later)\b/i, ""));
    return { kind: "remind", what: what ? upper(what) : /alarm/i.test(text) ? "Alarm" : /^wake/i.test(text) ? "Time to wake up" : "", when };
  }
  if ((m = text.match(/^stop reminding me(?: (?:to|about|of|that))?\s+(.+)$/i))) return { kind: "remove", what: unquoted(m[1]), of: "reminder" };

  // ---- the heartbeat
  if ((m = text.match(/^(?:turn|switch) (on|off) (?:the |your |my )?heartbeat$|^(?:(start|stop|enable|disable) (?:the |your |my )?heartbeat)$/i))) return { kind: "heartbeat", on: /^(?:on|start|enable)$/i.test(m[1] ?? m[2]), when: null };

  // ---- what Arcanus does by itself: "every weekday at 8 search for AI news", "tomorrow at 9 open spotify"
  const first = /^(?:every|each|daily|hourly|weekly|monthly|nightly|at|in|on|tomorrow|cron|[\d*][\d*,/-]*\s+[\d*])/i.test(text);
  const scheduled = text.match(/^(?:schedule|automate)\s+(?:(?:a|the) (?:job|task|message) to\s+|to\s+)?(.+)$/i);
  if (first || scheduled || DO.test(text)) {
    const when = parseWhen(scheduled?.[1] ?? text, now);
    const again = !!when && repeats(when.rule);
    // With the time first, or "schedule" said, the rest is what to do. After it ("tell me a joke every day at 9") only
    // with an hour or a step: "show me what people eat every day" is a question.
    // A question too, when it is clear it is to be asked again and again: "every morning at 7 what's the weather in Cebu".
    const asked = first && again && when.timed && /^(?:what|who|when|where|which|how|is|are|will|does|do)\b/i.test(when.rest);
    if (when && (asked || DO.test(when.rest)) && (scheduled ? true : first ? again || when.timed : again && when.timed)) {
      const what = upper(unquoted(when.rest));
      if (again && /^(?:check|review|look (?:at|over)) (?:my|the) (?:plan|planner|tasks|to-?do list|calendar|schedule)$/i.test(what)) return { kind: "heartbeat", on: true, when };
      const script = what.match(/^(?:run|start|execute|launch)\s+(?:(?:the|my|your|a)\s+)?(?:script\s+(?:called\s+|named\s+)?(.+)|(.+?)\s+script)$/i);
      return { kind: "job", what, when, ...(script ? { script: unquoted(script[1] ?? script[2]) } : {}) };
    }
  }

  // ---- questions
  const agenda = agendaAsk(text, now);
  if (agenda) return agenda;
  if (/^(?:what(?:'s| is| tasks are)|show(?: me)?|which tasks are|do i have any(?:thing)?|is anything|list)(?: my)? (?:overdue|late)(?: tasks?)?$/i.test(text)) return { kind: "tasks", which: "late" };
  if (/^(?:what are|what's|show(?: me)?|list|tell me|read(?: me)?|give me)(?: all)?(?: of)? my (?:open |current |pending |remaining |unfinished )?(?:tasks|to-?dos?(?: list)?|task list)$/i.test(text)) return { kind: "tasks", which: "open" };
  if (/^what (?:should|do) i (?:do|work on|have to do) (?:next|now|first)$|^what's (?:next )?on my (?:to-?do list|task list|board)$|^what(?:'s| is) my next task$/i.test(text)) return { kind: "tasks", which: "next" };
  if (/^(?:what are|what|which|show(?: me)?|list)(?: all)?(?: of)? (?:my|your|the) (?:reminders|scheduled (?:jobs|tasks|messages)|cron jobs|automations|jobs)(?: (?:do (?:i|you) have|are there|are set))?$|^what (?:reminders|scheduled jobs|automations) do (?:i|you) have$|^what are you scheduled to do$/i.test(text)) return { kind: "jobs" };

  if ((m = text.match(new RegExp(`^(?:when|what time|what day)(?:'s| is| are) (?:(?:my|our) (?:next )?(.+)|(?:the|next) (.*\\b(?:${EVENT})\\b.*))$`, "i")))) return { kind: "when", what: unquoted((m[1] ?? m[2]).replace(/\s+(?:later|today|tonight|tomorrow)$/i, "")) };

  // ---- open it. "open my calendar", not "open the calendar app"
  if ((m = text.match(/^(?:open|show(?: me)?|go to|pull up|switch to|launch)(?: up)?\s+(?:(?:my|the|your)\s+)?(.+)$/i))) {
    const named = m[1].replace(/\s+(?:tab|view|section|page)(?:\s+(?:of|in|on)\s+(?:my |the |your )?planner(?: engine)?)?$/i, ""); // "the automations tab"
    const view = VIEWS.find(([re]) => re.test(named))?.[1];
    if (view) return { kind: "open", view };
  }

  // ---- mind maps
  if ((m = text.match(/^add\s+(.+?)\s+to\s+(?:the|my)\s+(?:(.+?)\s+)?mind ?map$/i))) return { kind: "branch", text: unquoted(m[1]), map: unquoted(m[2] ?? "") };
  if ((m = text.match(/^(?:make|create|draw|start|build|new)\s+(?:me\s+)?(?:a\s+)?(?:new\s+)?mind ?map(?:\s+(?:about|of|for|on|called|named))?(?:\s+(.+))?$/i))) return { kind: "map", about: upper(unquoted(m[1] ?? "")) };

  // ---- notes. Kept with what Arcanus remembers, so it recalls them. Notepad's are the device's.
  if (!/\bnotepad\b/i.test(text) && (m = text.match(/^(?:(?:take|make|add|save|keep)\s+(?:a|this|another)\s+(?:quick\s+)?note(?![- ]?(?:book|pad|s\b))|note(?:\s+to\s+self)?(?=\s*:|\s+that\b)|jot down)\s*[:,]?\s*(?:(?:that|saying|about|of|to self)\b\s*[:,]?\s*)?(.+)$/i))) return { kind: "note", text: upper(unquoted(m[1])) };

  // ---- a plan, drafted by the language model
  if (
    (m = text.match(/^(?:make|create|draft|write|give)(?: me)? (?:a|an|the) (?:(?:project|action|step[- ]by[- ]step|detailed|simple|quick|short)\s+)*plan (?:for|to|on)\s+(.+)$/i)) ??
    (m = text.match(/^break\s+(?:down\s+)?(.+?)\s+(?:down\s+)?into\s+(?:tasks|steps)$|^break down (?:the (?:task|project|goal)\s+)(.+)$/i)) ??
    (m = text.match(/^plan(?:\s+out)?\s+((?:an?|my|our|the|how to)\s+.+)$/i))
  ) {
    const goal = unquoted((m[1] ?? m[2]).replace(/^how to\s+/i, ""));
    // "plan a meeting for friday at 3" is an appointment, below.
    if (goal && !(new RegExp(`^(?:an?|my|the)?\\s*(?:\\S+\\s+){0,2}(?:meeting|appointment|call)\\b`, "i").test(goal) && parseWhen(goal, now))) return { kind: "draft", goal: upper(goal.replace(/^(?:an?|the|my|our)\s+/i, "")) };
  }

  // ---- boards
  if ((m = text.match(/^(?:create|make|start|add|new|set up)\s+(?:me\s+)?(?:a\s+)?(?:new\s+)?(?:(?:kanban|planner|task)\s+)?(?:project|board)\s+(?:called|named|for)\s+(.+)$/i))) return { kind: "board", title: upper(unquoted(m[1])) };

  // ---- tasks: "add a task to call Ana friday to the launch board", "put milk on my to-do list"
  const intoBoard = (said: string): [string, string] => {
    const b = said.match(new RegExp(`^(.*?)\\s+(?:to|in|on|for|under)\\s+${MINE}\\s+(.+?)\\s+(?:board|project)$`, "i"));
    return b ? [b[1], unquoted(b[2])] : [said, ""];
  };
  const task = (said: string, board: string, high: boolean): PlannerCommand => {
    const urgent = /\s+(?:with\s+)?(?:high priority|urgent(?:ly)?|asap)$/i;
    const when = parseWhen(said.replace(urgent, ""), now);
    return { kind: "task", title: upper(titled(when?.rest ?? said.replace(urgent, ""))), when, board, high: high || urgent.test(said) };
  };
  if ((m = text.match(/^(?:add|create|make|new)\s*(?:me\s+)?(?:an?\s+|another\s+)?(?:new\s+)?(?:(high[- ]priority|urgent|important)\s+)?(?:task|to-?do)(?!\s*list|s\b)(?:\s+item)?\b\s*[:,]?\s*(.*)$/i))) {
    const [said, board] = intoBoard(` ${m[2]}`);
    return task(said, board, !!m[1]);
  }
  if ((m = text.match(new RegExp(`^(?:add|put)\\s+(.+?)\\s+(?:to|on|in|into)\\s+${MINE}\\s+(?:to-?dos?(?:\\s+list)?|tasks?(?:\\s+(?:list|board))?|kanban(?:\\s+board)?|planner|backlog|board|(.+?)\\s+(?:board|project))((?:\\s+(?:on|at|by|due|for|every|tomorrow|today|tonight|next|this|in)\\b.*)?)$`, "i")))) return task(`${m[1]}${m[3] ?? ""}`, unquoted(m[2] ?? ""), false);

  // ---- moving and finishing
  if ((m = text.match(new RegExp(`^mark\\s+(?:${MINE}\\s+)?(?:task\\s+)?(.+?)(?:\\s+task)?\\s+(?:as\\s+)?(${COLUMN})$`, "i"))) ?? (m = text.match(new RegExp(`^(?:move|put|drag|shift)\\s+(?:${MINE}\\s+)?(?:task\\s+)?(.+?)(?:\\s+task)?\\s+(?:to|into|in|under)\\s+(?:(?:the\\s+)?(${COLUMN})(?:\\s+column)?|the\\s+(.+?)\\s+column)$`, "i"))))
    return { kind: "move", task: unquoted(m[1]), column: unquoted(m[2] ?? m[3]) };
  if ((m = text.match(/^(?:i(?:'ve| have)?\s+)?(?:finish(?:ed)?|completed?|check off|tick off|close|done with)\s+(?:(?:the|my)\s+)?(?:task\s+(.+)|(.+?)\s+task)$|^(?:the\s+)?task\s+(.+?)\s+is\s+(?:done|finished|complete)$/i))) return { kind: "move", task: unquoted(m[1] ?? m[2] ?? m[3]), column: "done" };
  if ((m = text.match(/^(?:start|begin|work on)\s+(?:(?:the|my)\s+)?(?:task\s+(.+)|(.+?)\s+task)$/i))) return { kind: "move", task: unquoted(m[1] ?? m[2]), column: "doing" };
  if ((m = text.match(new RegExp(`^(?:reschedule|postpone|push(?: back)?|move)\\s+(?:${MINE}\\s+)?(.+?)\\s+(?:to|until|till)\\s+(.+)$`, "i")))) {
    // The whole of what follows "to" is a time, or it is not about time at all: "move notes.txt to the Archive folder".
    const when = parseWhen(/^\d{1,2}(?::\d\d)?$/.test(m[2]) ? `at ${m[2]}` : m[2], now);
    if (when && !when.rest) return { kind: "reschedule", what: unquoted(m[1]), when };
  }
  const OF = "task|to-?do|reminder|appointment|meeting|event|(?:scheduled )?job|alarm";
  // "cancel my meeting", "cancel my meeting at 10pm": the kind of thing is its name.
  if ((m = text.match(new RegExp(`^(?:delete|remove|cancel|drop|unschedule)\\s+${MINE}\\s+(appointment|meeting|event)(?:\\s+(.+))?$`, "i"))) && (!m[2] || /^later$/i.test(m[2]) || parseWhen(m[2], now)?.rest === "")) return { kind: "remove", what: m[1], of: m[1].toLowerCase() };
  if ((m = text.match(new RegExp(`^(?:cancel|delete|remove|turn off|stop)\\s+(?:${MINE}\\s+)(alarm|reminder)$`, "i")))) return { kind: "remove", what: m[1], of: m[1].toLowerCase() };
  if ((m = text.match(new RegExp(`^(?:delete|remove|cancel|drop|unschedule)\\s+(?:${MINE}\\s+)?(?:(${OF})\\s+(?:to\\s+|for\\s+|about\\s+|called\\s+|named\\s+)?(.+)|(.+?)\\s+(${OF}))$`, "i")))) return { kind: "remove", what: unquoted(m[2] ?? m[3]), of: (m[1] ?? m[4]).toLowerCase().replace(/^scheduled /, "") };

  // ---- appointments
  let event = "";
  const calendar = text.match(new RegExp(`^(?:add|put|place|save|schedule)\\s+(.+?)\\s+(?:to|on|in|into)\\s+${MINE}\\s+(?:calendar|agenda|schedule)\\b(.*)$`, "i"));
  if (calendar) event = `${calendar[1]}${calendar[2]}`;
  else if ((m = text.match(/^schedule\s+(.+)$/i))) event = m[1];
  else if ((m = text.match(new RegExp(`^(?:book|set(?: up)?|arrange|add|create|make|new|plan)\\s+(?:me\\s+)?((?:(an?|another|my|the)\\s+(?:new\\s+)?(?:[\\w'-]+\\s+){0,2}?)?(?:${EVENT})\\b.*)$`, "i")))) event = m[1];
  if (!event) return null;
  const made = appointment(event, now);
  // "make a call", "set up a date picker", "add event listeners": no time, so only what is surely an appointment.
  if (!made.when && !calendar && !/^schedule\b/i.test(text) && !(m?.[2] && /\b(?:appointment|meeting|event)\b/i.test(event))) return null;
  return made;
}
