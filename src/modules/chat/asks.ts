// The words in the bar (shared/bar.ts), said to Arcanus or looked for: which of the two Enter does, and the rows that
// offer both. Pure, so asks.check.ts runs it in Node. The first row is what Enter does and is always on screen, so a
// wrong guess is one arrow key away from the other.
import type { BarHit } from "@/shared/bar";

const WHOLE = /^(?:yes|yeah|yep|yup|no|nope|ok|okay|sure|stop|cancel|continue|go (?:ahead|on)|do it|never ?mind|again|undo|redo)$/i;
const GREETS = /^(?:hi|hello|hey|thanks|thank you|good (?:morning|afternoon|evening|night)|arcanus)\b/i;
const QUESTION = /^(?:what|who|whom|whose|when|where|why|how|which)(?:'s|'re|'d|'ll)?\s+\S/i;
const ONE = "(?:i|you|we|he|she|it|they|there|this|that|these|those|the|an?|my|your|any)";
const ASKED = new RegExp(String.raw`^(?:is|are|am|was|were|do|does|did|can|could|should|would|will|has|have|had|may)\s+${ONE}\b`, "i");
const TELLS = /^(?:tell|show|give|teach|explain|describe|summari[sz]e|translate|remind|compare|calculate|convert|define|take me|let's|please)\s+\S/i;
// These begin a name as often ("open source", "play store"): said to Arcanus only with what they are done to.
const ACTS = /^(?:open|close|play|make|create|add|delete|remove|mark|set|turn|start|stop|switch|read|write|draft|list|find|search|look|go|bring|get|put|move|send|save|edit|change|fix|plan|schedule|book|call|run|zoom|remember|forget|help)\s+(?:(?:up|down|on|off|in|for|to|into|back)\s+)?(?:me|my|the|an?|it|this|that|these|those|your|all|some|every)\b/i;
const TRAVELS = /^(?:directions?|route|way|distance|drive|fly|walk|navigate|travel|go)\s+(?:to|from|between)\s+\S/i;
const ABOUT_US = /^(?:i|i'm|i've|i'd|i'll|we|we're|you|you're)\s+\S+\s+\S/i;
const LONG = 12; // words: a name is never this long

/** Whether the words are said to Arcanus (a question, a request, an answer), not the name of something to find. */
export function asks(text: string): boolean {
  const said = text.trim().replace(/’/g, "'").replace(/[.!]+$/, "");
  if (!said) return false;
  if (/^\/\w/.test(said) || said.endsWith("?")) return true;
  return [WHOLE, GREETS, QUESTION, ASKED, TELLS, ACTS, TRAVELS, ABOUT_US].some((re) => re.test(said)) || said.split(/\s+/).length > LONG;
}

export type Row = { kind: "ask" } | { kind: "find" } | { kind: "hit"; hit: BarHit };

/** The rows under the bar, the one Enter takes first. `own`: the artifact can look for your own words. `said`: what is
 *  typed goes with a message (a reply, an attached file, an answer to what Arcanus just asked), whatever the words are. */
export function rowsFor(text: string, hits: BarHit[], { own, said = false, first = false }: { own: boolean; said?: boolean; first?: boolean }): Row[] {
  const typed = text.trim().toLowerCase();
  if (!typed) return [];
  const ask: Row = { kind: "ask" };
  const found: Row[] = [...(own ? [{ kind: "find" } as const] : []), ...hits.map((hit) => ({ kind: "hit", hit }) as const)];
  const named = hits.some((hit) => hit.label.toLowerCase() === typed); // "What to pack" is a note's name before it is a question
  // `first`: the field is for giving work (the Planner's agents), so a request is its own; a question or a /command isn't.
  const toArcanus = first ? /^\/\w|\?$/.test(typed) : asks(text) && !named;
  return said || toArcanus ? [ask, ...found] : [...found, ask];
}

type Line = { id: string; role: string; kind?: string };
/** What is left to read of a conversation read as far as `seen` (a message's id): the last thing you said since, and what
 *  Arcanus said to it. Not its introduction. The answer to a message you had already put away is read too. */
export function unread<M extends Line>(messages: M[], seen: string): M[] {
  let from = messages.findIndex((m) => m.id === seen) + 1;
  if (from && messages[from - 1].role === "user") while (messages[from]?.role === "assistant" && messages[from].kind !== "notice") from++;
  const fresh = messages.slice(from).filter((m) => m.kind !== "boot");
  return fresh.slice(Math.max(fresh.findLastIndex((m) => m.role === "user"), 0));
}

/** The same on the search engine's page, where what you ask under an answer goes on from it: all of it from `first` (the id
 *  of the question it began with) on, while that is in this conversation. */
export function followed<M extends Line>(messages: M[], seen: string, first: string): M[] {
  const from = first ? messages.findIndex((m) => m.id === first) : -1;
  return from < 0 ? unread(messages, seen) : messages.slice(from).filter((m) => m.kind !== "boot");
}

const bare = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A name in parts, with the letters you typed told apart: "Mount Fuji" for "mou fu" is [Mou]nt [Fu]ji. */
export function lettered(name: string, typed: string): { text: string; on: boolean }[] {
  const words = typed.split(/[\s,]+/).map(bare).filter(Boolean);
  return name.split(/(\s+)/).flatMap((word) => {
    const n = Math.max(0, ...words.filter((w) => bare(word).startsWith(w)).map((w) => w.length));
    return [{ text: word.slice(0, n), on: true }, { text: word.slice(n), on: false }].filter((part) => part.text);
  });
}
