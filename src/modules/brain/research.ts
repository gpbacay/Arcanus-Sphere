// When Arcanus doesn't know: it searches the web, checks what the sites say against each other (verify.ts), and says
// the answer only when independent sources agree. Otherwise it says it doesn't know, and why. Every step is a thought
// in the Graph of Thought: the search, a score for each candidate, the one kept or none.
// A confirmed answer is also kept as a file in .arcanus/knowledge, with its sources and date, so the next time it is
// asked it comes from Arcanus's own books, offline. What was rejected is not kept.
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { errorText } from "@/shared/store";
import { slug } from "@/modules/harness";
import { settle, thought } from "@/modules/mind";
import { search } from "@/modules/web";
import { HOME, writeFile } from "@/modules/workspace";
import { sourcesOf, verify } from "./verify";

export type Researched = {
  /** What to say: the confirmed answer and who says it, or that Arcanus doesn't know and why. */
  line: string;
  known: boolean;
  step: ThoughtStep;
  /** The thought the reply grows from. */
  kept: string;
};

/** A question about the world, not about the user, Arcanus or this conversation ("what is my name", "what did you
 *  say"): only those go to the web. The rest stay on this device, and the web couldn't answer them anyway. */
export const worldly = (question: string) => !/\b(?:i|i'm|i've|me|my|mine|myself|we|us|our|ours|you|you're|your|yours|yourself|arcanus)\b/i.test(question);

const list = (sites: string[]) => (sites.length < 2 ? sites.join("") : `${sites.slice(0, -1).join(", ")} and ${sites.at(-1)}`);

/** Look `question` up on the web and check it. Null when the web couldn't be reached: the reply goes on without it. */
export async function research(question: string, parent: string | null): Promise<Researched | null> {
  const looking = thought("retrieve", "Searching the web: I don't know this yet", { parents: [parent], active: true, detail: question });
  let found;
  try {
    found = await search(question);
  } catch (err) {
    settle(looking, { failed: true, detail: errorText(err) });
    return null;
  }
  const said = sourcesOf(found.results, found.brief);
  settle(looking, { content: `Searched ${found.engine || "the web"}`, detail: `${said.size} sites`, results: [...said.keys()].slice(0, 6) });
  const verdict = verify(question, said);
  for (const c of verdict.candidates.slice(0, 4)) {
    thought("score", `${c.site}: ${c.backers.length} of ${verdict.sites.length - 1} other sites agree`, {
      parents: [looking],
      detail: c.text,
      results: [...c.backers.map((s) => `agrees: ${s}`), ...c.against.map((a) => `disagrees: ${a.site}`)].slice(0, 4),
    });
  }
  const best = verdict.answer;
  if (!best) {
    const kept = thought("keep_best", "No answer I could confirm", { parents: [looking], active: true });
    settle(kept, { failed: true, detail: verdict.why });
    return {
      line: `I don't know. I searched the web, but ${verdict.why}.`,
      known: false,
      kept,
      step: { label: "Checked the web: not confirmed", description: verdict.why, results: verdict.sites.slice(0, 4) },
    };
  }
  const sites = [best.site, ...best.backers];
  const kept = thought("keep_best", `Kept what ${sites.length} sites agree on`, { parents: [looking], detail: best.text, results: sites.slice(0, 4) });
  void learn(question, best.text, sites).then(
    (path) => thought("learn", "Kept it in my books", { parents: [kept], detail: path }),
    () => undefined, // no workspace yet: nothing is kept, and the reply goes on
  );
  return {
    line: `${best.text} I checked: ${list(sites.slice(0, 3))} ${sites.length > 2 ? "all " : "both "}say so.`,
    known: true,
    kept,
    step: { label: `Checked the web: ${sites.length} sites agree`, description: `on "${best.anchor}"${best.against.length ? ` · ${best.against.length} disagreed` : ""}`, results: sites.slice(0, 4) },
  };
}

/** A confirmed answer as a book of its own: the answer first (the sentence quoted next time), then its provenance. */
async function learn(question: string, answer: string, sites: string[]) {
  const path = `${HOME}/knowledge/learned-${slug(question) || "answer"}.md`;
  const day = new Date().toLocaleDateString("en-CA");
  await writeFile(path, `${answer} (Checked on ${day} against ${list(sites)}, for the question: ${question.trim()})\n`);
  return path;
}
