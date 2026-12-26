// Turning written replies into speech: what to say, and where a streamed reply can start speaking. Pure functions,
// so text.check.ts runs them in Node.

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]*[^\s<>"')\].,!?;:]/gi;
/** What a link is called aloud: its site ("wikipedia" for https://en.wikipedia.org/wiki/X), never its characters. */
const siteName = (url: string) => {
  const labels = url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split(/[/?#:]/)[0].split(".");
  return labels.length > 1 ? labels[labels.length - 2] : labels[0];
};

// A file or folder on this computer ("C:\Users\me\Desktop\Next\notes\migrations"): said by its name, never by its folders.
// A segment may hold spaces ("Microsoft VS Code"), but not a comma, a colon, a bracket or a full stop that ends a sentence.
const SEGMENT = String.raw`(?:[^\\/\n<>"|?*,;:()[\]{}.]|\.(?!\s|$))+`;
const WIN_PATH = new RegExp(String.raw`(?<![\p{L}\d])[A-Za-z]:\\${SEGMENT}(?:[\\/]${SEGMENT})*`, "gu");
const FILE_EXT = /\.(?:md|txt|pdf|docx?|xlsx?|pptx?|csv|json|ya?ml|xml|html?|css|[jt]sx?|py|png|jpe?g|gif|svg|webp|mp[34]|wav|zip|log|lnk|exe|msi)$/i;
/** What a path is called aloud: its last name, with the extension and the underscores and dashes a person doesn't say. */
const nameOfPath = (path: string) => {
  const last = (path.split(/[\\/]/).pop() ?? "").replace(FILE_EXT, "");
  return last.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || "that folder";
};
const pathsSaid = (text: string) => text.replace(WIN_PATH, (path) => nameOfPath(path));

// A sum ("12 * 4 = 48") in words: the marks would be dropped or skipped. Only beside an equals sign, where "-" is surely minus.
const SIGNS: Record<string, string> = { "*": "times", "×": "times", "/": "divided by", "÷": "divided by", "+": "plus", "-": "minus", "^": "to the power of", "=": "equals" };
const sums = (text: string) => (/\d\)* = -?\d/.test(text) ? text.replace(/(?<=[\d)%]) ([*×/÷+^=-]) (?=[\d(-])/g, (_, sign: string) => ` ${SIGNS[sign]} `) : text);

// A time of day as people say it: "10:00 PM" is "10 PM", 10:05 is "10 oh 5", 12:00 AM is "midnight". Left with its colon,
// the voice stops at it and reads what follows as a number of its own: "ten, zero zero".
const HOUR = String.raw`([01]?\d|2[0-3])`;
const MINUTES = String.raw`(?::([0-5]\d))`;
const HALF = String.raw`\s?([apAP])(?:\.\s?[mM]\.(?=\s+\p{Ll}|[,;:!?)])|\.?\s?[mM]\b)`; // the last dot of "3 p.m. today" ends no sentence
const ALONE = String.raw`(?<![\p{L}\d:.,/$-])`; // not the end of a date, an amount or a longer count
/** A time with its AM or PM, and one it runs to: read together, so nothing is put in words twice. */
const TIME = new RegExp(`${ALONE}${HOUR}${MINUTES}?(?:${HALF})?(?:(\\s*[-–—]\\s*| (?:to|until|till|and) )${HOUR}${MINUTES}?${HALF})?`, "gu");
const BARE = new RegExp(`${ALONE}${HOUR}${MINUTES}(?![\\d:]|\\.\\d)`, "gu");

const digits = (hour: number, minutes = "00") => (minutes === "00" ? `${hour}` : `${hour} ${minutes.replace(/^0/, "oh ")}`);
const timeOf = (hour: string, minutes: string | undefined, half: string) => {
  const h = Number(hour) % 12;
  if (!h && (minutes ?? "00") === "00") return /a/i.test(half) ? "midnight" : "noon";
  return `${digits(h || 12, minutes)} ${half.toUpperCase()}M`;
};

/** Every time in `text` in the words a person would use. */
const times = (text: string) =>
  text
    .replace(TIME, (as, h1: string, m1?: string, half1?: string, between?: string, h2?: string, m2?: string, half2?: string) => {
      if (!between) return half1 ? timeOf(h1, m1, half1) : as;
      const last = timeOf(h2!, m2, half2!);
      if (!m1 && !half1 && /\s/.test(between)) return `${h1}${between}${last}`; // "December 12 - 10 PM", "20 to 10 PM"
      const first = timeOf(h1, m1, half1 ?? half2!);
      // "10:00 PM to 11:00 PM" says its half of the day once: "10 to 11 PM".
      const once = !half1 || (half1.toLowerCase() === half2!.toLowerCase() && / [AP]M$/.test(last));
      return `${once ? first.replace(/ [AP]M$/, "") : first}${/[-–—]/.test(between) ? " to " : between}${last}`;
    })
    // With no AM or PM it is a 24-hour clock, or a length, a score or a verse: "15 30" is right for each of them.
    .replace(/(?<=\d:\d\d)\s*[-–—]\s*(?=\d{1,2}:\d\d)/g, " to ")
    .replace(BARE, (_, hour: string, minutes: string) => {
      const h = Number(hour);
      if (hour === "00") return timeOf(hour, minutes, "a");
      return minutes !== "00" ? digits(h, minutes) : h > 12 ? timeOf(hour, minutes, "p") : `${h} o'clock`;
    });

/**
 * Text as it should be spoken: markdown marks dropped, times in words, and links never read out character by character.
 * A link that only shows where something is ("Opened it in your browser: https://…", or a link on its own) is left
 * unsaid; one inside a sentence is called by its site's name.
 */
export function forSpeech(text: string): string {
  const said = sums(pathsSaid(text))
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<\/?(?:b|strong|i|em|u|s|del|strike|code|br|p|div|span|sup|sub|mark|small|font)\b[^>]*>|\[\d{1,2}\](?!\()/gi, " ")
    .replace(/\s*\[([^\]\s]+)\]\(https?:\/\/(?:www\.)?\1(?![\w.-])[^)\s]*\)/gi, "") // the site a line is from: a mark to look at
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(new RegExp(`(^|:)\\s*(?:${LINK.source})[.!?]*\\s*$`, "i"), (_, colon: string) => (colon ? "." : ""))
    .replace(LINK, siteName)
    .replace(/(?<=[\p{L}\d])_+(?=[\p{L}\d])/gu, " ") // "lendy_notes" is two words, not "lendynotes"
    .replace(/[*_#`>~|]/g, "");
  return times(said).replace(/\s+/g, " ").trim();
}

/**
 * Split streamed text into finished sentences and the unfinished rest, so speech can start before the reply ends.
 * A sentence still being written past `long` characters is cut at its last comma, semicolon or colon, so a long
 * sentence starts speaking without waiting for its full stop.
 */
export function takeSentences(buffer: string, long = 80): { sentences: string[]; rest: string } {
  const parts = buffer.split(/(?<=[.!?…])(?<!\b[ap]\.m\.)\s+|(?<=\b[ap]\.m\.)\s+(?=\p{Lu})|\n+/u); // "3 p.m. today" goes on
  let rest = parts.pop() ?? "";
  if (rest.length > long) {
    const cut = Math.max(rest.lastIndexOf(", "), rest.lastIndexOf("; "), rest.lastIndexOf(": "));
    if (cut > 0) {
      parts.push(rest.slice(0, cut + 1));
      rest = rest.slice(cut + 2);
    }
  }
  return { sentences: parts.map((s) => s.trim()).filter(Boolean), rest };
}

/** The words to say from a note or a tool result: the first sentence, kept short enough to speak at once. */
export function spokenLine(text: string) {
  // Not cut after an initial or a title: "Ferdinand Marcos, Jr. (b. 1957) is …" was quoted as "Ferdinand Marcos, Jr."
  const sentence = text.split(/(?<=[.!?])(?<!\b(?:\p{L}|Jr|Sr|Mr|Mrs|Ms|Dr|St|Prof|Gen|Sen|vs|etc|No)\.)\s/u)[0]?.trim() ?? "";
  const line = (sentence || text).replace(/\s+/g, " ").trim();
  return line.length > 220 ? `${line.slice(0, 217)}…` : line;
}

/** `text` without a sentence cut off at the end (a reply stopped at its token cap); whole if it has no full stop yet. */
export const wholeSentences = (text: string) => text.match(/^[\s\S]*[.!?…]/)?.[0] ?? text;

// Asking for quiet, and nothing else: the whole of what was said, so "stop the timer" and "cancel my order" stay requests.
const STOP =
  /^(?:(?:ok|okay|hey|please|no|arcanus)\s+)*(?:(?:stop|cancel|enough|quiet|hush|silence|shush|abort|never ?mind)(?:\s+(?:stop|it|that|now|talking|speaking))*|that(?:'s| is) enough|be quiet|shut up|stop stop stop)(?:\s+(?:please|now|arcanus))*$/;

/** Whether `heard` only asks Arcanus to stop. It is obeyed, never answered. (The idea is Freefall's, MIT.) */
export const isStop = (heard: string) => STOP.test(heard.toLowerCase().replace(/’/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim());

/** Whether words heard while Arcanus was speaking are mostly its own: the microphone picking up the speaker. */
export function isEcho(heard: string, said: string): boolean {
  const words = (s: string) => s.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const pool = new Set(words(said));
  const w = words(heard);
  return w.length >= 2 && w.filter((x) => pool.has(x)).length / w.length >= 0.7;
}
