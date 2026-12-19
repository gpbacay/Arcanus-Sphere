# Offline facts, a quieter Chain of Thought, and Material Design 3: plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Arcanus answers simple country facts on its own, instantly and offline; its Chain of Thought reads like a quiet activity log; and the whole interface moves from "instrument glass" to Material Design 3, in the manner of Court Connect.

**Architecture:** Three parts that ship one after another and don't depend on each other's code. Part A adds an almanac (a generated data file and a pure lookup) ahead of the books and the web in the fact path. Part B keeps the Chain of Thought component's API and data, adds three optional fields, and redraws it. Part C swaps the design tokens in `src/app/globals.css` first, with the old token names kept as aliases, then restyles surface by surface.

**Tech Stack:** Next.js 15, React 19, Tailwind v4 (CSS-first, `@theme` in `globals.css`), hand-written CSS classes in `src/app/globals.css` (3,988 lines), `lucide-react`, `radix-ui`, Node 22 type-stripping for `*.check.ts`. No new dependency.

**Spec:** the owner's request of 2026-12-19 (section 1 below restates it) and Court Connect's design system: `C:\Users\Gianne Bacay\Desktop\NEXT_JS\court-connect\packages\ui\src\styles\globals.css` and `C:\Users\Gianne Bacay\Desktop\NEXT_JS\court-connect\skills\courtconnect-ui-ux\SKILL.md`.

## Global Constraints

- **No commits.** Leave every change in the working tree; the owner commits.
- **No new npm dependency**, no font download, nothing fetched at runtime for the almanac. Arcanus is offline-first.
- **Never make a user's models download again.** Don't touch model names, cache keys, `public/models`, or `scripts/fetch-models.mjs`.
- After every task: `npx tsc --noEmit`, `npx eslint <files you changed>`, `npm run check` and `npm run build` pass. Plain `npm run e2e` already fails at "the refused artifact to be told no" on older commits: that one is not yours.
- A new `*.check.ts` is run by `node <path>` and is added to the `check` script in `package.json`. Checks import with the `.ts` extension and relative paths (no `@/` alias in Node): see `src/modules/brain/verify.check.ts`.
- Several files have CRLF line endings (`conversation.ts`, `browser.ts`, `route.ts`). Keep each file's line endings.
- Comments say why, in plain words, as the rest of the code does. A deliberate shortcut with a known ceiling gets a `ponytail:` comment naming the ceiling.
- Lines Arcanus says are fixed strings in the first person ("I"), never written by the language model in these tasks.
- The dev laptop has 8 GB of RAM: run one `next start` and one Chrome at a time, and stop what you started, by process id.
- The sphere (WebGL) and its colours are not changed.
- Text contrast at least 4.5:1; `prefers-reduced-motion` respected; touch targets at least 48px under `@media (hover: none)`.

## Review Focus

1. **A question that looks like a country fact but isn't** ("what is the capital of California", "why are capital letters used in Germany", "who is the president" with no country): the almanac must answer nothing, so the question goes on to the books and the web as today. Pinned in Task A2.
2. **An officeholder asked offline months after the almanac was built:** the answer must carry its date ("as of December 2026"). Pinned in Task A2.
3. **Chats saved before this change:** their traces have no `kind`, `ms` or `output`, and the boot log marks failure as `results: ["failed"]`. They must still draw. Pinned in Task B1.
4. **A very long label, description or output in a trace** (a 4,000-character tool result, a 300-character label): the row stays one line until opened and the card clamps. Checked by eye in Task B2's screenshots with a seeded long step.
5. **Narrow widths:** the 280px chat column and a 390px phone. Rounded, padded M3 controls must not cause sideways scrolling. Checked in every Part C task's phone screenshot.

---

## 1. What was asked, and why Arcanus behaves as it does today

**"Why can't it answer what is the capital of the Philippines, or who its president is? Why does it always depend on the browser and the internet?"**

It is deliberate, and it is the wrong trade for simple facts.

- The models that write are tiny: SmolLM2 has 135 million parameters, Qwen3 has 600 million. They state wrong facts as confidently as right ones.
- So the code never lets them answer a fact from their own weights. A fact question (`asksForFact` in [shelf.ts](src/modules/brain/shelf.ts)) goes to your books (`.arcanus/knowledge/`), and when they don't have it, to the web, where an answer is said only when two independent sites agree ([conversation.ts:667-707](src/modules/chat/conversation.ts#L667-L707), [research.ts](src/modules/brain/research.ts), [verify.ts](src/modules/brain/verify.ts)).
- Arcanus ships with no knowledge of the world. [knowledge.ts](src/modules/brain/knowledge.ts) holds notes about Arcanus itself only.
- An answer the web confirmed is kept as `learned-*.md`, so the second asking is offline. The first never is.

So every first asking of every fact needs a search engine to be reachable and to agree with itself. Part A gives Arcanus the facts it is most often asked, on the device.

**"Make the Chain of Thought look like this"** (two screenshots of an activity log: "Worked for 16m 5s", "Thought 2s", "Explored 2 files, 1 search", a command card with dimmed output, small dots on one thin rail). Part B.

**"Cleaner, more professional, Material Design 3, like Court Connect."** Part C. Court Connect is shadcn/ui on Tailwind v4 with M3 ideas on top: M3 role names for surfaces, tone and a thin outline in place of shadows, 8 / 16 / 28px corners, pill icon buttons, the M3 standard easing, 0.38 disabled opacity.

### Choices this plan makes for the owner (each is one token block to change)

| Choice | Taken | Why |
| --- | --- | --- |
| Colour | An M3 dark scheme grown from Arcanus's own cyan (`#6fe0ff`), not Court Connect's lime and violet | The cyan is Arcanus's; Court Connect lends the system, not the brand |
| Theme | Dark only | The sphere and the WebGL artifacts are drawn for a dark stage |
| Fonts | Gilroy and IBM Plex Mono stay | Already bundled and licensed; no download |
| Corners | Rounded (8 / 12 / 16 / 28px, pills) | M3. This reverses "sharp corners, by the owner" in `globals.css` |
| Glass | Blur, sheen, corner ticks and glow are removed | M3 separates surfaces by tone and a 1px outline |
| Stale officeholders | Online and the almanac is older than 180 days: the web is asked, as today. Otherwise the almanac answers, with its date | A president can change; a capital rarely does |

### Not in this plan

- **An offline encyclopedia** for the long tail ("how tall is Mount Everest", "who wrote Hamlet"). The almanac covers countries only; other facts still come from your books or the web. The next step would be a pack of a few thousand short article openings, fetched once by a script and kept on the device like the models. It needs its own plan: the source list, the size on disk, and how an answer from one source is checked are not decided.
- A light theme. Court Connect's colours. Changing fonts.

---

## Task 0: Screenshots on demand

Parts B and C are judged by eye. `scripts/e2e.mjs` already starts the built app, drives Chrome over CDP and signs up; it gets a mode that stops early and saves pictures.

**Files:**
- Modify: `scripts/e2e.mjs`

**Interfaces:**
- Produces: `npm run e2e -- --shots <dir>` writes PNGs into `<dir>` and exits 0. It implies `--smollm` (Qwen3 is not loaded: it costs 1.3 GB and 90 s).

- [ ] **Step 1:** Add `--shots <dir>`. After sign-up and the greeting it sends, in order, `What's (12 + 8) * 3?` and `what is the capital of the Philippines?`, waiting for each reply (neither needs the language model once Part A is in; before Part A the second may take a web search, so wait up to 60 s and go on either way). It then saves, with `Page.captureScreenshot`:
  - `desktop.png`: 1382×804, as it stands.
  - `trace.png`: the same after clicking the last reply's trace header (`.msg-trace button`), so the steps show.
  - `settings.png`: after opening Settings from the top bar.
  - `phone.png`: 390×844 at device scale factor 1 (`Emulation.setDeviceMetricsOverride`; a factor above 1 breaks sealed iframes, see the e2e's own notes), chat showing.
  It then stops the server and Chrome it started and exits before every later e2e step.
- [ ] **Step 2:** Run `npm run build && npm run e2e -- --shots <scratch dir>`. Expected: four PNGs; open each and confirm it shows what its name says.

---

# Part A: an almanac, so country facts need no internet

Data: Wikidata (CC0, no attribution duty), one SPARQL query for the 199 sovereign states. Tried on 2026-12-19: 199 rows, 82 KB as JSON, the Philippines → Manila, Bongbong Marcos, "President of the Philippines".

### Task A1: The data and the script that refreshes it

**Files:**
- Create: `scripts/fetch-almanac.mjs`
- Create (generated, committed by the owner): `src/modules/brain/almanac.data.ts`
- Modify: `package.json` (script `"almanac": "node scripts/fetch-almanac.mjs"`)

**Interfaces:**
- Produces, in `almanac.data.ts`:

```ts
// Generated by scripts/fetch-almanac.mjs from Wikidata (CC0). Don't edit: run `npm run almanac`.
export type Leader = { name: string; office: string };
export type Country = {
  name: string;            // "Philippines"
  aliases: string[];       // "Republic of the Philippines", "The Philippines"
  capitals: string[];      // one, or several (South Africa)
  headOfState?: Leader;    // { name: "Bongbong Marcos", office: "President of the Philippines" }
  headOfGovernment?: Leader;
  currencies: string[];
  continents: string[];
  population?: number;
  areaKm2?: number;
};
export const AS_OF = "2026-12-19"; // the day the script ran
export const COUNTRIES: Country[] = [ /* 199 */ ];
```

- [ ] **Step 1: Write the script.** It POSTs this query to `https://query.wikidata.org/sparql` with `Accept: application/sparql-results+json` and the user agent `almanac-builder/0.1 (build script)`, then writes the file above, countries sorted by name, one per line.

```sparql
SELECT ?c ?cLabel
  (GROUP_CONCAT(DISTINCT ?capL; separator="|") AS ?capital)
  (GROUP_CONCAT(DISTINCT ?hosL; separator="|") AS ?headOfState)
  (GROUP_CONCAT(DISTINCT ?hosOfficeL; separator="|") AS ?headOfStateOffice)
  (GROUP_CONCAT(DISTINCT ?hogL; separator="|") AS ?headOfGovernment)
  (GROUP_CONCAT(DISTINCT ?hogOfficeL; separator="|") AS ?headOfGovernmentOffice)
  (GROUP_CONCAT(DISTINCT ?curL; separator="|") AS ?currency)
  (GROUP_CONCAT(DISTINCT ?contL; separator="|") AS ?continent)
  (MAX(?pop) AS ?population) (MAX(?area) AS ?areaKm2)
  (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?aliases)
WHERE {
  ?c wdt:P31 wd:Q3624078 .
  FILTER NOT EXISTS { ?c wdt:P576 [] }
  OPTIONAL { ?c wdt:P36 ?cap . ?cap rdfs:label ?capL FILTER(LANG(?capL)="en") }
  OPTIONAL { ?c wdt:P35 ?hos . ?hos rdfs:label ?hosL FILTER(LANG(?hosL)="en") }
  OPTIONAL { ?c wdt:P1906 ?hosOffice . ?hosOffice rdfs:label ?hosOfficeL FILTER(LANG(?hosOfficeL)="en") }
  OPTIONAL { ?c wdt:P6 ?hog . ?hog rdfs:label ?hogL FILTER(LANG(?hogL)="en") }
  OPTIONAL { ?c wdt:P1313 ?hogOffice . ?hogOffice rdfs:label ?hogOfficeL FILTER(LANG(?hogOfficeL)="en") }
  OPTIONAL { ?c wdt:P38 ?cur . ?cur rdfs:label ?curL FILTER(LANG(?curL)="en") }
  OPTIONAL { ?c wdt:P30 ?cont . ?cont rdfs:label ?contL FILTER(LANG(?contL)="en") }
  OPTIONAL { ?c wdt:P1082 ?pop }
  OPTIONAL { ?c wdt:P2046 ?area }
  OPTIONAL { ?c skos:altLabel ?alt FILTER(LANG(?alt)="en") }
  ?c rdfs:label ?cLabel FILTER(LANG(?cLabel)="en")
}
GROUP BY ?c ?cLabel
```

  Rules for the rows:
  - A leader is kept only when both the name and the office came back; when several, the first.
  - Aliases kept: 4 letters or more, plus exactly `US`, `USA`, `UK`, `UAE`, `DRC`. An alias that is another country's name or alias is dropped from both.
  - Official languages are left out: Wikidata's list for the United States has no English.
  - The script fails, writing nothing, when fewer than 190 countries come back.
- [ ] **Step 2:** Run `npm run almanac`. Expected: `almanac.data.ts` with 199 countries, about 80 KB; the Philippines' line has `capitals: ["Manila"]`.

### Task A2: The lookup

**Files:**
- Create: `src/modules/brain/almanac.ts`
- Test: `src/modules/brain/almanac.check.ts` (added to `check` in `package.json`)
- Modify: `src/modules/brain/index.ts` (export `almanac`, `fresh`, `type Known`)

**Interfaces:**
- Consumes: `COUNTRIES`, `AS_OF`, `Country` from `./almanac.data.ts`; `bareQuestion` from `./shelf.ts`.
- Produces:

```ts
export type Known = { line: string; fact: "capital" | "leader" | "population" | "currency" | "continent" | "area"; country: string; volatile: boolean; asOf: string };
/** What the almanac says to `question`, or null when it isn't a fact about one country that the almanac holds. */
export function almanac(question: string, data: Country[] = COUNTRIES, asOf: string = AS_OF): Known | null;
/** Whether data of `asOf` ("2026-12-19") is still young enough to say without checking. */
export function fresh(asOf: string, now: number = Date.now(), days = 180): boolean;
```

How it reads a question (decided here, so the test and the code agree):

1. `bareQuestion`, dots removed ("U.S." → "US"), trailing `?.!` removed.
2. **The country:** the longest name or alias found on word boundaries, an optional "the" before it. Case is ignored, except the alias `US`, which must be upper case (the word "us"). No country: null.
3. **The fact:** each pattern is tried; when several match, the one that matches latest in the text wins (a follow-up arrives as "‹previous question› ‹this one›", see `lookupQuery`).
   - capital: `/\bcapital(?: city)? (?:of|for|in)\b|(?:'s|s') capital\b|\bcapital(?: city)?$/i`
   - leader: `/\b(president|prime minister|premier|chancellor|king|queen|monarch|emperor|sultan|emir|head of state|head of government|leader|ruler)\b|\bwho (?:leads|rules|runs|governs)\b/i`
   - population: `/\bpopulation\b|\bhow many people\b/i`
   - currency: `/\bcurrency\b|\bwhat money\b/i`
   - continent: `/\bcontinent\b/i`
   - area: `/\b(?:land )?area of\b|\bhow (?:big|large) is\b/i`
4. **Which leader:** "head of state" and "head of government" name theirs. A title ("president", "chancellor") picks the leader whose `office` contains it, the head of state tried first; "king", "queen" and "monarch" all match an office holding any of the three. "leader", "ruler" and "who leads…" pick the head of government, else the head of state. A title no office of that country holds ("president of Japan"): null.
5. **The country's name in a sentence** takes "the" when it matches `/^(?:United|Republic|Democratic|Federated|Kingdom)\b|\b(?:Islands|Republic|Emirates|States|Kingdom)$/` or is one of Philippines, Netherlands, Bahamas, Gambia, Maldives, Comoros, Seychelles.
6. **The lines** (only leaders are `volatile`, and only they carry the date, as "Month YYYY" from `asOf`):
   - `Manila is the capital of the Philippines.`
   - `South Africa has 3 capitals: Pretoria, Cape Town and Bloemfontein.`
   - `Bongbong Marcos is the President of the Philippines, as of December 2026.` (the office as Wikidata writes it)
   - `The Philippines has about 112.7 million people.` (billions to two decimals, millions to one, below a million with thousands separators)
   - `Japan uses the yen.` / `Germany is in Europe.` / `Japan covers about 377,974 km².`
   - A fact the country's entry lacks: null.

- [ ] **Step 1: Write the failing check** with a fixture of five countries (so a new president doesn't break it) and one look at the real data.

```ts
// Run: node src/modules/brain/almanac.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { almanac, fresh } from "./almanac.ts";
import { COUNTRIES, type Country } from "./almanac.data.ts";

const marcos = { name: "Bongbong Marcos", office: "President of the Philippines" };
const DATA: Country[] = [
  { name: "Philippines", aliases: ["Republic of the Philippines"], capitals: ["Manila"], headOfState: marcos, headOfGovernment: marcos, currencies: ["Philippine peso"], continents: ["Asia"], population: 112729484, areaKm2: 343448 },
  { name: "Germany", aliases: ["Federal Republic of Germany"], capitals: ["Berlin"], headOfState: { name: "Frank-Walter Steinmeier", office: "president of Germany" }, headOfGovernment: { name: "Friedrich Merz", office: "Federal Chancellor of Germany" }, currencies: ["euro"], continents: ["Europe"], population: 83467117, areaKm2: 357587.77 },
  { name: "Japan", aliases: ["State of Japan"], capitals: ["Tokyo"], headOfState: { name: "Naruhito", office: "Emperor of Japan" }, headOfGovernment: { name: "Sanae Takaichi", office: "Prime Minister of Japan" }, currencies: ["yen"], continents: ["Asia"], population: 123802000, areaKm2: 377973.68 },
  { name: "South Africa", aliases: [], capitals: ["Pretoria", "Cape Town", "Bloemfontein"], currencies: ["South African rand"], continents: ["Africa"] },
  { name: "United States", aliases: ["US", "USA", "United States of America"], capitals: ["Washington, D.C."], currencies: ["United States dollar"], continents: ["North America"] },
];
const say = (q: string) => almanac(q, DATA, "2026-12-19")?.line ?? null;

assert.equal(say("what is the capital of the Philippines?"), "Manila is the capital of the Philippines.");
assert.equal(say("capital of japan"), "Tokyo is the capital of Japan.");
assert.equal(say("Can you tell me what Japan's capital is?"), "Tokyo is the capital of Japan.");
assert.equal(say("what is the capital of South Africa"), "South Africa has 3 capitals: Pretoria, Cape Town and Bloemfontein.");
assert.equal(say("What is the capital of the U.S.?"), "Washington, D.C. is the capital of the United States.");
assert.equal(say("who is the president of the philippines?"), "Bongbong Marcos is the President of the Philippines, as of December 2026.");
assert.equal(say("who is the president of Germany"), "Frank-Walter Steinmeier is the president of Germany, as of December 2026.");
assert.equal(say("who is the chancellor of germany"), "Friedrich Merz is the Federal Chancellor of Germany, as of December 2026.");
assert.equal(say("who leads Japan?"), "Sanae Takaichi is the Prime Minister of Japan, as of December 2026.");
assert.equal(say("who is the head of state of Japan"), "Naruhito is the Emperor of Japan, as of December 2026.");
assert.equal(say("what is the population of the philippines"), "The Philippines has about 112.7 million people.");
assert.equal(say("what currency does japan use"), "Japan uses the yen.");
assert.equal(say("which continent is germany in"), "Germany is in Europe.");
assert.equal(say("how big is Japan"), "Japan covers about 377,974 km².");
// A follow-up arrives joined to the question before it: the later fact is the one asked.
assert.equal(say("what is the capital of the philippines who is its president"), "Bongbong Marcos is the President of the Philippines, as of December 2026.");
assert.equal(almanac("who is the president of the philippines", DATA, "2026-12-19")?.volatile, true);
assert.equal(almanac("capital of japan", DATA, "2026-12-19")?.volatile, false);

// Not the almanac's: nothing is said, and the question goes on to the books and the web.
for (const q of ["what is the capital of California", "who is the president", "why are capital letters used in Germany", "who is the president of Japan", "tell us the capital", "what is the population of South Africa", "how are you"]) assert.equal(say(q), null, q);

assert.equal(fresh("2026-12-19", Date.parse("2027-03-01")), true);
assert.equal(fresh("2026-12-19", Date.parse("2027-08-01")), false);

// The real data, on facts that don't change.
assert.ok(COUNTRIES.length >= 190);
assert.equal(almanac("what is the capital of the Philippines?")?.line, "Manila is the capital of the Philippines.");
assert.equal(almanac("what's the capital of Australia")?.line, "Canberra is the capital of Australia.");
console.log("almanac ok");
```

- [ ] **Step 2:** Run `node src/modules/brain/almanac.check.ts`. Expected: FAIL, `almanac.ts` not found.
- [ ] **Step 3:** Implement `almanac` and `fresh` in `src/modules/brain/almanac.ts` to the rules above. The name-and-alias index is built once, on first use.
- [ ] **Step 4:** Run the check. Expected: `almanac ok`. Add it to `check` in `package.json`; export from `src/modules/brain/index.ts`.

### Task A3: Asked first, before the books and the web

**Files:**
- Modify: `src/modules/chat/conversation.ts:667-707` (the fact branch) and the two places below it that say `web.line` when the model's words weren't backed (search for `web.line`)
- Modify: `src/modules/brain/knowledge.ts` (`connectionNote`, offline sentence)
- Modify: `README.md` (one line where the fact path is described)

**Interfaces:**
- Consumes: `almanac(question)`, `fresh(asOf)`, `Known` from `@/modules/brain`.

Behaviour:

1. `known = almanac(lookupQuery(user.text, earlier))` is asked when `!skill && plan.route === "chat" && !plan.facts?.length && !local`, whether or not `asksForFact` holds: the almanac's own match is exact, so "capital of Japan" with no question word is answered too.
2. `known` is said at once, with no book search, no web and no language model, unless `known.volatile && navigator.onLine && !fresh(known.asOf)`. It follows the "Quoted a passage from your books" lines at 681-687: `thought("generate", "Answered from my almanac", { parents: [decision], detail: known.country })`, `say`, `voiced`, then `finish(known.line, [...trace, { label: "From my almanac", description: `${known.country} · Wikidata, ${known.asOf}`, kind: "read" }])` (`kind` exists once Part B is in; leave it out if Part A lands first).
3. In the stale case the web is asked as today, and `known.line` replaces every "I don't know" that path can end in: `research` returned null, `found.known` is false, or the model's words weren't backed and no sentence was agreed on. A confirmed web answer still wins.
4. `connectionNote(false)` gains "and I know the world's countries: their capitals, leaders, currencies and sizes" in its list of what still works offline.

- [ ] **Step 1:** Make the change.
- [ ] **Step 2:** `npm run check` (routing and context checks still pass), `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 3:** `npm run e2e -- --shots <dir>`. Expected in `desktop.png`: the reply "Manila is the capital of the Philippines, Sir." (or without the address), arrived without a web search; `trace.png` shows the step "From my almanac".
- [ ] **Step 4:** The same with `-- --shots <dir> --offline`. Expected: the same reply.

---

# Part B: the Chain of Thought as a quiet activity log

What changes for the eye: one thin neutral rail in place of coloured branch lanes; small dots; each step one line until opened; a heading that says how long and what was done ("Worked for 6s · 1 search, 2 reads"); long results in a card with dimmed monospace text; the live heading names the step in progress.

What doesn't change: the component's exports and props, the `ThoughtStep` data every caller builds (seven files import it), and saved chats.

### Task B1: The data and its pure helpers

**Files:**
- Create: `src/shared/thought.ts`
- Test: `src/shared/thought.check.ts` (added to `check`)
- Modify: `src/shared/ui/chain-of-thought.tsx` (the types move out; it re-exports them, so no importer changes)
- Modify: `src/modules/chat/store.ts` (`asTrace` keeps the new fields)

**Interfaces:**
- Produces:

```ts
export type ThoughtStatus = "complete" | "active" | "pending" | "failed";
export type ThoughtKind = "think" | "search" | "read" | "tool" | "write";
export type ThoughtStep = {
  label: string;
  description?: string;
  status?: ThoughtStatus;
  results?: string[];
  steps?: ThoughtStep[];
  /** What the step was, for its icon and the heading's count. Guessed from the label when absent (kindOf). */
  kind?: ThoughtKind;
  /** How long it took, shown when a second or more. */
  ms?: number;
  /** What came back, verbatim: a tool's result, what the sites said. Drawn in a card, in monospace. */
  output?: string;
};
/** "1s", "17s", "2m 5s". Never under a second. */
export function span(ms: number): string;
export function kindOf(step: ThoughtStep): ThoughtKind;
/** A step that failed: said so, or a boot step whose first result is "failed" (saved boot logs). */
export function failed(step: ThoughtStep): boolean;
/** "1 search, 2 reads, 1 tool": the top-level steps that searched, read or ran something. "" when none did. */
export function summary(steps: ThoughtStep[]): string;
/** The heading's words: "Thought" when it only thought and wrote, "Worked for" when it searched, read or ran something. */
export function heading(steps: ThoughtStep[], ms?: number): { verb: "Thought" | "Worked for"; time: string; summary: string };
/** Each step's `ms` from when it first showed: times[i] to times[i + 1], the last to `end`. Under a second, or already set: left alone. */
export function timed(steps: ThoughtStep[], times: number[], end: number): ThoughtStep[];
```

`kindOf`, first match wins, an explicit `kind` before all:
1. think: `/^hippocampus|^read the message|\barc 1\b|^personality|^context$/i`
2. write: `/\b(?:wrote|writing|spoke|said|smollm2|qwen3|claude|paradee)\b/i`
3. search: `/\bsearch|^checked the web|^looked (?:for|through)|\bsites? agree/i`
4. read: `/\b(?:read|recalled|books?|notes?|memory|lore|page|files?|instructions|almanac)\b/i`
5. otherwise tool.

`// ponytail: labels, not a field every producer sets. Chats saved before `kind` existed have only labels, so this is needed either way; set `kind` at a producer when its label is guessed wrong.`

- [ ] **Step 1: Write the failing check.**

```ts
// Run: node src/shared/thought.check.ts
import assert from "node:assert/strict";
import { failed, heading, kindOf, span, summary, timed, type ThoughtStep } from "./thought.ts";

assert.equal(span(400), "1s");
assert.equal(span(17_000), "17s");
assert.equal(span(125_000), "2m 5s");

const kinds: [string, string][] = [
  ["Hippocampus · chat", "think"], ["Read the message", "think"],
  ["Qwen3-0.6B wrote 12 tok/s", "write"], ["Paradee-8M spoke it", "write"],
  ["Searched DuckDuckGo", "search"], ["Checked the web: 3 sites agree", "search"], ["Looked through my scripts", "search"],
  ["From your books", "read"], ["Recalled from memory", "read"], ["Read a web page", "read"], ["From my almanac", "read"],
  ["Tool · weather", "tool"], ["Calculated", "tool"], ["Opened a tab", "tool"],
];
for (const [label, kind] of kinds) assert.equal(kindOf({ label }), kind, label);
assert.equal(kindOf({ label: "Searched the web", kind: "tool" }), "tool"); // said outright wins

assert.equal(failed({ label: "Moonshine", results: ["failed"] }), true); // a saved boot log
assert.equal(failed({ label: "x", status: "failed" }), true);
assert.equal(failed({ label: "x", results: ["ready"] }), false);

const steps: ThoughtStep[] = [{ label: "Hippocampus · chat" }, { label: "Not in my books", kind: "read" }, { label: "Searched DuckDuckGo" }, { label: "From your books" }, { label: "Qwen3 wrote" }];
assert.equal(summary(steps), "1 search, 2 reads");
assert.equal(summary([{ label: "Hippocampus · chat" }]), "");
assert.deepEqual(heading(steps, 6200), { verb: "Worked for", time: "6s", summary: "1 search, 2 reads" });
assert.deepEqual(heading([{ label: "Hippocampus · chat" }], 900), { verb: "Thought", time: "1s", summary: "" });
assert.deepEqual(heading([], undefined), { verb: "Thought", time: "", summary: "" });

// 200 ms is not shown; a step that already has its time keeps it.
assert.deepEqual(timed([{ label: "a" }, { label: "b" }, { label: "c", ms: 9 }], [1000, 1200, 5200], 9000).map((s) => s.ms), [undefined, 4000, 9]);
assert.deepEqual(timed([{ label: "a" }, { label: "b" }], [1000], 9000).map((s) => s.ms), [8000, undefined]); // b never showed on its own
console.log("thought ok");
```

- [ ] **Step 2:** Run it. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement `src/shared/thought.ts`. In `chain-of-thought.tsx` replace the two type declarations with `export type { ThoughtKind, ThoughtStatus, ThoughtStep } from "@/shared/thought";`. In `store.ts`, `asTrace` passes `kind`, `ms` and `output` through with the same care it gives the other fields (a string, a finite number, a string).
- [ ] **Step 4:** Run the check: `thought ok`. Add it to `check`. `npx tsc --noEmit` passes with no importer touched.

### Task B2: Draw it

**Files:**
- Modify: `src/shared/ui/chain-of-thought.tsx`
- Modify: `src/app/globals.css` (the `.msg-trace` rules near line 679)
- Modify: `src/modules/chat/Thread.tsx:166-174, 243-273`

**Interfaces:**
- Consumes: Task B1's helpers.
- Produces: `ChainOfThoughtTrace` gains `ms?: number`. When `label` is absent the heading is `heading(steps, ms)`; a `label` (the boot log, a command's "Models · 3/4 ready") is shown as given. Every other export and prop stays.

The look, exactly (colours are the tokens Part C defines; until then use their fallbacks: rail `var(--outline-variant, var(--line-strong))`, quiet text `var(--on-surface-variant, var(--text-muted))`, faint `var(--outline, var(--text-faint))`):

| Part | Spec |
| --- | --- |
| Heading | A button, 28px high. No dot. "Thought" or "Worked for" in quiet text, then the time and " · summary" in faint text, then a 14px chevron directly after the words (not at the far right), turned 180° when open. Hover and open: the verb goes to full text colour. 13px / 20px |
| Live heading | The newest step with `status: "active"` gives the words ("Searching the web"), else "Thinking". The words shimmer (the existing pulse); under reduced motion they don't |
| Rail | One 1px line in the rail colour at x = 3px, from the first dot's centre to the last dot's. The same colour at every depth: `LANES` and `--cot-accent` go |
| Dot | 7px circle, centred on the row's first line. complete: `var(--ok)`. active: `var(--primary, var(--accent))` with the ping (none under reduced motion). pending: hollow, 1px rail-colour ring. failed: `var(--error, var(--danger))` |
| Row | 24px minimum, 16px from the rail to the text. Label 13px in quiet text; the description follows on the same line in faint 12px, cut with an ellipsis; `span(ms)` at the right in 11px monospace, faint, only when `ms >= 1000`; a 12px chevron when the row opens |
| A row opens | when it has `results`, `output`, `steps`, or a description. It is a `<button aria-expanded>`; a row with none of these is plain text. Closed by default; a `failed` row starts open |
| Open row | Under the label, indented 16px: the whole description, wrapping; result chips (24px high, 8px corners, 1px rail-colour outline, 11px text, no fill); the output card; then its sub-steps as a nested list with its own rail |
| Output card | 12px corners, 1px rail-colour outline, `var(--surface-container-low, var(--surface))` fill. Top row, 32px: the kind's lucide icon at 14px (Brain, Search, BookOpen, Terminal, PenLine), the label in 12px, the description in faint 12px. Body: 12px / 18px monospace at 80% of quiet text, `white-space: pre-wrap`, at most 6 lines (108px) with the last 24px faded out by a mask; a "Show all" text button under it raises the limit to 320px and scrolls. A failed step ends with a row: an X icon and the description in the error colour |
| Motion | Open 180ms, close 150ms, `cubic-bezier(0.2, 0, 0, 1)`; a new step fades in and rises 4px in 150ms. None under reduced motion |
| Spacing | 12px between the heading and the first row, 4px between rows, 8px above the reply |

- [ ] **Step 1:** Redraw the component to the table. `Thread.tsx`: a reply's trace passes `ms={message.ms}` and no label; `LiveReply` passes no label and `thinking`; the boot log and command traces keep their labels. Delete `thoughtFor` (now `span`).
- [ ] **Step 2:** `npm run build && npm run e2e -- --shots <dir>`. (The output card and a long result are looked at in Task B3, where a web answer fills one.) Expected in `trace.png`: a heading reading "Thought 1s" or "Worked for …", an open list of one-line rows on a single grey rail with green dots, no coloured lanes, no row wider than the chat column. `phone.png`: no sideways scroll.

### Task B3: Times and results from the producers

**Files:**
- Modify: `src/modules/chat/conversation.ts:600-608` (`show`, `finish`) and the stopped-reply path near line 982
- Modify: `src/modules/brain/research.ts` (the three `step:` objects)
- Modify: `src/modules/brain/skills.ts` (the two `Tool · ${tool.name}` steps)

**Interfaces:**
- Consumes: `timed` from `@/shared/thought`.

- [ ] **Step 1: Times.** A `times: number[]` lives beside `begun` for the reply being written. `show(trace)` sets `times[i] = Date.now()` for every index it has not seen. `finish` and the stopped-reply path store `timed(trace, times, Date.now())`.
- [ ] **Step 2: Results.** In `research.ts` the two steps that follow a search get `kind: "search"` and `output: evidence.join("\n")` (what each site said, one per line); the "Waiting for you" step gets `kind: "search"`. In `skills.ts` the tool steps get `kind: "tool"` and `output:` the tool's result as text, cut at 4,000 characters.
- [ ] **Step 3:** `npm run check`, `npx tsc --noEmit`, `npm run build`.
- [ ] **Step 4:** By hand, online: start the built app, ask "how tall is mount everest?", open the trace. Expected: "Worked for Ns · 1 search", the search row shows its seconds and opens to a card holding the sites' lines, clamped to six. Save a screenshot beside the others.

---

# Part C: Material Design 3

The order matters: tokens first, with the old names kept as aliases, so the app is whole after every task. Each task ends with `npm run build && npm run e2e -- --shots <dir>` and a look at all four pictures.

### The tokens (Task C1 writes these; later tasks only use them)

```css
:root {
  color-scheme: dark;
  /* Surfaces, darkest to lightest: tone separates them, not shadow. */
  --surface-container-lowest: #0a0f12;  /* the stage behind the sphere and the artifacts */
  --surface: #0f1417;                   /* panes */
  --surface-container-low: #171c1f;     /* cards, the output card */
  --surface-container: #1b2023;         /* the top bar, the status bar, tab strips */
  --surface-container-high: #252b2e;    /* menus, dialogs, the composer */
  --surface-container-highest: #303639; /* a field's fill, a pressed row */
  --on-surface: #dee3e6;
  --on-surface-variant: #bfc8cc;
  --outline: #899296;
  --outline-variant: #40484c;
  --inverse-surface: #dee3e6;  --inverse-on-surface: #2c3134;  /* tooltips */
  --scrim: rgb(0 0 0 / 0.45);

  --primary: #6fe0ff;            --on-primary: #003544;
  --primary-container: #004d61;  --on-primary-container: #b8eaff;
  --secondary: #b3cad5;            --on-secondary: #1e333c;
  --secondary-container: #354a53;  --on-secondary-container: #cfe6f1;  /* selected: a tab, a rail item, a chip */
  --tertiary: #c3c3eb;            --on-tertiary: #2c2d4d;
  --tertiary-container: #424465;  --on-tertiary-container: #e0e0ff;
  --error: #ffb4ab;            --on-error: #690005;
  --error-container: #93000a;  --on-error-container: #ffdad6;
  --ok: #5ef0bd;  --think: #ffbf5e;  --speak: var(--primary);  /* state only, as before */

  /* Shape */
  --shape-xs: 4px;  --shape-sm: 8px;  --shape-md: 12px;  --shape-lg: 16px;  --shape-xl: 28px;  --shape-full: 999px;

  /* State layers: the content colour laid over its surface. */
  --state-hover: 8%;  --state-focus: 10%;  --state-pressed: 10%;  --disabled: 0.38;

  /* Overlays only. Nothing docked casts a shadow. */
  --elevation-2: 0 1px 2px rgb(0 0 0 / 0.3), 0 2px 6px 2px rgb(0 0 0 / 0.15);  /* menus, tooltips */
  --elevation-3: 0 1px 3px rgb(0 0 0 / 0.3), 0 4px 8px 3px rgb(0 0 0 / 0.15);  /* dialogs, sheets */

  --ease: cubic-bezier(0.2, 0, 0, 1);  --t-short: 150ms;  --t-medium: 200ms;  --t-long: 300ms;
}
```

Type, in Gilroy (numbers, sizes and states stay in Plex Mono). The body goes from 13px to 14px:

| Role | Size / line | Weight | Used for |
| --- | --- | --- | --- |
| title-large | 22 / 28 | 500 | dialog titles, the sign-in heading |
| title-medium | 16 / 24 | 600 | pane titles |
| title-small | 14 / 20 | 600 | section headings in a pane |
| body-medium | 14 / 20 | 400 | chat text, the default |
| body-small | 12 / 16 | 400 | descriptions, help |
| label-large | 14 / 20 | 500 | buttons |
| label-medium | 12 / 16 | 500 | tabs, chips, menu shortcuts |
| label-small | 11 / 16 | 500 | the status bar, timestamps. Nothing smaller |

Sizes. A three-pane workbench uses M3's compact density; dialogs and touch use the standard one:

| Control | In a pane | In a dialog, and under `(hover: none)` |
| --- | --- | --- |
| Button with text | 32px high, 16px sides, `--shape-md` | 40px, 24px sides |
| Icon button | 32px circle, 18px icon (28px in a toolbar row) | 40px, 48px touch |
| Text field | 40px, `--shape-sm`, 1px `--outline`, no fill; focus: 2px `--primary` | 48px |
| List row | 32px (file tree 28px), `--shape-sm`, selected `--secondary-container` | 48px |
| Tab | 40px, label-medium, active: 3px `--primary` bar with rounded top | 48px |
| Chip | 28px, `--shape-sm`, 1px `--outline-variant` | 32px |
| Top bar | 48px (from 36px), `--surface-container` | |
| Status bar | 24px, `--surface-container`, label-small | |

The four button kinds, mapped from today's classes: `.btn-primary` is **filled** (`--primary` / `--on-primary`); `.btn` is **tonal** (`--secondary-container` / `--on-secondary-container`) where it is the main action of its row and **outlined** (1px `--outline`, `--primary` text) elsewhere; a button that is only words in a row of text is **text** (`--primary`, no outline); `[data-danger]` uses `--error`. Hover and press mix the content colour into the fill by `--state-hover` / `--state-pressed` with `color-mix`. Disabled: `opacity: var(--disabled)`.

Focus: `outline: 2px solid var(--primary); outline-offset: 2px`, no glow.

Old names, kept as aliases in `:root` so untouched rules keep working, and removed in Task C7 where nothing reads them any more:

| Old | Becomes |
| --- | --- |
| `--bg-root`, `--pane-bg` | `--surface-container-lowest`, `--surface` |
| `--glass`, `--glass-solid` | `--surface-container`, `--surface-container-high` (opaque) |
| `--glass-sheen`, `--glass-blur`, `--glass-shadow`, `--accent-glow` | `none` |
| `--tick` | `transparent` |
| `--line`, `--line-strong` | `--outline-variant`, `--outline` |
| `--surface`, `--surface-2`, `--surface-3` (hover fills) | **renamed** `--fill-1/2/3`: `color-mix(in srgb, var(--on-surface) 8% / 12% / 16%, transparent)`. `--surface` now means the M3 surface, so every `var(--surface)` hover fill in the file is renamed in Task C1 |
| `--text`, `--text-muted`, `--text-faint` | `--on-surface`, `--on-surface-variant`, `--outline` |
| `--accent`, `--accent-hot`, `--accent-ink`, `--accent-soft` | `--primary`, `--on-primary-container`, `--on-primary`, `color-mix(in srgb, var(--primary) 12%, transparent)` |
| `--danger`, `--danger-soft` | `--error`, `color-mix(in srgb, var(--error) 14%, transparent)` |
| `--r`, `--r-sm` | `--shape-md`, `--shape-sm` |

Rules that hold everywhere (from Court Connect's design doc):

- Flat. No decorative gradient, blur or shadow; a boundary is a tone step or a 1px `--outline-variant` line.
- `--primary` is for the one main action in view and for focus. Selected, active and checked states use `--secondary-container`.
- Nested corners are concentric: outer radius = inner radius + the padding between them.
- Docked panes meet the window's edge square; only what floats or sits inside a pane is rounded.
- Hierarchy comes from size, weight and space, not from more colours.

### Task C1: Tokens and the base

**Files:**
- Modify: `src/app/globals.css:1-140` (the thesis comment, `:root`, `@theme inline`, `html`/`body`, selection, focus, scrollbars) and the second `:root` at 3466
- Modify: every `var(--surface)`, `var(--surface-2)`, `var(--surface-3)` in `globals.css` and in `src/**/*.tsx` → `--fill-1/2/3`

- [ ] **Step 1:** Replace the INSTRUMENT GLASS comment with the M3 thesis: the five rules above, and the owner's choices (cyan seed, dark only, Gilroy). Write the token block, the alias block, and the type roles as custom properties (`--title-large: 500 22px/28px var(--font-ui)` and so on, used with `font:`).
- [ ] **Step 2:** `@theme inline`: delete the six `--radius-*: 0` lines (Tailwind's defaults return) and map `--color-foreground`, `--color-muted-foreground`, `--color-border`, `--color-muted`, `--color-accent`, and the sidebar colours to the M3 roles; add `--color-primary`, `--color-on-primary`, `--color-surface-container`, `--color-surface-container-high`, `--color-outline`, `--color-outline-variant`, `--color-secondary-container`, `--color-on-secondary-container`, `--color-error`.
- [ ] **Step 3:** Body 14px / 20px. Focus ring as above. Scrollbar thumb `--outline-variant`, `--shape-full`. Selection `color-mix(in srgb, var(--primary) 30%, transparent)`.
- [ ] **Step 4:** Remove every `backdrop-filter` (16), every corner-tick rule that draws with `--tick` (8), and every `box-shadow` that is the glass bevel or a glow; keep shadows only on things that float, as `--elevation-2` or `--elevation-3`.
- [ ] **Step 5:** Build and take the pictures. Expected: the whole app re-toned to flat grey-blue surfaces with cyan only on primary actions; nothing blurred; no layout broken. Corners are still mostly square: that is Tasks C2 to C6.

### Task C2: The shell

**Files:** `src/app/globals.css` (`.app-shell`, `.app-topbar`, the status bar, `.side-pane`, `.panel`, pane headers, tab strips, resize grips; from line 3466), `src/modules/shell/AppNav.tsx`, `src/modules/shell/StatusBar.tsx`, `src/shared/ui/pane-controls.tsx`, `src/shared/ui/grip.tsx`

- [ ] Top bar 48px on `--surface-container`, title-small for the name, icon buttons 32px circles. Side panes `--surface`, the centre `--surface-container-lowest`; panes are divided by 1px `--outline-variant`, with no radius at the window's edge. Pane headers: title-small, 40px. Tab strips: M3 primary tabs per the table. Status bar per the table. Grips: a 4px-wide hit area that shows a 2px `--primary` line on hover and drag.
- [ ] Build, pictures. Expected: `desktop.png` reads as three toned panes under a taller bar; the active tab has the cyan bar.

### Task C3: Controls

**Files:** `src/app/globals.css` (`.btn`, `.btn-primary`, `.icon-btn`, `.field`, chips, switches, checkboxes, menus, dialogs, the sign-in pane), `src/shared/ui/button.tsx`, `input.tsx`, `pop-menu.tsx`, `tooltip.tsx`, `sheet.tsx`, `sidebar.tsx`, `separator.tsx`, `skeleton.tsx`, `info.tsx`, `src/modules/account/*.tsx`

- [ ] Buttons, icon buttons, fields, rows and chips per the tables. Switch: 52×32 track, `--surface-container-highest` with a 2px `--outline` ring off, `--primary` on; the thumb 16px `--outline` off, 24px `--on-primary` on, 150ms. Checkbox: 18px, 2px `--on-surface-variant` ring, `--shape-xs`; checked `--primary` with an `--on-primary` tick. Menu: `--surface-container-high`, `--shape-md`, `--elevation-2`, rows 32px with 12px sides. Dialog and sheet: `--surface-container-high`, `--shape-xl`, 24px padding, `--elevation-3`, over `--scrim`; title-large; actions at the bottom right, text buttons. Tooltip: `--inverse-surface` / `--inverse-on-surface`, `--shape-xs`, body-small. Sign-in: a `--surface-container-low` card, `--shape-xl`, 400px at most, fields 48px, one filled button.
- [ ] Build, pictures. Expected: `settings.png` shows M3 switches, outlined fields and a 28px-cornered sheet or dialog.

### Task C4: The chat

**Files:** `src/app/globals.css` (`.msg*`, `.edit`, the composer, the quote, mentions, the caption; lines ~560-760 and the phone rules), `src/modules/chat/Thread.tsx`, `Composer.tsx`, `ChatPanel.tsx`, `parts.tsx`, `Agents.tsx`, `ArChat.tsx`, `src/shared/ui/markdown.tsx`

- [ ] Your message: a bubble on `--surface-container-high`, `--shape-lg` with the bottom-right corner 4px, 10px × 14px padding, right-aligned, at most 85% of the column. Arcanus's reply: no bubble, body-medium on the pane, full width; its code blocks on `--surface-container-low` with `--shape-md`. 20px between messages. Message actions: 28px icon buttons that appear on hover or focus (always shown under `(hover: none)`), the time in label-small. Composer: one `--surface-container-high` container, `--shape-xl`, 12px padding, no outline until focused (then 2px `--primary`); the text area has no border of its own; send is a 40px filled circle, the microphone a tonal one. The quote and edit states use `--surface-container-low` and `--shape-md`. The Chain of Thought now reads its real tokens: remove the fallbacks from Task B2.
- [ ] Build, pictures. Expected: `desktop.png` and `phone.png` show the bubble, the bare reply and the pill composer; nothing clipped at 280px or 390px.

### Task C5: The Operating System and the search engine panes

**Files:** `src/app/globals.css` (file tree, editor tabs, breadcrumb, terminal, version control, git graph, agents, the search engine's bar and results; lines ~1100-2740), `src/modules/workspace/*.tsx`, `src/modules/search/*.tsx`, `src/modules/artifacts/Artifacts.tsx`, `Dock.tsx`, `src/shared/ui/breadcrumb.tsx`, and where CodeMirror's theme is set (search `oneDark`)

- [ ] Tree rows 28px with `--shape-sm`, selected `--secondary-container`. Menus as Task C3. The search bar: a 40px `--surface-container-high` pill (`--shape-full`) with the icon inside. Result rows 48px, two lines. The terminal on `--surface-container-lowest`, Plex Mono 12px / 18px. The editor: keep One Dark's syntax colours, and override its background, gutter, selection and cursor to `--surface`, `--surface`, `color-mix(in srgb, var(--primary) 25%, transparent)` and `--primary` with `EditorView.theme`.
- [ ] Build, pictures (add `os.png` to `--shots`: the right pane showing the file tree, and `search.png`: the search engine tab). Expected: both read as the same system as the chat.

### Task C6: The sealed artifacts

They are separate documents in sandboxed frames and can't read the app's stylesheet.

**Files:** `public/artifacts/graph-of-thought.html`, `search-engine.html`, `world-map.html`, `sphere.html` (its controls only, not the sphere), and the artifact templates in `src/modules/workspace/templates.ts`

- [ ] In each file's own `<style>`, replace its palette with the same token block (copied: a sealed frame can't share it) and apply the same shapes, sizes and focus ring to its controls. Run `node src/modules/artifacts/modules.check.ts` and `node src/modules/workspace/templates.check.ts`: both read these files.
- [ ] Build, pictures (add `graph.png`: the Graph of Thought tab). Expected: the artifacts' bars and buttons match the shell.

### Task C7: Phone, AR, and the sweep

**Files:** `src/app/globals.css` (`@media (max-width: 767px)` at 2755, 3866, 3966; `(max-width: 380px)` at 3094; `(hover: none)` at 743 and 2298; reduced motion at 2745), `src/app/ar/*`, `README.md`

- [ ] Phone: the standard-density sizes; the composer stays above the keyboard; sheets come from the bottom with `--shape-xl` top corners. AR chat: the same bubble and composer on a `--scrim` backing, the only place a surface is translucent, because the camera is behind it.
- [ ] Sweep, each must come back empty or justified in a comment: `grep -n "backdrop-filter\|rgba(150, 215, 245\|#04060a\|#070b1[01]\|var(--glass\|var(--tick\|var(--accent-glow\|border-radius: 0" src/app/globals.css`. Delete the aliases nothing reads.
- [ ] Contrast: compute the ratio for `--on-surface-variant` and `--outline` text on each surface they sit on; any text under 4.5:1 moves to `--on-surface-variant` or larger.
- [ ] README: the line that describes the look, if any, now says Material Design 3.
- [ ] Build, all pictures, and `npm run check`. Expected: every picture reads as one system; no sideways scroll on the phone.

---

## Order and size

| Step | What | Size |
| --- | --- | --- |
| Task 0 | Screenshots | small |
| Part A (A1-A3) | Almanac | small: one script, one pure module, one branch in the chat |
| Part B (B1-B3) | Chain of Thought | medium: one component, four producers |
| Part C (C1-C7) | Material Design 3 | large: most of `globals.css`, four sealed documents |

Part A and Part B are worth having without Part C. Part C's Task C1 alone changes the whole look; C2 to C7 finish it surface by surface.
