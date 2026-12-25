"use client";

// Looking at what was attached: opens each picture or video, asks the model that is good at what was asked (ask.ts), and
// puts the answer in words. What it does shows as it does it, as the steps of the reply.
import { readBlob } from "@/modules/workspace";
import { offlineMode, online } from "@/shared/net";
import type { Engine } from "@/shared/store";
import type { ThoughtStep } from "@/shared/thought";
import { clock, lookFor, sayCount, sayFound, sayMoments, sayThere, sayUnknown, wordless, type Look, type Moment } from "./ask";
import { ahead, eyesEngine, find, finderEngine, tell, waitingOn, type Told } from "./client";
import { open, sheet, spread, type Opened } from "./media";
import type { Frame } from "./models";
import { inWords, tally, type Thing } from "./objects";
import type { Shown } from "./shown";

export type Looked = { text: string; /** Each of them, with what was found in it: no moments when nothing was looked for or found. */ shown: Shown[]; steps: ThoughtStep[] };

const AT_ONCE = 6; // pictures looked at for one message
const TOGETHER = 4; // pictures seen in one look: past that it loses track of which is which
const SHORT = 20; // seconds: a video up to this is seen as one sheet of four moments, a longer one told moment by moment
const WORDS = { answer: 96, describe: 100, read: 200, moment: 40 }; // tokens it may write

const nameOf = (path: string) => path.split("/").pop() ?? path;
const within = (n: number, least: number, most: number) => Math.min(most, Math.max(least, Math.round(n)));
const none = (things: Thing[]) => things.length === 0;

/** What it wrote, ending on a whole sentence when it ran out of room. */
function tidy({ text, cut }: Told) {
  const said = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const whole = cut ? said.slice(0, Math.max(said.lastIndexOf(". "), said.lastIndexOf(".\n"), said.endsWith(".") ? said.length - 1 : -1) + 1) : said;
  return whole || said || "I couldn't make anything out in it.";
}

/**
 * Look at `paths` (pictures and videos) for `question`. `show` is told what is being done and what has been written so far.
 * Throws, in words that can be shown, when one can't be opened or the models can't load; and when `signal` stops it.
 */
export async function lookAt(paths: string[], question: string, { show, signal }: { show: (steps: ThoughtStep[], text?: string) => void; signal: AbortSignal }): Promise<Looked> {
  const look = lookFor(question);
  const steps: ThoughtStep[] = [];
  const doing: ThoughtStep[] = []; // what runs now: the two models work side by side
  let written = "";
  const draw = () => signal.aborted || show([...steps, ...doing], written);

  /** One model at work: its step says what it waits for while it loads, and then what came of it. */
  async function working<T>(engine: Engine, label: string, work: () => Promise<T>, done: (result: T) => Omit<ThoughtStep, "label">): Promise<T> {
    const step: ThoughtStep = { label, status: "active", kind: "read" };
    const say = () => {
      const wait = waitingOn(engine);
      step.description = wait ? `Getting ${engine.name} ready · ${wait}` : `${engine.name}, on this device`;
      draw();
    };
    doing.push(step);
    const offs = [engine.state.subscribe(say), ahead.subscribe(say)];
    say();
    try {
      const result = await work();
      steps.push({ label, kind: "read", ...done(result) });
      return result;
    } catch (err) {
      // Never downloaded, and now there is nowhere to get it from: say what would help, not what failed.
      if (engine.state.state.status !== "error" || online()) throw err;
      throw new Error(`What I see with isn't on this device yet. ${offlineMode() ? "Turn Offline mode off once" : "Connect to the internet once"} so it can download; after that I can look at pictures offline too.`);
    } finally {
      offs.forEach((off) => off());
      doing.splice(doing.indexOf(step), 1);
      draw();
    }
  }

  const speed = ({ firstMs, tokens, perSecond }: Told) => `First word in ${(firstMs / 1000).toFixed(1)} s · ${tokens} tokens at ${perSecond.toFixed(1)} tok/s · ${eyesEngine.name}, on this device`;
  /** SmolVLM2's words about `frames`, shown after `before` as they are written. */
  const ask = (label: string, frames: Frame[], words: string, most: number, { before = "", close = false } = {}) => {
    let so = "";
    const onToken = (text: string) => {
      so += text;
      written = `${before}${so.trimStart()}`;
      draw();
    };
    return working(eyesEngine, label, () => tell(frames, words, { most, close, signal, onToken }), (told) => ({ description: speed(told) })).then(tidy);
  };

  /** What is in it, of `names` or of everything known: a picture once, a video at a few moments. */
  const seek = (media: Opened, names: string[]) => {
    const times = media.kind === "video" ? spread(media.length, within(media.length / 2, 3, 8)) : [0];
    const label = names.length ? `Looked for ${names.length > 3 ? "them" : names.join(", ")}` : "Looked for things I know";
    return working(
      finderEngine,
      times.length > 1 ? `${label} at ${times.length} moments` : label,
      async () => {
        const moments: Moment[] = [];
        for (const at of times) {
          signal.throwIfAborted();
          const { things } = await find((await media.frames([at]))[0], signal);
          moments.push({ at, things: names.length ? things.filter((t) => names.includes(t.name)) : things });
        }
        return moments;
      },
      (moments) => {
        const sure = [...moments.flatMap((m) => m.things)].sort((a, b) => b.score - a.score);
        return { description: `${finderEngine.name}, on this device`, results: tally(sure).slice(0, 8).map(([name]) => `${name} ${Math.round(sure.find((t) => t.name === name)!.score * 100)}%`) };
      },
    );
  };

  /** All of it in words: a picture in one go, a short video as a sheet of four moments, a longer one moment by moment. */
  async function describe(media: Opened, before: string) {
    // Told to be brief, it says what happens in a video in a sentence, without it five and half of them made up. Of a picture it is
    // the other way round. One of several is looked at by itself, so it is asked about by itself: "what do these show?" of one picture made it ramble.
    const asked = paths.length > 1 ? wordless([media.kind]) : question;
    if (media.kind === "picture") return ask("Looked at it", await media.frames(), asked, WORDS.describe, { before });
    if (media.length <= SHORT) return ask("Watched four moments of it", [sheet(await media.frames(spread(media.length, 4)))], `${asked} Answer briefly.`, WORDS.describe, { before });
    const lines: string[] = [];
    for (const at of spread(media.length, within(media.length / 15, 3, 6))) {
      signal.throwIfAborted();
      const line = `- **${clock(at)}** `;
      lines.push(line + (await ask(`Looked at ${clock(at)}`, await media.frames([at]), "Describe this image in one short sentence.", WORDS.moment, { before: `${before}${[...lines, line].join("\n")}` })));
    }
    return lines.join("\n");
  }

  /** The answer for one picture or video by itself, and what was found in it. */
  async function answer(media: Opened, look: Look, before: string): Promise<{ text: string; moments: Moment[] }> {
    const video = media.kind === "video";
    if (look.kind === "tell") {
      if (!look.whole) {
        const text = video ? await ask("Watched four moments of it", [sheet(await media.frames(spread(media.length, 4)))], ON_SHEET(question), WORDS.answer, { before }) : await ask("Looked at it", await media.frames(), question, WORDS.answer, { before });
        return { text, moments: [] };
      }
      // Both at once. The words are the answer: what was found is said after them, and missed if that model couldn't.
      const [text, moments] = await Promise.all([describe(media, before), seek(media, []).catch((): Moment[] => [])]);
      const found = video ? sayMoments([], moments) : none(moments[0]?.things ?? []) ? "" : `I can make out ${inWords(moments[0].things)}.`;
      return { text: [text, found].filter(Boolean).join("\n\n"), moments };
    }
    if (look.kind === "read") {
      const frames = await media.frames(); // of a video, its middle
      const text = await ask("Read it up close", frames, look.whole ? READ_ALL : question, WORDS.read, { before, close: Math.max(frames[0].width, frames[0].height) > 512 });
      return { text: text.length > 60 || /\d/.test(text) ? `${text}\n\nI can misread small print and figures, so check it against the ${video ? "video" : "picture"}.` : text, moments: [] };
    }
    if (look.kind === "unknown" && look.counting) {
      const text = await ask("Counted by eye", video ? [sheet(await media.frames(spread(media.length, 4)))] : await media.frames(), question, WORDS.answer, { before });
      return { text: `${text}\n\nI counted ${look.what} by eye, so I may be off.`, moments: [] };
    }
    const names = look.kind === "unknown" ? [] : look.names;
    const moments = await seek(media, names);
    const things = moments.flatMap((m) => m.things);
    if (look.kind === "unknown") return { text: [sayUnknown(look.what), none(things) ? "" : `I outlined what I do know: ${video ? sayMoments([], moments) : `${inWords(things)}.`}`].filter(Boolean).join(" "), moments };
    if (video && !none(things)) return { text: look.kind === "there" ? `Yes. ${sayMoments(names, moments)}` : sayMoments(names, moments), moments };
    const say = { find: sayFound, count: sayCount, there: sayThere }[look.kind];
    return { text: say(names, things, media.kind), moments };
  }

  const all: { path: string; media: Opened }[] = [];
  try {
    for (const path of paths.slice(0, AT_ONCE)) {
      const blob = await readBlob(path);
      if (!blob) throw new Error(`${nameOf(path)} isn't in my files any more.`);
      const media = await open(blob, path);
      all.push({ path, media });
      steps.push({ label: `Opened ${nameOf(path)}`, description: [`${media.width} × ${media.height}`, media.length ? clock(media.length) : ""].filter(Boolean).join(" · "), kind: "read" });
      signal.throwIfAborted();
      draw();
    }
    const more = paths.length > AT_ONCE ? `\n\nI looked at the first ${AT_ONCE} of ${paths.length}.` : "";
    // A question about several pictures at once ("which one is older?") is asked of them together.
    if (look.kind === "tell" && !look.whole && all.length > 1 && all.length <= TOGETHER && all.every(({ media }) => media.kind === "picture")) {
      const frames = (await Promise.all(all.map(({ media }) => media.frames()))).flat();
      const text = await ask(`Looked at all ${all.length}`, frames, question, WORDS.answer);
      signal.throwIfAborted();
      return { text: text + more, shown: all.map(({ path, media }) => ({ path, kind: media.kind, width: media.width, height: media.height, moments: [] })), steps };
    }
    const texts: string[] = [];
    const shown: Shown[] = [];
    for (const { path, media } of all) {
      const label = all.length > 1 ? `**${nameOf(path)}**\n\n` : "";
      const { text, moments } = await answer(media, look, [...texts, label].join("\n\n").replace(/^\n+/, ""));
      signal.throwIfAborted();
      texts.push(label + text);
      shown.push({ path, kind: media.kind, width: media.width, height: media.height, moments: moments.filter((m) => m.things.length) });
    }
    return { text: texts.join("\n\n") + more, shown, steps };
  } finally {
    all.forEach(({ media }) => media.close());
  }
}

/** The words that made it write out what it reads. "Transcribe the text" and the like got a description of the page. */
const READ_ALL = "read the text";
/** The question, for a video seen as four moments on one sheet. */
const ON_SHEET = (question: string) => `These are four moments of one video, in order. ${question}`;

const described = new Map<string, Promise<string>>();
/** What a picture or a video shows, as text: for what reads only text (an agent, a skill, the language model). Looked at once. */
export function describe(path: string): Promise<string> {
  let text = described.get(path);
  if (!text) {
    text = lookAt([path], "Describe this image.", { show: () => undefined, signal: new AbortController().signal }).then((seen) => `(Not text: what I saw when I looked at it.)\n${seen.text}`);
    described.set(path, text);
    text.catch(() => described.delete(path));
  }
  return text;
}
