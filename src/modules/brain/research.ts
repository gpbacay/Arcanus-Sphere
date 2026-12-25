// When Arcanus doesn't know: it searches the web, checks what the sites say against each other (verify.ts), and says
// the answer only when independent sources agree. Otherwise it says it doesn't know, and why.
// It doesn't give up after one search. A loop of plan, search or read, verify, recover, as small models need it
// ("It's Not the Size", arXiv 2605.12129: plan → execute → verify → recover; "Harness engineering as a capacity
// substitute", arXiv 2612.27703: the model selects, the code computes, under a fixed budget of calls). No model runs
// here: code picks each next step (verify.ts nextQuery) from what the last one found, until the sites agree or the
// budget is spent. Every step is a thought in the Graph of Thought, each growing from the one before it, so the loop
// shows as a chain: a search, its check, the next search or page read, its check.
// A confirmed answer is also kept as a file in .arcanus/knowledge, with its sources and date, so the next time it is
// asked it comes from Arcanus's own books, offline. What was rejected is not kept.
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import type { Result } from "@/shared/html";
import { errorText } from "@/shared/store";
import { slug } from "@/modules/harness";
import { settle, thought } from "@/modules/mind";
import { browse, checkLine, search, showCheck } from "@/modules/web";
import { HOME, writeFile } from "@/modules/workspace";
import { merge, nextQuery, pageEvidence, siteOf, sourcesOf, TITLE, verify, type Verdict } from "./verify";

export type Researched = {
  /** What to say: the confirmed answer and who says it, or that Arcanus doesn't know and why. */
  line: string;
  known: boolean;
  step: ThoughtStep;
  /** The thought the reply grows from. */
  kept: string;
  /** What each site said, and the top ones as the language model reads them ("site: text"), so it can write the
   *  answer itself; unbacked() then checks what it wrote against `said`. */
  said: Map<string, string>;
  evidence: string[];
  /** The pages of the sites it rests on: those that agree, or, when none do, those it read. */
  links: Result[];
  /** The sentence the sites agree on, when they do: what is said when the language model can't write it. */
  answer?: string;
  /** Keep what was said as a book (.arcanus/knowledge), with the sites it came from, so it is known offline next time.
   *  Called by the reply with its final words: keeping the picked sentence before kept a page title ("Japan Population
   *  (2026) - Worldometer") as the answer to every later asking, whatever was said. */
  keep(answer: string, sites?: string[]): void;
};

const EVIDENCE_SITES = 5;
// ponytail: a fixed budget, as Keel's. Four steps is at most ~1 min with the live browser; measure before raising it.
const ROUNDS = 4; // searches and page reads, together
const READ_MS = 20_000; // a page that takes longer is skipped
const EVIDENCE_CHARS = 320; // a site's snippet: five of them are ~400 tokens, read in a second or two

/** A question about the world, not about the user, Arcanus or this conversation ("what is my name", "what did you
 *  say"): only those go to the web. The rest stay on this device, and the web couldn't answer them anyway. */
export const worldly = (question: string) => !/\b(?:i|i'm|i've|me|my|mine|myself|we|us|our|ours|you|you're|your|yours|yourself|arcanus)\b/i.test(question);

const list = (sites: string[]) => (sites.length < 2 ? sites.join("") : `${sites.slice(0, -1).join(", ")} and ${sites.at(-1)}`);

/** Wait for `work`, or give up after `ms`. */
const within = <T,>(work: Promise<T>, ms: number) => Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("took too long")), ms))]);

/**
 * Look `question` up on the web and check it, again and again until the sites agree or ROUNDS steps are spent. Null
 * when the web couldn't be reached at all. `onStep`: what it is doing now, in words, for the reply's trace.
 * `stale`: the reply was replaced, so stop. `behind`: nothing on the screen moves for it, and no person is asked to clear a check.
 */
export async function research(question: string, parent: string | null, onStep?: (doing: string) => void, stale?: () => boolean, behind = false): Promise<Researched | null> {
  const said = new Map<string, string>();
  const tried = new Set<string>(); // queries searched, in lower case
  const pages: string[] = []; // result addresses, best first: what may be read
  const results: Result[] = [];
  const linksOf = (sites: string[]) => sites.flatMap((site) => results.find((r) => siteOf(r.url) === site) ?? []);
  const read = new Set<string>(); // sites already read
  const steps: string[] = []; // what each round did, for the trace
  let verdict: Verdict = verify(question, said);
  let at = parent; // the Graph of Thought's chain: each round grows from the one before
  let looking = "";
  for (let round = 1; round <= ROUNDS && !verdict.answer && !stale?.(); round++) {
    // Recover: a search first, then by turns a page read (a snippet too short to back the answer) and another search.
    // A read only helps when two sites or more are in: one site's own pages can't confirm it (only Wikipedia answered).
    const query = round === 1 ? question : nextQuery(question, verdict, tried);
    const page = pages.find((url) => !read.has(siteOf(url)));
    const reading = round > 1 && page && (!query || (round % 2 === 1 && said.size > 1));
    if (!reading && !query) break; // nothing new left to try
    let step: string;
    if (reading) {
      const site = siteOf(page!);
      read.add(site);
      onStep?.(`Not confirmed yet · reading ${site}`);
      step = thought("retrieve", `Reading ${site}: the snippets weren't enough`, { parents: [at], active: true, detail: page });
      try {
        const text = pageEvidence((await within(browse(page!, { behind }), READ_MS)).text, question);
        merge(said, new Map(text ? [[site, text]] : []));
        settle(step, { content: `Read ${site}`, detail: text ? `${text.length} characters about the question` : "nothing about the question" });
        steps.push(`read ${site}`);
      } catch (err) {
        settle(step, { failed: true, detail: errorText(err) });
      }
    } else {
      tried.add(query!.toLowerCase());
      onStep?.(round === 1 ? "Searching the web, then checking it" : `Not confirmed yet · searching "${query}"`);
      step = thought("retrieve", round === 1 ? "Searching the web: I don't know this yet" : `Searching again: ${query}`, { parents: [at], active: true, detail: query! });
      let found;
      try {
        found = await search(query!, { behind });
      } catch (err) {
        settle(step, { failed: true, detail: errorText(err) });
        if (round === 1) return null; // the web can't be reached: the reply goes on without it
        at = step;
        continue;
      }
      // The search engine asked for a person: you clear its check in my browser, and the question is asked again. Only
      // Wikipedia answered meanwhile, one site, which can't confirm anything.
      if (round === 1 && found.check && !behind && (await showCheck(found.check, question))) {
        settle(step, { content: "The search engine asked for a person", detail: found.check });
        const kept = thought("keep_best", "Waiting for you to clear the check", { parents: [step] });
        return { line: checkLine(found.check), known: false, kept, said: new Map(), evidence: [], links: [], keep: () => undefined, step: { label: "Waiting for you", description: `${found.engine} answered alone: the search engine asked for a person`, results: [found.check], kind: "search" } };
      }
      const more = sourcesOf(found.results, found.brief);
      merge(said, more);
      results.push(...found.results);
      pages.push(...found.results.map((r) => r.url).filter((url) => /^https?:/.test(url) && !pages.includes(url)));
      settle(step, { content: `Searched ${found.engine || "the web"}`, detail: `${more.size} sites`, results: [...more.keys()].slice(0, 6) });
      steps.push(`searched "${query}"`);
    }
    looking ||= step;
    verdict = verify(question, said);
    // Verify: each candidate's score grows from the step that found it.
    for (const c of verdict.candidates.slice(0, 3)) {
      thought("score", `${c.site}: ${c.backers.length} of ${verdict.sites.length - 1} other sites agree`, {
        parents: [step],
        detail: c.text,
        results: [...c.backers.map((s) => `agrees: ${s}`), ...c.against.map((a) => `disagrees: ${a.site}`)].slice(0, 4),
      });
    }
    at = step;
  }
  const keep = (answer: string, sites: string[] = []) =>
    void learn(question, answer, sites).then(
      (path) => thought("learn", "Kept it in my books", { parents: [looking || parent], detail: path }),
      () => undefined, // no workspace yet: nothing is kept, and the reply goes on
    );
  const evidence = [...said].slice(0, EVIDENCE_SITES).map(([site, text]) => lineOf(site, text));
  const searches = steps.filter((s) => s.startsWith("searched")).length;
  const reads = steps.length - searches;
  const tries = steps.length > 1 ? ` · ${steps.length} steps: ${steps.join(", ")}` : "";
  const best = verdict.answer;
  if (!best) {
    const kept = thought("keep_best", "No answer I could confirm", { parents: [at], active: true });
    settle(kept, { failed: true, detail: verdict.why });
    return {
      line: `I don't know. I searched the web${searches > 1 ? ` ${searches} times` : ""}${reads ? ` and read ${reads === 1 ? "a page" : `${reads} pages`}` : ""}, but ${verdict.why}.`,
      known: false,
      kept,
      said,
      evidence,
      links: linksOf([...said.keys()].slice(0, EVIDENCE_SITES)),
      keep,
      step: { label: "Checked the web: not confirmed", description: verdict.why + tries, results: verdict.sites.slice(0, 4), kind: "search", output: evidence.join("\n") },
    };
  }
  const sites = [best.site, ...best.backers];
  const kept = thought("keep_best", `Kept what ${sites.length} sites agree on`, { parents: [at], detail: best.text, results: sites.slice(0, 4) });
  return {
    line: `${best.text.replace(/\s+([.,;:!?])/g, "$1")} I checked: ${list(sites.slice(0, 3))} ${sites.length > 2 ? "all " : "both "}say so.`,
    known: true,
    kept,
    said,
    evidence,
    links: linksOf(sites),
    answer: best.text.replace(/\s+([.,;:!?])/g, "$1"),
    keep: (answer, backers = sites) => keep(answer, backers),
    step: { label: `Checked the web: ${sites.length} sites agree`, description: `on "${best.anchor}"${best.against.length ? ` · ${best.against.length} disagreed` : ""}${tries}`, results: sites.slice(0, 4), kind: "search", output: evidence.join("\n") },
  };
}

/** What a site said, in a line the language model reads: "site: text". */
const lineOf = (site: string, text: string) => `${site}: ${text.replaceAll(TITLE, "").replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim().slice(0, EVIDENCE_CHARS)}`;

/**
 * Look several things up at once, one search each: what a wider search said nothing of. It is found, not confirmed (that
 * is research(), several steps for one question), so whoever writes from it names the site. A search that fails or takes
 * too long finds nothing.
 */
export async function lookUpEach(asked: { what: string; query: string }[], parent: string | null, behind = false): Promise<{ what: string; said: Map<string, string>; evidence: string[]; links: Result[] }[]> {
  return Promise.all(
    asked.map(async ({ what, query }) => {
      const step = thought("retrieve", `Looking up ${what} by itself`, { parents: [parent], active: true, detail: query });
      try {
        const { results, brief } = await within(search(query, { behind }), READ_MS);
        const said = sourcesOf(results, brief);
        const sites = [...said.keys()].slice(0, 3);
        settle(step, { content: `Looked up ${what}`, detail: `${said.size} sites`, results: sites });
        return { what, said, evidence: sites.map((site) => lineOf(site, said.get(site)!)), links: sites.flatMap((site) => results.find((r) => siteOf(r.url) === site) ?? []) };
      } catch (err) {
        settle(step, { failed: true, detail: errorText(err) });
        return { what, said: new Map<string, string>(), evidence: [], links: [] };
      }
    }),
  );
}

/** A confirmed answer as a book of its own: the answer first (the sentence quoted next time), then its provenance. */
async function learn(question: string, answer: string, sites: string[]) {
  const path = `${HOME}/knowledge/learned-${slug(question) || "answer"}.md`;
  const day = new Date().toLocaleDateString("en-CA");
  await writeFile(path, `${answer} (Checked on ${day} against ${list(sites)}, for the question: ${question.trim()})\n`);
  return path;
}
