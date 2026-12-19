// The almanac: what Arcanus knows of the world's countries without asking anyone. Capitals, leaders, currencies, sizes,
// from Wikidata (almanac.data.ts, made by `npm run almanac`). The language model never answers a fact from its own
// weights (it states wrong ones as confidently as right ones), and a fact asked of the web needs the web: this is the
// third way, for the facts people ask most. Pure, so almanac.check.ts measures it in Node.
//
// It reads a question by patterns and answers only when it is sure: one country named, one fact asked, and the entry
// holds that fact. Anything else is null, and the question goes on to the books and the web as it always did.
// ponytail: patterns, not a parser. A fact phrased in a way they don't know falls through to the web; add the phrasing.
import { AS_OF, COUNTRIES, type Country, type Leader } from "./almanac.data.ts";
import { asksForFact, bareQuestion } from "./shelf.ts";

export type Fact = "capital" | "leader" | "population" | "currency" | "continent" | "area";
export type Known = { line: string; fact: Fact; country: string; volatile: boolean; asOf: string };

const CAPITAL = /\bcapital(?: city)? (?:of|for|in)\b|(?:'s|s') capital\b|\bcapital(?: city)?$/gi;
const LEADER = /\b(president|prime minister|premier|chancellor|king|queen|monarch|emperor|sultan|emir|head of state|head of government|leader|ruler)\b|\bwho (?:leads|rules|runs|governs)\b/gi;
const PATTERNS: [Fact, RegExp][] = [
  ["capital", CAPITAL],
  ["leader", LEADER],
  ["population", /\bpopulation\b|\bhow many people\b/gi],
  ["currency", /\bcurrency\b|\bwhat money\b/gi],
  ["continent", /\bcontinent\b/gi],
  ["area", /\b(?:land )?area of\b|\bhow (?:big|large) is\b/gi],
];

// The almanac holds today's plain fact and nothing about it. "Who was the president in 1990", "the first president",
// "why is Manila the capital", "how old is the president", "population density": each names a country and a fact it
// holds, and asks something else. Answering those with today's line would be a wrong answer said with confidence.
const OTHER = /\b(?:was|were|first|second|third|last|latest|former|previous|next|before|after|until|since|longest|youngest|oldest|became|become|elected|history|when|why|how (?:old|long|did|does|do)|wife|husband|born|age|density|growth|\d{4})\b/i;
// It is asked on every chat message, so the message must be the question itself: a fact question ("what is…", "who
// leads…"), or a few bare words ("capital of Japan"). "Write a poem about the emperor of Japan" is neither.
const BARE_WORDS = 6;

// A name that takes "the" in a sentence: "the Philippines", "the United States", "the Czech Republic" (but not "Japan").
const THE = /^(?:United|Republic|Democratic|Federated|Kingdom)\b|\b(?:Islands|Republic|Emirates|States|Kingdom)$/;
const THE_ALSO = new Set(["Philippines", "Netherlands", "Bahamas", "Gambia", "Maldives", "Comoros", "Seychelles"]);
const named = (c: Country, start = false) => (THE.test(c.name) || THE_ALSO.has(c.name) ? `${start ? "The" : "the"} ${c.name}` : c.name);

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const month = (asOf: string) => `${MONTHS[Number(asOf.slice(5, 7)) - 1]} ${asOf.slice(0, 4)}`;
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** "112.7 million", "1.43 billion", "123,456". */
function people(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} billion`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  return Math.round(n).toLocaleString("en-US");
}

type Entry = { key: string; country: Country; re: RegExp };
const indexes = new WeakMap<Country[], Entry[]>();
/** Every name and alias with the pattern that finds it, built once per data set. Dots are out ("U.S." reads "US"). */
function index(data: Country[]) {
  let built = indexes.get(data);
  if (!built) {
    built = data.flatMap((country) =>
      [country.name, ...country.aliases].map((raw) => {
        const key = raw.replaceAll(".", "");
        // Not a letter on either side, so "Japan's" is Japan, "Niger" is not in "Nigeria", and "São Tomé" ends where it should.
        // Only "US" is case-sensitive: the word "us" is not the United States.
        return { key, country, re: new RegExp(`(?<![\\p{L}\\p{N}])${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, key === "US" ? "u" : "iu") };
      }),
    );
    indexes.set(data, built);
  }
  return built;
}

/** The longest name or alias in `text`, so "Papua New Guinea" is not "Guinea". */
function countryIn(text: string, data: Country[]) {
  let best: Entry | undefined;
  for (const entry of index(data)) if ((!best || entry.key.length > best.key.length) && entry.re.test(text)) best = entry;
  return best?.country;
}

const lastAt = (re: RegExp, text: string) => [...text.matchAll(re)].reduce((at, m) => m.index ?? at, -1);

/** The leader the question names, or null when this country has no such office ("the president of Japan"). */
function leaderOf(c: Country, text: string): Leader | null {
  const { headOfState: state, headOfGovernment: government } = c;
  const title = [...text.matchAll(LEADER)].at(-1)?.[1]?.toLowerCase();
  if (title === "head of state") return state ?? null;
  if (title === "head of government") return government ?? null;
  if (!title || title === "leader" || title === "ruler") return government ?? state ?? null; // one of them; both are said when they differ (almanac)
  // A king, a queen and a monarch are the same office; the head of state is tried before the head of government.
  const needles = ["king", "queen", "monarch"].includes(title) ? ["king", "queen", "monarch"] : [title];
  return [state, government].find((l) => l && needles.some((n) => l.office.toLowerCase().includes(n))) ?? null;
}

/** What the almanac says to `question`, or null when it isn't a fact about one country that the almanac holds. */
export function almanac(question: string, data: Country[] = COUNTRIES, asOf: string = AS_OF): Known | null {
  const text = bareQuestion(question.replaceAll("’", "'")).replaceAll(".", "").replace(/\s+/g, " ").replace(/[?.!\s]+$/, "");
  if (OTHER.test(text) || !(asksForFact(question) || text.split(" ").length <= BARE_WORDS)) return null;
  const c = countryIn(text, data);
  if (!c) return null;
  // Asked "capital of the Philippines who is its president" (a follow-up joined to what came before): the later fact is meant.
  const fact = PATTERNS.map(([f, re]) => ({ f, at: lastAt(re, text) })).filter((p) => p.at >= 0).sort((a, b) => b.at - a.at)[0]?.f;
  const said = (line: string | null, volatile = false): Known | null => (line && fact ? { line, fact, country: c.name, volatile, asOf } : null);
  switch (fact) {
    case "capital":
      if (!c.capitals.length) return null;
      return said(c.capitals.length === 1 ? `${c.capitals[0]} is the capital of ${named(c)}.` : `${named(c, true)} has ${c.capitals.length} capitals: ${list(c.capitals)}.`);
    case "leader": {
      const leader = leaderOf(c, text);
      // "Who leads China?" names no office, and which of the two leads differs by country (a prime minister in
      // Britain, a president in China): both are said, so neither is the wrong one.
      const title = [...text.matchAll(LEADER)].at(-1)?.[1]?.toLowerCase();
      const { headOfState: state, headOfGovernment: government } = c;
      if ((!title || title === "leader" || title === "ruler") && state && government && state.name !== government.name)
        return said(`${state.name} is the ${state.office} and ${government.name} is the ${government.office}, as of ${month(asOf)}.`, true);
      return said(leader && `${leader.name} is the ${leader.office}, as of ${month(asOf)}.`, true);
    }
    case "population":
      return said(c.population ? `${named(c, true)} has about ${people(c.population)} people.` : null);
    case "currency":
      return said(c.currencies.length ? `${named(c, true)} uses the ${list(c.currencies)}.` : null);
    case "continent":
      return said(c.continents.length ? `${named(c, true)} is in ${list(c.continents)}.` : null);
    case "area":
      return said(c.areaKm2 ? `${named(c, true)} covers about ${Math.round(c.areaKm2).toLocaleString("en-US")} km².` : null);
    default:
      return null;
  }
}

/** Whether data of `asOf` ("2026-12-19") is still young enough to say without checking. */
export function fresh(asOf: string, now: number = Date.now(), days = 180) {
  return now - Date.parse(asOf) <= days * 864e5;
}
