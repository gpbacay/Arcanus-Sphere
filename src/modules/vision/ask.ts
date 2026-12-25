// What a message wants from a picture or a video, read from its words by rules, so it is known at once and always the
// same. Two models look (client.ts): one finds, counts and outlines the everyday things it knows and says nothing else;
// the other answers any question in words, but can't point and miscounts. Each is asked only what it is good at.
// Pure, so ask.check.ts runs it in Node.
import type { MediaKind } from "@/shared/media-kind";
import { inWords, listed, namedIn, namesIn, plural, several, type Thing } from "./objects.ts";

/** What to ask when a picture is sent with no words. */
export const wordless = (kinds: MediaKind[]) =>
  kinds.length > 1 ? "What do these show?" : kinds[0] === "video" ? "What happens in this video?" : "What is in this picture?";

export type Look =
  /** Answer in words. `whole`: about all of it ("describe this"), so the things found are said as well. */
  | { kind: "tell"; whole: boolean }
  /** Read the words written in it. `whole`: all of them, not one figure or one line. */
  | { kind: "read"; whole: boolean }
  /** Find things and outline them: these, or everything known. */
  | { kind: "find"; names: string[] }
  | { kind: "count"; names: string[] }
  /** Whether there is one: "is there a dog?" */
  | { kind: "there"; names: string[] }
  /** Asked to find or count a thing the object model has never heard of. */
  | { kind: "unknown"; what: string; counting: boolean };

const FIND = /\b(?:segment(?:ation)?s?|segmented|outlines?|masks?|detect(?:ion)?|locate|highlight|mark|circle|label|recogni[sz]e|identify|find|spot|point (?:out|to|at)|draw (?:a |the )?(?:box|line|outline)(?:es|s)? (?:around|round|on)|where(?:'s| is| are|s)|when (?:(?:do|can|did) (?:you|i|we) see|(?:is|are) there|do(?:es)? .+ (?:appear|show|come)))\b/i;
/** Finding with no thing named: all of them. "Find out why" and "identify the painter" are questions for the other model. */
const EVERYTHING = /\b(?:segment(?:ation)?|outline|masks?|detect(?:ion)?)\b|\b(?:objects?|things?|items?|everything|everyone)\b/i;
const COUNT = /\b(?:how many|count|number of)\b/i;
const THERE = /^(?:(?:so|and|ok(?:ay)?|hey|tell me)[, ]+)*(?:(?:is|are) there|(?:do|can) you see|(?:does|do) (?:it|this|that|these|the \w+) (?:have|show|contain)|any)\b/i;
/** "Is there a dog on the couch?" also asks how they stand to each other: that needs looking, not only finding. */
const RELATION = /\b(?:on|in|under|over|behind|beside|near|next|between|holding|wearing|riding|with|without|who|that)\b(?! (?:it|this|that|these|here|there|the (?:picture|photo|image|video|clip|scene|frame|background))\b)/i;
const READ = /\b(?:read|transcribe|ocr)\b|\bwhat(?:'s| does| do| is| are)\b[^?]*\b(?:say|says|written|text)\b|\b(?:text|words|writing)\b[^?]*\b(?:in|on)\b|\bextract\b[^?]*\btext\b/i;
/** …or something that is written in it, on a receipt, a menu or a poster: from the quick look the model makes a figure up. */
const WRITTEN = /\b(?:(?:sub)?totals?|prices?|costs?|how much|amounts?|address|numbers?(?! of)|dates?|titles?|headline|menu|receipt|invoice|bill|expir\w+)\b/i;
const WHOLE = /\b(?:describe|caption|summari[sz]e|explain|tell me about)\b|\bwhat(?:'s| is| are|s)?\s+(?:in|on|this|that|these|those|happening|going on|it|do you see|can you see)\b|\bwhat (?:do|can) you see\b|\bwhat (?:happens|happened|do these show)\b|\bwhat do you (?:see|think)\b/i;

/** The thing after "how many", "find the" and the like, for a kind the object model doesn't know. */
function sought(text: string) {
  const m = text.match(/\b(?:how many|count|number of|find|locate|outline|segment|detect|highlight|circle|mark|spot|where(?:'s| is| are|s))\s+(?:all |every |each |any |of |the |a |an |my |me |out |this |that |these |those )*([a-z][a-z' -]*?)(?=\s+(?:are|is|do|does|can|in|on|at|there|here|you|from|with|and|this|that|these)\b|[?.!,]|$)/i);
  return m?.[1].trim().toLowerCase() ?? "";
}
/** Words that name no thing in it: "find the picture", "count them". */
const NO_THING = /^(?:|it|this|that|these|those|them|one|ones|objects?|things?|items?|everything|everyone|picture|photo|image|video|clip|out|way|are|is|do|does|can)$/;

export function lookFor(text: string): Look {
  const said = text.replace(/[’‘]/g, "'").trim();
  const names = namedIn(said);
  if (READ.test(said) || (WRITTEN.test(said) && !COUNT.test(said))) return { kind: "read", whole: /\b(?:read|transcribe|ocr|extract)\b/i.test(said) && !WRITTEN.test(said) };
  if (COUNT.test(said)) {
    if (names.length) return { kind: "count", names };
    const what = sought(said);
    return NO_THING.test(what) ? { kind: "count", names: [] } : { kind: "unknown", what, counting: true };
  }
  if (THERE.test(said) && names.length && !RELATION.test(said.replace(THERE, ""))) return { kind: "there", names };
  if (FIND.test(said)) {
    if (names.length) return { kind: "find", names };
    const what = sought(said);
    if (EVERYTHING.test(said) && NO_THING.test(what)) return { kind: "find", names: [] };
    if (!NO_THING.test(what) && !/^(?:out|how|why|who|when|if|whether)\b/.test(what)) return { kind: "unknown", what, counting: false };
  }
  return { kind: "tell", whole: WHOLE.test(said) };
}

/** Said with nothing attached, but about a picture shown before: it is named ("the photo", "in the video"). */
const NAMED = /\b(?:pictures?|photos?|photographs?|images?|pics?|videos?|clips?|screenshots?|footage|frames?)\b/i;
/** …or only pointed at, which counts right after it was shown: "what colour is it?", "how many are there?" */
const POINTED = /\b(?:it|its|this|that|these|those|they|them|he|she|his|her|there|here)\b/i;
/** …in a question the picture can answer. "Write a poem about it" and "why is that?" are for the language model, which has
 *  what was said of it; "is that true?" is about the reply. */
const ASKED = /^(?:(?:so|and|ok(?:ay)?|but|hey|now|also|then|well)[, ]+)*(?:what|which|who|whose|where|how many|is|are|was|were|does|do|did|has|have|can you (?:see|read|tell)|could you (?:see|read|tell)|describe|look)\b/i;
const OF_REPLY = /\b(?:mean|means|true|(?<!\bthe )right|correct|sure|wrong|possible|okay|ok)\b/i;
/** Asks for one made, found or opened, not looked at. */
const OTHER = /\b(?:search|google|look up|nearest|closest|near me|directions|draw me|generate|create|make|take|send|open|download|play|play me|show me (?:a|some)|youtube)\b/i;
/** What only looking can tell of a thing: its colour, its place, what it is doing. */
const LOOKS = /\b(?:colou?r(?:s|ed)?|wear(?:s|ing)?|hold(?:s|ing)?|carrying|riding|eating|doing|happening|standing|sitting|lying|sleeping|awake|asleep|looking|facing|smiling|open|closed|empty|full|background|foreground|(?:sub)?total|prices?|costs?|amount|address|title|headline|left|right|top|bottom|middle|corner|side|behind|front|under|red|orange|yellow|green|blue|purple|pink|brown|black|white|gr[ae]y)\b/g;
/** Words that say nothing about what is meant. */
const PLAIN = /\b(?:so|and|or|ok|okay|but|hey|now|also|then|well|please|what|which|who|whose|where|when|appears?|how|many|much|is|are|was|were|does|do|did|has|have|can|could|would|you see|you tell|see|tell|me|the|a|an|of|in|on|at|to|it|its|this|that|these|those|they|them|their|he|she|his|her|there|here|any|all|every|each|one|ones|else|with|without|count|number|find|locate|outline|segment|detect|highlight|circle|mark|spot|show|describe|look|kinds?|sorts?|types?|s|objects?|things?|items?|everything|everyone)\b/g;
/** "What is a dog?" is about dogs. */
const IN_GENERAL = /^ (?:what|who) (?:s|is|are) (?:an? )?\. *$/;
const DEFINITE = /\bthe (?:(?!\w*est\b|next|last|first|most)\w+ )?\.(?= (?:is|are|was|were|in|on|at|with|and|or|have|has|\.)\b| *$)/;

/** Right after a picture, is `text` about something in it? `said` is what I said of the picture. It is when it asks about
 *  "the couch", a thing that can be in a picture or that I just spoke of, or when it holds nothing but such things and how
 *  they look ("is there a dog?", "what colour is it?"). "How many people live in Japan?" holds more than that. */
function inShown(text: string, said: string) {
  if (OF_REPLY.test(text)) return false;
  const spoken = new Set((said.toLowerCase().match(/[a-z]{4,}/g) ?? []).map((w) => w.replace(/s$/, "")));
  const { names, left: named } = namesIn(text);
  const left = named.replace(/[a-z]{4,}/g, (w) => (spoken.has(w.replace(/s$/, "")) && w.replace(PLAIN, "").replace(LOOKS, "") ? "." : w));
  if (IN_GENERAL.test(left)) return false;
  if (ASKED.test(text) && (DEFINITE.test(left) || /^ (?:is|are|was|were|does|do|did) the (?:\w+ )?\./.test(left))) return true;
  const plain = left.replace(PLAIN, " ");
  const bare = plain.replace(LOOKS, " ");
  return !/[a-z0-9]/.test(bare) && (names.length > 0 || bare !== plain || ["count", "find"].includes(lookFor(text).kind));
}

/** Is a message with nothing attached about a picture shown before? `just` is what I said of it when that was the reply
 *  before this message, null when it was longer ago. Asked before anything else is tried, so only when it is plain. */
export const aboutShown = (text: string, just: string | null) => !OTHER.test(text) && (NAMED.test(text) || (just !== null && inShown(text, just)));
/** Could it be, right after one? Asked last, when nothing else I do answers it. */
export const maybeShown = (text: string) => !OTHER.test(text) && !OF_REPLY.test(text) && (lookFor(text).kind !== "tell" || (POINTED.test(text) && ASKED.test(text)));

// ------------------------------------------------------------------ the answers it can give without a language model

/** `where`: "picture" or "video". */
export function sayCount(names: string[], things: Thing[], where: string) {
  const asked = names.length ? things.filter((t) => names.includes(t.name)) : things;
  if (!asked.length) return names.length ? `I don't see any ${listed(names.length > 3 ? ["of those"] : names.map(plural))} in this ${where}.` : `I don't make out anything I know in this ${where}.`;
  return `I count ${inWords(asked)}.`;
}

export function sayThere(names: string[], things: Thing[], where: string) {
  const seen = things.filter((t) => names.includes(t.name));
  return seen.length ? `Yes, I see ${inWords(seen)}.` : `No, I don't see ${names.length > 3 ? "any" : `a ${listed(names).replace(/ and /, " or a ")}`.replace(/\ba (?=[aeiou])/g, "an ")} in this ${where}.`;
}

export function sayFound(names: string[], things: Thing[], where: string) {
  const asked = names.length ? things.filter((t) => names.includes(t.name)) : things;
  if (!asked.length) return names.length ? `I looked for ${listed(names.length > 3 ? ["those"] : names.map(plural))} and don't see any in this ${where}.` : `I don't make out anything I can outline in this ${where}.`;
  return `I found and outlined ${inWords(asked)}.`;
}

export const sayUnknown = (what: string) => `I can't find ${/s$/.test(what) ? what : `“${what}”`} by outline: I know 80 everyday kinds of thing, like people, cars, cats and cups, and that isn't one of them.`;

/** Over a video, looked at in several moments: when each thing is on screen, and the most of it at once. */
export type Moment = { at: number; things: Thing[] };
export function sayMoments(names: string[], moments: Moment[]) {
  const kinds = new Map<string, { most: number; times: number[] }>();
  for (const { at, things } of moments) {
    for (const name of new Set(things.map((t) => t.name))) {
      if (names.length && !names.includes(name)) continue;
      const seen = kinds.get(name) ?? { most: 0, times: [] };
      kinds.set(name, { most: Math.max(seen.most, things.filter((t) => t.name === name).length), times: [...seen.times, at] });
    }
  }
  if (!kinds.size) return "";
  const parts = [...kinds]
    .sort((a, b) => b[1].times.length - a[1].times.length)
    .slice(0, 6)
    .map(([name, { most, times }]) => `${several(most, name)} ${times.length === moments.length ? "throughout" : times.length === 1 ? `at ${clock(times[0])}` : `from ${clock(times[0])} to ${clock(times.at(-1)!)}`}`);
  return `I see ${listed(parts)}.`;
}

/** 75 -> "1:15". */
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
