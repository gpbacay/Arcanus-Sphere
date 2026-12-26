// The swarm's harness, the part without a browser: what a task needs, whether an agent's work has it, what is handed on,
// and, when something is missing at the end, where it first went missing. Inspired by MASH (arXiv 2611.38998), which finds
// that most of a team's failures are gaps between what a decision needs and what it was given, that they pass from agent
// to agent, and that a harness has to hold at three levels: each agent (node), each handoff (edge) and the team (graph).
// There a large model finds the gaps over thousands of runs. Here code finds them, as the work is done: it takes no model,
// no time and no network, so a model is only asked again when a check fails. Pure, so contract.check.ts runs it in Node.
import type { Gap } from "@/modules/planner";

/** What an agent is there for: a plan, looking things up, the work itself, or checking it. */
export type Job = "plan" | "look" | "make" | "check";
type Who = { name: string; description: string; uses?: string[] };
export function jobOf(a: Who): Job {
  const says = `${a.name} ${a.description}`;
  // "Writes the news", with the web to look it up in: what it is there for is the writing.
  if ((a.uses?.includes("web") && !/\b(?:writes?|drafts?|makes?|builds?|codes?)\b/i.test(a.description)) || /\b(?:research(?:er|es)?|looks? things up)\b/i.test(says)) return "look";
  if (/\b(?:review(?:er|s)?|check(?:er|s)?|critic|proofread(?:er|s)?|audit(?:or|s)?|verif(?:y|ier|ies)|test(?:er|s)?)\b/i.test(says) && !/\bwrites?\b/i.test(a.description)) return "check";
  if (/\bplan(?:s|ner)?\b|\bbreaks? .*\binto\b/i.test(says)) return "plan";
  return "make";
}

// ------------------------------------------------------------------ what the task needs (graph)

export type Need = { kind: "cover" | "period" | "code" | "table" | "sources" | "length"; what: string; most?: number };

const ARTICLE = /^(?:(?:the|a|an|its|their|both|either|each|only|some)\s+)+/i;
const VAGUE = /^(?:them|they|it|this|that|these|those|each|one|ones|others?|more|so on|etc\.?|the rest|all)$/i;
const clean = (said: string) => said.replace(/["“”'‘’`*]/g, "").replace(ARTICLE, "").replace(/\s+/g, " ").trim();
/** "Notion, Obsidian and Anytype" as three. Nothing when what is said isn't a list of names of things. */
function listed(said: string, by = /\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|vs\.?|versus)\s+/i): string[] {
  const items = said.split(by).map(clean).filter(Boolean);
  return items.length > 1 && items.length < 9 && items.every((i) => i.split(" ").length < 6 && !VAGUE.test(i) && !/^(?:best|top|most|main|biggest|largest|three|two|four|five|\d+)\b/i.test(i)) ? items : [];
}
const NAME = String.raw`[A-Z0-9][\w.+#-]*(?:\s+[A-Z0-9][\w.+#-]*){0,3}`;
/** "Compare Notion" at the start of a sentence is an order and a name. */
const ORDER = /^(?:(?:Compare|Research|Write|Explain|Describe|Review|Analy[sz]e|Plan|Build|Create|Make|Find|List|Rank|Contrast|Summari[sz]e|Study|Look|Tell|Show|Give|Use|Is|Are|Do|Does|Did|Can|Should|Which|What|How|Why|When|Between|For|In|About)\s+)+/;
const NAMES = new RegExp(String.raw`${NAME}(?:,\s+${NAME})+,?\s+(?:and|or)\s+${NAME}`, "g");

/** What a task asks for that can be checked without understanding it: the things it names, the period, code, a table, its
 *  sources, a length. Only what is said outright: a need read into it would send good work back. */
export function contractOf(task: string): Need[] {
  const needs: Need[] = [];
  const cover = (items: string[]) => {
    for (const what of items) if (!needs.some((n) => n.kind === "cover" && n.what.toLowerCase() === what.toLowerCase())) needs.push({ kind: "cover", what });
  };
  const compared = task.match(/\bcompar(?:e|ing|ison (?:of|between))\s+(.+?)(?=[.;:\n?!]|,?\s+(?:and|then)\s+(?:then\s+)?(?:write|recommend|tell|say|give|make|pick|choose|show|explain|draft|summari[sz]e|suggest)\b|\s+(?:by|on|for|in|using|based)\s|$)/i);
  if (compared) cover(listed(compared[1], /\s*,\s*(?:and\s+|or\s+)?|\s+(?:and|or|vs\.?|versus|with|to|against)\s+/i));
  for (const [names] of task.matchAll(NAMES)) cover(listed(names.replace(ORDER, "")));
  const parts = task.match(/\b(?:including|includes?|covering|covers?)\s+(.+?)(?=[.;:\n?!]|$)/i);
  if (parts) cover(listed(parts[1]));
  for (const [period] of task.matchAll(/\b(?:Q[1-4]\s*(?:FY\s*)?(?:\d{4}|\d\d)|FY\s*(?:\d{4}|\d\d)|(?:19|20)\d\d)\b/gi)) if (!needs.some((n) => n.kind === "period" && n.what.includes(period))) needs.push({ kind: "period", what: period.replace(/\s+/g, " ") });
  if (/\b(?:build|create|make|develop|implement|code|write|program|refactor|fix)\b[^.\n]{0,80}\b(?:code|script|function|component|web ?page|web ?site|landing page|app|application|game|api|program|cli|class|algorithm)\b/i.test(task)) needs.push({ kind: "code", what: "working code" });
  if (/\b(?:in|as|with|into|make|give me|draw)\s+(?:a|an)\s+(?:\w+\s+)?table\b/i.test(task)) needs.push({ kind: "table", what: "a table" });
  if (/\bcit(?:e|ing|ations?)\b|\bwith\s+(?:\w+\s+)?(?:sources|references|links)\b/i.test(task)) needs.push({ kind: "sources", what: "its sources" });
  const most = task.match(/\b(?:under|less than|fewer than|at most|no more than|within|up to|max(?:imum)?(?: of)?)\s+(\d{2,5})\s+words\b/i);
  if (most) needs.push({ kind: "length", what: `at most ${most[1]} words`, most: Number(most[1]) });
  return needs.slice(0, 12);
}

const FEW = new Set("the and for with from that this what which into onto over your their its are was were has have how why who when where each about".split(" "));
/** The words a thing is known by, without their endings: "libraries" and "library" are the same. */
const stems = (said: string) => (said.toLowerCase().match(/[\p{L}\d][\p{L}\d.+#]*/gu) ?? []).filter((w) => (w.length > 2 || /\d/.test(w)) && !FEW.has(w)).map((w) => w.replace(/[.+]+$/, "").replace(/ies$/, "y").replace(/(?:ing|es|ed|s)$/, ""));
/** Whether a text speaks of a thing: all of its words, or most of a long one. */
export function speaksOf(text: string, what: string): boolean {
  const words = stems(what);
  if (!words.length) return text.toLowerCase().includes(what.toLowerCase().trim());
  const said = new Set(stems(text));
  return words.filter((w) => said.has(w)).length >= (words.length < 4 ? words.length : Math.ceil(words.length * 0.6));
}
const FENCE = /```[^\n]*\n[\s\S]*?\S[\s\S]*?```/;
export const wordCount = (text: string) => text.replace(/```[\s\S]*?```/g, " ").split(/\s+/).filter(Boolean).length;

export function met(need: Need, text: string): boolean {
  switch (need.kind) {
    case "cover":
      return speaksOf(text, need.what);
    case "period": {
      const flat = (said: string) => said.toLowerCase().replace(/fy|\s/g, "");
      return flat(text).includes(flat(need.what));
    }
    case "code":
      return FENCE.test(text);
    case "table":
      return /^\s*\|.*\|.*\n\s*\|[\s:|-]+\|/m.test(text) || /<table\b/i.test(text);
    case "sources":
      return /\b(?:[\w-]+\.)+(?:com|org|net|gov|edu|io|dev|ai|co|info|ph|uk|eu)\b/i.test(text);
    case "length":
      return wordCount(text) <= need.most! * 1.1;
  }
}

/** What an agent of a kind can be held to: who looks things up, to what was to be found; who makes it, to all of it. */
export const needsOf = (job: Job, needs: Need[]) => (job === "make" ? needs : job === "look" ? needs.filter((n) => n.kind === "cover" || n.kind === "period") : []);

/** What one part is held to. A page's code is the coder's, a table or a length the last one's who writes; a thing the task
 *  names is whoever's part names it. Held to more, good work would be sent back. */
export function dutyOf<P extends { role: string; what: string; stage: number }>(part: P, parts: P[], needs: Need[], who: (role: string) => Who | undefined): Need[] {
  const job = (p: P) => jobOf(who(p.role) ?? { name: p.role, description: "" });
  const codes = (p: P) => { const a = who(p.role); return Boolean(a?.uses?.includes("files")) || /\b(?:cod(?:e|er|es|ing)|developer|programmer|engineer)\b/i.test(`${p.role} ${a?.description}`); };
  const makers = parts.filter((p) => job(p) === "make");
  const coders = makers.filter(codes), writers = makers.filter((p) => !codes(p));
  const last = (writers.length ? writers : makers).at(-1);
  // Alone at its kind of work, it does all of it: "Write the report" names none of what the report is about.
  const alone = (job(part) === "look" ? parts.filter((p) => job(p) === "look") : writers.length ? writers : makers).length === 1;
  const names = (n: Need) => (n.kind === "cover" || n.kind === "period") && (alone || met(n, part.what));
  if (job(part) === "look") return needs.filter(names);
  if (job(part) !== "make") return [];
  return needs.filter((n) => (n.kind === "code" ? (coders.length ? coders.includes(part) : part === last) : n.kind === "cover" || n.kind === "period" ? names(n) && (!codes(part) || !writers.length) : part === last));
}

/** The needs in a line, for every agent: they all work to the same ones. */
export function sayNeeds(needs: Need[]): string {
  const of = (kind: Need["kind"]) => needs.filter((n) => n.kind === kind).map((n) => n.what);
  const said = [of("cover").length ? `cover ${of("cover").join("; ")}` : "", of("period").length ? `be about ${of("period").join(" and ")}` : "", of("code").length ? "have the whole code in one code block" : "", of("table").length ? "have a table" : "", of("sources").length ? "name its sources" : "", of("length").length ? `be ${of("length")[0]}` : ""].filter(Boolean);
  return said.length ? `The finished work must ${said.join(", ")}.` : "";
}

/** A split that leaves out something the task names is put right, without asking for another: whoever starts gets it too. */
export function coverPlan<P extends { role: string; what: string; stage: number }>(parts: P[], needs: Need[], jobs: (role: string) => Job): { parts: P[]; added: string[] } {
  const left = needs.filter((n) => (n.kind === "cover" || n.kind === "period") && !parts.some((p) => met(n, p.what))).map((n) => n.what);
  if (!left.length || !parts.length) return { parts, added: [] };
  // Whoever looks things up, or makes it: a plan or a check that names it wouldn't get it done.
  const to = (["look", "make"] as const).flatMap((job) => parts.filter((p) => jobs(p.role) === job).slice(0, 1));
  return { parts: parts.map((p) => (to.includes(p) ? { ...p, what: `${p.what.replace(/[.\s]+$/, "")}. Also cover ${left.join(", ")}.` } : p)), added: to.length ? left : [] };
}

// ------------------------------------------------------------------ one agent's work (node)

/** Something wrong with an agent's work. `ask`: how to put it right, as the agent is told. */
export type Flaw = { kind: string; missing: string; ask: string };

const REFUSED = /^(?:i(?:'m| am) sorry\b|i can(?:'t|not)\b|i(?:'m| am) (?:not able|unable)\b|as an ai\b|i don'?t have (?:access|the ability)\b)/i;
const NUMBER = /(?:[$€£₱]\s?)?\d+(?:,\d{2,3}(?!\d))*(?:\.\d+)?(?:\s?%|\s?(?:percent|million|billion|trillion|basis points)\b)?/gi;
const digits = (said: string) => said.replace(/[^\d.]/g, "").replace(/\.0*$|\.$/, "");
/** The numbers in a text that claim something: a price, a share, a year, a count. Not "3 reasons", nor a list's own. */
export const claims = (text: string) => (text.replace(/^\s*(?:\d+[.)]|#+)\s+/gm, "").match(NUMBER) ?? []).map((n) => n.trim()).filter((n) => digits(n).length > 1 || /[$€£₱%]|percent|illion|basis/i.test(n));

/** What is wrong with code before it is ever run: a script that doesn't parse. Only compiled here, never run. JavaScript, and
 *  the scripts of a page; null when all is well, or when it can't be told (other languages, JSX, modules, a page that
 *  allows no compiling). */
export function broken(text: string): string | null {
  for (const [, lang, code] of text.matchAll(/```(\w+)[^\n]*\n([\s\S]*?)```/g)) {
    const scripts = /^html?$/i.test(lang) ? [...code.matchAll(/<script(?![^>]*\b(?:src|type)=)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]) : /^(?:js|javascript)$/i.test(lang) ? [code] : [];
    for (const script of scripts) {
      if (/^\s*(?:import|export)\b|\bawait\b|<\/?[A-Za-z]\w*[^>]*>\s*[;)]?\s*$/m.test(script)) continue;
      try {
        new Function(script);
      } catch (err) {
        if (err instanceof SyntaxError) return err.message;
      }
    }
  }
  return null;
}

/** A plan as numbered steps, when it is written as a list or a line each: that is put right here, not by asking again. */
export function numbered(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.some((l) => /^(?:\*\*)?\d+[.)]\s/.test(l))) return text;
  const items = lines.filter((l) => /^[-*•]\s/.test(l));
  const steps = items.length > 1 ? items : lines.filter((l) => l.length < 160 && !/:$/.test(l));
  return steps.length > 1 ? steps.map((l, i) => `${i + 1}. ${l.replace(/^[-*•]\s+/, "")}`).join("\n") : text;
}

/** Most of a text is lines of what it was written from. Code aside: who puts it right says most of it again. */
export function echoes(text: string, given: string): boolean {
  const flat = (l: string) => l.toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
  const from = flat(given), lines = text.replace(/```[\s\S]*?```/g, "").split("\n").map(flat).filter((l) => l.length > 16);
  const all = lines.reduce((n, l) => n + l.length, 0);
  return all > 60 && lines.filter((l) => from.includes(l)).reduce((n, l) => n + l.length, 0) > all * 0.7;
}

/** What is wrong with an agent's work, by rule: nothing there, a refusal, code cut off, something the task names left out.
 *  `given`: what it was handed. */
export function review(job: Job, text: string, { needs, given, steps = false }: { needs: Need[]; given: string; steps?: boolean }): Flaw[] {
  const said = text.trim();
  if (job !== "check" && said.length < 12) return [{ kind: "empty", missing: "its work", ask: "There was nothing in it. Do your part now." }];
  if (job === "check") return echoes(said, given) ? [{ kind: "echo", missing: "a check of its own", ask: "" }] : [];
  if (REFUSED.test(said)) return [{ kind: "refused", missing: "its work", ask: "Don't say what you can't do. Do your part with what you were handed, and say at the end what is missing." }];
  const flaws: Flaw[] = [];
  if (job !== "look" && echoes(said, given)) flaws.push({ kind: "echo", missing: "work of its own", ask: "That only repeats what you were handed. Do your own part." });
  if (steps && !/^\s*(?:\*\*)?\d+[.)]\s+\S/m.test(said)) flaws.push({ kind: "no-steps", missing: "numbered steps", ask: "Write it as a numbered list, one step a line." });
  if ((said.match(/^\s*```/gm)?.length ?? 0) % 2) flaws.push({ kind: "cut", missing: "the end of the code", ask: "The code stops before its end. Write a shorter version, whole." });
  const fault = job === "make" && !flaws.some((f) => f.kind === "cut") ? broken(said) : null;
  if (fault) flaws.push({ kind: "broken", missing: "code that runs", ask: `The code doesn't run: ${fault}. Correct it, and give all of it.` });
  const missing = needsOf(job, needs).filter((n) => !met(n, said));
  const left = missing.filter((n) => n.kind === "cover" || n.kind === "period").map((n) => n.what);
  // Who looks things up isn't asked to write again for what it didn't find: it is looked up again (swarm).
  if (left.length) flaws.push({ kind: "uncovered", missing: left.join(", "), ask: `It says nothing of ${left.join(", ")}.` });
  for (const n of missing) {
    if (n.kind === "code" && !flaws.some((f) => f.kind === "cut")) flaws.push({ kind: "no-code", missing: "the code", ask: "Put the whole code in one fenced code block." });
    if (n.kind === "table") flaws.push({ kind: "no-table", missing: "the table", ask: "Give it as a Markdown table." });
    if (n.kind === "sources") flaws.push({ kind: "no-sources", missing: "the sources", ask: "Name the site each fact is from." });
    if (n.kind === "length") flaws.push({ kind: "too-long", missing: `a length of ${n.what}`, ask: `It must be ${n.what}; it is ${wordCount(said)}.` });
  }
  return flaws;
}

// ------------------------------------------------------------------ the handoff (edge)

/**
 * Tie what an agent says it found to the site that says it, and leave out what no site does. Each line with a number in
 * it ends with the sites that have that number: a figure handed on without its source is what later agents build a wrong
 * answer on. A line whose numbers none of them has is not handed on, and is said to be left out.
 */
export function bind(text: string, said: Map<string, string>): { text: string; dropped: string[] } {
  if (!said.size) return { text, dropped: [] };
  const sites = [...said].map(([site, words]) => ({ site, has: new Set(claims(words).map(digits)) }));
  const dropped: string[] = [];
  let code = false;
  const lines = text.split("\n").flatMap((line) => {
    if (/^\s*```/.test(line)) code = !code;
    const numbers = [...new Set(claims(line).map(digits))];
    if (code || !numbers.length || /^\s*\|/.test(line)) return [line];
    const all = sites.filter((s) => numbers.every((n) => s.has.has(n))).map((s) => s.site);
    // Its numbers can be from different sites: each has to be on one.
    const some = numbers.every((n) => sites.some((s) => s.has.has(n))) ? sites.filter((s) => numbers.some((n) => s.has.has(n))).map((s) => s.site) : [];
    const from = (all.length ? all : some).slice(0, 2);
    if (!from.length) return dropped.push(line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()), [];
    return [from.some((site) => line.toLowerCase().includes(site.toLowerCase().replace(/^www\./, ""))) ? line : `${line.trimEnd()} [${from.join(", ")}]`];
  });
  return { text: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(), dropped };
}

/**
 * What sites say, as points in their own words, each with its site: about each thing the task names, or else about what was
 * looked for. A small model asked to write this up kept the sites and lost what they say. A search result often starts in
 * the middle of a sentence: "is like a more design-focused version of Notion" was written up as said of Notion, so what has
 * lost its subject isn't handed on.
 */
export function pointsFrom(said: Map<string, string>, names: Need[], query: string, most = 9): string {
  const asked = new Set(stems(query));
  const all = [...said].flatMap(([site, text]) =>
    text
      .split("\n")
      .filter((l) => !l.startsWith("\u2063")) // a page's title says nothing yet (brain TITLE)
      .flatMap((l) => l.split(/(?<=[.!?…])\s+(?=[\p{Lu}\d"“])|\s*(?:\.\.\.|…|·|\|)\s*/u))
      .map((l) => l.replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim())
      .filter((l) => !/^\p{Ll}+(?!\p{L})/u.test(l) || names.some((n) => l.toLowerCase().startsWith(n.what.toLowerCase())))
      .filter((l) => l.length > 34 && l.length < 300 && !/\?$/.test(l) && !/^(?:sign|log) (?:in|up)|cookie|subscribe/i.test(l))
      .map((l) => ({ site, l, w: (/\b(?:is|are|was|has|have|can|can't|cannot|does|costs?|lets?|offers?|supports?|works?|needs?|uses?|includes?|keeps?|stores?|starts?|comes?)\b/i.test(l) ? 4 : 0) + (claims(l).length ? 1 : 0) + (/[.!]["”)]?$/.test(l) ? 1 : 0) - (/\b(?:I|my|me)\b/.test(l) ? 3 : 0) - (/^(?:I|my|we|so|and|but|whether|where)\b/i.test(l) ? 1 : 0) + Math.min(3, new Set(stems(l).filter((s) => asked.has(s))).size) })),
  );
  const used = new Set<string>();
  const take = (some: typeof all, n: number) =>
    some
      .sort((a, b) => b.w - a.w)
      .filter(({ l }) => {
        const key = stems(l).slice(0, 8).join(" ");
        return !used.has(key) && used.add(key);
      })
      .slice(0, n)
      .map(({ l, site }) => `- ${l} [${site}]`);
  const each = Math.max(2, Math.floor(most / Math.max(1, names.length)));
  // A sentence says something of it: a title only names it, and is there for want of one.
  const about = (n: Need) => {
    const its = all.filter(({ l }) => met(n, l)), said = its.filter(({ w }) => w > 3);
    return take(said.length ? said : its, said.length ? each : 1);
  };
  const lines = names.length ? names.flatMap(about) : take(all.filter(({ w }) => w > 4), most);
  return lines.join("\n");
}

/** The figures in a text that none of what it is written from has: worked out, or made up. */
export function unsaid(text: string, from: string[]): string[] {
  const has = new Set(from.flatMap((t) => claims(t).map(digits)));
  return [...new Set(claims(text.replace(/```[\s\S]*?```/g, "")).filter((n) => !has.has(digits(n))))];
}

/** As much of an agent's work as `room` holds, for the next one: the lines that say what the task needs, then steps,
 *  headings and figures, then the rest, all in their own order. Cut at the end instead, the last finding was lost. */
export function clip(text: string, room: number, needs: Need[] = []): string {
  const whole = text.trim();
  if (whole.length <= room) return whole;
  if (room < 40) return "";
  // Code is of use whole or from its start: its lines mean nothing out of place.
  if (/^\s*```/m.test(whole)) return `${whole.slice(0, room - 2).trimEnd()} …`;
  const lines = whole.split("\n").flatMap((l) => (l.length > 260 ? l.split(/(?<=[.!?])\s+/) : [l])).map((l) => l.trim()).filter(Boolean);
  const cover = needs.filter((n) => n.kind === "cover" || n.kind === "period");
  const weight = (l: string, i: number) => (cover.some((n) => met(n, l)) ? 8 : 0) + (claims(l).length ? 4 : 0) + (/^(?:#+|\d+[.)]|[-*•])\s/.test(l) ? 2 : 0) + (i === 0 ? 2 : 0) - i / lines.length;
  const kept = new Set<number>();
  let left = room - 2;
  for (const { i, l } of lines.map((l, i) => ({ l, i, w: weight(l, i) })).sort((a, b) => b.w - a.w)) {
    if (l.length + 1 > left) continue;
    kept.add(i);
    left -= l.length + 1;
  }
  return kept.size ? `${lines.filter((_, i) => kept.has(i)).join("\n")} …` : `${whole.slice(0, room - 2)} …`;
}

// ------------------------------------------------------------------ the team (graph)

/** What the task names that none of these texts speaks of. */
export const missingFrom = (needs: Need[], texts: string[]) => needs.filter((n) => (n.kind === "cover" || n.kind === "period") && !texts.some((t) => met(n, t)));

/** Figures two agents give differently for the same thing: "Price: $8" and "Price: $12". Strict: the words before them
 *  must be the same, as a wrong alarm would have good work changed. */
export function conflicts(work: { role: string; text: string }[]): string[] {
  const seen = new Map<string, { role: string; value: string; line: string }>();
  const found: string[] = [];
  for (const { role, text } of work)
    for (const line of text.replace(/```[\s\S]*?```/g, "").split("\n")) {
      const m = line.replace(/\*\*/g, "").match(/^\s*(?:[-*•]\s+|\d+[.)]\s+)?([^:|]{4,60}?)\s*(?::|\s(?:is|was|are|costs?)\s)\s*(?:about |around |approximately )?([$€£₱]?\s?\d[\d,.]*\s?(?:%|percent|million|billion)?)/i);
      const words = m && stems(m[1]);
      if (!m || !words || words.length < 2) continue;
      const about = [...words].sort().join(" "), value = digits(m[2]);
      const before = seen.get(about);
      if (!before) seen.set(about, { role, value, line: m[1].trim() });
      else if (before.value !== value && before.role !== role) found.push(`${m[1].trim()}: ${before.value} (${before.role}) or ${value} (${role})`);
    }
  return found.slice(0, 4);
}

/** Whether the one who checks found nothing to change: asked to say "Approved", it can still say it in its own way. */
export const approved = (text: string) => /^\W*approved\W*(?:$|\n|[.:,]?\s)/im.test(text) || (text.length < 160 && /\b(?:nothing (?:needs )?to (?:change|fix)|no (?:mistakes|issues|changes|errors)|(?:it|this|everything|all) (?:is|looks) (?:right|correct|good|fine))\b/i.test(text) && !/\b(?:but|however|except|although)\b/i.test(text));

/** Why something is not in the finished work, in words. */
export function sayGap({ role, kind }: Gap): string {
  const the = `the ${role || "team"}`;
  return { "not-found": "nothing was found about it", dropped: `${the} found it and left it out`, lost: `it was lost on the way from ${the}`, unasked: "it was in no one's part" }[kind] ?? `${the} left it out`;
}

// What a line that finds fault has in it: something is wrong, missing, or to be done differently.
const FAULT = /\b(?:not|no|never|\w+n['’]t|wrong|incorrect(?:ly)?|inaccurate|mistakes?|errors?|bugs?|typos?|missing|misses|lacks?|lacking|omits?|omitted|fails?|failed|breaks?|broken|unclear|vague|confusing|contradicts?|inconsistent|unsupported|outdated|repeats?|repeated|redundant|unnecessary|should|must|needs? to|too|instead|rather than|add|remove|fix|change|replace|correct|clarify|rename|mention|cite)\b/i;
const NUMBERED = /^\s*(?:[-*]\s+)?\*{0,2}(?:mistake|issue|error|problem)\s*#?\d+\s*:?\s*\*{0,2}\s*:?\s*/i; // "**Mistake 3:**", with the second left out
/** The lines of a review that point at something in the work: a word or a figure of it that the task doesn't have. "The
 *  comparison was not fully addressed" is said of any work, by a model that found nothing to say. Nor are praise and the
 *  work said over again ("it correctly identifies …") a review of it. */
export function pointed(text: string, work: string, task: string): string {
  const has = new Set(stems(work)), known = new Set(stems(task));
  const own = (l: string) => new Set(stems(l).filter((w) => has.has(w) && !known.has(w))).size;
  return text.split("\n").filter((l) => l.trim() && ((own(l) > 1 && FAULT.test(l)) || claims(l).some((n) => work.includes(n)))).map((l) => l.replace(NUMBERED, "- ")).join("\n").trim();
}

export type Trail = { role: string; job: Job; what: string; stage: number; given: string; text: string; handedOn: string; found: string };

/**
 * Where something the finished work lacks first went missing: the decision that needed it is traced back through what each
 * agent was given and wrote. One cause, however many of them went without it after. It was in no one's part (graph), it
 * wasn't found, or an agent had it and left it out (node), or it was found and not handed on (edge).
 */
export function trace(need: Need, trail: Trail[]): Gap {
  const what = need.what;
  const gap = (level: Gap["level"], role: string, kind: string, required: string, received: string): Gap => ({ level, role, kind, decision: `the finished work leaves out ${what}`, required, received, missing: what });
  const maker = trail.findLast((t) => t.job === "make");
  // Its form is the maker's alone: nothing of it is found, or handed on.
  const form = { code: "no-code", table: "no-table", sources: "no-sources", length: "too-long", cover: "", period: "" }[need.kind];
  if (form) return gap("node", maker?.role ?? trail.at(-1)?.role ?? "", form, what, "work without it");
  if (!trail.some((t) => met(need, `${t.what} ${t.given}`))) return gap("graph", "", "unasked", `${what} in someone's part`, "parts that don't name it");
  const looked = trail.filter((t) => t.job === "look");
  if (looked.length && !looked.some((t) => met(need, `${t.found} ${t.text}`))) return gap("node", looked[0].role, "not-found", `something about ${what}`, "nothing found about it");
  const had = looked.find((t) => met(need, t.found) && !met(need, t.text));
  if (had && !looked.some((t) => met(need, t.text))) return gap("node", had.role, "dropped", `${what}, which it had found`, "work that leaves it out");
  const sent = looked.find((t) => met(need, t.text) && !met(need, t.handedOn));
  if (sent && maker && !met(need, maker.given.replace(/^Task:[\s\S]*?(?=\n\nFrom the |$)/, ""))) return gap("edge", sent.role, "lost", `what the ${sent.role} found about ${what}`, "a handoff without it");
  return gap("node", maker?.role ?? trail.at(-1)?.role ?? "", "uncovered", `${what}, as the task says`, maker ? "work that was given it and left it out" : "no one to make it");
}

/** The agents' work in the order to read it: what the task asked for first. Whoever's work the next ones built on is left
 *  to the Chain of Thought, unless there is code in it: a plan and its notes are not what was asked for. */
export function readout<W extends { job: Job; stage: number; text: string }>(work: W[]): { made: W[]; checked: W[] } {
  const checked = work.filter((w) => w.job === "check");
  const makers = work.filter((w) => w.job === "make");
  if (!makers.length) return { made: work.filter((w) => w.job !== "check"), checked };
  const last = Math.max(...makers.map((w) => w.stage));
  return { made: makers.filter((w) => w.stage === last || FENCE.test(w.text)), checked };
}

// ------------------------------------------------------------------ the reply

/** A heading that a check of the work goes under: "Reviewer's notes", "Review for mistakes". */
const REVIEW = /^(?:(?:the|final|quality|self|peer|internal)[\s-]+)*(?:reviewer(?:['’]?s)?(?:\s+(?:notes?|comments?|feedback|findings|remarks|section|summary|report))?|review(?:['’]?s)?\s+(?:notes?|comments?|feedback|findings|remarks|section|summary|results?|for (?:mistakes|errors|accuracy)|of (?:the|this) (?:report|work|draft|text|article|guide|code)))$|^(?:notes?|feedback|comments?) (?:from|by) the reviewer$/i;
/** "Review" alone can also end a lesson: it is one of the work only when it speaks of the work. */
const BARE = /^(?:(?:final|quality|self|peer|internal)[\s-]+)?review$/i;
const OF_THE_WORK = /\b(?:mistakes?|errors?|accura\w+|corrections?|corrected|approved|no (?:issues|changes)|the (?:report|draft|text|article|lesson|work|code|guide|comparison) (?:is|was|has|covers|should|needs?))\b/i;
/** A review is what was asked for: "write a review of the Pixel 9". Not "write a report and review it". */
const WANTED = /\breviews? of\b(?!\s+(?:it|this|that|them)\b)|\b(?:write|draft|make|give|create|prepare|need|want)\s+(?:me\s+|us\s+)?(?:an?|the|my|some)\s+(?:(?!and\b|then\b)[\w-]+\s+){0,3}reviews?\b/i;
/** A line that starts a section: how deep it is, and what it says. A line that is all bold is one too, under every other. */
const headOf = (line: string) => {
  const m = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/) ?? line.match(/^\s*()\*\*([^*]+)\*\*\s*:?\s*$/);
  return m && { deep: m[1].length || 7, said: m[2].replace(/\*\*/g, "").replace(/^\d+[.)]\s*/, "").replace(/\s*:$/, "").trim() };
};

/** A finished text without the check of it that an agent put in: a review is for who leads the agents, not for who reads
 *  the reply. All of it stays when a review is what `task` asks for, or when nothing else is in it. */
export function unreviewed(text: string, task: string): string {
  if (WANTED.test(task)) return text;
  const lines = text.split("\n");
  const kept: string[] = [];
  let code = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*```/.test(lines[i])) code = !code;
    const head = code ? null : headOf(lines[i]);
    if (head && (REVIEW.test(head.said) || BARE.test(head.said))) {
      let end = i + 1;
      for (let fenced = false; end < lines.length; end++) {
        if (/^\s*```/.test(lines[end])) fenced = !fenced;
        const next = fenced ? null : headOf(lines[end]);
        if (next && next.deep <= head.deep) break;
      }
      if (REVIEW.test(head.said) || OF_THE_WORK.test(lines.slice(i + 1, end).join("\n"))) {
        i = end - 1;
        continue;
      }
    }
    kept.push(lines[i]);
  }
  // A rule or an "Approved." left at the end belonged to it.
  const left = kept.join("\n").replace(/(?:\n\s*(?:\W*approved\W*|(?:[-*_]\s*){3,}))+\s*$/i, "").replace(/\n{3,}/g, "\n\n").trim();
  return left || text;
}

/**
 * A finished text with the sites that say what a line says, beside it, as the agents' notes have them: "[notion.so]". Only
 * where a sentence of the site has its figures and most of its words: a mark that proves nothing is worse than none. A line
 * that names a site already is left as it is, and so are headings, tables and code.
 */
export function sourced(text: string, said: Map<string, string>): string {
  const sites = [...said].map(([site, words]) => ({ site, lines: words.split(/\n|(?<=[.!?…])\s+/).map((l) => ({ words: new Set(stems(l)), has: claims(l).map(digits) })) }));
  if (!sites.length) return text;
  /** The sites one sentence is from. */
  const from = (sentence: string): string[] => {
    const words = [...new Set(stems(sentence))], figures = [...new Set(claims(sentence).map(digits))];
    const near = sites
      .flatMap(({ site, lines }) => {
        const best = lines.filter((l) => !figures.length || figures.some((n) => l.has.includes(n))).map((l) => ({ site, has: l.has, same: words.filter((w) => l.words.has(w)).length })).sort((a, b) => b.same - a.same)[0];
        return best && best.same > 2 && best.same / words.length >= (figures.length ? 0.5 : 0.65) ? [best] : [];
      })
      .sort((a, b) => b.same - a.same);
    const whole = near.find((l) => figures.every((n) => l.has.includes(n)));
    if (whole) return [whole.site];
    // Its figures can be from different sites: together they have to have all of them.
    const two = near.slice(0, 2);
    return two.length && figures.every((n) => two.some((l) => l.has.includes(n))) ? two.map((l) => l.site) : [];
  };
  let code = false;
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*```/.test(line)) code = !code;
      if (code || !line.trim() || /^\s*(?:\||>|```)/.test(line) || headOf(line) || /:\s*$|\]\(https?:/.test(line) || sites.some(({ site }) => line.toLowerCase().includes(site.toLowerCase()))) return line;
      const all = [...new Set(line.split(/(?<=[.!?…])\s+/).flatMap(from))].slice(0, 2);
      return all.length ? `${line.trimEnd()} [${all.join(", ")}]` : line;
    })
    .join("\n");
}
