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
// The question is found inside what is said around it ("answer this: how many r …", "I wonder how many r's …"): read
// only at the start of a message, it missed those, and the model guessed 5 and then 6 r's in "strawberry".
// ponytail: a-z letters and the common phrasings. A target is one bare word, a quoted one, or named ("the word ...");
// "how many letters are in the alphabet" is the world's question, not a count of "alphabet", so it is left alone.
const Qc = `["“”‘’']`;
const LETTER = String.raw`(?:of )?(?:the )?(?:letters? )?${Qc}?(?<letter>[a-z])(?:['’]?s)?${Qc}?`;
const WHAT = "letters|characters|chars|words|vowels|consonants";
const TARGET = String.raw`(?<q>(?:the )?(?:words?|phrase|name|text|sentence|string) )?(?<target>.+?)`;
const END = String.raw`\s*[?.!]*$`;
const IN = String.raw`(?: (?:are|is))?(?: there)? (?:in|inside|within) `;
const HAVE = String.raw`(?:has|have|contains?|holds?|includes?)(?: in it)?`;
const ASKS: [string, RegExp][] = [
  ["letter", new RegExp(String.raw`^how many (?:times )?(?:(?:does|do|did|is|are) )?${LETTER}(?: (?:appear|appears|occur|occurs|show up|shows up|come up|comes up))*${IN}${TARGET}${END}`, "i")],
  ["letter", new RegExp(String.raw`^how many ${LETTER} (?:does|do) ${TARGET} ${HAVE}${END}`, "i")],
  // "How many r strawberry has", not "how many a person has": a and i are words of their own.
  ["letter", new RegExp(String.raw`^how many (?!(?:a|i) (?!(?:the )?words? ))${LETTER} ${TARGET} ${HAVE}${END}`, "i")],
  ["letter", new RegExp(String.raw`^in ${TARGET},? how many ${LETTER}(?: (?:are|is) there| do you see)?${END}`, "i")],
  ["letter", new RegExp(String.raw`^${TARGET} (?:has|have|contains?) how many ${LETTER}(?: in it)?${END}`, "i")],
  ["count", new RegExp(String.raw`^how many (?<what>${WHAT})${IN}${TARGET}${END}`, "i")],
  ["count", new RegExp(String.raw`^how many (?<what>${WHAT}) (?:does|do) ${TARGET} ${HAVE}${END}`, "i")],
  ["reverse", new RegExp(String.raw`^reverse ${TARGET}${END}`, "i")],
  ["reverse", new RegExp(String.raw`^(?:what is|what's|say|spell) ${TARGET} (?:spelled |spelt )?(?:backwards?|in reverse)${END}`, "i")],
  ["spell", new RegExp(String.raw`^spell ${TARGET}${END}`, "i")],
  ["palindrome", new RegExp(String.raw`^is ${TARGET} a palindrome${END}`, "i")],
];

/** What is said around a question and is no part of it: "hey, quick question:", "do you know", "answer this there:". */
const AROUND = new RegExp(
  String.raw`^(?:(?:hey|hi|hello|ok|okay|so|and|then|now|well|um|please|kindly|arcanus|sir|just|also|again|(?:a |one |another )?(?:quick |simple |easy )?(?:question|riddle|quiz)|` +
    String.raw`(?:can|could|would|will) you|do you (?:happen to )?know|(?:tell|let|show|remind) me(?: know)?|i(?:'m| am)? (?:wonder|wondering|want to know|need to know)|i(?:'d| would) like to know|(?:help me )?(?:find|figure|work) out|` +
    String.raw`(?:answer|solve|try)(?: me)?(?: (?:this|these|that|the|my|following|next|one|simple|question|riddle|problem|there|here|correctly|carefully|for me))*)(?:\s*[,:.!?–—-]+\s*|\s+|$))+`,
  "i",
);
/** Other ways to ask for a count: "the number of r in …", "count how many r …", "how much r in …". */
const COUNTING = /^(?:(?:what is|what's|give me|get|say|find|check) )?(?:the )?(?:(?:exact|total) )?(?:number|count|amount) of |^count (?:up )?(?:all )?(?:the )?(?:number of |how many )?|^how much (?=(?:the )?(?:letters? )?["“'‘]?[a-z](?:['’]?s)?["”'’]?\s)/i;
const AFTER = /(?:[\s,.!?]+(?:please|exactly|again|now|btw|by the way|in total|altogether|sir|arcanus|thanks|thank you))+[\s.!?]*$/i;
/** Said before a question, this makes it a text to work on and not something to answer: "translate this: how many …". */
const WORKED_ON = /\b(?:translate|write|rewrite|rephrase|paraphrase|repeat|type|say|send|post|search|google|correct|proofread|fix|summari[sz]e|explain|remind|note|remember|draft|compose|code|script|program|function)\b/i;

/** The question in a message, read a few ways: as it is, without what is around it, and its last sentence alone. */
function readings(input: string): string[] {
  const whole = input.trim().replace(/\s+/g, " ");
  const last = whole.match(/^(?<before>.{1,120}?(?:[.!?:]|\s[-–—])) (?<ask>[^.!?:]+(?:[.!?]+)?)$/)?.groups;
  const from = [whole, ...(last && !WORKED_ON.test(last.before) ? [last.ask] : [])];
  return from.flatMap((said) => {
    const core = said.replace(AROUND, "");
    return [core, core.replace(AFTER, "")].flatMap((text) => [text, text.replace(COUNTING, "how many ")]);
  });
}

// "How many letters in English" asks about the language, and "in alphabet" about the alphabet.
const NO_WORD = /^(?:alphabet|english|spanish|french|german|italian|portuguese|greek|latin|russian|hebrew|arabic|tagalog|filipino|cebuano|hawaiian|japanese|korean|chinese|hindi)$/i;

/** The words a question names side by side ("strawberry and in blueberry"), or the one it is about. */
const sideBySide = (raw: string, named: string) =>
  /["“”‘]|^'/.test(raw) || !/^(?:the )?words? $|^$/i.test(named) ? [raw] : raw.split(/\s*,\s*(?:and |or )?(?:in )?(?:the words? )?|\s+(?:and|or|&)\s+(?:in )?(?:the words? )?/i);

/** The text a question is about, or null when it isn't plainly one word, a quoted text, or a named one. */
function aboutText(raw: string, named: boolean, bare = true): string | null {
  const text = raw.replace(/^["“”‘’']+|["“”‘’']+$/g, "").trim();
  const quoted = /^["“‘'].+["”’']$/.test(raw);
  const alone = !/\s/.test(raw) && !/^(?:it|that|this|them|these|those|me|you)$/i.test(raw);
  return text && text.length <= 300 && (named || quoted || (bare && alone)) ? text : null;
}

/** "how many r in strawberry", "how many words are in 'a b c'", "reverse hello", "spell cat", "is level a palindrome":
 *  the exact answer, with its working so it can be checked, or null when the message isn't one of these. */
export function textAnswer(input: string): { reply: string; result: string } | null {
  for (const said of new Set(readings(input))) {
    for (const [kind, re] of ASKS) {
      const m = said.match(re);
      if (!m) continue;
      const named = m.groups!.q ?? "";
      const targets = kind === "letter" || kind === "count" ? sideBySide(m.groups!.target.trim(), named) : [m.groups!.target.trim()];
      // Named once for all of them ("the words cat and dog"); of several, each is one word, or it isn't a list of words.
      const texts = targets.map((raw) => aboutText(raw, !!named && targets.length === 1, kind !== "count" || (m.groups!.what.toLowerCase() !== "words" && !NO_WORD.test(raw))));
      if (!texts.every((t) => t !== null)) continue;
      const answers = texts.map((t) => answerFor(kind, m, t));
      return { reply: answers.map((a) => a.reply).join(" "), result: answers.map((a) => a.result).join(", ") };
    }
  }
  // Said in no order known here ("if I spell strawberry, how many r's will I write"), but it asks how many, names one letter
  // and only one word, and is about letters: there is nothing else it can mean.
  const letters = WORKED_ON.test(input.replace(AROUND, "").split(/\s/)[0]) || !/\b(?:how (?:many|often)|number of|amount of)\b/i.test(input) || !/\b(?:word|letters?|spell(?:ed|ing|s)?|spelt)\b/i.test(input) ? [] : [...new Set([...input.matchAll(A_LETTER)].map((m) => (m[1] ?? m[2] ?? m[3]).toLowerCase()))];
  const words = letters.length === 1 ? wordsMeant(input) : [];
  return words.length === 1 ? textAnswer(`how many ${letters[0]} in the word "${words[0]}"`) : null;
}
/** A letter named as one: "r's", "'r'", "the letter r", or alone, which "a" and "I" never are. */
const A_LETTER = /(?<![\p{L}'’])(?:letter )?["'“‘]?(?:([a-z])(?=['’]s\b|["'”’])|(?<=letter )([a-z])\b|([b-hj-z])s?(?![\p{L}'’-]))/giu;

/** The answer about one text, `t`, to the question `m` of this kind. */
function answerFor(kind: string, m: RegExpMatchArray, t: string): { reply: string; result: string } {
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

const HOW_MANY = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const TOLD = String.raw`(?:(?:exactly|only|just|about|a total of) )?(?<n>\d{1,3}|${HOW_MANY.join("|")}|zero|once|twice)`;
// "a" and "i" are words too, so a bare one is a letter only as "a's", 'a' or "the letter a". "3 b vitamins" are no letters.
const ONE = String.raw`(?:(?:the )?(?:letter (?<l1>[a-z])|letters (?<l5>[b-hj-z]))(?:['’]s)?|["'“‘](?<l2>[a-z])["'”’]|(?<l3>[a-z])['’]s|(?<l4>[b-hj-z])s?(?=\s*(?:$|[.,;:!?)–—-]|(?:in|and|or|so|because|appears?|occurs?|shows|is)\b)))(?![a-z'’])["'”’]?`;
const WORD = String.raw`(?:the )?(?:word |name )?["'“‘]?(?<word>[a-z]{2,40})["'”’]?`;
/** How a count of letters is said: "strawberry contains 5 R's", "there are 5 r's in strawberry", "the letter r appears 5 times in …". */
const COUNTED = [
  new RegExp(String.raw`\b${WORD},? (?:has|have|contains?|includes?|is spelled with) ${TOLD} ${ONE}`, "gi"),
  new RegExp(String.raw`\bthere (?:are|is) ${TOLD} ${ONE} in ${WORD}`, "gi"),
  new RegExp(String.raw`${ONE} (?:appears?|occurs?|shows up|is used|is found) ${TOLD}(?: times?)? in ${WORD}`, "gi"),
];

/** The exact line in place of a sentence that miscounts a word's letters, or "" when it counts none, or counts well. */
function miscount(sentence: string): string {
  const plain = sentence.replace(/[*_`]/g, "").replace(/\s+/g, " ");
  for (const re of COUNTED) {
    for (const { groups: g } of plain.matchAll(re)) {
      const letter = (g!.l1 ?? g!.l5 ?? g!.l2 ?? g!.l3 ?? g!.l4).toLowerCase(), n = g!.n.toLowerCase();
      const said = /\d/.test(n) ? Number(n) : n === "zero" ? 0 : n === "once" ? 1 : n === "twice" ? 2 : HOW_MANY.indexOf(n);
      const right = [...g!.word.toLowerCase()].filter((c) => c === letter).length;
      if (said !== right) return textAnswer(`how many ${letter} in the word "${g!.word}"`)?.reply ?? "";
    }
  }
  return "";
}

/**
 * What a language model wrote, with every wrong count of letters put right. It can't see letters, so whichever way it was
 * asked, what it says of them is counted here before it is said (chat), and a wrong one said before isn't read back to it.
 */
export function recounted(text: string): string {
  if (/```/.test(text)) return text.trim();
  const said = new Set<string>();
  return text
    .split(/(?<=[.!?…]["”’*]*)(?=\s)/)
    .map((sentence) => {
      const right = miscount(sentence);
      if (!right) return sentence;
      if (said.has(right)) return ""; // the same slip twice is put right once
      said.add(right);
      return `${sentence.match(/^\s*/)![0]}${right}`;
    })
    .join("")
    .trim();
}

const OF_LETTERS = /\b(?:how (?:many|much|often)|number of|amount of|more than|count)\b[^?]*(?:\bletters?\b|\bvowels?\b|\bconsonants?\b|["'“‘][a-z]["'”’]|\b[a-z]['’]s\b|\b[b-hj-z]s?\b)|\b(?:first|second|third|last|middle|same|double) letters?\b|\bletters? ["'“‘]?[a-z]\b|\b(?:spelled|spelling|spelt)\b|\b(?:letters|vowels|consonants) (?:in|of|are)\b/i;
const COMMON = new Set("about after again answer appear appears before between come comes conversation correct create does each find first following from give have here know last letter letters many message middle more much number often please question same second show some spell spelled spelling spelt tell than that their them then there these they third this those times type vowel vowels consonant consonants want what when where which will with word words would write your double used using into inside contain contains occur occurs amount count exactly".split(" "));

/**
 * The words a question about letters may mean, each spelled out and counted, for the model to read with it: a question
 * textAnswer() can't read by itself ("if I spell strawberry, how many r's will I write") is then answered from its letters
 * and not from tokens. "" for any other message.
 */
export function spelledOut(text: string): string {
  if (text.length > 300 || !OF_LETTERS.test(text)) return "";
  return wordsMeant(text)
    .slice(0, 3)
    .map((word) => {
      const tally = [...new Set(word)].map((c) => `${c} ${[...word].filter((x) => x === c).length}`).join(", ");
      return `"${word}" is spelled ${[...word].join("-")}: ${[...word].length} letters (${tally}).`;
    })
    .join("\n");
}

/** The words a question about letters may mean: those in quotes, else those that aren't part of the asking. */
function wordsMeant(text: string): string[] {
  const quoted = [...text.matchAll(/["“‘]([\p{L}]{2,40})["”’]|(?<!\p{L})'(\p{L}{2,40})'/gu)].map((m) => m[1] ?? m[2]);
  const words = quoted.length ? quoted : (text.match(/\p{L}+(?:['’]\p{L}+)?/gu) ?? []).filter((w) => /^\p{L}{4,40}$/u.test(w) && !COMMON.has(w.toLowerCase()));
  return [...new Set(words.map((w) => w.toLowerCase()))];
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
