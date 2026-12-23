// The planner's own words, spelled right: "mark my claendar and remin me tommorow". Its rules (command.ts) read exact
// words, so one slipped letter sent a reminder to the language model, which can't keep one. Pure, for Node.
// Not Occipital, which reads letters for the router's vote: tried on these, it missed "remin" and took "greeting" for "meeting".

const WORDS = ["remind", "reminder", "calendar", "schedule", "appointment", "meeting", "tomorrow", "tonight", "planner", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
/** Long enough, or slipped often enough, for two wrong letters to still be the word: "tommorow", "wendsday". */
const HARD = new Set(["calendar", "schedule", "appointment", "tomorrow", "wednesday"]);
const SHORT: Record<string, string> = { tmrw: "tomorrow", tmr: "tomorrow", tmw: "tomorrow", tonite: "tonight", appt: "appointment", mtg: "meeting", sched: "schedule", pls: "please", plz: "please" };
/** Words of their own, one or two letters from one of those. */
const OWN = /^(?:remand|rewind|remainder|melting|planned|planter|planer|planet|sundry|sundae|calendly)$/;

/** Letters put in, left out, changed or swapped with the next one, to get from `a` to `b`. */
function slips(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i && j ? 0 : i + j)));
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** `text` with the planner's words spelled right. What is in quotes is a name, and stays. */
export const spelled = (text: string) =>
  text.replace(/["“][^"”]*["”]|\p{L}{3,}/gu, (word) => {
    const w = word.toLowerCase();
    if (/^["“]/.test(word) || OWN.test(w) || WORDS.some((x) => w.includes(x))) return word; // "reminders", "reschedule"
    const meant =
      SHORT[w] ??
      // Five letters are too few to tell a day from a name ("Frida"): only "remin" is read that short.
      WORDS.find((x) => (w.length > 5 || (w.length === 5 && x === "remind")) && Math.abs(w.length - x.length) < 3 && slips(w, x) <= (HARD.has(x) && w.length > 6 ? 2 : 1));
    return meant ? (word[0] === w[0] ? meant : meant[0].toUpperCase() + meant.slice(1)) : word;
  });
