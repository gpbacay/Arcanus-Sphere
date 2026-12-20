// Tools Arcanus runs itself, without the language model. Pure functions: no imports, so tools.check.ts runs them in Node.

const ARITHMETIC = /[\d.()\s+\-*/%^]+/g;

const N = String.raw`(-?\d+(?:\.\d+)?)`;

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const NUMBER_WORD = [...UNITS, ...TENS, "hundred", "thousand"].join("|");
// A run of number words. "and" joins only after hundred or thousand: "three hundred and five" is one number, "twenty and nineteen" is two.
const NUMBER_WORDS = new RegExp(String.raw`\b(?:${NUMBER_WORD})(?:(?:[\s-]+|(?<=hundred|thousand)\s+and\s+)(?:${NUMBER_WORD}))*\b`, "gi");

/**
 * Numbers written as words, in digits: "twelve" -> "12", "twenty-one" -> "21", "three hundred and five" -> "305".
 * A speech model writes numbers this way, so a sum said aloud ("twelve times seven") has no digits in it.
 * ponytail: whole numbers under a million, and digits read out one by one ("one two three") come out added up.
 */
export function numerals(text: string): string {
  return text.replace(NUMBER_WORDS, (run) => {
    let total = 0;
    let part = 0;
    for (const word of run.toLowerCase().split(/[\s-]+/)) {
      const unit = UNITS.indexOf(word);
      const ten = TENS.indexOf(word);
      if (unit >= 0) part += unit;
      else if (ten >= 0) part += (ten + 2) * 10;
      else if (word === "hundred") part = (part || 1) * 100;
      else if (word === "thousand") {
        total += (part || 1) * 1000;
        part = 0;
      }
    }
    return String(total + part);
  });
}

/**
 * Arithmetic said in words, written as symbols: "multiply 6 by 7" -> "6 * 7", "2 to the power of 8" -> "2 ^ 8".
 * ponytail: the common phrasings only. ARC 1 was measured for this and mixed up operations, so it stays rules.
 */
export function spoken(text: string): string {
  return numerals(text)
    .replace(new RegExp(String.raw`\bmultiply\s+${N}\s+(?:by|and|with)\s+${N}`, "gi"), "$1 * $2")
    .replace(new RegExp(String.raw`\bdivide\s+${N}\s+by\s+${N}`, "gi"), "$1 / $2")
    .replace(new RegExp(String.raw`\badd\s+${N}\s+(?:and|to|plus)\s+${N}`, "gi"), "$1 + $2")
    .replace(new RegExp(String.raw`\bsubtract\s+${N}\s+from\s+${N}`, "gi"), "$2 - $1")
    .replace(new RegExp(String.raw`${N}\s*(?:%|percent)\s+of\s+${N}`, "gi"), "$1 / 100 * $2")
    .replace(/\bto the power of\b|\braised to\b/gi, "^")
    .replace(/\bsquared\b/gi, "^ 2")
    .replace(/\b(?:times|multiplied by|x)\b(?=\s*-?\d)/gi, "*")
    .replace(/\b(?:divided by|over)\b(?=\s*-?\d)/gi, "/")
    .replace(/\bplus\b(?=\s*-?\d)/gi, "+")
    .replace(/\bminus\b(?=\s*-?\d)/gi, "-");
}

/** The longest arithmetic expression in `text`, in symbols or words ("what's (3+4)*2?" -> "(3+4)*2"), or null. */
export function findExpression(text: string): string | null {
  const found = (spoken(text).match(ARITHMETIC) ?? [])
    .map((s) => s.trim())
    .filter((s) => /\d/.test(s) && /\d\s*[+\-*/%^]\s*[\d(]/.test(s));
  return found.sort((a, b) => b.length - a.length)[0] ?? null;
}

/** Evaluate + - * / % ^ and parentheses. Anything else is refused before it reaches Function(). */
export function calculate(expression: string): string {
  const cleaned = expression.replace(/\s+/g, "");
  if (!/^[\d+\-*/%^().]+$/.test(cleaned)) return "Error: only digits and + - * / % ^ ( ) are allowed.";
  try {
    const value: unknown = Function(`"use strict"; return (${cleaned.replace(/\^/g, "**")});`)();
    if (typeof value !== "number" || !Number.isFinite(value)) return "Error: that has no finite answer.";
    return String(Number(value.toPrecision(12)));
  } catch {
    return "Error: that expression doesn't parse.";
  }
}

// ------------------------------------------------------------------ letters and words
// A language model reads tokens, not letters: "strawberry" reaches it as two or three chunks, so "how many r" is a
// guess, wrong for every size Arcanus runs. Counted here instead, exactly, like a sum.
// ponytail: a-z letters and the common phrasings. A target is one bare word, a quoted one, or named ("the word ...");
// "how many letters are in the alphabet" is the world's question, not a count of "alphabet", so it is left alone.
const Qc = `["“”‘’']`;
const LETTER = String.raw`(?:the )?(?:letters? )?${Qc}?(?<letter>[a-z])(?:['’]?s)?${Qc}?`;
const WHAT = "letters|characters|chars|words|vowels|consonants";
const TARGET = String.raw`(?<q>(?:the )?(?:word|phrase|name|text|sentence|string) )?(?<target>.+?)`;
const END = String.raw`\s*[?.!]*$`;
const IN = String.raw`(?: (?:are|is))?(?: there)? (?:in|inside|within) `;
const HAVE = String.raw`(?:have|contain|contains|hold|include)`;
const ASKS: [string, RegExp][] = [
  ["letter", new RegExp(String.raw`^(?:how many (?:times )?(?:(?:does|do|did|is|are) )?|count (?:the )?(?:number of )?)${LETTER}(?: (?:appear|appears|occur|occurs|show up|shows up|come up|comes up))*${IN}${TARGET}${END}`, "i")],
  ["letter", new RegExp(String.raw`^how many ${LETTER} (?:does|do) ${TARGET} ${HAVE}${END}`, "i")],
  ["count", new RegExp(String.raw`^how many (?<what>${WHAT})${IN}${TARGET}${END}`, "i")],
  ["count", new RegExp(String.raw`^how many (?<what>${WHAT}) (?:does|do) ${TARGET} ${HAVE}${END}`, "i")],
  ["reverse", new RegExp(String.raw`^reverse ${TARGET}${END}`, "i")],
  ["reverse", new RegExp(String.raw`^(?:what is|what's|say|spell) ${TARGET} (?:spelled |spelt )?(?:backwards?|in reverse)${END}`, "i")],
  ["spell", new RegExp(String.raw`^spell ${TARGET}${END}`, "i")],
  ["palindrome", new RegExp(String.raw`^is ${TARGET} a palindrome${END}`, "i")],
];

/** The text a question is about, or null when it isn't plainly one word, a quoted text, or a named one. */
function aboutText(m: RegExpMatchArray, bare = true): string | null {
  const raw = m.groups!.target.trim();
  const text = raw.replace(/^["“”‘’']+|["“”‘’']+$/g, "").trim();
  const quoted = /^["“‘'].+["”’']$/.test(raw);
  const alone = !/\s/.test(raw) && !/^(?:it|that|this|them|these|those|me|you)$/i.test(raw);
  return text && text.length <= 300 && (m.groups!.q || quoted || (bare && alone)) ? text : null;
}

/** "how many r in strawberry", "how many words are in 'a b c'", "reverse hello", "spell cat", "is level a palindrome":
 *  the exact answer, with its working so it can be checked, or null when the message isn't one of these. */
export function textAnswer(input: string): { reply: string; result: string } | null {
  const said = input.trim().replace(/^(?:(?:hey|hi|ok|okay|so)[,\s]+)?(?:(?:please|can you|could you|tell me) )+/i, "");
  for (const [kind, re] of ASKS) {
    const m = said.match(re);
    const t = m && aboutText(m, kind !== "count" || m.groups!.what !== "words");
    if (!m || !t) continue;
    const shown = `"${t.length > 60 ? `${t.slice(0, 57)}…` : t}"`;
    const dashed = (word: string, mark = "") => [...word].map((c) => (c.toLowerCase() === mark ? c.toUpperCase() : mark ? c.toLowerCase() : c)).join("-");
    const spelled = (mark = "") => t.split(/\s+/).map((w) => dashed(w, mark)).join("  ");
    if (kind === "letter") {
      const letter = m.groups!.letter.toLowerCase();
      const n = [...t].filter((c) => c.toLowerCase() === letter).length;
      const count = n === 1 ? `is 1 ${letter}` : `are ${n || "no"} ${letter}'s`;
      return { reply: `There ${count} in ${shown}${t.length <= 40 ? `: ${spelled(letter)}` : ""}.`, result: `${letter} × ${n}` };
    }
    if (kind === "count") {
      const what = m.groups!.what.toLowerCase().replace(/^chars$/, "characters");
      const letters = [...t].filter((c) => /\p{L}/u.test(c));
      const vowels = letters.filter((c) => /[aeiou]/i.test(c)).length;
      const n = { letters: letters.length, characters: [...t.replace(/\s/g, "")].length, words: t.split(/\s+/).length, vowels, consonants: letters.length - vowels }[what]!;
      return { reply: `${shown} has ${n} ${n === 1 ? what.slice(0, -1) : what}.`, result: `${what} × ${n}` };
    }
    if (kind === "spell") return { reply: `${shown} is spelled ${spelled()}.`, result: spelled() };
    const backwards = [...t].reverse().join("");
    if (kind === "reverse") return { reply: `${shown} backwards is "${backwards}".`, result: backwards };
    const plain = (s: string) => [...s.toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join("");
    const yes = plain(t) !== "" && plain(t) === [...plain(t)].reverse().join("");
    return { reply: yes ? `Yes, ${shown} reads the same backwards.` : `No, ${shown} backwards is "${backwards}".`, result: yes ? "palindrome" : "not a palindrome" };
  }
  return null;
}

/** The IANA zone named after `city`("new york" -> "America/New_York"), or null. Only cities zones are named for. */
export function zoneFor(city: string): string | null {
  const want = city.trim().toLowerCase().replace(/\s+/g, "_");
  if (!want) return null;
  return Intl.supportedValuesOf("timeZone").find((zone) => zone.toLowerCase().split("/").at(-1) === want) ?? null;
}

/**
 * What to say to a question about now: the part of the clock it asks for, and nothing else. Null when it asks for
 * neither a time nor a date ("will it rain in Tokyo tomorrow" drew the clock's votes by its words). Said as it is,
 * like a sum: SmolLM2 took 3 to 10 s to copy the time out of these facts, and the clock is already right.
 */
export function clockLine(text: string, now: { time: string; date: string }, place = ""): string | null {
  const time = /\b(?:time|hour|clock|o'clock)\b/i.test(text);
  const date = /\b(?:day|date|month|year|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(text) || (!time && /\btoday\b/i.test(text));
  if (!time && !date) return null;
  const at = place ? ` in ${place}` : "";
  return time && date ? `It's ${now.time}${at}, ${now.date}.` : `It's ${time ? now.time : now.date}${at}.`;
}

/** The current clock, in `zone`, an IANA zone named in `text` ("time in Asia/Tokyo"), or the device's own.
 *  Returns time, date and zone as separate facts so the language model can answer only what was asked. */
export function tellTime(text: string, now = new Date(), zone?: string | null): { zone: string; text: string; time: string; date: string } {
  const named = zone ?? text.match(/\b[A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?\b/)?.[0];
  for (const zone of [named, undefined]) {
    try {
      const opts = { timeZone: zone };
      const time = now.toLocaleTimeString(undefined, { ...opts, timeStyle: "short" });
      const date = now.toLocaleDateString(undefined, { ...opts, dateStyle: "full" });
      const shown = now.toLocaleString(undefined, { ...opts, dateStyle: "full", timeStyle: "short" });
      return { zone: zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, text: shown, time, date };
    } catch {
      /* unknown zone: fall back to the device's */
    }
  }
  const iso = now.toISOString();
  return { zone: "UTC", text: iso, time: iso.slice(11, 16), date: iso.slice(0, 10) };
}
