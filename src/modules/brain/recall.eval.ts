// Run: node src/modules/brain/recall.eval.ts <longmemeval_s_cleaned.json> [part] [of]   (Node 22.18+ strips the types)
// Is what a question needs in what the model reads? No model runs, so this measures the context alone. The questions are
// LongMemEval's (arXiv 2410.10813, MIT): 470 answerable ones, each over about 50 conversations. Get the file, 277 MB, from
// huggingface.co/datasets/xiaowu0162/longmemeval-cleaned. Not part of `npm run check`: it needs that file and minutes;
// `part` of `of` scores a share of it, so several can run at once.
// "All the evidence" is the measure "Agentic Context Management" (arXiv 2607.21503) finds missing from most benchmarks:
// finding one of two conversations an answer rests on counts as found, and still answers wrong.
import { readFileSync } from "node:fs";
import { keepTurns, readTurns, recallOlder, recallPast } from "./context.ts";
// eslint-disable-next-line no-restricted-imports -- Node runs this file and can't resolve "@/"; the harness is pure
import { LIVE_TURN, liveFrom, liveTurns } from "../harness/index.ts";

type Said = { role: "user" | "assistant"; content: string; has_answer?: boolean };
type Asked = { question_id: string; question_type: string; question: string; answer: string | number; question_date: string; haystack_dates: string[]; haystack_session_ids: string[]; haystack_sessions: Said[][]; answer_session_ids: string[] };

const [file, part = "0", of = "1"] = process.argv.slice(2);
if (!file) {
  console.error("Give the path of longmemeval_s_cleaned.json (see the top of this file).");
  process.exit(1);
}
const cases = (JSON.parse(readFileSync(file, "utf8")) as Asked[]).filter((q) => !q.question_id.endsWith("_abs")).filter((_, i) => i % Number(of) === Number(part));

const at = (day: string) => new Date(day.replace(/ \(\w+\)/, "").replace(/\//g, "-").replace(" ", "T")).getTime();
const SMALL = new Set("the and for are was were you your with that this from have has had not but".split(" "));
const tokens = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => (w.length > 2 || /\d/.test(w)) && !SMALL.has(w));
/** Every word of the answer is in `text`. */
const answers = (text: string, answer: string) => {
  const has = new Set(tokens(text));
  const needed = tokens(answer);
  return needed.length > 0 && needed.every((w) => has.has(w));
};
const flat = (text: string) => text.replace(/\s+/g, " ");

const ROOM = 800; // what a reply written on this device may recall (conversation.ts RECALL)
const tally = new Map<string, [number, number]>();
const count = (what: string, ok: boolean) => {
  const t = tally.get(what) ?? tally.set(what, [0, 0]).get(what)!;
  t[0] += Number(ok);
  t[1]++;
};

for (const q of cases) {
  const answer = String(q.answer);
  const chats = q.haystack_sessions.map((turns, i) => ({ id: q.haystack_session_ids[i], title: `Chat ${i}`, turns: turns.map((t) => ({ role: t.role, content: t.content, at: at(q.haystack_dates[i]) })) }));
  // Each exchange the answer rests on, as its two sides.
  const gold = q.haystack_sessions.flatMap((turns) => turns.flatMap((t, i) => (t.has_answer ? [[t.content, (t.role === "user" ? turns[i + 1] : turns[i - 1])?.content ?? ""]] : [])));
  const written = answers(gold.map(([said]) => said).join("\n"), answer); // the answer is there word for word, not to be worked out
  for (const [name, room] of [["on this device", ROOM], ["cloud model", 2667]] as const) {
    const read = recallPast(q.question, chats, undefined, at(q.question_date))(room);
    const pieces = flat(read).split(/…|A: |Q: |In "[^"]*", [\d-]+:/).map((p) => p.trim()).filter((p) => p.length > 25);
    const found = gold.map((sides) => pieces.some((p) => sides.some((s) => flat(s).includes(p))));
    if (gold.length) {
      count(`other conversations, ${name}: any of the evidence`, found.includes(true));
      count(`other conversations, ${name}: all the evidence`, !found.includes(false));
    }
    if (written) count(`other conversations, ${name}: the answer`, answers(read, answer));
  }
  if (!written || !q.question_type.startsWith("single")) continue;
  // Asked at the end of the conversation that holds the answer, as the chat builds it (conversation.ts).
  const talk = chats.find((c) => q.answer_session_ids.includes(c.id))!.turns.map(({ role, content }) => ({ role, content }));
  const typed = [...readTurns(keepTurns(talk.slice(-6), q.question), q.question, 600).turns.map((t) => t.content), recallOlder(q.question, talk, { from: talk.length - 6 })(ROOM)];
  count("this conversation, typed: the answer", answers(typed.join("\n"), answer));
  const cut = recallOlder(q.question, talk, { from: liveFrom(talk.length), chars: LIVE_TURN });
  const spoken = liveTurns(talk, "", [{ label: "Earlier", text: cut(ROOM), cut, priority: 2 }]).turns.map((t) => t.content);
  count("this conversation, spoken: the answer", answers(spoken.join("\n"), answer));
}
for (const [what, [ok, all]] of tally) console.log(`${what.padEnd(62)} ${String(ok).padStart(4)}/${String(all).padEnd(4)} ${((100 * ok) / all).toFixed(1)}%`);
