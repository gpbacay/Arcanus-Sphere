// Swarm mode, the part without a browser: which messages need more than one agent, how a task is shared out, and what is
// put together at the end. conversation.ts runs it. Pure, so swarm.check.ts runs it in Node.
import { clip, sayNeeds, type Job, type Need } from "./contract.ts"; // with its extension, for Node

/** An agent, as much of it as is needed here (.arcanus/AGENTS.md). */
export type Agent = { name: string; description: string; body: string; beside?: boolean; uses?: string[] };
/** One agent's part. Parts of the same `stage` are worked on at the same time. */
export type Part = { role: string; what: string; stage: number };
type Turn = { role: "system" | "user" | "assistant"; content: string };

/** Parts at most, and what one is handed of the others' work: a cloud model reads far more than the one on this device. */
export const MOST = 6;

// ------------------------------------------------------------------ is it for a team?

// What a request asks to be done, by the verb it starts with. Different kinds of work are for different agents.
const WORK: [string, RegExp][] = [
  ["research", /^(?:research|investigate|look into|find out|study|gather|survey|explore)\b/i],
  ["compare", /^(?:compare|evaluate|analy[sz]e|assess|benchmark|rank)\b/i],
  ["plan", /^(?:plan|design|outline|architect|brainstorm|map out|break (?:it |this )?down|propose)\b/i],
  ["build", /^(?:build|create|make|develop|implement|code|program|refactor|migrate|set up)\b/i],
  ["write", /^(?:write|draft|document|summari[sz]e|produce|prepare|compile|recommend)\b/i],
  ["check", /^(?:test|review|check|verify|proofread|audit|debug|fix|optimi[sz]e|critique)\b/i],
];
const LEAD_IN = /^(?:(?:please|kindly|can you|could you|would you|will you|i want you to|i need you to|i'd like you to|help me|also|and|then|next|finally|lastly|after that|afterwards|first|now|to|hey|arcanus)[\s,]+)+/i;
const ITEM = /^\s*(?:\d+[.)]|[-*•])\s+/;
const kindOf = (said: string) => WORK.find(([, verb]) => verb.test(said.replace(ITEM, "").trim().replace(LEAD_IN, "")))?.[0];

// One thing asked for, but a whole one: "build a full e-commerce website", "a business plan from scratch".
const WHOLE = "full|complete|entire|whole|comprehensive|in[- ]depth|production[- ]ready|end[- ]to[- ]end|full[- ]stack|multi[- ]page";
const THING = "app|application|web ?app|web ?site|platform|system|game|saas|store|shop|marketplace|dashboard|backend|api|course|curriculum|(?:business|marketing|project|content|launch) plan|campaign|guide|handbook|report|white ?paper|proposal|strategy|documentation|research paper|thesis";
const BIG = new RegExp(`\\b(?:${WHOLE})\\b(?:\\W+[\\w-]+){0,6}?\\W+(?:${THING})s?\\b|\\b(?:${THING})\\b.{0,60}\\bfrom scratch\\b`, "i");

const TOGETHER = "(?:ai[- ]|sub[- ]?)?agents?|(?:agent )?swarm(?: mode)?|team of (?:ai )?agents";
const MANY = "(?:(?:all|of|the|your|my|our|some|multiple|several|many|a|an|few|other|two|three|four|five|six|\\d+)\\s+)*";
/** "use your agents to …", "have three agents …", "swarm mode: …", "put your team on …". What is left is the task. */
const ASKED: RegExp[] = [
  new RegExp(`^(?:use|have|let|get|put|deploy|launch|spin up|run|start)\\s+(?:${MANY}(?:${TOGETHER})|(?:your|the (?:agent|ai)) team)\\s*(?:to work\\s+)?(?:(?:together\\s+)?(?:to|on|and|for)\\b|[:,])\\s*(.+)$`, "is"),
  new RegExp(`^(?:in\\s+)?(?:swarm(?: mode)?|agents)\\s*[:,-]\\s*(.+)$`, "is"),
  new RegExp(`^(.+?)[\\s,]+(?:using|with|via|in|as)\\s+(?:${MANY}(?:(?:ai|sub)[- ]?agents|(?:agent )?swarm(?: mode)?|team of (?:ai )?agents)|(?:all (?:of )?)?your (?:agents|team))$`, "is"),
];

/** `asked`: for the team as such. `why`: in words. `kinds`: the kinds of work in it. */
export type Asked = { task: string; why: string; asked: boolean; kinds: string[] };

/** Whether a message is for the team: asked for as such, or work heavy enough to need several kinds of agent. Null: it is
 *  one reply's worth, as nearly every message is. Strict, as a team takes several times as long as a reply. */
export function swarmAsked(input: string): Asked | null {
  const text = input.trim().replace(LEAD_IN, "").replace(/[\s.!]+$/, "");
  for (const [i, form] of ASKED.entries()) {
    const task = text.match(form)?.[1]?.trim();
    // "… with your team", at the end, is said of other things too: only after a request for work.
    if (task && task.split(/\s+/).length > 1 && (i < 2 || kindOf(task))) return { task, why: "You asked for the team", asked: true, kinds: [] };
  }
  const words = text.split(/\s+/).length;
  const lines = text.split("\n");
  const items = lines.filter((l) => ITEM.test(l) && kindOf(l)).length;
  // A story "about a man who plans, builds and tests" asks for one thing: only a clause that starts with its verb counts.
  const clauses = lines.flatMap((l) => l.split(/[.;:,!?]\s+|\s+(?:and then|and|then|after that)\s+/i));
  const kinds = [...new Set(clauses.flatMap((c) => kindOf(c) ?? []))];
  const why = kinds.length > 1 ? `It asks for ${kinds.length} kinds of work: ${kinds.join(", ")}` : "";
  if ((kinds.length >= 3 && words >= 12) || (kinds.length >= 2 && (items >= 3 || words >= 60))) return { task: input.trim(), why, asked: false, kinds };
  if (kindOf(text) && kindOf(text) !== "check" && BIG.test(text) && words >= 7) return { task: input.trim(), why: "It asks for something large, not one reply's worth", asked: false, kinds };
  return null;
}

/** "…, again": the task without that word, when what was done is asked for once more. Null when it doesn't say so. */
export function onceMore(text: string): string | null {
  const task = text.replace(/^(\s*\/agents\s+)?\s*(?:redo|re-?run|again)\s*[:,]\s*/i, "$1").replace(/[\s,]+(?:(?:all )?over again|once (?:again|more)|again|one more time|anew|afresh)(?:[\s,]+please)?[\s.!]*$/i, "");
  return task === text || !task.trim() ? null : task;
}
/** "Do it again", "run that once more", "redo it", "a fresh one": all of the message, said of what was done just before. */
export const saysAgain = (text: string) =>
  /^(?:(?:please|ok(?:ay)?|yes|no|now|just|can you|could you)[\s,]+)*(?:(?:do|run|try|make|start) (?:(?:it|that|this|them) )?(?:(?:all )?over|(?:all )?(?:over )?again|once (?:again|more)|one more time|anew|afresh)|again|(?:redo|re-?run|re-?do|repeat)(?: (?:it|that|this))?|(?:(?:give|get|make) me |i want )?a (?:fresh|new) one)(?:[\s,]+please)?[\s.!]*$/i.test(text.trim());

// ------------------------------------------------------------------ who does what

const CODE = /\b(?:code|coding|apps?|application|web ?app|web ?site|web ?page|landing page|script|function|api|component|program|software|bug|refactor|typescript|javascript|python|react|next\.?js|html|css|sql|game|backend|frontend|database|algorithm|dashboard|cli|plugin|unit tests?)\b/i;
const LOOK_UP = /\b(?:research|compare|investigate|find out|look (?:up|into)|latest|current|best|recommend|market|competitors?|trends?|statistics|sources?)\b/i;
const PROSE = /\b(?:write|draft|report|article|essay|document(?:ation)?|guide|readme|blog|post|email|proposal|summary|summari[sz]e|story|script for)\b/i;
const says = (a: Agent, words: RegExp) => words.test(`${a.name} ${a.description}`);

/** The agents in AGENTS.md that `task` needs, in their order. One who only codes sits out a task without code in it, one who
 *  looks things up or writes text sits out one that is only code, and one who plans sits out what needs no plan: to look
 *  something up and write about it, its steps are the agents themselves. Everyone else always works. `all`: you chose them,
 *  so each has a part. */
export function teamFor(task: string, agents: Agent[], all = false): Part[] {
  const code = CODE.test(task), look = LOOK_UP.test(task), prose = PROSE.test(task);
  const needed = agents.filter((a) => {
    if (says(a, /\bcod(?:e|er|es|ing)\b|\bdeveloper\b|\bprogrammer\b|\bengineer\b/i)) return code;
    if (a.uses?.includes("web") || says(a, /\bresearch(?:er|es)?\b/i)) return look || !code;
    if (says(a, /\bplan(?:s|ner)\b|\bbreaks? .*\binto\b/i)) return code || PLANNED.test(task) || BIG.test(task);
    if (says(a, /\bwrit(?:er|es)\b(?!.*\btests?\b)/i)) return prose || !code;
    return true;
  });
  const team = !all && needed.length > 1 ? needed : agents;
  let stage = 0;
  return team.slice(0, MOST).map((a, i) => ({ role: a.name, what: task, stage: i && a.beside ? stage : ++stage }));
}

/** What a cloud model is asked, to share `task` out. The one on this device is too small for it: teamFor does. `all`: you
 *  chose the agents, so each gets a part. */
export function splitTurns(task: string, agents: Agent[], all = false): Turn[] {
  return [
    {
      role: "system",
      content: [
        `You lead a team of AI agents. Share the task out among them. Reply with one line per part and nothing else, at most ${MOST} lines, as:`,
        "<step> <agent>: <what this agent does, in one or two sentences, with everything it needs to know>",
        "Parts with the same step number are worked on at the same time and don't see each other's work. A later step is handed the work of every step before it. Put parts that don't depend on each other in the same step. Give the same agent several parts when that is quicker. " + (all ? "Every agent below was chosen for this task: give each of them at least one part." : "Use only the agents the task needs, and end with one who checks the work when it can go wrong."),
        "",
        "The agents:",
        ...agents.map((a) => `${a.name}: ${a.description}${a.uses?.includes("web") ? " It can search the web." : ""}${a.uses?.includes("files") ? " The code it writes is saved as a file." : ""}`),
      ].join("\n"),
    },
    { role: "user", content: task },
  ];
}

/** The parts a model shared the task into, or null when its reply isn't that. Steps are numbered from 1 again. */
export function readSplit(reply: string, agents: Agent[]): Part[] | null {
  const parts = reply.split("\n").flatMap((line) => {
    const m = line.match(/^\W*(?:step\s*)?(\d+)\W+([\w -]+?)\W*[:–—-]\s+(.+)$/i);
    const role = m && agents.find((a) => a.name === m[2].trim().toLowerCase().replace(/\s+/g, "-"));
    return role ? [{ role: role.name, what: m[3].replace(/\*\*/g, "").trim().slice(0, 1200), stage: Number(m[1]) }] : [];
  });
  if (parts.length < 2) return null;
  const kept = parts.sort((a, b) => a.stage - b.stage).slice(0, MOST);
  const steps = [...new Set(kept.map((p) => p.stage))];
  return kept.map((p) => ({ ...p, stage: steps.indexOf(p.stage) + 1 }));
}

// ------------------------------------------------------------------ calling on another

/** What an agent may ask of the others before it does its own part, for a cloud model. The one on this device says such a
 *  line over in place of its work, so there it is the code that sees what a part lacks (conversation.ts). */
export const mayCall = (role: string, agents: Agent[]) =>
  `If your part can't be done well without something another agent should do first, reply with nothing but one line for each, ${CALLS} at most, as "@agent: what you need from it, with everything it has to know". You are then handed their work. Otherwise do your part now. The agents: ${agents.filter((a) => a.name !== role).map((a) => `${a.name} (${a.description.replace(/\.$/, "")})`).join("; ")}.`;
/** The most one agent calls on at a time. */
export const CALLS = 3;
/** The agents a reply calls on. None unless calling is all it does: an "@researcher:" in a finished text is text. */
export function callsIn(reply: string, agents: Agent[]): { role: string; what: string }[] {
  const lines = reply.split("\n").map((l) => l.trim()).filter(Boolean);
  const calls = lines.flatMap((l) => {
    const m = l.match(/^(?:[-*•]\s+|\d+[.)]\s+)?\**@([\w-]+)\**\s*[:–—-]\s*\**\s*(\S.*)$/);
    const role = m && agents.find((a) => a.name === m[1].toLowerCase());
    return role ? [{ role: role.name, what: m[2].slice(0, 1200) }] : [];
  });
  return calls.length === lines.length ? calls.slice(0, CALLS) : [];
}

// Work made of facts, not of the imagination: a report, not a poem.
const FACTUAL = /\b(?:reports?|articles?|compar\w+|guides?|summar(?:y|ies|i[sz]e)|overviews?|briefs?|analys[ei]s|essays?|reviews? of|white ?papers?|fact ?sheets?|blog ?posts?|newsletters?|pros and cons|recommend\w*|research)\b/i;
/** Whether what a task asks for has to be looked up by someone. */
export const needsFacts = (task: string) => FACTUAL.test(task) && !CODE.test(task) && !/\b(?:poem|story|song|fiction|joke|novel|script)\b/i.test(task);
/** Whether a message to an agent that looks things up asks for that: not "thanks", nor "make it shorter". */
export const asksToLook = (text: string) => /\?\s*$/.test(text) || LOOK_UP.test(text) || ["research", "compare"].includes(kindOf(text) ?? "");

/** The parts by stage, in order. */
export const stagesOf = <P extends { stage: number }>(parts: P[]): P[][] => [...new Set(parts.map((p) => p.stage))].sort((a, b) => a - b).map((stage) => parts.filter((p) => p.stage === stage));

// ------------------------------------------------------------------ handing work on

export type Work = { role: string; what: string; text: string };
/** "planner", "planner and coder", "planner, coder and reviewer". */
export const andList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Whether a task points back at what was said before it: "build it", not "write a report and review it", whose "it" is the
 *  report. Read as pointing back, that brought an unrelated conversation into every agent's work. */
export const pointsBack = (task: string) => /\b(?:it|this|these|those|them)\b|\bthat$/i.test(task.trim().split(/[,.;:\n]|\s+(?:and|then)\s+/)[0]) || /\b(?:above|earlier|the same|(?:we|you|i) (?:just )?(?:said|discussed|talked about|mentioned))\b/i.test(task);

const PLANNED = /\b(?:plan|outline|steps|roadmap|itinerary|schedule|curriculum|course|design)\b/i;
/** The work a part builds on. A plan is for who carries it out: handed to who writes a report from what was found, it was
 *  written out again as the report. Not when a plan is what is asked for. */
export const buildsOn = <W extends { role: string; job: Job }>(part: { job: Job; codes: boolean }, before: W[], task: string): W[] => (part.codes || PLANNED.test(task) || !before.some((w) => w.job !== "plan") ? before : before.filter((w) => w.job !== "plan"));

/** What a task asks to be written, in its words: "a short report on them". */
export const deliverable = (task: string) => task.match(/\b(?:write|draft|prepare|produce|compose)\s+(?:me\s+|up\s+)?((?:an?|the|some|my|our)\s+[^,.;:\n]{3,80}?)(?=[,.;:\n]|\s+(?:and|then)\s+|$)/i)?.[1] ?? "";

/** Whether a check is what a task asks for, "review this contract", and not a step on the way to something else, "write a
 *  report and review it". Then what the reviewer says is the reply; everywhere else it is for Arcanus alone. */
export const asksForCheck = (task: string) => /^(?:review|check|verify|proofread|audit|critique|assess|evaluate)\b/i.test(task.trim().replace(LEAD_IN, "")) && !deliverable(task) && !/\b(?:fix|correct|rewrite|improve|update|edit)\b/i.test(task);

/** Whether what a task asks for names the site each fact is from: a report does, an email you send or a story doesn't. */
export const cites = (task: string) => !/\b(?:e-?mails?|letters?|messages?|captions?|tweets?|speech|slogans?|poems?|stor(?:y|ies)|songs?|fiction|jokes?|novel|script)\b/i.test(task);

/** What an agent is asked for, last: a small model goes on from what it read last, so a brief that ended in another
 *  agent's notes was answered with more notes. */
const CLOSING: Record<Job, string> = {
  plan: "Write only the steps, as a numbered list, one step a line.",
  look: "Write only the facts the task needs, one a line, each with the site it is from.",
  make: "Write only the finished work, whole and ready to use. Say nothing of the task, the notes or how it was made.",
  check: "Write only what is wrong in the work and how to put it right, one line each, three at most. If nothing is wrong, write only: Approved.",
};

export type Brief = {
  role: string;
  job: Job;
  /** It writes code. */
  codes?: boolean;
  /** What it does, from AGENTS.md: its part, when the whole task is. */
  does?: string;
  task: string;
  /** What was said just before it, when it points back at that. */
  said?: string;
  what: string;
  before: Work[];
  /** What was looked up for it, a line each. */
  found?: string;
  /** What the finished work needs (contract.ts): every agent works to the same. */
  needs?: Need[];
  /** What this agent learned from earlier runs, and what is known of this one: "Nobody found …". */
  notes?: string[];
  /** Characters, all together. */
  room: number;
};
/** What an agent reads: the task, what was looked up, the work it builds on, and last its own part and what the work needs.
 *  The newest work is what it needs most, so what is older gives way first, and of each the lines the task needs are kept
 *  (clip). */
export function handed({ role, job, codes = false, does = "", task, said = "", what, before, found = "", needs = [], notes = [], room }: Brief): string {
  const part = what && what !== task ? what : does;
  const wants = codes || part === what ? "" : deliverable(task);
  // Something to know, not to use or enjoy: the answer comes first, as that is what is read first.
  const make = needsFacts(task) && !codes ? CLOSING.make.replace("Say nothing", "Open with the answer in one or two sentences, then the details. Say nothing") : CLOSING.make;
  const end = `\n\n${[`You are the ${role.replace(/-/g, " ")}.${part ? ` Your part: ${part}` : ""}`, sayNeeds(needs), ...notes].filter(Boolean).join("\n").slice(0, Math.round(room * 0.4))}\n${job === "make" ? make.replace("the finished work", wants || "the finished work") : CLOSING[job]}`;
  const head = [`Task: ${task}`, said ? `Said before it:\n${said.slice(0, Math.round(room * 0.3))}` : ""].filter(Boolean).join("\n\n").slice(0, Math.round(room * 0.7) - end.length);
  let left = room - head.length - end.length;
  const title = "\n\nFound on the web:\n";
  const lines = found ? clip(found, Math.round(left * (before.length ? 0.5 : 1)) - title.length, needs) : "";
  const web = lines ? title + lines : "";
  left -= web.length;
  const work: string[] = [];
  for (const [i, w] of [...before].reverse().entries()) {
    const label = `\n\nNotes from the ${w.role}:\n`;
    const share = Math.floor(left / (before.length - i)) - label.length;
    // The last one before it may have more than its share: it is the work this one goes on from.
    const most = i ? share : Math.max(share, Math.floor(left * 0.6) - label.length);
    if (most < 80) break;
    work.unshift(label + clip(w.text, most, needs));
    left -= work[0].length;
  }
  return head + web + work.join("") + end;
}

const LABEL = /^\W*(?:task(?: summary)?|the task (?:is|was) to\b.*|your part|(?:notes )?from the [\w -]{2,40}|found on the web|what the web says|said before it|the finished work must\b.*|you are the [\w -]{2,40}\.?.*)\W*$/i;
/** An agent's work without the brief it was written from: its titles, the task, the instructions, which a small model says
 *  over before it starts, or in place of starting. */
export function ownWork(text: string, given: string): string {
  const flat = (l: string) => l.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  const sections = given.split("\n\n");
  const told = new Set([sections[0], sections.at(-1)!].flatMap((s) => s.split("\n")).map((l) => flat(l.replace(/^Task: /, ""))).filter((l) => l.length > 24));
  let code = false;
  return text
    .split("\n")
    .filter((l) => {
      if (/^\s*```/.test(l)) code = !code;
      return code || !(LABEL.test(l) || told.has(flat(l.replace(/^\s*(?:\*\*)?task(?:\*\*)?:\s*/i, ""))));
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The numbered steps in an agent's work, for a board: two or more, or none. */
export function stepsOf(text: string): string[] {
  const steps = [...text.matchAll(/^\s*(?:\*\*)?\d+[.)]\s+(.+)$/gm)].map((m) => m[1].replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim().slice(0, 160)).filter(Boolean);
  return steps.length > 1 ? steps.slice(0, 12) : [];
}

// "… in a short report", "as a comparison table": how it is to be written. Looked up with the rest, it finds report templates.
const FORM = /[\s,]+(?:in|as|into|with)\s+(?:an?\s+)?(?:(?:(?:short|brief|quick|simple|clear|concise|detailed|full|long|one[- ]page|\d+[- ]word)\s+)*(?:report|summary|article|essay|overview|paragraph|memo|blog post|bullet points)|(?:(?:short|simple|clear|comparison|markdown|side[- ]by[- ]side)\s+)+(?:table|list|comparison))$/i;

const FORM_FIRST = /^(?:(?:short|brief|quick|simple|clear|concise|detailed|full|long|one[- ]page|\d+[- ]word)\s+)*(?:report|summary|article|essay|overview|memo|blog post)\s+(?:comparing|that compares|about|on|of)\s+/i;

/** What to look up for a part: its words without the order to look them up, as one would type them in a search engine. */
export function lookFor(what: string): string {
  const first = what.replace(LEAD_IN, "").split(/[.;\n]/)[0].trim().replace(FORM, "");
  const bare = first.replace(/^(?:research|investigate|look (?:into|up)|find out|find|study|gather|survey|explore|compare|collect|write|draft|create|make|build|develop|prepare|plan|design)\s+(?:(?:an?|the|me)\s+(?!best|top|latest))?(?:(?:information|details|facts|data) (?:about|on|for)\s+|(?:about|on|for)\s+)?/i, "").replace(FORM_FIRST, "");
  // "…, compare them and write a report": what is done with it isn't what to look for.
  return bare.split(/,?\s+(?:and|then)\s+(?=\w+)|,\s+/).reduce((said, piece) => (kindOf(piece) || said.length > 60 ? said : `${said} ${piece}`)).trim().slice(0, 140) || what.slice(0, 140);
}

/** What to look one thing of a part up by: its name, and what it is looked up for. "Obsidian" alone finds the rock. */
export function lookForOne(item: string, what: string, items: string[]): string {
  const named = new Set(items.flatMap((i) => i.toLowerCase().split(/\s+/)));
  const rest = lookFor(what).split(/\s+/).filter((w) => !named.has(w.toLowerCase().replace(/[,.;:]+$/, "")) && !/^(?:and|or|vs\.?|versus|with|them|compared?|comparing|research)[,.]?$/i.test(w));
  const other = /\bcompar|\bvs\b|\bversus\b|\bdifferen/i.test(what) ? items.find((i) => i !== item) : undefined;
  return (rest.length || !other ? `${item} ${rest.join(" ")}` : `${item} vs ${other}`).trim().slice(0, 120);
}

/** What was found about one thing: the lines that say something of it. */
export const linesOn = (about: (line: string) => boolean, texts: string[], most = 3) => [...new Set(texts.flatMap((t) => t.split("\n")).map((l) => l.trim()).filter((l) => l.length > 20 && about(l)))].slice(0, most).map((l) => l.slice(0, 320));

// A site in a text, as the agents' notes have it: "[notion.so]", "[notion.so, obsidian.md]".
const MARK = /\[((?:[\w-]+\.)+[a-z]{2,}(?:,\s*(?:[\w-]+\.)+[a-z]{2,})*)\](?!\()/gi;
/** The sites named beside what they say as links to the pages (`pages`: by site), which are drawn as small marks. One whose
 *  page isn't known stays in words. */
export const linked = (text: string, pages: Map<string, string>) => {
  const link = (site: string) => {
    const page = pages.get(site.toLowerCase());
    return page ? `[${site}](${page.replace(/\(/g, "%28").replace(/\)/g, "%29")})` : `[${site}]`;
  };
  // Every other piece is code.
  return text.split(/(```[\s\S]*?(?:```|$))/).map((part, i) => (i % 2 ? part : part.replace(MARK, (_, sites: string) => sites.split(/,\s*/).map(link).join(" ")))).join("");
};
/** The same marks without their addresses, for a model that reads the text again: they are longer than what they are beside. */
export const unlinked = (text: string) => text.replace(/\[([^\]\s]+)\]\(https?:\/\/(?:www\.)?\1(?![\w.-])[^)\s]*\)/gi, "[$1]");

/** What a cloud model is asked, to write one reply from the agents' work. `notes`: what is known to be wrong with it. */
export function joinTurns(task: string, work: Work[], { needs = [], notes = [], room = 48_000 }: { needs?: Need[]; notes?: string[]; room?: number } = {}): Turn[] {
  const each = Math.floor(room / Math.max(1, work.length));
  return [
    {
      role: "system",
      content: [
        "You are Arcanus, and you lead the team of agents whose work is below. Write the reply to the task from it: complete, in good order, ready to use.",
        needsFacts(task) ? "Open with the answer itself, in one to three sentences with its key words in bold. Then the details, in short sections or bullets that each say one thing." : "",
        asksForCheck(task) ? "" : "What the reviewer wrote is for you alone: put right what it found wrong. Never mention a review, and add no section of notes, checks or changes.",
        `Keep code whole, in code blocks. Use only what the agents found for facts${cites(task) ? ", and after each one put the site it is from in square brackets, as their notes do: [site.com]" : ""}. Don't describe the team or how the work was done.`,
      ].filter(Boolean).join(" "),
    },
    { role: "user", content: [`Task: ${task}`, [sayNeeds(needs), ...notes].filter(Boolean).join("\n"), ...work.map((w) => `From the ${w.role} (${w.what.slice(0, 200)}):\n${clip(w.text, each, needs)}`)].filter(Boolean).join("\n\n") },
  ];
}

/** What a cloud model is asked when the reply it wrote leaves out something its agents had: only that, to go under it. */
export function addTurns(reply: string, missing: string[], work: string[]): Turn[] {
  return [
    { role: "system", content: "A reply leaves something out. Write only what is to be added at its end, in the same style and with a short heading, from the notes. No introduction, and nothing the reply says already." },
    { role: "user", content: `The reply:\n${reply.slice(0, 12_000)}\n\nIt leaves out: ${missing.join(", ")}.\n\nThe notes:\n${work.join("\n")}`.slice(0, 24_000) },
  ];
}
