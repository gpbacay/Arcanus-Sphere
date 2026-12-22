// The pure part of Arcanus's planner in the chat: which messages ask it to remind, schedule, add, move, finish, find or
// plan something, and what they name. No browser, so command.check.ts runs it in Node and the router (brain/routes.ts)
// imports it. Strict on purpose, like workspace/command.ts: a message it can't carry out exactly is left to the others.
import { dayOf, parseWhen, repeats, type When } from "./when.ts"; // with its extension, for Node

export type View = "board" | "calendar" | "schedule" | "notes" | "map";
export type PlannerCommand =
  /** `when` null: no time was said, so it is asked for. */
  | { kind: "remind"; what: string; when: When | null }
  /** Something Arcanus does by itself: a message to itself, or a script by name. */
  | { kind: "job"; what: string; when: When; script?: string }
  | { kind: "heartbeat"; on: boolean; when: When | null }
  | { kind: "event"; title: string; when: When | null; place?: string }
  /** `board` "": none said. */
  | { kind: "task"; title: string; when: When | null; board: string; high: boolean }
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
  | { kind: "answer"; yes: boolean }
  | { kind: "snooze"; when: When };

let waiting = 0, askedAt = 0;
const ASK_MS = 120_000;
/** Arcanus showed a draft and asked whether to add it: for two minutes, a yes or a no is about that. */
export const awaitDraft = () => void (waiting = askedAt = Date.now());
export const plannerMovedOn = () => void (waiting = 0);
/** Whether a message sent at `sentAt` came before the question now waiting, so it can't be its answer. */
export const draftSentTooSoon = (sentAt: number) => waiting > 0 && sentAt < askedAt;
const YES = /^(?:yes|yeah|yep|sure|ok|okay|go ahead|do it|(?:yes )?(?:please )?(?:add|keep|use|save|approve) (?:it|them|those|these|all(?: of them)?|the (?:plan|tasks|steps|draft)))(?: (?:please|do it|go ahead|to my (?:planner|board|tasks|to-?do list)))?$/i;
const NO = /^(?:no|nope|don'?t|cancel|never ?mind|(?:no )?(?:discard|drop|forget) (?:it|them|the (?:plan|draft)))(?: (?:please|thanks|thank you|don'?t))?$/i;

const ASKED = /^(?:(?:please|arcanus|hey arcanus|can you|could you|would you|will you|i want you to|i need you to|now|also)[,\s]+)+/i;
const DO =
  /^(?:please\s+)?(?:search|look|check|find|tell|give|show|read|open|run|start|execute|launch|summari[sz]e|say|list|play|write|browse|go to|review|update|get|make|create|send|ask|report|calculate|count|google|pull|commit|save|draw)\b/i;
const EVENT = "meeting|appointment|event|call|interview|class|lesson|session|visit|lunch|dinner|breakfast|brunch|date|standup|stand-up|sync|party|reservation|check-?up|webinar|demo|flight|rehearsal|practice|game|birthday|anniversary";
const COLUMN = "to-?\\s?do|doing|in progress|done|complete|completed|finished|backlog|review|in review|testing|blocked|waiting|next|someday|later|ideas";
const MINE = "(?:my|the|your|our)";

const tidy = (text: string) => text.replace(/\s+/g, " ").replace(/^[\s,;:.-]+|[\s,;:.-]+$/g, "");
const unquoted = (text: string) => tidy(text).replace(/^["“'‘]+|["”'’]+$/g, "").trim();
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** What is left of a title once its time is out: no "to", "called" or "for" hanging at either end. */
const titled = (text: string) => unquoted(tidy(text).replace(/^(?:to|that|about|of|called|named|titled|saying|that says|for me to|for)\s+/i, "").replace(/\s+(?:on|at|by|for|to|due|in|from|starting)$/i, ""));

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
  /^(?:do i have|have i got) (?:anything|something|any (?:meetings?|appointments?|events?|plans|tasks|reminders))(?: (?:planned|scheduled|on|to do|coming up))?(?: for)?$/i,
  /^am i (?:free|busy|available)$/i,
  /^(?:please )?plan my (?:day|week)$/i,
];
/** Without "my", only with a day said: "what's on this week". */
const ON = /^what(?:'s|’s|s| is) (?:on|planned|scheduled|coming up|due)\b/i;

function agendaAsk(text: string, now: Date): PlannerCommand | null {
  const { from, days, label, rest, said } = range(text, now);
  const asked = AGENDA.some((re) => re.test(rest)) || (said && ON.test(text) && /^what\S*(?: is)?(?: (?:on|planned|scheduled|coming up|due))?$/i.test(rest)) ? rest : AGENDA.some((re) => re.test(text)) ? text : null;
  if (!asked) return null;
  const week = /\bmy week\b/i.test(asked) && days === 1;
  return { kind: "agenda", from, days: week ? 7 : days, label: week ? "the next 7 days" : label, open: /^(?:show|open)\b/i.test(text) };
}

const VIEWS: [RegExp, View][] = [
  [/^(?:planner(?: engine)?|kanban(?: board)?|(?:task |project )?boards?|to-?do list|projects)$/i, "board"],
  [/^calendar$/i, "calendar"],
  [/^(?:scheduler?|automations?|cron jobs|scheduled jobs)$/i, "schedule"],
  [/^(?:mind ?maps?)$/i, "map"],
];

/** The planner command in `input`, or null when it asks nothing of the kind. */
export function plannerCommand(input: string, now = new Date()): PlannerCommand | null {
  const bare = input.trim().replace(/[.!?]+$/, "").replace(/’/g, "'");
  if (waiting && Date.now() - waiting < ASK_MS) {
    const said = bare.replace(/,/g, "");
    if (YES.test(said)) return { kind: "answer", yes: true };
    if (NO.test(said)) return { kind: "answer", yes: false };
  }
  if (/\bartifact\b/i.test(bare)) return null; // the artifact route's
  const text = bare.replace(ASKED, "").replace(/\s+please$/i, "").trim();
  let m: RegExpMatchArray | null;

  // ---- again in a while
  if ((m = text.match(/^(?:snooze(?: it| that| this)?|remind me again)(?:\s+(.+))?$/i))) {
    const said = m[1]?.replace(/^for\s+/i, "") ?? "10 minutes";
    const when = parseWhen(/^\d|^(?:an?|half|\w+ (?:minutes?|hours?))\b/i.test(said) ? `in ${said}` : said, now);
    return when && !when.rest && !repeats(when.rule) ? { kind: "snooze", when } : null;
  }

  // ---- remind me. Not "remind me what we talked about": that asks for what was said (brain/context.ts).
  if ((m = text.match(/^(?:remind me|(?:set|create|add|make|give)(?: me)? (?:a|an|another) (?:reminder|alarm)|wake me(?: up)?)\b(.*)$/i)) && !/^\s*(?:of |about )?(?:what|who|whom|how|where|why|which|when|whether|if)\b/i.test(m[1])) {
    const when = parseWhen(/^wake/i.test(text) ? `wake ${m[1]}` : m[1], now);
    const what = titled((when?.rest ?? m[1]).replace(/^\s*wake\b/i, ""));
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

  if ((m = text.match(new RegExp(`^(?:when|what time|what day)(?:'s| is| are) (?:(?:my|our) (?:next )?(.+)|(?:the|next) (.*\\b(?:${EVENT})\\b.*))$`, "i")))) return { kind: "when", what: unquoted(m[1] ?? m[2]) };

  // ---- open it. "open my calendar", not "open the calendar app"
  if ((m = text.match(/^(?:open|show(?: me)?|go to|pull up|switch to|launch)(?: up)?\s+(?:(?:my|the|your)\s+)?(.+)$/i))) {
    const view = VIEWS.find(([re]) => re.test(m![1]))?.[1];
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
  if ((m = text.match(new RegExp(`^(?:add|put)\\s+(.+?)\\s+(?:to|on|in)\\s+${MINE}\\s+(?:to-?dos?(?:\\s+list)?|tasks?(?:\\s+(?:list|board))?|kanban(?:\\s+board)?|planner|backlog|board|(.+?)\\s+(?:board|project))((?:\\s+(?:on|at|by|due|for|every|tomorrow|today|tonight|next|this|in)\\b.*)?)$`, "i")))) return task(`${m[1]}${m[3] ?? ""}`, unquoted(m[2] ?? ""), false);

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
  if ((m = text.match(new RegExp(`^(?:cancel|delete|remove|turn off|stop)\\s+(?:${MINE}\\s+)(alarm|reminder)$`, "i")))) return { kind: "remove", what: m[1], of: m[1].toLowerCase() };
  if ((m = text.match(new RegExp(`^(?:delete|remove|cancel|drop|unschedule)\\s+(?:${MINE}\\s+)?(?:(${OF})\\s+(?:to\\s+|for\\s+|about\\s+|called\\s+|named\\s+)?(.+)|(.+?)\\s+(${OF}))$`, "i")))) return { kind: "remove", what: unquoted(m[2] ?? m[3]), of: (m[1] ?? m[4]).toLowerCase().replace(/^scheduled /, "") };

  // ---- appointments
  let event = "";
  const calendar = text.match(new RegExp(`^(?:add|put|place|save|schedule)\\s+(.+?)\\s+(?:to|on|in|into)\\s+${MINE}\\s+(?:calendar|agenda|schedule)\\b(.*)$`, "i"));
  if (calendar) event = `${calendar[1]}${calendar[2]}`;
  else if ((m = text.match(/^schedule\s+(.+)$/i))) event = m[1];
  else if ((m = text.match(new RegExp(`^(?:book|set up|arrange|add|create|make|new|plan)\\s+(?:me\\s+)?((?:an?|another|my|the)\\s+(?:new\\s+)?(?:[\\w'-]+\\s+){0,2}?(?:${EVENT})\\b.*)$`, "i")))) event = m[1];
  if (event) {
    const when = parseWhen(event, now, { lengths: true });
    if (!when && !calendar && !/^schedule\b/i.test(text) && !/\b(?:appointment|meeting|event)\b/i.test(event)) return null; // "make a call", "set up a date picker"
    let title = titled((when?.rest ?? event).replace(/^(?:an?|another|my|the)\s+(?:new\s+)?/i, "").replace(/^event\s+(?=called|named|for|titled|about)/i, ""));
    title = title.replace(/^(?:called|named|titled)\s+/i, "");
    // "in Davao City", "at the Marco Polo Hotel": a place is said with a capital.
    const where = title.match(/^(.+?)\s+(?:at|in)\s+((?:the\s+)?[A-Z][\w'.-]*(?:\s+(?:[A-Z][\w'.-]*|of|de|the|and))*)$/);
    return { kind: "event", title: upper(unquoted(where?.[1] ?? title)), when, ...(where ? { place: where[2] } : {}) };
  }
  return null;
}
