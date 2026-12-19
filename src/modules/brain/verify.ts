// Checking what the web says before Arcanus repeats it. A search result can be wrong, out of date, or about something
// else, so no single site is trusted. Each site's best sentence for the question is a candidate answer. What a
// candidate claims is what the question doesn't already say: its numbers and names first, otherwise its words. Its
// anchor is the claim the most other sites also hold, and those sites back it. A site whose own answer names other
// numbers or names, and not the anchor, counts against it. The best-backed candidate is said only when at least AGREE
// sites stand behind it, its own included, and more stand behind it than contradict it. Otherwise Arcanus says it doesn't know.
// This is self-consistency voting across independent sources, not across samples of one model, and no model runs.
// Pure, so verify.check.ts runs it in Node.
import { same, stem, words } from "./shelf.ts";

export type Source = { title: string; url: string; snippet: string };
export type Candidate = {
  text: string;
  site: string;
  /** The claim the backers share. */
  anchor: string;
  /** What kind of claim it is: a number or a name can be searched for to confirm it; a plain word can't. */
  kind: "number" | "name" | "word";
  /** Other sites that say the same. */
  backers: string[];
  /** Other sites that answer differently, and what they say. */
  against: { site: string; text: string }[];
};
export type Verdict = { answer: Candidate | null; candidates: Candidate[]; sites: string[]; why: string };

// ponytail: fixed threshold. Measure it on questions with known answers before raising it.
const AGREE = 2; // sites that must say it, its own included

// Not after an initial or a title: "Ferdinand R. Marcos Jr. (b. 1957) is …" is one sentence.
const SENTENCE = /(?<=[.!?])(?<!\b(?:\p{L}|Jr|Sr|Mr|Mrs|Ms|Dr|St|Prof|Gen|Sen|Rep|Gov|Pres|vs|etc|No)\.)\s+|\n+/u;
// A sentence that states something ("Marcos is the 17th president"), not a headline ("Marcos to name new vice president").
// Its verb comes early, as in a definition, not deep in a news paragraph.
const states = (text: string) => (/^(?:\S+\s+){0,7}?(?:is|are|was|were|has|have|had|became|serves|served)\b/i.test(text) ? 1 : 0);
// A question or a page title that asks one is never the answer: "Why is the Sky Blue (or Red)" was said as one.
// Nor a page's pitch ("Discover how tall is Mount Everest") or a title ("Japan Population (2026) - Worldometer").
const asks = (text: string) =>
  /\?\s*$|^(?:who|what|when|where|why|how|which|discover|learn|find out|see|read|explore|click|check out|watch|browse)\b|\s\|\s|\s[-–—]\s\p{Lu}[\p{L}.]*\W*$/iu.test(text);
const numbers = (text: string) => (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((n) => n.replace(/,(?=\d{3}\b)/g, ""));
// A capitalized word that isn't a filler word: a name ("Paris", "Armstrong").
const names = (text: string) => words((text.match(/\b\p{Lu}\p{L}{2,}/gu) ?? []).join(" "));

/** Marks a result's title in what a site said. */
export const TITLE = "\u2063";

export function siteOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * What each site said: its results' titles and snippets, and the parts of a research brief that follow a link to it.
 * ponytail: a brief is split at its links. If it ever lists every source before any page text, all of the text lands
 * on the last source, nothing is confirmed, and Arcanus says it doesn't know: wrong, but in the safe direction.
 */
export function sourcesOf(results: Source[], brief = ""): Map<string, string> {
  const said = new Map<string, string>();
  const add = (url: string, text: string) => {
    const site = siteOf(url);
    if (text.trim()) said.set(site, `${said.get(site) ?? ""}\n${text.trim()}`);
  };
  // A title on a line of its own, marked: it backs a claim, but is never said as the answer ("Moon Distance Calculator").
  for (const r of results) add(r.url, [r.title && `${TITLE}${r.title}`, r.snippet].filter(Boolean).join("\n"));
  let current = "";
  for (const line of brief.split("\n")) {
    const url = line.match(/https?:\/\/[^\s)>\]]+/)?.[0];
    if (url) current = url;
    else if (current) add(current, line);
  }
  return said;
}

type Claim = { term: string; kind: "number" | "name" | "word"; /** As written. */ said: string };

const holder = (text: string) => {
  const stems = (text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).map(stem);
  const nums = new Set(numbers(text));
  return (c: Claim) => (c.kind === "number" ? nums.has(c.term) : stems.some((s) => same(s, c.term)));
};

/** What `sentence` says that the question doesn't: its numbers and names, or else its words. */
function claims(sentence: string, asked: string[], askedNumbers: string[]): Claim[] {
  const fresh = (w: string) => !asked.some((a) => same(stem(a), stem(w)));
  const nums = [...new Set(numbers(sentence))].filter((n) => !askedNumbers.includes(n)).map((term): Claim => ({ term, kind: "number", said: term }));
  const named = names(sentence).filter(fresh).map((w): Claim => ({ term: stem(w), kind: "name", said: w }));
  if (nums.length || named.length) return [...nums, ...named];
  return words(sentence).filter(fresh).map((w): Claim => ({ term: stem(w), kind: "word", said: w }));
}

/** How many of the question's words `s` holds, how many of its numbers (a year asked about: "in 2016"), and whether it
 *  holds a number of its own (the answer to "when" or "how tall"). */
function hits(s: string, asked: string[], askedNumbers: string[]) {
  const has = holder(s);
  const nums = new Set(numbers(s));
  return {
    words: asked.filter((a) => has({ term: stem(a), kind: "word", said: a })).length,
    numbers: askedNumbers.filter((n) => nums.has(n)).length,
    fresh: [...nums].some((n) => !askedNumbers.includes(n)),
  };
}

/** A question whose answer is a number or a date: "when did the Berlin Wall fall", "how tall is Everest". */
export const wantsNumber = (question: string) =>
  /^\W*(?:when|what (?:year|date|day|time)|how (?:many|much|tall|old|far|long|big|large|deep|high|fast|heavy|hot|cold|wide|often))\b/i.test(question.trim());

/** A sentence's rank as an answer: the question's words, its year (twice), and a number when one is asked for. */
const rank = (hit: ReturnType<typeof hits>, want: boolean) => hit.words + 2 * hit.numbers + (want && hit.fresh ? 2 : 0);

/** Enough of the question's words: two of them when there are two, and at least half. */
const about = (found: number, asked: string[]) => asked.length > 0 && found >= Math.min(2, asked.length) && found / asked.length >= 0.5;

/**
 * The sentence of `text` most about the question: most of its words, and at least half of them. A sentence holding
 * the year or number asked about ranks first: for "the president of the Philippines in 2016", "Duterte … from 2016 to
 * 2022" beats "Under the Constitution, the president of the Philippines is the head of state", which has more of the words.
 */
function bestSentence(text: string, asked: string[], askedNumbers: string[] = [], want = false) {
  let best = "";
  let top = -1;
  for (const raw of text.split(SENTENCE)) {
    if (raw.startsWith(TITLE)) continue;
    const s = raw.replace(/\s+/g, " ").trim();
    if (s.length < 12 || s.length > 400 || asks(s)) continue;
    const hit = hits(s, asked, askedNumbers);
    const score = rank(hit, want);
    if (about(hit.words, asked) && score > top) [best, top] = [s, score];
  }
  return best;
}

// Words of address a reply may hold that no source will: they claim nothing.
const ADDRESS = new Set(["sir", "ma'am", "madam", "arcanus"]);

/**
 * The numbers and names in `answer` that fewer than AGREE sites in `said` hold: what a model wrote from search results
 * that the sources don't back, so it is not said. The same rule as verify(), put to the model's own claims instead of
 * a sentence picked from one site. Its plain words are left to the grounding check.
 */
export function unbacked(question: string, answer: string, said: Map<string, string>): string[] {
  const holders = [...said.values()].map((text) => {
    const has = holder(text);
    const nums = numbers(text).map(Number);
    // A figure rounded the way people say it is the same figure: "384,000 km" from sites that say 384,400 (within 2%).
    // Not a year: 1945 is not 1939.
    return (c: Claim) => has(c) || (c.kind === "number" && !/^(?:1[0-9]|20)\d\d$/.test(c.term) && nums.some((n) => n >= 100 && Math.abs(n - +c.term) <= 0.02 * n));
  });
  const given = [...said.values()].map(dates);
  const weak = claims(answer, words(question), numbers(question))
    .filter((c) => c.kind !== "word" && !ADDRESS.has(c.said.toLowerCase()) && holders.filter((has) => has(c)).length < AGREE)
    .map((c) => c.said);
  // A date is one claim, not three: Qwen3-0.6B wrote "September 1, 1945" for the end of World War II from sites that
  // say 1 September 1939 and 2 September 1945, and its day, month and year were each on two of them.
  return [...weak, ...dates(answer).filter((d) => given.filter((g) => g.includes(d)).length < AGREE)];
}

const MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december)";
const DATE = new RegExp(String.raw`\b${MONTH}\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b|\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH},?\s+(\d{4})\b`, "gi");
/** The full dates in `text`, written one way: "2 September 1945" and "September 2, 1945" are both "september 2 1945". */
export const dates = (text: string) => [...text.matchAll(DATE)].map((m) => (m[1] ? `${m[1]} ${+m[2]} ${m[3]}` : `${m[5]} ${+m[4]} ${m[6]}`).toLowerCase());

/** Whether the sites in `said` give one answer to `question`, and which. */
export function verify(question: string, said: Map<string, string>): Verdict {
  const asked = words(question);
  const askedNumbers = numbers(question);
  const want = wantsNumber(question);
  const sites = [...said.keys()];
  const offered = sites.flatMap((site) => {
    const text = bestSentence(said.get(site)!, asked, askedNumbers, want);
    const claimed = text ? claims(text, asked, askedNumbers) : [];
    return claimed.length ? [{ site, text, claimed }] : [];
  });
  // A number or a name is checked against everything a site said; a plain word only against its answer, since a
  // word like "city" turns up on every page.
  const backs = (site: string, c: Claim) => {
    const where = c.kind === "word" ? (offered.find((o) => o.site === site)?.text ?? "") : said.get(site)!;
    return holder(where)(c);
  };
  const candidates: Candidate[] = offered.map(({ site, text, claimed }) => {
    const others = sites.filter((s) => s !== site);
    // Asked "when" or "how tall": the claim is its number, so a site naming the same people in another year disagrees.
    const counted = want ? claimed.filter((c) => c.kind === "number") : [];
    const weighed = counted.length ? counted : claimed;
    let anchor = weighed[0];
    let backers: string[] = [];
    for (const c of weighed) {
      const holding = others.filter((s) => backs(s, c));
      if (holding.length > backers.length) [anchor, backers] = [c, holding];
    }
    // Their own answer gives numbers or names of that kind, and not this one: they say something else.
    const against = offered
      .filter((o) => o.site !== site && !backers.includes(o.site))
      .filter((o) => anchor.kind !== "word" && o.claimed.some((c) => c.kind === anchor.kind) && !holder(o.text)(anchor))
      .map((o) => ({ site: o.site, text: o.text }));
    return { text, site, anchor: anchor.said, kind: anchor.kind, backers, against };
  });
  // Among the answers the sites confirm, the one that answers the question best (its words, its year, a number when
  // one is asked for): the sites all backing "The Berlin Wall was built in 1961" doesn't make it when the wall fell.
  const confirmed = (c: Candidate) => (c.backers.length + 1 >= AGREE && c.backers.length + 1 > c.against.length ? 1 : 0);
  const fit = (c: Candidate) => rank(hits(c.text, asked, askedNumbers), want);
  candidates.sort(
    (a, b) => confirmed(b) - confirmed(a) || fit(b) - fit(a) || b.backers.length - b.against.length - (a.backers.length - a.against.length) || states(b.text) - states(a.text) || b.backers.length - a.backers.length,
  );
  const best = candidates[0];
  if (!best) return { answer: null, candidates, sites, why: sites.length ? "none of the results answered it" : "the search found nothing" };
  if (best.backers.length + 1 >= AGREE && best.backers.length + 1 > best.against.length) return { answer: best, candidates, sites, why: "" };
  if (best.against.length) return { answer: null, candidates, sites, why: `the sources disagree: ${best.site} says "${best.text}", but ${best.against[0].site} says "${best.against[0].text}"` };
  return { answer: null, candidates, sites, why: `only ${best.site} said "${best.text}", and no other source confirmed it` };
}

// ------------------------------------------------------------------ the research loop's plan (research.ts runs it)

/** The question as a search engine reads it best: its telling words and numbers, no "who is the … of … in". */
export const keywords = (question: string) => [...words(question), ...numbers(question)].join(" ");

/**
 * What to search next when the sites didn't confirm an answer, or null when nothing new is left to ask. One site
 * named someone or a number and none other confirmed it: that claim is searched for with the question ("Duterte
 * president philippines 2016"), so other sites can back it or say otherwise. Else the question as keywords, which
 * search engines (and Wikipedia's, the last one asked) match far better than a whole sentence. `tried`: in lower case.
 */
export function nextQuery(question: string, verdict: Verdict, tried: Set<string>): string | null {
  const core = keywords(question);
  // A claim worth confirming answers what was asked: a name or a number, and the year asked about when there is one
  // ("Under the Constitution …" named the Constitution, not who was president in 2016).
  const askedNumbers = numbers(question);
  const want = wantsNumber(question);
  const lone = verdict.answer
    ? null
    : verdict.candidates.find((c) => {
        const hit = hits(c.text, [], askedNumbers);
        return c.kind !== "word" && !c.against.length && hit.numbers === askedNumbers.length && (!want || hit.fresh);
      });
  // Searched by who it names (its first two names: "rodrigo duterte"), else by its number. Not "16" from "16th
  // president"; but the number first when a number is what was asked ("8,849 mount everest height").
  const claimed = lone ? claims(lone.text, words(question), askedNumbers) : [];
  const named = claimed.filter((c) => c.kind === "name").slice(0, 2);
  const counted = claimed.filter((c) => c.kind === "number").slice(0, 1);
  const claim = (want ? (counted.length ? counted : named) : named.length ? named : counted).map((c) => c.said).join(" ");
  const options = [claim && `${claim} ${core}`, core];
  return options.find((q) => q && !tried.has(q.toLowerCase())) ?? null;
}

/** What a page says about the question: its sentences that are about it (as bestSentence counts), best first, cut at
 *  `max` characters. Not the whole page: a name anywhere in 60,000 characters would back every claim. */
export function pageEvidence(text: string, question: string, max = 1500) {
  const asked = words(question);
  const askedNumbers = numbers(question);
  const want = wantsNumber(question);
  const scored = text
    .split(SENTENCE)
    .map((raw) => raw.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 12 && s.length <= 400 && !asks(s))
    .map((s) => ({ s, hit: hits(s, asked, askedNumbers) }))
    .filter(({ hit }) => about(hit.words, asked))
    .sort((a, b) => rank(b.hit, want) - rank(a.hit, want));
  let out = "";
  for (const { s } of scored) {
    if (out.length + s.length > max) break;
    out += `${s}\n`;
  }
  return out.trim();
}

/** Two rounds' sources as one: what a site said in each, together. */
export function merge(into: Map<string, string>, more: Map<string, string>) {
  for (const [site, text] of more) into.set(site, into.has(site) ? `${into.get(site)}\n${text}` : text);
  return into;
}
