// The conversation around a message, for the router and for memory. Pure, so context.check.ts runs it in Node.
// - withSubject: a follow-up that only points back ("who founded it", "how far is it", "how do I get there") is read
//   with the last subject put back in, so it routes like the question it continues.
// - factsIn: what the user says about themself ("I live in Digos"), as notes kept in .arcanus/memory. Each has a key,
//   so a newer fact on the same thing replaces the older one ("I moved to Davao") instead of piling up beside it.
import { same, stem, words } from "./shelf.ts";

/** What the last web search or place was about; forgotten once the talk moves on (brain.ts). */
let subject: string | null = null;
export const setSubject = (s: string | null | undefined) => void (subject = s?.trim() || null);
export const lastSubject = () => subject;

const SWAPS: [RegExp, (s: string) => string][] = [
  [/\b(get|go|travel|drive|walk|fly|sail|commute|ride|bike) there\b/i, (s) => `$1 to ${s}`],
  [/\bthere\b/i, (s) => `in ${s}`],
  [/\b(?:its|his|their)\b/i, (s) => `${s}'s`],
  [/\bher(?= \p{L})(?! (?:about|for|to|from|in|on|at|and|or)\b)/iu, (s) => `${s}'s`],
  [/\bthat (?:place|city|town|country)\b/i, (s) => s],
  [/\b(?:it|they|them|he|him|she|her|that)\b/i, (s) => s],
];

/** `text` with `about` in place of the first word pointing back at it, or null: nothing to point at, nothing pointing,
 *  or too long to be a follow-up. */
export function withSubject(text: string, about: string | null): string | null {
  if (!about || text.trim().split(/\s+/).length > 10) return null;
  for (const [re, to] of SWAPS) if (re.test(text)) return text.replace(re, to(about.replace(/\$/g, "$$$$")));
  return null;
}

// A follow-up that names a new subject and leaves the rest out: "how about America?", "and Japan?", "what of France?".
const ELLIPSIS = /^(?:(?:but|ok(?:ay)?|so|then|well)[,\s]+)?(?:(?:how|what) about|what of|and|same (?:for|with))\s+(.+?)[?.!\s]*$/i;
/** A new subject that is no subject: Arcanus, a pronoun, or the start of a question of its own ("and why is that?"). */
const NOT_SUBJECT = /^(?:you|yours?|yourself|it|that|this|those|these|them|him|her|me|us|now|then|so|yes|no|why|how|what|who|whom|when|where|which|is|are|was|were|do|does|did|can|could|will|would|should|another|more|again|one)\b/i;
const SLOT = /\b(?:of|in|for|at|on|from|about|near)\s+/gi;
const IS = /\b(?:is|are|was|were)\s+/gi;

/**
 * `text` read as the question it shortens, or null when it is not such a follow-up or `earlier` has no slot for the
 * new subject. The new subject takes the place of the old one: what follows the last "of", "in", "for"…, else the last
 * "is". "how about America?" after "who is the president of the Philippines?" is "who is the president of America?".
 * No model runs: the rewrite is the conversational query reformulation a small model fails at (it answered "The
 * United States, the USA" to that), done by pattern, so the question then routes and is answered as if asked whole.
 * ponytail: patterns, not a parser. A follow-up phrased another way still reaches the model with its history.
 */
export function followUp(text: string, earlier: string): string | null {
  const m = text.trim().match(ELLIPSIS);
  const prev = earlier.trim().replace(/[?.!\s]+$/, "");
  if (!m || !prev) return null;
  const to = m[1].replace(/^(?:in|of|for|at|on|from)\s+/i, "").trim();
  if (!to || to.split(/\s+/).length > 5 || NOT_SUBJECT.test(to)) return null;
  const at = [...prev.matchAll(SLOT)].at(-1) ?? [...prev.matchAll(IS)].at(-1);
  if (at?.index === undefined) return null;
  return `${prev.slice(0, at.index + at[0].length)}${to}${/\?\s*$/.test(earlier) ? "?" : ""}`;
}

/** What the last of `asked` (the user's messages, oldest first) meant, each follow-up read against the one before:
 *  "and Japan?" after "how about America?" after "who is the president of the Philippines?" asks about Japan's. */
export const meantOf = (asked: string[]) => asked.reduce((prev, s) => followUp(s, prev) ?? s, "");

/**
 * The earlier turns worth reading for `question`, the rest forgotten: fewer tokens before the first word. The last
 * exchange always stays (a follow-up leans on it). An older exchange (a question and its reply) stays only while it
 * shares a telling word with the question, as SF-AMS (arXiv 2607.22562) keeps entity-consistent memory and filters
 * the rest, and as "Forget to Improve" (arXiv 2606.25115) evicts what is worth less than the room it takes: on a
 * small model, stale turns cost time and pull the reply off topic. A question with no telling word ("why?") keeps all.
 */
export function keepTurns<T extends { role: string; content: string }>(turns: T[], question: string): T[] {
  const asked = words(question).map(stem);
  if (!asked.length) return turns;
  const groups: T[][] = [];
  for (const t of turns) if (t.role === "user" || !groups.length) groups.push([t]);
  else groups.at(-1)!.push(t);
  const shares = (g: T[]) => words(g.map((t) => t.content).join(" ")).some((w) => asked.some((a) => same(stem(w), a)));
  return groups.flatMap((g, i) => (i === groups.length - 1 || shares(g) ? g : []));
}

/** A follow-up worth searching again: a question, and not one about Arcanus ("what do you think of it"). */
export const asksAgain = (text: string) =>
  /^(?:who|whom|whose|what|when|where|why|which|how|is|are|was|were|does|did|do|can|could|will|would|should)\b|\?\s*$/i.test(text.trim()) && !/\b(?:you|your|yourself)\b/i.test(text);

export type Fact = { key: string; note: string };

const LEAD = /^(?:(?:and|also|btw|by the way|actually|well|oh|so|fyi|just so you know|for the record)[,\s]+)+/i;
/** A value that is no fact: a pronoun, or the start of a clause ("I like to think that…"). */
const NOT_VALUE = /^(?:you|it|that|this|them|him|her|me|us|to|when|how|what|where|why|the way|being|later|back|now|if)\b/i;

const clean = (raw: string, words = 6) => {
  const v = raw.replace(/\s+/g, " ").replace(/[.,!;:]+$/g, "").replace(/\s+(?:now|already|too|as well|actually)$/i, "").trim();
  return v && /^[\p{L}\p{N}]/u.test(v) && v.split(" ").length <= words && !NOT_VALUE.test(v) ? v : null;
};

const TASTE: Record<string, string> = { like: "likes", love: "loves", enjoy: "enjoys", prefer: "prefers", hate: "hates", dislike: "dislikes", "don't like": "doesn't like", "do not like": "doesn't like", "can't stand": "can't stand" };

/** One sentence the user said about themself, as a note, or null. */
function factOf(s: string): Fact | null {
  let m = s.match(/^(?:my name is|call me|i go by)\s+(.+)$/i);
  if (m) {
    const v = clean(m[1], 3);
    return v ? { key: "name", note: `The user wants to be called ${v}.` } : null;
  }
  m = s.match(/^(?:i (?:live|stay) in|i(?:'m| am) (?:living|staying) in|i (?:just |recently )?moved to)\s+(.+)$/i);
  if (m) {
    const v = clean(m[1]);
    return v ? { key: "home", note: `The user lives in ${v}.` } : null;
  }
  m = s.match(/^i(?:'m| am) (?:originally )?from\s+(.+)$/i);
  if (m) {
    const v = clean(m[1]);
    return v ? { key: "from", note: `The user is from ${v}.` } : null;
  }
  m = s.match(/^i work (as|at|for|in)\s+(.+)$/i);
  if (m) {
    const v = clean(m[2], 8);
    return v ? { key: "work", note: `The user works ${m[1].toLowerCase()} ${v}.` } : null;
  }
  m = s.match(/^my birthday is\s+(.+)$/i);
  if (m) {
    const v = clean(m[1]);
    return v ? { key: "birthday", note: `The user's birthday is ${v}.` } : null;
  }
  m = s.match(/^my (?:favou?rite) (\p{L}+(?: \p{L}+)?) is\s+(.+)$/iu);
  if (m) {
    const v = clean(m[2]);
    return v ? { key: `favorite ${m[1].toLowerCase()}`, note: `The user's favorite ${m[1].toLowerCase()} is ${v}.` } : null;
  }
  m = s.match(/^my (\p{L}+)(?:'s| s) name is\s+(.+)$/iu);
  if (m) {
    const v = clean(m[2], 3);
    return v ? { key: `${m[1].toLowerCase()} name`, note: `The user's ${m[1].toLowerCase()} is named ${v}.` } : null;
  }
  m = s.match(/^i (?:really |do |also )?(like|love|enjoy|prefer|hate|dislike|don't like|do not like|can't stand)\s+(.+)$/i);
  if (m) {
    const v = clean(m[2], 5);
    return v ? { key: `taste ${v.toLowerCase()}`, note: `The user ${TASTE[m[1].toLowerCase()]} ${v}.` } : null;
  }
  return null;
}

const SINCE = / \(since (\d{4}-\d{2}-\d{2})\)$/;
const ENDED = "No longer true since ";
const KEPT = 3; // past facts kept per thing

/**
 * A fact's note file after `fact` is learned on `day` (YYYY-MM-DD), or null when it says that already. A changed fact
 * ends the old one instead of erasing it (as Graphiti's edges do): "where did I live before" still has an answer.
 * The current fact comes first, so a small model reads it as the one that holds now.
 */
export function nextNote(old: string | null, fact: Fact, day: string): string | null {
  const lines = (old ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const head = lines[0]?.startsWith(ENDED) ? undefined : lines[0];
  const now = head?.replace(SINCE, "");
  if (now === fact.note) return null;
  const past = lines.filter((l) => l.startsWith(ENDED));
  if (now) past.unshift(`${ENDED}${day}: ${now}${head?.match(SINCE) ? ` (true from ${head.match(SINCE)![1]})` : ""}`);
  return [`${fact.note} (since ${day})`, ...(past.length ? ["", ...past.slice(0, KEPT)] : [])].join("\n") + "\n";
}

/** The facts a message states about the user. Questions state none ("do I live in Digos?"). */
export function factsIn(text: string): Fact[] {
  return text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s && !s.endsWith("?"))
    .map((s) => factOf(s.replace(LEAD, "").replace(/[.!;]+$/g, "").trim()))
    .filter((f): f is Fact => f !== null);
}

/** The user's facts as they stand now (the first line of each about-you note, undated), for every reply: what Letta
 *  calls core memory. Recall by similarity misses them when a question shares no words ("where should I eat"). */
export function coreOf(notes: { id: string; text: string }[], chars = 400): string {
  const lines = notes
    .filter((n) => n.id.startsWith("about-you-"))
    .map((n) => n.text.split("\n")[0].trim().replace(SINCE, ""))
    .filter(Boolean)
    .map((l) => `- ${l}`);
  let out = "";
  for (const line of lines) if (out.length + line.length + 1 <= chars) out += `${out ? "\n" : ""}${line}`;
  return out;
}

/** Turns that fell out of the window, as exchanges (a question and the reply to it), so recall can bring back the one
 *  a message is about: what Letta calls recall memory. Each is cut short; `id` is its place in the conversation. */
export function exchanges(turns: { role: string; content: string }[], chars = 280): { id: string; text: string }[] {
  const cut = (s: string) => (s.length > chars ? `${s.slice(0, chars)}…` : s);
  const out: { id: string; text: string }[] = [];
  turns.forEach((t, i) => {
    if (t.role !== "user") return;
    const reply = turns[i + 1]?.role === "assistant" ? turns[i + 1].content : "";
    out.push({ id: String(i), text: `The user said: ${cut(t.content)}${reply ? `\nYou replied: ${cut(reply)}` : ""}` });
  });
  return out;
}

/**
 * Every other conversation's exchanges, word for word, each with where and when it was said: the source record recall
 * goes back to. Two memory papers point the same way. SoMem (arXiv 2611.11929) lost the most, 8.6 points, without
 * its raw source records, and in arXiv 2607.26637 a verbatim dump searched by BM25 matched or beat stores an LLM
 * curated. Nothing is summarized, so no model runs. Hippocampus is BM25.
 * ponytail: the newest `most` exchanges, re-indexed when they change. Index each chat once if chats grow past that.
 */
export function archive(chats: { id: string; title: string; turns: { role: string; content: string; at: number }[] }[], most = 300) {
  return chats
    .flatMap((c) =>
      exchanges(c.turns).map((e) => {
        const at = c.turns[Number(e.id)].at;
        return { id: `${c.id}:${e.id}`, text: e.text, at, where: `"${c.title}", ${new Date(at).toLocaleDateString("en-CA")}` };
      })
    )
    .sort((a, b) => a.at - b.at)
    .slice(-most);
}
