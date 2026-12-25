// What a thing is asked to do, in words: "spin", "bounce twice", "float slowly", "take off after 2 seconds". command.ts finds
// who is meant; this reads the rest. Pure.
// eslint-disable-next-line no-restricted-imports -- Node runs command.check.ts and can't resolve "@/"; motion.ts is pure
import { moveBy, MOVES } from "../../shared/motion.ts";

export type Doing = {
  move: string;
  plays?: number;
  /** Times its usual speed. */
  speed?: number;
  /** Seconds one play takes, and before it starts. */
  length?: number;
  at?: number;
  /** How far, in mm, or how far round, in degrees. */
  mm?: number;
  degrees?: number;
};

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const N = String.raw`(\d+(?:\.\d+)?|an?|one|two|three|four|five|six|seven|eight|nine|ten)`;
const number = (word: string) => NUMBERS[word.toLowerCase()] ?? Number(word);
const SECONDS = String.raw`(?:s|secs?|seconds?)\b`;
const UNITS: [RegExp, number][] = [[/^(?:mm|milli)/i, 1], [/^(?:cm|centi)/i, 10], [/^m/i, 1000], [/^in/i, 25.4], [/^f/i, 304.8]];

/** Every way of saying a move, the longest first, so "slide in" isn't "slide" and "go up and down" isn't "go up". Without
 *  their "the", which is taken out of what was said too. */
const SAID = MOVES.flatMap((m) => split(m.words.replace(/\(\?:the \)\?|\bthe /g, "")).map((w) => ({ id: m.id, re: new RegExp(`^(?:${w})$`, "i"), long: w.length }))).sort((a, b) => b.long - a.long);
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

/** The move a phrase names and how it is to be done, or null: it isn't one. */
export function readMove(phrase: string): Doing | null {
  let left = ` ${phrase.toLowerCase()} `;
  const doing: Partial<Doing> = {};
  const take = (re: RegExp, read: (m: RegExpExecArray) => void) => {
    const m = re.exec(left);
    if (!m) return;
    read(m);
    left = `${left.slice(0, m.index)} ${left.slice(m.index + m[0].length)}`;
  };
  take(new RegExp(String.raw`\b(?:after|in|starting (?:after|at)|wait(?:ing)?(?: for)?) ${N} ${SECONDS}`), (m) => (doing.at = number(m[1])));
  take(new RegExp(String.raw`\b(?:once )?(?:every|in|over|taking|per) ${N} ${SECONDS}`), (m) => (doing.length = number(m[1])));
  take(new RegExp(String.raw`\bfor ${N} ${SECONDS}`), (m) => (doing.length ??= number(m[1])));
  take(/\b(?:forever|for ever|over and over(?: again)?|non-?stop|(?:in|on) (?:a )?(?:loop|repeat)|continuous(?:ly)?|constantly|endless(?:ly)?|all the time|always)\b/, () => (doing.plays = 0));
  take(new RegExp(String.raw`\b(once|twice|thrice|${N} times)\b`), (m) => (doing.plays = m[1] === "once" ? 1 : m[1] === "twice" ? 2 : m[1] === "thrice" ? 3 : number(m[2])));
  take(/\b(very |really |super )?(fast(?:er)?|quick(?:ly|er)?|slow(?:ly|er)?|gently)\b/, (m) => (doing.speed = (/^(?:fast|quick)/.test(m[2]) ? 2 : 0.5) ** (m[1] ? 1.6 : 1)));
  take(/\b(?:by )?(\d+(?:\.\d+)?) ?(?:°|deg(?:rees?)?)/, (m) => (doing.degrees = Number(m[1])));
  take(/\b(?:by )?(\d+(?:\.\d+)?) ?(mm|millimet\w+|cm|centimet\w+|met(?:er|re)s?|m|inch(?:es)?|in|feet|foot|ft)\b(?: (?:high|up|far|away))?/, (m) => (doing.mm = Number(m[1]) * UNITS.find(([re]) => re.test(m[2]))![1]));
  const said = left.replace(/\b(?:an?|the|to|and|please|again|its?|with|animations?|effect|motion|then|start|begin|smoothly|nicely|round and round)\b/g, (w) => (w === "and" ? "and" : " ")).replace(/[,.]/g, " ").replace(/\s+/g, " ").trim().replace(/^and | and$/g, "");
  // "It spins", "that takes off", "which goes up and down": the word as it is asked for.
  const forms = [said, said.replace(/^(\w+)s\b/, "$1"), said.replace(/^(\w+)es\b/, "$1"), said.replace(/^(\w+)ies\b/, "$1y")];
  const found = SAID.find(({ re }) => forms.some((form) => re.test(form))) ?? (/\bround and round\b/i.test(phrase) && !said ? { id: "spin" } : undefined);
  if (!found) return null;
  if (doing.degrees !== undefined && moveBy(found.id)!.unit !== "°") return null;
  return { move: found.id, ...doing };
}

/** "Spins", "takes off": what it does now. */
const DOES: Record<string, string> = { spin: "spins", float: "floats up and down", bounce: "bounces", pulse: "pulses", sway: "looks around", swing: "swings", circle: "goes round in a circle", patrol: "goes back and forth", shake: "shakes", grow: "grows in", drop: "drops in", slide: "slides in", raise: "rises up", whirl: "whirls in", shrink: "shrinks away", launch: "takes off", exit: "slides away" };
const DO: Record<string, string> = { sway: "look around", circle: "go round in a circle", patrol: "go back and forth", float: "float up and down", grow: "grow in", drop: "drop in", slide: "slide in", raise: "rise up", whirl: "whirl in", shrink: "shrink away", launch: "take off", exit: "slide away" };
export const sayDoes = (move: string, many = false) => (many ? (DO[move] ?? move) : (DOES[move] ?? move));
