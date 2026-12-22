// The conversation around a message, for the router and for memory. Pure, so context.check.ts runs it in Node.
// - withSubject: a follow-up that only points back ("who founded it", "how far is it", "how do I get there") is read
//   with the last subject put back in, so it routes like the question it continues.
// - factsIn: what the user says about themself ("I live in Digos"), as notes kept in .arcanus/memory. Each has a key,
//   so a newer fact on the same thing replaces the older one ("I moved to Davao") instead of piling up beside it.
import { Hippocampus } from "gpbacay-arcane/hippocampus";
import { Occipital } from "gpbacay-arcane/occipital";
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

// ------------------------------------------------------------------ what a message is about

/** Said outright: this is about something else now. */
const CHANGED = /\b(?:new|another|different) (?:topic|subject)\b|\bchang(?:e|ing) (?:the )?(?:topic|subject)\b|\bswitch(?:ing)? (?:topics?|subjects?)\b|\bsomething (?:else|different|unrelated)\b|\bon another note\b/i;
/** Leans on what was said before: "and …", a pronoun, "more", a recall. Not the "there" of "is there". */
const LEANS = /^(?:and|but|or|also|plus|what about|how about)\b|\b(?:it|its|they|them|their|that|this|those|these|he|him|his|she|her|one|ones|else|more|another|again|same|too|instead|either|previous|former|latter|remember|did (?:i|we|you)|(?:i|we|you) (?:said|asked|mentioned|told))\b|(?<!\b(?:is|are|was|were) )\bthere\b/i;
/** Opens a question or a request of its own, not a fragment answering one. */
const OPENS = /^(?:what|who|whom|whose|where|when|why|how|which|is|are|was|were|do|does|did|can|could|would|will|should|tell|explain|describe|give|show|write|make|create|help|teach|suggest|recommend|list|define|i (?:want|need|would like|wanna)|i'?m (?:looking|planning|trying)|let'?s)\b/i;
const FILLER = /^(?:(?:ok|okay|so|now|hey|hi|hello|please|alright|um|uh|well|arcanus|btw|by the way)[,!.\s]+)+/i;
/** Words that ask, or could be in any talk, without saying what it is about. */
const ABOUT_NOTHING = new Set(
  ("yourself example examples detail details list short shorter longer simple simpler simply terms again better different other " +
    "thing things question answer summary summarize help want need like let lets new continue expand elaborate clarify " +
    "translate rewrite rephrase format table bullet points word words sentence way ways kind type best times talk topic " +
    "subject something unrelated else note people time use used using year years first last get got take find start " +
    "work works user replied").split(" "),
);
const topicWords = (text: string) => words(text).filter((w) => !ABOUT_NOTHING.has(w)).map(stem);
const shares = (asked: string[], text: string) => {
  const has = words(text).map(stem);
  return asked.some((a) => has.some((h) => same(h, a)));
};

/**
 * Whether `message` leaves what this conversation has been about: it asks something of its own, leans on nothing said
 * before, and shares no telling word with any of `turns`. It then gets a conversation of its own, so nothing about the
 * old topic is read into its reply. Careful on purpose: a follow-up read as a new topic loses its context, while a new
 * topic read as a follow-up only stays where it is.
 * ponytail: words, not meaning (no embedding model on this device), so a related question in all new words splits.
 * Outright ("new topic: …") always works; an embedding model would judge the rest better.
 */
export function newTopic(message: string, turns: { role: string; content: string }[]): boolean {
  const text = message.trim().replace(/’/g, "'").replace(FILLER, "");
  if (pastAsked(text)) return false; // asked about what was said: nothing new to start
  const asked = topicWords(text);
  if (!asked.length || !turns.some((t) => t.role === "user" && topicWords(t.content).length)) return false;
  if (!CHANGED.test(text) && (LEANS.test(text) || !OPENS.test(text))) return false;
  return !shares(asked, turns.map((t) => t.content).join(" "));
}

/** Whether `text` is about anything `question` is: they share a telling word. Recall by nearness alone hands back the
 *  nearest even when it is about something else ("how do I make friends" recalled a recipe), and a small model answers
 *  from whatever it is handed. */
export const touches = (question: string, text: string) => shares(topicWords(question), text);

/** One specific thing of yours: "what is my X", "when is my X", "where do I live". */
const YOURS = /^(?:(?:what|when|who)(?:'s| is| was) my ((?:[\w'-]+ ){0,2}[\w'-]+)|where do i (live|work))\s*\??$/i;

/** What `question` asks of yours that nothing in `known` mentions ("your birthday"), or null. It is then said, not
 *  asked of a model, which would make one up. */
export function unknownOfYours(question: string, known: string[]): string | null {
  const [, thing, where] = question.trim().replace(/’/g, "'").match(YOURS) ?? [];
  const asked = words(thing ?? where ?? "").map(stem);
  if (!asked.length) return null;
  const mentioned = known.some((k) => {
    const has = words(k).map(stem);
    return asked.every((a) => has.some((h) => same(h, a)));
  });
  return mentioned ? null : thing ? `your ${thing.toLowerCase()}` : `where you ${where.toLowerCase()}`;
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

/** A remembered fact as the model reads it, with no "the user" for it to copy into a reply: "Lives in Digos." */
export const toThem = (note: string) => note.replace(/\bThe user(?:'s)? (\w)/g, (_, c: string) => c.toUpperCase());

const MY_NAME = /^(?:(?:hey|so|ok(?:ay)?)[,\s]+)?(?:what(?:'s| is) my name|who am i|do you (?:know|remember) (?:my name|who i am))[\s?.!]*$/i;
const CALLED = /\bThe user wants to be called ([^.\n]+)\./;

export const asksName = (question: string) => MY_NAME.test(question.trim().replace(/’/g, "'"));

/** The name a remembered note or ARCANUS.md gives, or null. Said as it is, since a small model asked about "my name"
 *  answered with its own. */
export function nameIn(notes: string[], rules: string): string | null {
  const said = factsIn(rules.replace(/^\s*[-*]\s+/gm, "")).map((f) => f.note);
  return [...notes, ...said].map((t) => t.match(CALLED)?.[1]).find(Boolean) ?? null;
}

/** The user's facts as they stand now (the first line of each about-you note, undated), for every reply: what Letta
 *  calls core memory. Recall by similarity misses them when a question shares no words ("where should I eat"). */
export function coreOf(notes: { id: string; text: string }[], chars = 400): string {
  const lines = notes
    .filter((n) => n.id.startsWith("about-you-"))
    .map((n) => toThem(n.text.split("\n")[0].trim().replace(SINCE, "")))
    .filter(Boolean)
    .map((l) => `- ${l}`);
  let out = "";
  for (const line of lines) if (out.length + line.length + 1 <= chars) out += `${out ? "\n" : ""}${line}`;
  return out;
}

/**
 * Turns that fell out of the window, as exchanges (a question and the reply to it), so recall can bring back the one
 * a message is about: what Letta calls recall memory. `id` is its place in the conversation. They are searched whole
 * and cut only when read (excerpt): cut at 280 characters before indexing, a fact at the end of a long reply could not
 * be found. ponytail: the first 4,000 characters of each side, so a pasted book doesn't stall the indexing.
 */
export function exchanges(turns: { role: string; content: string }[], chars = 4000): { id: string; text: string }[] {
  const cut = (s: string) => (s.length > chars ? `${s.slice(0, chars)}…` : s);
  const out: { id: string; text: string }[] = [];
  turns.forEach((t, i) => {
    if (t.role !== "user") return;
    const reply = turns[i + 1]?.role === "assistant" ? turns[i + 1].content : "";
    out.push({ id: String(i), text: `Q: ${cut(t.content)}${reply ? `\nA: ${cut(reply)}` : ""}` });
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

// ------------------------------------------------------------------ recall

const recallers = new Map<string, { key: string; memory: Hippocampus }>();

/** The `k` notes most like `text`, by words and `letters` (Hippocampus + Occipital). Nothing when none share a word. */
export function recallNotes<T extends { id: string; text: string }>(text: string, all: T[], k = 2, slot = "notes", letters = true): T[] {
  const key = JSON.stringify(all);
  let kept = recallers.get(slot);
  if (kept?.key !== key) {
    const memory = new Hippocampus(null, { k, occipital: letters ? new Occipital() : null });
    for (const note of all) memory.remember(note.text, note.id);
    recallers.set(slot, (kept = { key, memory }));
  }
  return kept.memory.neighbors(text).flatMap((n) => all.filter((note) => note.id === n.label));
}

/** Up to `k` of `all` recalled for `text`, and only those about it (touches): the nearest is not always. */
export const recallAbout = <T extends { id: string; text: string }>(text: string, all: T[], k: number, slot: string, letters = true) =>
  recallNotes(text, all, k + 2, slot, letters)
    .filter((n) => touches(text, n.text))
    .slice(0, k);

/** `text` in at most `chars`, cut around where it says the most of what is `asked` (stems); from its start when none. */
function around(text: string, asked: string[], chars: number): string {
  if (text.length <= chars) return text;
  const size = Math.max(0, chars - 2); // room for the two "…"
  const hits = [...text.matchAll(/\p{L}{3,}/gu)].filter((m) => asked.some((a) => same(stem(m[0].toLowerCase()), a))).map((m) => m.index);
  const held = (at: number) => hits.filter((h) => h >= at && h < at + size * 0.75).length;
  const best = hits.reduce((top, at) => (held(at) > held(top) ? at : top), hits[0] ?? 0);
  const from = Math.max(0, Math.min(best - Math.floor(size / 4), text.length - size));
  return `${from ? "…" : ""}${text.slice(from, from + size).trim()}${from + size < text.length ? "…" : ""}`;
}

/** An exchange ("Q: …\nA: …") in at most `chars`. The reply gets most of the room: it holds what was said. */
function excerpt(exchange: string, question: string, chars: number): string {
  if (exchange.length <= chars) return exchange;
  const asked = topicWords(question);
  const at = exchange.indexOf("\nA: ");
  if (at < 0) return around(exchange, asked, chars);
  const q = around(exchange.slice(0, at), asked, Math.round(chars / 3));
  return `${q}\nA: ${around(exchange.slice(at + 4), asked, chars - q.length - 4)}`;
}

// ------------------------------------------------------------------ asked by when

// A question about our own talk ("did we talk", "you told me", "our chat"), and the time it asks about.
const ASKING = /^(?:(?:so|and|hey|ok(?:ay)?)[,\s]+)*(?:what|which|when|who|how|did|do|does|can|could|will|would|have|tell|remind|show|list|recap|summari[sz]e)\b|\?\s*$/i;
const OUR_TALK = /\b(?:(?:did|have|had) (?:we|i|you)(?: \w+)? (?:talk|discuss|say|said|ask|chat|speak|spoke|mention|tell|told)|(?:we|i|you)(?:'ve| have| had)? (?:talked|discussed|said|asked|chatted|spoke|spoken|mentioned|told)|(?:was|were) (?:we|i|you) (?:talking|discussing|saying|asking|chatting)|our (?:last )?(?:talk|chat|conversation)s?)\b/i;
// ponytail: days, weeks and months. A weekday ("on Monday") or a date finds nothing by time; add it here if asked for.
const WHEN = /\b(?:the day before yesterday|yesterday|last night|today|this morning|(\d{1,3}|a|one|two|three|four|five|six|seven) days? ago|this week|last week|this month|last month)\b/i;
const COUNTS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 };
/** Words of asking about our talk: they say nothing about which thing was talked of. */
const TALK_WORDS = new Set("ask asked asking talk talked talking discuss discussed discussing say said saying chat chatted chatting spoke spoken speak mention mentioned tell told remind recap summarize summarise conversation".split(" "));

/** The time `question` asks our talk about ("what did we talk about yesterday?"), as [from, to) on this device's
 *  clock and in the words that said it; null when it isn't such a question. */
export function pastAsked(question: string, now = Date.now()): { from: number; to: number; said: string } | null {
  const text = question.trim().replace(/’/g, "'");
  const found = ASKING.test(text) && OUR_TALK.test(text) ? text.match(WHEN) : null;
  if (!found) return null;
  const said = found[0].toLowerCase();
  const today = new Date(now);
  const day = (back: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).getTime();
  const month = (back: number) => new Date(today.getFullYear(), today.getMonth() - back, 1).getTime();
  const monday = (today.getDay() + 6) % 7; // days since this week's Monday
  const count = found[1] ? (COUNTS[found[1].toLowerCase()] ?? Number(found[1])) : 0;
  const [from, to] =
    count ? [day(count), day(count - 1)]
    : said === "the day before yesterday" ? [day(2), day(1)]
    : said === "yesterday" || said === "last night" ? [day(1), day(0)]
    : said === "this week" ? [day(monday), day(-1)]
    : said === "last week" ? [day(monday + 7), day(monday)]
    : said === "this month" ? [month(0), day(-1)]
    : said === "last month" ? [month(1), month(0)]
    : [day(0), day(-1)];
  return { from, to, said };
}

// ------------------------------------------------------------------ what was said before

/** What was said, in at most `chars` characters: a section that cuts itself around what was asked (harness assemble). */
export type Recalled = (chars: number) => string;
type Chatted = { id: string; title: string; turns: { role: string; content: string; at: number }[] };
type Said = ReturnType<typeof archive>[number];

const nothing: Recalled = () => "";

const quoted = (e: Said, question: string): Recalled => (chars) => {
  const head = `In ${e.where}:\n`;
  return `${head}${excerpt(e.text, question, chars - head.length)}`;
};

/** The exchange of these earlier turns that `question` is most about. */
export function recallOlder(question: string, turns: { role: string; content: string }[]): Recalled {
  const [e] = recallAbout(question, exchanges(turns), 1, "turns", false);
  return e ? (chars) => excerpt(e.text, question, chars) : nothing;
}

// Something new to be written needs nothing from another conversation, unless it points back to what is there: on one
// shared word ("poem") SmolLM2 parroted the other conversation's request. ponytail: words, not meaning.
const MAKES_NEW = /^(?:(?:can|could|would) you (?:please )?)?(?:write|compose|make|create|generate|draft|invent|tell me (?:a|an|another))\b/i;
const POINTS_BACK = /\b(?:my|our|we|i (?:said|told|asked|mentioned)|you (?:said|told|gave|wrote|made)|remember|earlier|before|again|last time|previous|same)\b|\b(?:make|write|rewrite|create|generate|draft|compose) (?:that|those)\b/i;

/**
 * What was said before that `question` is about. Asked by its words, the answered exchange of another conversation
 * than `here` (whose older turns recallOlder reads): one still unanswered may be being written there now. Asked by time, what was said then, in any conversation, `here` too: the one
 * that names what is asked about, or else what was asked, newest first.
 * Letters (Occipital) are left out: touches() drops a match with no word in common anyway, and on 300 exchanges of
 * 2,000 characters they made the index ten times slower.
 */
export function recallPast(question: string, chats: Chatted[], here?: string, now = Date.now()): Recalled {
  const when = pastAsked(question, now);
  if (!when) {
    const asked = question.trim().replace(FILLER, "");
    if (MAKES_NEW.test(asked) && !POINTS_BACK.test(asked)) return nothing;
    const answered = archive(chats.filter((c) => c.id !== here)).filter((e) => e.text.includes("\nA: "));
    const [e] = recallAbout(question, answered, 1, "archive", false);
    return e ? quoted(e, question) : nothing;
  }
  const then = archive(chats, Infinity).filter((e) => e.at >= when.from && e.at < when.to).reverse();
  if (!then.length) return (chars) => `Nothing was said ${when.said} in the conversations kept on this device.`.slice(0, chars);
  const about = words(question.toLowerCase().replace(when.said, "")).filter((w) => !ABOUT_NOTHING.has(w) && !TALK_WORDS.has(w)).map(stem);
  const hit = about.length ? then.find((e) => shares(about, e.text)) : undefined;
  if (hit) return quoted(hit, question);
  return (chars) => {
    let out = `Asked ${when.said}, newest first:`;
    for (const e of then) {
      const q = e.text.split("\nA: ")[0].slice(3).replace(/\s+/g, " ");
      const line = `- ${q.length > 80 ? `${q.slice(0, 80)}…` : q}`;
      if (out.length + line.length + 1 > chars) break;
      out += `\n${line}`;
    }
    return out.slice(0, chars);
  };
}
