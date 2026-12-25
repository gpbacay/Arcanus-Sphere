// What is asked of the AR Engine in words: "make a 3D table 120 cm wide with 4 chairs", "make it red", "a floor plan for a
// 2 bedroom house", "show the blueprint", "export it as STL", "open my Kitchen AR project". Rules read it, not a model, so
// the numbers said are the numbers made, on any device. A request is taken only when it is plainly for here: it says 3D,
// CAD, blueprint or AR, it gives sizes for something in the library, or the AR Engine is what you were just working in.
// Pure; command.check.ts runs it in Node.
import { roomsIn } from "./floor.ts";
import { type Doing, readMove } from "./moves.ts";
import { type Param, type Recipe, RECIPES } from "./recipes.ts";
import type { Look, Settings } from "./shape.ts";

export type Ask = {
  recipe: string;
  /** Only what was said. */
  set: Settings;
  /** All its lengths, times this: "a small house". */
  times?: number;
  color?: string;
  look?: Look;
  /** The word used for it, its name in the project: "Coffee table". */
  name: string;
  count: number;
  /** Where it goes: on, round or beside the ask before it, or something already there by name. */
  place?: { how: "on" | "round" | "beside"; what: number | string };
};
export type Track = "world" | "image";
export type Way = "left" | "right" | "forward" | "back" | "up" | "down";
export type Change = {
  /** Lengths and counts by the words said for them, read against the recipe it turns out to be (readSettings). */
  words?: string;
  times?: number;
  /** One direction more or less: "taller", "wider". */
  grow?: { dim: "w" | "d" | "h"; times: number };
  color?: string;
  look?: Look;
  name?: string;
  move?: { way: Way; mm: number };
  turn?: number;
  hidden?: boolean;
};
/** More than one is meant: all of that kind ("the chairs"), what was last made ("them"), or everything in the project. */
export type Many = "kind" | "last" | "all";
export type StudioCommand =
  /** `adds`: it was said as one more thing for what is there ("add a lamp"), not as something new. */
  | { kind: "make"; asks: Ask[]; left: string[]; guessed?: string; project?: { name?: string; track?: Track }; blueprint?: boolean; adds?: boolean; then?: Doing[] }
  | { kind: "plan"; rooms: string[]; size: { w?: number; d?: number; h?: number }; name: string; project?: { name?: string } }
  /** Nothing in the library is called that: a language model puts it together from parts. `near`: the closest thing I have. */
  | { kind: "model"; what: string; near?: Ask[]; project?: { name?: string }; then?: Doing[] }
  | { kind: "change"; what?: string; many?: Many; change: Change; then?: Doing[] }
  | { kind: "remove" | "copy" | "size"; what?: string; many?: Many }
  /** How things move: their clips on the timeline. `still` takes them off, one of them or all; `pace` is faster or slower.
   *  `then`, here and above: the moves asked for in the same breath, "make a gear and spin it", "make it red and bounce". */
  | { kind: "animate"; what?: string; many?: Many; do: Doing; then?: Doing[] }
  | { kind: "still"; what?: string; many?: Many; move?: string }
  | { kind: "pace"; what?: string; many?: Many; move?: string; times: number }
  | { kind: "things" | "abilities" | "undo" | "redo" | "projects" | "play" }
  | { kind: "blueprint"; what?: string }
  | { kind: "export"; as: "stl" | "glb" | "svg" | "dxf"; what?: string }
  | { kind: "project"; act: "new" | "open" | "rename" | "copy" | "delete" | "publish" | "view"; name?: string; to?: string; track?: Track };

/** What the AR Engine has open, for the words that point at it. */
export type Here = {
  /** The last message was about it: "it" is what was just made, "undo" is its. */
  talk: boolean;
  /** It is on the screen. */
  seen: boolean;
  project: string;
  projects: string[];
  /** The things in the project that is open, the last made or picked one first. */
  things: { name: string; recipe?: string }[];
};
let here: Here = { talk: false, seen: false, project: "", projects: [], things: [] };
export const noteStudio = (now: Partial<Here>) => void (here = { ...here, ...now });

/** Whether a reply the language model wrote says it made something in 3D. It can't: what it says it did, it didn't. */
export const claimsStudioWork = (text: string) => /\bI(?:['’]ve| have)?(?: just| now| already)? (?:created|made|built|generated|modell?ed|added|placed|put|drawn|drew|exported)\b[^.!?\n]{0,80}\b(?:3-?D (?:model|object|shape|version|file)|AR (?:engine|project|scene)|blueprint|\.?(?:stl|glb|dxf) file)\b/i.test(text);

// ------------------------------------------------------------------ words

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, "a couple of": 2, "a pair of": 2, "a dozen": 12, no: 0, zero: 0 };
const NUM = String.raw`\d[\d,]*(?:\.\d+)?|\.\d+`;
const COUNT = `(?:${NUM}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|no|zero)`;
const UNIT = String.raw`mm|millimet(?:er|re)s?|cm|centimet(?:er|re)s?|met(?:er|re)s?|m|inch(?:es)?|in(?=\s*(?:$|[,x×]|by\b|and\b|wide|tall|high|deep|long|thick|across|in\b|diameter))|"|feet|foot|ft|'`;
const toNumber = (word: string) => NUMBERS[word.toLowerCase()] ?? Number(word.replaceAll(",", ""));
const toMm = (unit: string) => (/^(?:mm|milli)/i.test(unit) ? 1 : /^(?:cm|centi)/i.test(unit) ? 10 : /^m/i.test(unit) ? 1000 : /^(?:in|")/i.test(unit) ? 25.4 : 304.8);

/** Colours by name, the ones people say. */
export const COLORS: Record<string, string> = {
  red: "#d9432f", orange: "#f0862a", yellow: "#f4c430", green: "#4f9a4b", blue: "#3f7fd0", purple: "#8257c2", violet: "#8257c2", pink: "#ee86ad", brown: "#8a5a3a", black: "#25282d", white: "#f4f4f1", grey: "#8d949d", gray: "#8d949d",
  cyan: "#3fc3d9", teal: "#2f8f8f", turquoise: "#40c4b4", navy: "#24406e", beige: "#dccdb0", cream: "#f3ead3", maroon: "#7d2a33", crimson: "#c22a45", lime: "#9bcf3c", olive: "#7d8444", magenta: "#d343a4", lavender: "#b9a6e6", tan: "#cfae84", ivory: "#f6f0e0", mint: "#9fdcc0", "sky blue": "#79bdeb", "light blue": "#8fc4ee", "dark blue": "#234b86", "light green": "#93cf8d", "dark green": "#2c5e38", "light grey": "#c3c8ce", "light gray": "#c3c8ce", "dark grey": "#4a5058", "dark gray": "#4a5058", "dark red": "#8f241c", "light brown": "#b98a62", "dark brown": "#57361f",
};
const MATERIALS: Record<string, { color: string; look: Look }> = {
  "wood(?:en)?": { color: "#b9865a", look: "matte" }, "oak(?:en)?(?! tree)": { color: "#c39a6b", look: "matte" }, walnut: { color: "#6b4630", look: "matte" }, "pine ?wood": { color: "#dcb98a", look: "matte" }, "stainless(?: steel)?|steel|metal(?:lic)?|iron|alumini?um|chrome|silver": { color: "#aab2bd", look: "metal" }, "gold(?:en)?|brass": { color: "#e3b23c", look: "metal" }, "copper|bronze": { color: "#b87333", look: "metal" }, "glassy|transparent|clear|see-?through|glass(?= (?!of|es))": { color: "#a9d6e6", look: "glass" }, "marble|porcelain|ceramic": { color: "#ece9e4", look: "gloss" }, "stone|concrete|cement": { color: "#9b9a94", look: "matte" }, "plastic|glossy|shiny": { color: "", look: "gloss" }, "matte|matt": { color: "", look: "matte" }, brick: { color: "#a4553f", look: "matte" }, clay: { color: "#c56a45", look: "matte" },
};
const COLOR = Object.keys(COLORS).sort((a, b) => b.length - a.length).join("|");
const SIZES: [RegExp, number][] = [[/\b(?:tiny|miniature|mini|toy)\b/i, 0.25], [/\b(?:small|little|compact)\b/i, 0.65], [/\b(?:big|large)\b/i, 1.45], [/\b(?:huge|giant|massive|enormous)\b/i, 2.5], [/\b(?:life[- ]?size|full[- ]?size|normal|regular|standard|simple|basic|nice|cool|beautiful|modern|new|cute|good|plain)\b/i, 1]];

const VERB = /^(?:make|create|build|generate|model|design|draw|add|put|place|insert|give me|show me|sculpt|render|draft|construct|get me|i (?:need|want)|we need|produce|3d[- ]?print|print)\b(?: me| us)?\s*/i;
const MARK = /\b(?:3d|cad|blue ?prints?|floor ?plans?|stl|glb|dxf|ar (?:engine|projects?|objects?|scenes?|experiences?|models?|studio)|augmented reality|in ar|(?:technical|engineering|cad) drawings?|3d[- ]?print\w*)\b/i;
/** What 3D is asked about but not made here: code, pictures, words. */
const NOT_OURS = /\btables? with\b.*\b(?:columns?|rows?)\b|\b(?:file|script|code|html|css|javascript|typescript|python|react|three\.?js|web ?(?:site|page)|component|function|game|app|class|essay|story|poem|list of|note|notes|slides?|presentation|animation|video|movie|article|paragraph|report|summary|explanation|course|tutorial|lesson|plan to|reminder|calendar|meeting at|artifact)\b/i;

/** "Hey Arcanus, could you please make …, thanks" as "make …"; and how speech writes 3D and AR. */
export function plain(text: string): string {
  return text
    .trim()
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\b(?:three|3)[- ]?d(?:imensional)?\b/gi, "3d")
    .replace(/\ba\.?r\.? (?=engine|project|experience|scene|object|studio)/gi, "AR ")
    .replace(/^(?:(?:hey|hi|ok|okay|so|now|please|arcanus|and|then|also|great|nice|cool|thanks|alright|well)\b[\s,!.]*)+/i, "")
    .replace(/^(?:can|could|would|will) (?:you|we)(?: please| also| now)?\s+/i, "")
    .replace(/^(?:i(?:'d| would) like (?:you )?to|i want (?:you )?to|i need you to|let'?s|help me(?: to)?|try to|go ahead and|please|now|also)\s+/i, "")
    .replace(/(?:[\s,]*\b(?:please|for me|thanks|thank you|now|arcanus)\b[\s.!?]*)+$/i, "")
    .replace(/[\s.!?]+$/, "")
    .trim();
}

type Noun = { recipe: Recipe; form?: string; re: RegExp };
/** Every name in the library, the longest first, so "coffee table" isn't "table" and "traffic cone" isn't "cone". */
const NOUNS: Noun[] = [
  ...RECIPES.flatMap((recipe) => Object.keys(recipe.forms ?? {}).map((form) => ({ recipe, form, long: form.length + 1 }))),
  ...RECIPES.flatMap((recipe) => split(recipe.words).map((word) => ({ recipe, word, long: word.replace(/\(\?:|[()?\\|]/g, "").length }))),
]
  .sort((a, b) => b.long - a.long)
  .map((n) => ("form" in n ? { recipe: n.recipe, form: n.form, re: new RegExp(`\\b(?:${n.form})${plural(n.form)}\\b`, "i") } : { recipe: n.recipe, re: new RegExp(`\\b(?:${n.word})${plural(n.word)}\\b`, "i") }));

/** The choices of a pattern at its top level: "a|b(?:c|d)" is "a" and "b(?:c|d)". */
function split(words: string): string[] {
  const out = [""];
  let deep = 0;
  for (const c of words) {
    deep += c === "(" ? 1 : c === ")" ? -1 : 0;
    if (c === "|" && !deep) out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}
function plural(word: string): string {
  return /(?:f|ves|ving|\))$/.test(word) ? "s?" : /(?:s|x|ch|sh)$/.test(word) ? "(?:es)?" : "s?";
}
/** The words that mean other things as often: alone, with no size and no "3D", they aren't taken for here. */
const DOUBLE = /^(?:box|cylinder|torus|prism|text|sign|star|holeplate|plate|table|tray|frame|tv|phone|laptop|glass|window|door|key|lamp|clock|shelf|cabinet|knob|chess|tower|bridge|dumbbell|trophy|heart|flower|tree|animal|wedge|cone|sphere|tube|enclosure|bed|planter|hook|bench|truck|boat|plane)$/;

type Found = Noun & { at: number; said: string };
function nounIn(chunk: string): Found | null {
  for (const noun of NOUNS) {
    const m = noun.re.exec(chunk);
    if (!m) continue;
    // The last of two names side by side is the thing: a "glass vase" is a vase, a "tree house" a house.
    const after = m.index + m[0].length;
    const next: Found | null = /^\s\w/.test(chunk.slice(after)) ? nounIn(chunk.slice(after)) : null;
    return next?.at === 1 ? { ...next, at: next.at + after } : { ...noun, at: m.index, said: m[0] };
  }
  return null;
}

// ------------------------------------------------------------------ settings

const DIM_WORDS: Record<string, string> = { w: "wide|width|across", d: "deep|depth|long|length", h: "tall|high|height", a: "wide|width|across|diameter|dia", t: "thick|thickness" };
const wordsOf = (p: Param) => [p.words, p.label.toLowerCase().replace(/ \(.*/, ""), DIM_WORDS[p.id]].filter(Boolean).join("|");

/**
 * What a phrase sets on a recipe: "120 x 60 cm", "2 m tall", "with 6 legs", "no handle", "red roof", "saying HELLO".
 * Whatever isn't understood comes back in `left`. `unit`: what bare numbers were taken as.
 */
export function readSettings(recipe: Recipe, phrase: string, said: { quotes?: string[] } = {}): { set: Settings; color?: string; look?: Look; times?: number; left: string; unit?: string } {
  let left = ` ${phrase} `;
  const set: Settings = {};
  let unit: string | undefined;
  const params = recipe.params;
  const take = (re: RegExp, read: (m: RegExpExecArray) => boolean | void) => {
    for (let m = re.exec(left); m; m = re.exec(left)) {
      if (read(m) === false) return;
      left = `${left.slice(0, m.index)} , ${left.slice(m.index + m[0].length)}`;
    }
  };
  /** Numbers with no unit are in the one that comes nearest to how large the thing usually is. */
  const bare = (values: number[], ids: string[]) => {
    const usual = params.find((p) => p.id === ids[0])?.start as number;
    const near = ([["mm", 1], ["cm", 10], ["m", 1000]] as const).map(([name, mm]) => ({ name, mm, off: Math.abs(Math.log((values[0] * mm) / (usual || 100))) })).sort((a, b) => a.off - b.off)[0];
    unit = near.name;
    return near.mm;
  };

  // Words on it.
  const text = params.find((p) => p.is === "text");
  if (text) {
    const quoted = /"([^"]{1,40})"/.exec(left) ?? (said.quotes?.length ? null : /'([^']{1,40})'(?!\w)/.exec(left));
    if (quoted) {
      set[text.id] = quoted[1].trim();
      left = left.replace(quoted[0], " ").replace(/\b(?:that )?(?:say(?:s|ing)?|with the (?:words?|text|name)|reading|reads|spelling|of|with)\s*$/i, " ").replace(/\b(?:that says?|say(?:s|ing)|with the (?:words?|text|name)|that reads|reading|spelling)\b/i, " ");
    } else take(/\b(?:that says?|that reads|saying|says|reading|with the (?:words?|text|name|letters?)|spelling|which says|to say)\s+(.+?)(?=\s*(?:,|\bin (?:red|blue|green|gold|white|black)\b|\b\d|$))/i, (m) => void (set[text.id] = m[1].trim()));
  }

  // Colours of its parts, then of the whole of it.
  for (const p of params.filter((q) => q.is === "color")) take(new RegExp(`\\b(${COLOR})(?:[- ]colou?red)? (?:${wordsOf(p)})\\b`, "i"), (m) => void (set[p.id] = COLORS[m[1].toLowerCase()]));

  // "120 x 60 x 75 cm", in the order it is given.
  const dims = recipe.dims ?? [];
  take(new RegExp(`(${NUM})\\s*(${UNIT})?\\s*(?:x|×|by|\\*)\\s*(${NUM})\\s*(${UNIT})?(?:\\s*(?:x|×|by|\\*)\\s*(${NUM})\\s*(${UNIT})?)?`, "i"), (m) => {
    const values = [m[1], m[3], m[5]].filter(Boolean).map(toNumber);
    const last = m[6] ?? m[4] ?? m[2];
    const ids = dims.length ? dims : ["w", "d", "h"].filter((id) => params.some((p) => p.id === id));
    const guess = last ? 0 : bare(values, ids);
    values.forEach((v, i) => ids[i] && (set[ids[i]] = v * (last ? toMm([m[2], m[4], m[6]][i] ?? last) : guess)));
  });

  // "2 m tall", "height of 2 m", "10 mm hole", "5 mm thick walls".
  const lengths = params.filter((p) => !p.is).sort((a, b) => wordsOf(b).length - wordsOf(a).length);
  const angles = params.filter((p) => p.is === "angle");
  for (const p of lengths) {
    const w = wordsOf(p);
    // A size of its own beats the overall one: "a 10 mm hole" is the hole, "10 mm thick" the thickness.
    take(new RegExp(`(${NUM})\\s*-?\\s*(${UNIT})(?:\\s+(?:in|of))?[- ]+(?:${w})s?\\b`, "i"), (m) => (p.id in set ? false : void (set[p.id] = toNumber(m[1]) * toMm(m[2]))));
    take(new RegExp(`\\b(?:${w})(?:\\s+(?:of|is|to|at|=|:|about))*\\s*(${NUM})\\s*(${UNIT})(?![a-z])`, "i"), (m) => (p.id in set ? false : void (set[p.id] = toNumber(m[1]) * toMm(m[2]))));
  }
  for (const p of angles) take(new RegExp(`(?:\\b(?:${wordsOf(p)})(?:\\s+(?:by|of|to|at))*\\s*(${NUM})\\s*(?:°|deg(?:rees?)?)?|(${NUM})\\s*-?(?:°|deg(?:rees?)?)\\s*(?:${wordsOf(p)})?)`, "i"), (m) => void (set[p.id] = toNumber(m[1] ?? m[2])));

  // "6 legs", "no handle", "a chimney", "without books", "three-legged".
  for (const p of params.filter((q) => q.is === "count" || q.is === "yes")) {
    const w = wordsOf(p);
    take(new RegExp(`\\b(?:(without|no)(?: any| a| the)?|(${COUNT}))[- ]+(?:more |extra )?(?:${w})\\b`, "i"), (m) => void (set[p.id] = m[1] ? 0 : p.is === "yes" ? Number(toNumber(m[2]) > 0) : toNumber(m[2])));
    if (p.is === "yes") take(new RegExp(`\\b(?:an? |the |some )?(?:${w})\\b`, "i"), () => void (set[p.id] ??= 1));
    else take(new RegExp(`\\b(?:an? |one )(?:${w})\\b`, "i"), () => void (set[p.id] ??= 1));
  }
  // "with a hole": one about a third of the way across.
  for (const p of lengths.filter((q) => q.start === 0)) take(new RegExp(`\\b(?:an? |the )?(?:${wordsOf(p)})(?: (?:through|in) (?:it|the middle|the cent(?:er|re)|its (?:middle|cent(?:er|re))))?\\b`, "i"), () => void (set[p.id] ??= Number(set[dims[0]] ?? params.find((q) => q.id === dims[0])?.start ?? 60) / 3));

  // "a 2 m table": the size it is known by. "m8 bolt" too.
  const first = params.find((p) => p.id === (recipe.id === "bolt" ? "h" : dims[0]) && !p.is);
  if (/^(?:bolt|nut)$/.test(recipe.id)) take(/\bm(\d{1,2})\b/i, (m) => void (set.a = Number(m[1])));
  if (first && !(first.id in set)) take(new RegExp(`(${NUM})\\s*-?\\s*(${UNIT})(?![a-z])(?!\\s*(?:apart|away|from))`, "i"), (m) => (first.id in set ? false : void (set[first.id] = toNumber(m[1]) * toMm(m[2]))));
  // The same words with no unit: "120 wide", "height 75".
  for (const p of lengths) {
    const w = wordsOf(p);
    const read = (m: RegExpExecArray) => (p.id in set ? false : void (set[p.id] = toNumber(m[1]) * bare([toNumber(m[1])], [p.id])));
    take(new RegExp(`\\b(${NUM})\\s+(?:${w})\\b`, "i"), read);
    take(new RegExp(`\\b(?:${w})(?:\\s+(?:of|is|to|=|:))*\\s*(${NUM})\\b`, "i"), read);
  }

  let color: string | undefined;
  let look: Look | undefined;
  let times: number | undefined;
  take(new RegExp(`\\b(?:(?:in|painted) )?(${COLOR})(?:[- ]colou?red|(?: in)? colou?r)?\\b`, "i"), (m) => void (color ??= COLORS[m[1].toLowerCase()]));
  for (const [word, of] of Object.entries(MATERIALS)) {
    take(new RegExp(`\\b(?:(?:made )?(?:of|out of|from|in) )?(?:${word})\\b`, "i"), () => {
      color ??= of.color || undefined;
      look ??= of.look;
    });
  }
  for (const [re, by] of SIZES) take(re, () => void (times = by === 1 ? times : by));
  left = left.replace(/\b(?:an?|the|some|of|with|and|has|having|that|which|is|are|it|its|in|to|one|each|size[ds]?|measuring|about|around|approximately|roughly|exactly|made|colou?r(?:ed)?|very|by|shaped?|style)\b|["'()]/gi, " ").replace(/[\s,;:.]+/g, " ").trim();
  return { set, ...(color ? { color } : {}), ...(look ? { look } : {}), ...(times ? { times } : {}), left, ...(unit ? { unit } : {}) };
}

// ------------------------------------------------------------------ making

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const single = (said: string) => said.replace(/shelves$/i, "shelf").replace(/(ch|sh|x|ss)es$/i, "$1").replace(/([^s])s$/i, "$1");
const called = (text: string): [string | undefined, string] => {
  const m = /\b(?:called|named|titled|with the (?:name|title))\s+(?:"([^"]+)"|'([^']+)'|(.+?))(?=\s+(?:with|and|in|for|on|using|that)\b|[,.]|$)/i.exec(text);
  return m ? [(m[1] ?? m[2] ?? m[3]).trim(), text.replace(m[0], " ")] : [undefined, text];
};
const trackIn = (text: string): Track | undefined => (/\b(?:image|picture|photo|poster|marker)[- ]?(?:tracking|tracked|target|based)|\bon (?:a|my|the) (?:picture|photo|poster|image|card|marker)\b/i.test(text) ? "image" : /\b(?:world|room|floor|surface|spatial)[- ]?track\w*|\bin (?:my|the|a) room\b/i.test(text) ? "world" : undefined);

const HOLDERS = /^(?:table|desk|cabinet|shelf|bench|stool)$/;
const SMALL = /^(?:lamp|mug|glass|wineglass|vase|bowl|plate|bottle|planter|tray|penholder|phonestand|candle|laptop|phone|tv|clock|frame|chess|dice|trophy|flower|crown|lidbox)$/;
const JOIN = /(\s*(?:,|;|\bplus\b|\band\b|\bwith\b|\bon top of\b|\bsitting on\b|\bon\b|\bnext to\b|\bbeside\b|\baround\b|\bin front of\b|\bnear\b)\s*)+/i;

/** The things a phrase lists, each with what is said of it. */
function asksIn(phrase: string, now: Here): { asks: Ask[]; left: string[]; unit?: string; sized: boolean } {
  const quotes: string[] = [];
  // A quoted line keeps its commas and its "and"; a name with "with" in it is one name.
  const held = phrase.replace(/"([^"]*)"/g, (_q, inside: string) => `"${quotes.push(inside) - 1}"`).replace(/\bbox with (?:a )?lid\b/gi, "lidded box");
  const pieces = held.split(new RegExp(JOIN.source, "i"));
  const chunks: { by: string; text: string }[] = [{ by: "", text: pieces[0] }];
  for (let i = 1; i + 1 < pieces.length; i += 2) chunks.push({ by: (pieces[i] ?? "").trim().toLowerCase(), text: pieces[i + 1] });
  type Draft = { ask: Ask; recipe: Recipe; words: string; form?: Settings };
  const drafts: Draft[] = [];
  const left: string[] = [];
  let joined = "";
  for (const { by, text } of chunks) {
    if (!text.trim()) continue;
    joined = by || joined;
    const last = drafts.at(-1);
    const own = last && last.recipe.params.some((p) => p.is !== "text" && new RegExp(`\\b(?:${wordsOf(p)})\\b`, "i").test(text));
    const noun = nounIn(text);
    if (noun && !(own && /^(?:with|and|,)?$/.test(by) && !/\b(?:lamp|chairs?|stools?)\b/i.test(noun.said))) {
      const before = text.slice(0, noun.at);
      const rest = ` ${text.slice(noun.at + noun.said.length)} `;
      // How many: the number right before its name, unless it is a size ("a 2 m table") or part of one.
      const many = new RegExp(`(?:^|\\s)(${COUNT}|a couple of|a pair of|a dozen)\\s+((?:(?!\\d)[\\w-]+\\s+){0,3})$`, "i").exec(before);
      const n = many && !new RegExp(`^(?:${UNIT})\\b`, "i").test(many[2]) ? toNumber(many[1]) : 1;
      const spoken = many && n !== 1 ? `${before.slice(0, many.index)} ${many[2]}` : before;
      const the = /\b(?:the|my|this|that)\s+(?:[\w-]+\s+)?$/i.test(before);
      const known = the ? now.things.find((t) => t.recipe === noun.recipe.id || t.name.toLowerCase() === single(noun.said).toLowerCase()) : undefined;
      if (known && /\bon\b|next to|beside|around|near|front/.test(by) && last) {
        last.ask.place = { how: /around/.test(by) ? "round" : /\bon\b/.test(by) ? "on" : "beside", what: known.name };
        continue;
      }
      const form = noun.form ? noun.recipe.forms![noun.form] : undefined;
      const draft: Draft = { recipe: noun.recipe, form, words: `${spoken} ${rest}`, ask: { recipe: noun.recipe.id, set: {}, name: capital(single(noun.said.replace(/^(?:3d )/i, "")).toLowerCase()), count: Math.min(24, Math.max(1, Math.round(n || 1))) } };
      const base = drafts[0];
      if (last && base) {
        if (/\bon\b/.test(joined) && HOLDERS.test(noun.recipe.id) && !HOLDERS.test(last.recipe.id)) {
          // "A lamp on a table": the table is made first, and the lamp stands on it.
          drafts.unshift(draft);
          for (const d of drafts.slice(1)) d.ask.place = { how: "on", what: 0 };
          continue;
        }
        const i = drafts.indexOf(base);
        draft.ask.place = /^(?:chair|stool)$/.test(noun.recipe.id) && /^(?:table|desk)$/.test(base.recipe.id) ? { how: "round", what: i } : HOLDERS.test(base.recipe.id) && SMALL.test(noun.recipe.id) && !/next to|beside|near/.test(by) ? { how: "on", what: i } : { how: "beside", what: i };
      }
      drafts.push(draft);
    } else if (last) last.words += ` , ${text}`;
    else left.push(text.trim());
  }
  let unit: string | undefined;
  let sized = false;
  for (const { ask, recipe, words, form } of drafts) {
    const spoken = words.replace(/"(\d+)"/g, (_q, i: string) => `"${quotes[Number(i)]}"`);
    const read = readSettings(recipe, spoken);
    sized ||= new RegExp(`(?:${NUM})\\s*-?\\s*(?:${UNIT})(?![a-z])|(?:${NUM})\\s*[x×]\\s*(?:${NUM})`, "i").test(spoken);
    ask.set = { ...form, ...read.set };
    if (read.color) ask.color = read.color;
    if (read.look) ask.look = read.look;
    if (read.times) ask.times = read.times;
    unit ??= read.unit;
    if (read.left) left.push(read.left);
  }
  return { asks: drafts.map((d) => d.ask), left: left.filter(Boolean), unit, sized };
}

/** Whether the word right before a thing's name is one I can't read: "eiffel tower". */
function qualified(phrase: string): boolean {
  const noun = nounIn(phrase);
  const before = noun ? phrase.slice(0, noun.at) : "";
  const word = /([\w'-]+)\s+$/.exec(before)?.[1];
  // Read with what comes before it: the "tall" of "6 inch tall" is a size, on its own it is nothing.
  return !!noun && !!word && readSettings(noun.recipe, before).left.endsWith(word) && !new RegExp(`^${COUNT}$`, "i").test(word);
}

/** The width and depth of a floor plan, in mm: "10 by 8 m", "120 sqm". */
function planSize(text: string): { w?: number; d?: number; h?: number } {
  const two = new RegExp(`(${NUM})\\s*(${UNIT})?\\s*(?:x|×|by)\\s*(${NUM})\\s*(${UNIT})?`, "i").exec(text);
  if (two) {
    const [a, b] = [toNumber(two[1]), toNumber(two[3])];
    const mm = two[4] ?? two[2] ? toMm((two[4] ?? two[2])!) : a > 500 ? 1 : 1000;
    return { w: a * mm, d: b * mm };
  }
  const area = new RegExp(`(${NUM})\\s*(sq(?:uare)?\\.?\\s*(?:m\\b|met(?:er|re)s?)|sqm|m2|m²|sq(?:uare)?\\.?\\s*(?:ft|feet|foot)|sqft)`, "i").exec(text);
  if (!area) return {};
  const m2 = toNumber(area[1]) * (/f/i.test(area[2]) ? 0.0929 : 1);
  const w = Math.round(Math.sqrt(m2 * 1.3) * 10) * 100;
  return { w, d: Math.round((m2 * 1e6) / w / 100) * 100 };
}

const CREATED = String.raw`(?:make|create|generate|design|start|begin|set up|open|add|build|new)`;
const PROJECT = String.raw`(?:AR|3d|cad)[- ](?:projects?|experiences?|scenes?|studio projects?)`;

/** What a message asks of the AR Engine, or null: it is for something else. */
export function studioCommand(message: string, now: Here = here): StudioCommand | null {
  const text = plain(message);
  if (!text || text.length > 600 || /^[/@]/.test(text)) return null;
  const whole = commandIn(text, now);
  if (whole && (!/^(?:make|model|change)$/.test(whole.kind) || (whole.kind === "change" && whole.change.name))) return whole;
  const { rest, then } = movesIn(text);
  if (!then.length) return whole;
  const first = commandIn(rest, now, true);
  return first && (first.kind === "make" || first.kind === "model" || first.kind === "change" || first.kind === "animate") ? { ...first, then } : whole;
}

const ASIDE = /(?:,? and then|,? then|,? and|,? which|,? that|,)(?: (?:then|should|will|can|also))?(?: (?:have|has|make|makes|let|get))?(?: (?:it|them|this))? /gi;
/** What it should do, said along with what it should be, and the words without it: "a gear and spin it", "a rocket that takes
 *  off", "a cube with a bounce animation", "a spinning globe". */
function movesIn(text: string): { rest: string; then: Doing[] } {
  const then: Doing[] = [];
  let rest = text;
  for (let on = true; on; ) {
    on = false;
    const as = /^(.+?),? with an? (.+?) (?:animation|effect|motion)$/i.exec(rest);
    const cuts = as ? [[as[1], as[2]]] : [...rest.matchAll(ASIDE)].map((m) => [rest.slice(0, m.index), rest.slice(m.index + m[0].length)]);
    for (const [before, after] of cuts) {
      // Not what a sign says or a thing is called: "a sign that says drop and roll".
      const words = before.split('"').length % 2 === 0 || /\b(?:says?|saying|reads|reading|called|named|titled)\b[^"]*$/i.test(before);
      const does = before.trim() && !words && readMove(after);
      if (!does) continue;
      then.unshift(does);
      rest = before.trim();
      on = true;
      break;
    }
  }
  // Not a floating shelf, a swinging door or a rocking chair: those are what the thing is.
  const verb = VERB.exec(rest)?.[0] ?? "";
  const as = /^((?:an? |the |some |my |\d+ )?(?:(?:3d|new|small|big|large) )*)((?:slowly |quickly |gently |constantly )?(?:spinning|rotating|revolving|twirling|bouncing|floating|hovering|levitating|pulsing|pulsating|shaking|wobbling|swinging|animated)) (?!shel|door|gate|seat|bench|chair|desk|bed|text|sign)(.+)$/i.exec(rest.slice(verb.length));
  const does = as && readMove(/animated$/i.test(as[2]) ? "spin" : as[2]);
  if (does) {
    then.unshift(does);
    rest = `${verb}${as[1]}${as[3]}`;
  }
  return { rest, then };
}

/** `moves`: it is to move as well, so it is something to look at, not a word that is also a thing's name. */
function commandIn(text: string, now: Here, moves = false): StudioCommand | null {
  const on = now.talk || (now.seen && now.things.some((t) => t.recipe));
  const marked = MARK.test(text);
  const project = projectCommand(text, now, on);
  if (project) return project;
  if (on) {
    const change = changeCommand(text, now);
    if (change) return change;
  }

  // "Can you make 3D models?", "what can you build in 3D?"
  if (/^(?:what|which) (?:3d |kinds? of |sorts? of )?.*\b(?:can|could) you (?:make|build|create|generate|model|design)\b/i.test(text) && (marked || on)) return { kind: "abilities" };
  if (/^(?:make|create|generate|build|design|do)(?: any| some)? (?:3d|cad)(?: (?:models?|objects?|things?|stuff|designs?|drawings?))?(?: and (?:3d|cad|blue ?prints?)(?: (?:models|objects|drawings))?)?$/i.test(text)) return { kind: "abilities" };

  const asked = VERB.exec(text);
  // "A blueprint of a chair, 45 cm wide": asked for by name alone, which only the plainest words are.
  const bare = !asked && (/^(?:an? |the )?(?:3d (?:model|object|print)|cad (?:model|drawing)|blue ?print|floor ?plan|technical drawing)\b/i.test(text) || (/^an? .* in (?:3d|cad|AR)$/i.test(text) && !!nounIn(text)));
  if (!asked && !bare) return null;
  let rest = asked ? text.slice(asked[0].length) : text;
  if (NOT_OURS.test(rest.replace(/"[^"]*"/g, ""))) return null;
  const print = /\b(?:3d[- ]?print\w*)\b/i.test(text);

  // A new project to put it in: "in a new AR project called Kitchen".
  let into: { name?: string; track?: Track } | undefined;
  rest = rest.replace(new RegExp(`\\b(?:in|into|as|to|for|inside) (?:a |an |my )?(?:new|separate|fresh|different) (?:(?:AR|3d) )?(?:project|scene|experience)(?:\\s+(?:called|named)\\s+(?:"([^"]+)"|(.+?)(?=\\s+(?:with|and)\\b|,|$)))?`, "i"), (_m, a?: string, b?: string) => {
    into = { ...(a ?? b ? { name: (a ?? b)!.trim() } : {}) };
    return " ";
  });
  // What says it is for here has done its work.
  const drawing = /\b(?:blue ?prints?|(?:technical|engineering|cad) drawings?)\b/i.test(rest);
  rest = rest
    .replace(/\b(?:in|into|inside|to|on|with|using) (?:the |my |your )?(?:AR (?:engine|studio|project|scene)|(?:current |open )?(?:project|scene)|3d|cad|AR|augmented reality)\b/gi, " ")
    .replace(/\b(?:for|to|that i can|ready for|suitable for) (?:be )?3d[- ]?print(?:ing|ed|er|able)?\b/gi, " ")
    .replace(/\b(?:an? |the |some )?(?:(?:detailed|simple|quick|printable|full|accurate|small|new) )?(?:3d|cad|AR|augmented reality)[- ]?(?:printable |printed )?(?:models?|objects?|drawings?|designs?|versions?|renders?|assets?|prints?|shapes?|files?|scenes?)?(?: (?:and )?blue ?prints?)?\s*(?:of|for|showing)?\b/gi, " ")
    .replace(/\b(?:an? |the )?(?:(?:technical|engineering) drawings?|blue ?prints?)\s*(?:of|for|showing)?\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Floor plans.
  const building = /\b(?:house|home|apartment|flat|condo|office|building|bungalow|cabin|studio|school|clinic|shop|store)\b/i;
  if (/\b(?:floor|house|home|apartment|office|room) ?(?:plans?|layouts?)\b/i.test(rest) || (drawing && building.test(rest) && !/\b(?:doll|bird|dog) ?house\b/i.test(rest)) || (/\b(?:layout|plan)\b/i.test(rest) && building.test(rest) && marked)) {
    const kind = building.exec(rest)?.[0];
    const [name, spoken] = called(rest);
    return { kind: "plan", rooms: roomsIn(spoken.replace(/\b(?:floor|room) ?plans?\b/gi, " ")), size: planSize(spoken), name: capital(name ?? (kind && !/plan/i.test(kind) ? `${kind.toLowerCase()} plan` : "floor plan")), ...(into ? { project: into } : {}) };
  }

  const [name, unnamed] = called(rest);
  // "Draw the blueprint", "a blueprint of it", "of the table": of what is here already.
  if (drawing) {
    const what = pointed(unnamed, now);
    if (what || !unnamed.replace(/^(?:it|this|that|them|the project|everything|)$/i, "")) return now.things.length ? { kind: "blueprint", ...(what && what !== "it" ? { what } : {}) } : null;
  }
  const { asks, left, unit, sized } = asksIn(unnamed, now);
  const wild = left.join(" ");
  if (asks.length) {
    // Without "3D" or a size, or us at work here, a name from the library may be about anything: "make a table of the planets".
    const plainly = !wild && asks.every((a) => !DOUBLE.test(a.recipe) || a.name.includes(" ") || a.name === "Keychain");
    const loose = on && !wild && !/^(?:give|show|i (?:need|want))/i.test(text);
    // "An eiffel tower", "a dragon chair": the word right before the name makes it another thing than the one I know.
    const other = marked && asks.length === 1 && qualified(unnamed);
    if (other) return { kind: "model", what: unnamed.trim(), near: asks, ...(into ? { project: into } : {}) };
    // Two things of the library, or one with a number of its own: "a round table with 4 chairs", "a gear with 24 teeth".
    const told = !wild && !/^(?:give|show|get|i (?:need|want)|we need|put|add|print)/i.test(text) && (moves || asks.length > 1 || Object.keys(asks[0].set).length > 0);
    const asWords = wild.split(" ").length;
    if (marked || print || (sized && !wild) || told || loose || (now.seen && plainly)) {
      // Mostly words I don't know: it isn't that thing. "A 3D model of a dragon on a box spring mattress".
      if (!(wild && asWords > 4 && marked)) {
        if (name && asks.length === 1) asks[0].name = capital(name);
        return { kind: "make", asks, left, ...(unit ? { guessed: unit } : {}), ...(into ? { project: into } : {}), ...(drawing ? { blueprint: true } : {}), ...(/^(?:add|put|place|insert)\b/i.test(text) ? { adds: true } : {}) };
      }
    }
    if (!marked) return null;
  }
  if (!marked) return null;
  const what = unnamed.replace(/^(?:an? |the |some )/i, "").trim();
  if (what.length < 3 || /^(?:it|this|that|something|anything|models?|objects?|things?)$/i.test(what)) return { kind: "abilities" };
  return { kind: "model", what: unnamed.trim(), ...(into ? { project: into } : {}) };
}

// ------------------------------------------------------------------ what is there already

const ALL = /^(?:everything|all|it all|all of (?:it|them)|the whole (?:thing|project|scene))$/i;
const LAST = /^(?:them|these|those|both(?: of them)?)$/i;
const IT = /^(?:it|this|that|this one|that one|the (?:last|new) one|the object|the (?:3d )?model|the thing)$/i;

/** The thing in the project a phrase names: its name, "it", or undefined. "the coffee table" finds "Coffee table". */
function pointed(phrase: string, now: Here): string | undefined {
  const said = phrase.trim().replace(/\s+/g, " ");
  if (IT.test(said) || LAST.test(said) || ALL.test(said)) return "it";
  const bare = said.replace(/^(?:all(?: of)? )?(?:the|my|this|that|our)\s+/i, "").toLowerCase();
  if (!bare) return undefined;
  const exact = now.things.find((t) => t.name.toLowerCase() === bare || t.name.toLowerCase() === single(bare));
  if (exact) return exact.name;
  if (bare === said.toLowerCase()) return undefined; // "a table" is a new one, "the table" is the one there
  const recipe = nounIn(bare)?.recipe.id;
  return now.things.find((t) => t.name.toLowerCase().split(/\s+/).includes(single(bare)) || (recipe && t.recipe === recipe))?.name;
}

/** Whether a phrase means several: "the chairs" when there is more than one, "them", "everything". `at`: what it named. */
function several(phrase: string, at: string, now: Here): Many | undefined {
  const said = phrase.trim();
  if (ALL.test(said)) return "all";
  if (LAST.test(said)) return "last";
  const bare = said.replace(/^(?:the|my|this|that|our|all(?: of)?(?: the)?)\s+/i, "").toLowerCase();
  const { recipe } = now.things.find((t) => t.name === at) ?? {};
  return at !== "it" && recipe && single(bare) !== bare && at.toLowerCase() !== bare && now.things.filter((t) => t.recipe === recipe).length > 1 ? "kind" : undefined;
}

const FACTORS: [RegExp, number][] = [[/\b(?:twice|double|2x|two times)\b/i, 2], [/\b(?:three times|triple|3x)\b/i, 3], [/\bhalf\b/i, 0.5], [/\b(?:a lot|much|way|far)\b/i, 1.6], [/\b(?:a (?:little|bit|tiny bit|touch)|slightly|a little bit)\b/i, 1.12]];
const GROW: [RegExp, "w" | "d" | "h" | "", number][] = [[/\btaller|higher\b/i, "h", 1], [/\b(?:shorter|lower)\b/i, "h", -1], [/\bwider|broader\b/i, "w", 1], [/\b(?:narrower|slimmer|thinner)\b/i, "w", -1], [/\b(?:deeper|longer)\b/i, "d", 1], [/\bshallower\b/i, "d", -1], [/\b(?:bigger|larger)\b/i, "", 1], [/\bsmaller\b/i, "", -1]];
const TARGET = String.raw`(it all|it|this|that|them|these|those|everything|all of (?:it|them)|(?:all )?the [\w' -]+?|my [\w' -]+?)`;

const ITS = /^((?:change|set|make|increase|decrease|reduce) (?:its|the) )(.+)$/i;

function changeCommand(asked: string, now: Here): StudioCommand | null {
  // "Make chair 2 green": the names the page numbers are said without "the".
  const numbered = now.things.filter((t) => / \d+$/.test(t.name)).map((t) => t.name.replace(/[^\w ]/g, "."));
  const text = numbered.length ? asked.replace(new RegExp(`(?<!\\b(?:the|my) )\\b(?:${numbered.sort((a, b) => b.length - a.length).join("|")})\\b`, "i"), (name) => `the ${name}`) : asked;
  if (now.talk && /^(?:undo|take (?:that|it) back|revert)(?: (?:it|that|the last (?:one|change|thing)))?$/i.test(text)) return { kind: "undo" };
  if (now.talk && /^redo(?: (?:it|that))?$/i.test(text)) return { kind: "redo" };
  if (/^(?:what(?:'s| is)|list|show)(?: me)? (?:in|on|the (?:objects|things)|all the (?:objects|things))(?: (?:in|on))?(?: (?:the|this|my))?(?: (?:AR )?(?:project|scene|ar engine))?$/i.test(text) && (now.talk || /object|project|scene/i.test(text))) return { kind: "things" };
  const what = (phrase: string) => {
    const at = pointed(phrase, now);
    if (at === undefined) return null;
    const many = several(phrase, at, now);
    return { ...(at === "it" ? {} : { what: at }), ...(many ? { many } : {}) };
  };

  const moving = motionCommand(text, now, what);
  if (moving) return moving;

  let m = /^(?:how (?:big|large|tall|wide|high|long|deep|heavy) (?:is|are)|what(?:'s| is| are) the (?:size|dimensions|measurements|volume) of|what size (?:is|are)|measure) (.+)$/i.exec(text) ?? /^(what are its dimensions|its size|how big is it)$/i.exec(text);
  if (m) {
    const at = what(/its|how big/i.test(m[1]) ? "it" : m[1]);
    return at && now.things.length ? { kind: "size", ...at } : null;
  }
  m = /^(?:delete|remove|erase|get rid of|take (?:away|out)) (.+)$/i.exec(text);
  if (m) {
    const at = what(m[1]);
    if (at) return { kind: "remove", ...at };
    // "Remove the handle", "take away the books": a part of what is there.
    const part = m[1].replace(/^(?:the|its|all the) /i, "");
    return partOf(part, now) ? { kind: "change", change: { words: `no ${part}` } } : null;
  }
  m = /^(?:duplicate|copy|clone|make (?:a )?(?:copy|duplicate) of|make another(?: one)?(?: of)?) ?(.*)$/i.exec(text);
  if (m) {
    const at = what(m[1] || "it");
    return at ? { kind: "copy", ...at } : null;
  }
  m = new RegExp(`^(hide|show|unhide) ${TARGET}$`, "i").exec(text);
  if (m) {
    const at = what(m[2]);
    return at && (now.talk || Object.keys(at).length) ? { kind: "change", ...at, change: { hidden: /^hide/i.test(m[1]) } } : null;
  }
  m = new RegExp(`^(?:rename ${TARGET} (?:to|as)|(?:call|name) ${TARGET}) "?(.+?)"?$`, "i").exec(text);
  if (m && !/\bproject\b/i.test(m[1] ?? m[2])) {
    const at = what(m[1] ?? m[2]);
    return at ? { kind: "change", ...at, change: { name: capital(m[3].trim()) } } : null;
  }
  m = new RegExp(`^(?:move|shift|slide|push|raise|lift|lower) ${TARGET}(?: (?:by )?(${NUM})\\s*(${UNIT}))?(?: (?:by )?(?:to the |to |towards? (?:the )?)?(left|right|back(?:wards?)?|front|forwards?|up|down|upwards?|downwards?))?(?: (?:by )?(${NUM})\\s*(${UNIT}))?$`, "i").exec(text);
  if (m) {
    const at = what(m[1]);
    const way = (/^(?:raise|lift)/i.test(text) ? "up" : /^lower/i.test(text) ? "down" : (m[4] ?? "").toLowerCase().replace(/wards?$/, "").replace("front", "forward").replace(/^for$/, "forward")) as Way | "";
    const mm = m[2] ? toNumber(m[2]) * toMm(m[3]) : m[5] ? toNumber(m[5]) * toMm(m[6]) : 0;
    return at && way ? { kind: "change", ...at, change: { move: { way, mm } } } : null;
  }
  m = new RegExp(`^(?:rotate|turn|spin) ${TARGET}(?: (?:by )?(${NUM})\\s*(?:°|deg(?:rees?)?)?| (around|sideways))?(?: (?:to the )?(left|right|clockwise|counter-?clockwise))?$`, "i").exec(text);
  if (m) {
    const at = what(m[1]);
    const by = m[2] ? toNumber(m[2]) : m[3] ? (/around/i.test(m[3]) ? 180 : 90) : 90;
    return at ? { kind: "change", ...at, change: { turn: /left|^counter/i.test(m[4] ?? "") ? by : -by } } : null;
  }

  // "Make it …", "give the table 6 legs", "add 2 shelves", "change its height to 2 m", "paint it red".
  m = new RegExp(`^(?:make|paint|colou?r|turn|give|set|change|resize|scale|let)(?: (?:the )?(?:colou?r|size|material) of)? ${TARGET}(?:'s)? (?=\\S)(?:to )?(?:be |into )?(.+)$`, "i").exec(text) ?? ITS.exec(text) ?? /^(add |use |with )(.+)$/i.exec(text);
  if (!m) {
    // "Bigger", "red", "2 m tall": only right after we were at it.
    if (!now.talk || text.split(" ").length > 6 || !/^(?:(?:a (?:bit|little) |much |slightly |twice as )?(?:bigger|larger|smaller|taller|shorter|wider|narrower|deeper|longer)|in \w+|\d)/i.test(text)) return null;
    m = ["", "it", text] as unknown as RegExpExecArray;
  }
  const own = /^(?:change|set|make|increase|decrease|reduce) (?:its|the) $|^(?:add|use|with) $/i.test(m[1]);
  let at = own ? {} : what(m[1]);
  let said = m[2];
  if (!own) {
    // The whole of a name, when it goes on: "the chair 2" is Chair 2, not the chair with a 2 after it.
    const words = `${m[1]} ${m[2]}`.split(" ");
    for (let i = words.length - 1; i > m[1].split(" ").length; i--) {
      const name = words.slice(0, i).join(" ").replace(/^(?:the|my) /i, "").toLowerCase();
      const thing = now.things.find((t) => t.name.toLowerCase() === name);
      if (!thing) continue;
      [at, said] = [{ what: thing.name }, words.slice(i).join(" ")];
      break;
    }
  }
  if (!at && !own) {
    // "Make the table legs 4", "make the big table red": the longest start that names something.
    const all = `${m[1]} ${m[2]}`.split(" ");
    for (let i = all.length - 1; i > 0 && !at; i--) {
      at = what(all.slice(0, i).join(" "));
      if (at) said = all.slice(i).join(" ");
    }
    // "Set the width to 2 m": the one in hand's.
    const its = at ? null : ITS.exec(text);
    if (its) [at, said] = [{}, its[2]];
  }
  if (own) {
    // "Change the table to red", "make the chair taller": it names something after all.
    const all = said.split(" ");
    for (let i = all.length - 1; i > 0; i--) {
      const known = what(`the ${all.slice(0, i).join(" ")}`);
      if (known?.what) {
        at = known;
        said = all.slice(i).join(" ").replace(/^(?:to|be)\s+/i, "");
        break;
      }
    }
  }
  if (!at) return null;
  const target = (at as { what?: string }).what;
  const thing = target ? now.things.find((t) => t.name === target) : now.things[0];
  const recipe = RECIPES.find((r) => r.id === thing?.recipe);
  const grow = GROW.find(([re]) => re.test(said));
  if (grow && !/\d\s*(?:mm|cm|m|in|ft|feet|inch|met)/i.test(said)) {
    const [, dim, way] = grow;
    const pct = new RegExp(`(${NUM})\\s*(?:%|percent)`, "i").exec(said);
    const x = new RegExp(`(${NUM})\\s*(?:x|times)\\b`, "i").exec(said);
    const by = pct ? 1 + toNumber(pct[1]) / 100 : x ? toNumber(x[1]) : (FACTORS.find(([re]) => re.test(said))?.[1] ?? 1.3);
    const times = way > 0 ? Math.max(by, 1 / by) : Math.min(by, 1 / by);
    return { kind: "change", ...at, change: dim ? { grow: { dim, times } } : { times } };
  }
  const sizes = /^(twice|double|half|triple|three times)(?: (?:as (?:big|large)|(?:the|its) size))?$/i.exec(said);
  if (sizes) return { kind: "change", ...at, change: { times: FACTORS.find(([re]) => re.test(sizes[1]))![1] } };
  // "Add 2 shelves" is the shelf's; "add 2 chairs" is two chairs, read later as something to make.
  if (/^add /i.test(m[0]) && !partOf(said, now)) return null;
  if (recipe) {
    const read = readSettings(recipe, said.replace(/^to /i, ""));
    if (!read.left && (Object.keys(read.set).length || read.color || read.look || read.times)) return { kind: "change", ...at, change: { ...(Object.keys(read.set).length ? { words: said } : {}), ...(read.color ? { color: read.color } : {}), ...(read.look ? { look: read.look } : {}), ...(read.times ? { times: read.times } : {}) } };
    return null;
  }
  // Something with no numbers of its own: a file, a plan, what a model put together. Its colour, and its size over all.
  const read = readSettings(RECIPES[0], said);
  if (thing && !read.left && (read.color || read.look || read.times)) return { kind: "change", ...at, change: { ...(read.color ? { color: read.color } : {}), ...(read.look ? { look: read.look } : {}), ...(read.times ? { times: read.times } : {}) } };
  const size = new RegExp(`^(${NUM})\\s*(${UNIT}) (tall|high|wide|deep|long)$`, "i").exec(said);
  return thing && size ? { kind: "change", ...at, change: { words: said } } : null;
}

/** What is asked of how things move: "make the rocket spin", "add a bounce animation to it", "spin it faster", "stop the
 *  animation", "play it". */
function motionCommand(text: string, now: Here, what: (phrase: string) => { what?: string; many?: Many } | null): StudioCommand | null {
  if (!now.things.length) return null;
  if (/^(?:play|preview|start|run|show(?: me)?|replay)(?: (?:the|its|my|this))? animations?(?: again)?$/i.test(text) || (now.talk && /^(?:play|replay|animate) (?:it|this|that)(?: again)?$/i.test(text) && !/^animate/i.test(text))) return { kind: "play" };

  // Off again: "stop the animation", "stop spinning", "make the table stop", "remove the animation from the rocket".
  let m = /^(?:stop|remove|delete|clear|take off|get rid of|no more|turn off) (?:(?:the|its|all|all the|any|this|that)(?: [\w-]+)? )?animations?(?: (?:of|from|on|for) (.+))?$/i.exec(text);
  if (m) {
    const at = m[1] ? what(m[1]) : /\ball\b/i.test(text) ? { many: "all" as const } : {};
    return at && { kind: "still", ...at };
  }
  m = /^(?:stop|quit) (?:animating |moving )(.+)$/i.exec(text) ?? /^(?:make|let|have) (.+?) (?:stop(?: (?:moving|animating|it))?|(?:stand|stay|be) still|still)$/i.exec(text);
  const halted = m && what(m[1]);
  if (halted) return { kind: "still", ...halted };
  m = /^(?:stop|quit)(?: (it|them|this|that|the [\w' -]+?|my [\w' -]+?))?(?: from)? ([\w -]*ing(?: [\w ]+)?)$/i.exec(text) ?? /^(?:make|let|have) (.+?) stop ([\w -]+)$/i.exec(text);
  if (m) {
    const [at, does] = [m[1] ? what(m[1]) : {}, readMove(m[2])];
    if (at && does) return { kind: "still", ...at, move: does.move };
  }
  if (now.talk && /^stop (?:it|that|them|moving)$/i.test(text)) return { kind: "still", ...(/them/i.test(text) ? { many: "last" as const } : {}) };

  const pace = paceCommand(text, now, what);
  if (pace) return pace;

  // "Add a bounce animation to the robot", "give it a spin", "animate the table".
  m = /^(?:add|apply|put|give|use) (?:an? |the |some )?(.+?)(?: (?:animation|effect|motion))? (?:to|on) (.+)$/i.exec(text);
  if (m && /\b(?:animation|effect|motion)\b/i.test(text)) {
    const at = what(m[2]);
    const does = readMove(m[1]) ?? (/^(?:animation|motion|effect)$/i.test(m[1].trim()) ? { move: "spin" } : null);
    if (at && does) return { kind: "animate", ...at, do: does };
  }
  m = /^animate (.+?)$/i.exec(text);
  const only = m && what(m[1]);
  if (only) return { kind: "animate", ...only, do: { move: "spin" } };

  // "Make the rocket take off", "have them bounce twice", "give it a spin animation", "spin the gear slowly".
  m = /^(?:make|have|let|get|animate|give) (.+)$/i.exec(text);
  if (m) {
    const words = m[1].split(" ");
    for (let i = 1; i < words.length; i++) {
      const does = readMove(words.slice(i).join(" "));
      const at = does && what(words.slice(0, i).join(" "));
      if (at) return { kind: "animate", ...at, do: does };
    }
  }
  m = /^([\w-]+(?: (?:in|up|away|off|around))?) ((?:it|them|this|that|these|those|everything|the|my|all)\b.*)$/i.exec(text);
  if (m && /^(?:spin|rotate|turn|twirl|bounce|float|hover|levitate|shake|swing|wobble|rock|pulse|launch|bob|sway)\b/i.test(m[1])) {
    const words = m[2].split(" ");
    for (let i = words.length; i > 0; i--) {
      const at = what(words.slice(0, i).join(" "));
      const how = words.slice(i).join(" ");
      if (!at) continue;
      // "Rotate it 45 degrees" turns it, once and for all; "rotate it slowly" sets it turning.
      if (/^(?:rotate|turn)/i.test(m[1]) && !/\b(?:forever|over and over|non-?stop|loop|repeat|continuous(?:ly)?|constantly|endless(?:ly)?|slowly|quickly|fast|every|times|round and round)\b/i.test(how)) return null;
      const does = readMove(`${/^(?:rotate|turn)/i.test(m[1]) ? "spin" : m[1]} ${how}`);
      if (does?.degrees !== undefined && does.plays === undefined && does.speed === undefined) return null;
      if (does) return { kind: "animate", ...at, do: does };
    }
  }
  return null;
}

const RATE = new RegExp(String.raw`(?:^| )(?:(?:at |to )?(half|twice|double|triple|thrice|${COUNT} times|\d+(?:\.\d+)?x)(?: as (fast|quick|quickly|slow|slowly)|(?: the| its)?(?: usual| normal)? speed)|(?:(a (?:bit|little|lot)|much|way|even|twice|${COUNT} times|\d+(?:\.\d+)?x) )?(faster|quicker|slower|more (?:quickly|slowly)))$`, "i");
const rate = (word = "") => (/half/i.test(word) ? 0.5 : /twice|double/i.test(word) ? 2 : /triple|thrice/i.test(word) ? 3 : /bit|little/i.test(word) ? 1.25 : /much|way|lot/i.test(word) ? 2 : /^\d/.test(word) ? parseFloat(word) : /times$/i.test(word) ? toNumber(word.split(" ")[0]) : 1.6);
/** Faster or slower: "make it spin twice as fast", "spin faster", "slow the animation down a bit", "bounce it at half speed". */
function paceCommand(text: string, now: Here, what: (phrase: string) => { what?: string; many?: Many } | null): StudioCommand | null {
  let times: number;
  let who: string;
  const up = /^(speed|slow) (?:(?:up|down) (.+?)|(.+?) (?:up|down))(?: (a (?:bit|little|lot)|much|way))?$/i.exec(text);
  if (up) {
    times = rate(up[4]);
    if (/slow/i.test(up[1])) times = 1 / times;
    who = up[2] ?? up[3];
  } else {
    const m = RATE.exec(text);
    if (!m) return null;
    times = rate(m[1] ?? m[3]);
    if (/slow/i.test(m[2] ?? m[4] ?? "")) times = 1 / times;
    who = text.slice(0, m.index).replace(/^(?:make|let|have|get|set|run)(?: |$)/i, "");
  }
  if (!(times > 0) || times === 1) return null;
  // "Faster", "go faster", "the animation", "the animation of the table".
  if (/^(?:go|move|play)?$/i.test(who)) return now.talk ? { kind: "pace", times } : null;
  const all = /^(?:play )?(?:the |its |this |that )?(?:animations?|motion|movement)(?: (?:of|on) (.+))?$/i.exec(who);
  if (all) {
    const at = all[1] ? what(all[1]) : {};
    return at && { kind: "pace", ...at, times };
  }
  // Who and what it does, either way round: "the table spin", "it", "spin the table", "the spinning".
  const words = who.replace(/^(?:the|its) (?=\w+ing$)/i, "").split(" ");
  for (let i = 0; i <= words.length; i++) {
    const [one, two] = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    for (const [thing, does] of i === words.length ? [[one, two]] : [[one, two], [two, one]]) {
      if (!does && i < words.length) continue; // on its own last: "the table bounce" is the table too, loosely read
      const move = !does || /^(?:go|move|play|animate)$/i.test(does) ? undefined : /^(?:turn|rotate)$/i.test(does) ? "spin" : readMove(does)?.move;
      if (does && !move && !/^(?:go|move|play|animate)$/i.test(does)) continue;
      const at = thing ? what(thing) : now.talk ? {} : null;
      if (at) return { kind: "pace", ...at, ...(move ? { move } : {}), times };
    }
  }
  return null;
}

/** Whether a phrase is about a part the thing in hand has: "a handle", "2 more shelves". */
function partOf(phrase: string, now: Here): boolean {
  const recipe = RECIPES.find((r) => r.id === now.things[0]?.recipe);
  if (!recipe) return false;
  const read = readSettings(recipe, /^\d|^(?:an?|no|one|two|three|four|five|six)\b/i.test(phrase) ? phrase : `a ${phrase}`);
  return !read.left && Object.keys(read.set).some((id) => recipe.params.find((p) => p.id === id)?.is || recipe.params.find((p) => p.id === id)?.start === 0);
}

// ------------------------------------------------------------------ projects

function projectCommand(text: string, now: Here, on: boolean): StudioCommand | null {
  const ar = new RegExp(`\\b${PROJECT}\\b|\\bAR engine\\b`, "i").test(text);
  /** The project a phrase names: "my Kitchen AR project", "the kitchen project", "Kitchen". */
  const named = (phrase: string) => {
    const bare = phrase.replace(/^(?:the|my|this|that|our|current|an?)\s+/i, "").replace(/\s*(?:(?:AR|3d) )?(?:projects?|scenes?|experiences?)\s*$/i, "").replace(/^(?:(?:AR|3d) )?(?:projects?|scenes?|experiences?)\s*(?:called|named)?\s*/i, "").replace(/^"|"$/g, "").trim();
    return { bare, known: now.projects.find((p) => p.toLowerCase() === bare.toLowerCase()) };
  };

  let m = new RegExp(`^(?:(?:list|show|see|open|what are|which are)(?: me)?(?: all)?(?: of)? (?:my |the |our )?|(?:what|which|how many) )${PROJECT}(?: (?:do i have|are there|have i(?: got| made)?|i have))?$`, "i").exec(text);
  if (m && /s\b/i.test(/projects?|experiences?|scenes?/i.exec(m[0])![0])) return { kind: "projects" };

  m = new RegExp(`^${CREATED}(?: me)? (?:an? |another |the )?(?:new |empty |blank )*(?:(?:image|world|picture|room|surface)[- ]tracking )?(?:${PROJECT}|${on ? "projects?" : "(?!)"})\\b(.*)$`, "i").exec(text);
  if (m && !/\bopen (?:the|my)\b/i.test(text)) {
    const [name, after] = called(m[1] ?? "");
    const track = trackIn(text);
    // "… with a table and 4 chairs": what is in it from the start.
    const holds = /\bwith\s+(.+)$/i.exec(after.replace(/\b(?:image|world|picture)[- ]?tracking\b/gi, " "))?.[1] ?? /\b(?:of|for) (?:an? |my )(.+)$/i.exec(after)?.[1];
    const { asks, left, unit } = holds ? asksIn(holds, now) : { asks: [], left: [], unit: undefined };
    const about = /\b(?:for|about|of) (?!(?:me|us|myself|now)$)(?:an? |my |the )?(.+)$/i.exec(after)?.[1]?.trim();
    const project = { ...(name ? { name: capital(name) } : about && about.split(" ").length < 5 && !asks.length ? { name: capital(about) } : {}), ...(track ? { track } : {}) };
    return asks.length ? { kind: "make", asks, left, ...(unit ? { guessed: unit } : {}), project } : { kind: "project", act: "new", ...project };
  }

  m = /^(?:rename|call|name) (.+?) (?:to|as) "?(.+?)"?$/i.exec(text);
  if (m && (new RegExp(PROJECT, "i").test(m[1]) || (on && /\b(?:project|scene)\b/i.test(m[1])))) {
    const { bare, known } = named(m[1]);
    return { kind: "project", act: "rename", ...(known ? { name: known } : bare ? { name: bare } : {}), to: capital(m[2].trim()) };
  }

  m = /^(open|switch to|go to|load|show(?: me)?|delete|remove|erase|duplicate|copy|clone|publish) (.+)$/i.exec(text);
  if (m) {
    const { bare, known } = named(m[2]);
    const act = /^(?:delete|remove|erase)/i.test(m[1]) ? "delete" : /^(?:duplicate|copy|clone)/i.test(m[1]) ? "copy" : /^publish/i.test(m[1]) ? "publish" : "open";
    const says = /\b(?:project|scene|experience)s?\b/i.test(m[2]);
    // "Open the AR Engine" is the page, not a project; "open the project" without AR may be the one in the code editor.
    if (known && (says || (now.talk && act === "open"))) return { kind: "project", act, name: known };
    if (new RegExp(PROJECT, "i").test(m[2]) || (on && says)) return act === "open" && !bare ? { kind: "projects" } : { kind: "project", act, ...(bare ? { name: bare } : {}) };
    if (act === "publish" && on && /^(?:it|this|that)$/i.test(m[2])) return { kind: "project", act };
  }
  // "Put this project on my phone", "see the kitchen project in my room", "view it in AR".
  m = on || ar ? /^(?:view|see|show|open|put|place|try|look at|send|get|have)(?: me)?(?: (.+?))?(?: in AR| in (?:my|the|a) (?:room|space)| (?:on|to) (?:my|the) phone| in augmented reality)$/i.exec(text) : null;
  if (m) {
    const { bare, known } = named(m[1] ?? "it");
    const whole = /^(?:it|this|that|these|those|them|everything|all of it|(?:the|my|this|that) [\w-]+)$/i.test(m[1] ?? "it") || /\b(?:project|scene|model)$/i.test(m[1]);
    if (known || whole) return { kind: "project", act: "view", ...(known ? { name: known } : /\b(?:project|scene)$/i.test(m[1] ?? "") && bare ? { name: bare } : {}) };
  }
  if (on && /^(?:(?:give|show|get|make)(?: me)? )?(?:a |the )?(?:qr(?: code)?|link)(?: (?:for|to|of) (?:it|this|the project))?$/i.test(text)) return { kind: "project", act: "publish" };

  m = /^(?:export|download|save|convert|give me|get(?: me)?|turn)(?: (.+?))?(?: (?:as|to|in|into)(?: an?)?)? ?(?:an? )?\.?(stl|glb|gltf|svg|dxf|autocad|pdf)(?: file)?s?$/i.exec(text) ?? (/^(?:3d[- ]?print|print|prepare|export) (it|this|that|the .+?)(?: (?:for|in) 3d(?: printing)?)?$/i.exec(text) && /3d/i.test(text) ? (["", /^\S+ (?:it|this|that)/i.test(text) ? "it" : text.replace(/^(?:3d[- ]?)?\S+ /i, "").replace(/ for 3d.*$/i, ""), "stl"] as unknown as RegExpExecArray) : null);
  if (m && (on || ar || now.things.length)) {
    const phrase = (m[1] ?? "").replace(/^(?:the )?(?:blue ?print|drawing)(?: of)?\s*/i, "").replace(/\s*(?:as|to)$/i, "").replace(/^(?:the|this|my) (?:(?:AR|3d) )?(?:project|scene|model)$/i, "");
    const what = pointed(phrase, now);
    if (phrase && !what) return null;
    const as = m[2].toLowerCase();
    return { kind: "export", as: as === "gltf" ? "glb" : as === "autocad" ? "dxf" : as === "pdf" ? "svg" : (as as "stl"), ...(what && what !== "it" ? { what } : {}) };
  }
  m = /^(?:(?:show|draw|make|create|give|generate|see|view)(?: me)? )?(?:the |its |a )(?:blue ?print|technical drawing|engineering drawing|cad drawing)(?: (?:of|for) (.+))?$/i.exec(text);
  if (m && now.things.length) {
    const what = pointed(m[1] ?? "it", now);
    if (what) return { kind: "blueprint", ...(what !== "it" ? { what } : {}) };
  }
  return null;
}
