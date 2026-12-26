// Several things asked for in one message: "what time is it, and open the world map", "create a new conversation and answer
// this there: how many r in strawberry?". Each is what a message of its own would be, so each takes its own route, in the
// order it was said (chat/conversation.ts runs them). Pure, so tasks.check.ts runs it in Node.
//
// Strict on purpose. One request read as two is worse than two read as one, and "and" is mostly inside a request: "go to
// youtube and search asmr", "remind me to buy milk and call Ana", "write a story where they open the door and run". So a
// message is cut only where what follows is a whole request by itself, what came before can't be going on, and a tool of
// mine is needed for one of them (or they are listed, or all questions): what is only written, one reply can hold.
import { FORECAST, ROUTES, stepsIn } from "./routes.ts"; // with its extension, for Node
// eslint-disable-next-line no-restricted-imports -- Node runs tasks.check.ts and can't resolve "@/"; command.ts is pure
import { plannerCommand } from "../planner/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: web/navigate.ts is pure
import { commandTool } from "../web/navigate.ts";
// eslint-disable-next-line no-restricted-imports -- as above: device/command.ts is pure
import { deviceCommand } from "../device/command.ts";

export type Task = {
  /** What is asked, as a message of its own. "" only with `apart`: a conversation to open, and nothing to say in it yet. */
  text: string;
  /** It goes on from the one before it: "then …". */
  after?: true;
  /** In a new conversation, opened for it, with its name when one was said. */
  apart?: { name: string };
};

/** More characters than this is something pasted, not a list of requests. */
const LONG = 800;
/** Tasks from one message, at most. */
const MOST = 8;

const POLITE = /^(?:(?:please|kindly|hey|hi|ok|okay|arcanus|can you|could you|would you|will you|i want you to|i need you to|i(?:'d| would) like you to|go ahead and|and|then|next|also|finally|lastly|after that|afterwards|first|now)[,\s]+)+/i;
const asked = (text: string) => text.replace(POLITE, "").trim();
const bare = (s: string) => s.trim().replace(/^["“'‘]+|["”'’]+$/g, "").trim();
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ------------------------------------------------------------------ a new conversation

const TALK = "(?:conversation|chat|thread)";
const NEW = "(?:new|fresh|separate|different|another|blank)";
const IN_ONE = String.raw`in\s+an?(?:other)?\s+(?:${NEW}\s+)?`;
/** A name or a subject: up to what ends its clause. */
const WORDS = String.raw`(?:(?!\b(?:and|then)\b)[^,.;:!?\n]){1,60}`;
/** "Create a new conversation", "start a new chat called Recipes", with what ends it. Not "a new chat app", nor "make conversation". */
const OPEN = new RegExp(
  String.raw`^(?:(?:create|start|open|make|begin|add|launch|give me)\s+(?:me\s+)?(?:(?:an?|the|one)\s+)?(?:${NEW}\s+)+${TALK}|(?:create|start)\s+another\s+${TALK}|create\s+(?:an?\s+)?${TALK}|${NEW}\s+${TALK})` +
    String.raw`(?:\s+(?:for me|please|with you|here))*(?:\s*,?\s*(?:called|named|titled)\s+(?<name>["“'][^"”']{1,60}["”']|${WORDS}))?(?:\s+(?:about|on|for)\s+(?<about>${WORDS}))?` +
    String.raw`(?:\s*[.!?]*\s*$|\s*[,.;:!\n]+\s*|\s+(?=(?:and|then|where|in which)\b))`,
  "i",
);
const THERE = String.raw`(?:there|in there|(?:in|inside|within)\s+(?:it|that|this|(?:that|this|the)\s+(?:(?:new|same)\s+)?(?:one|${TALK})))`;
const ASKS = "(?:what|who|whose|which|when|where|why|how|is|are|do|does|did|can)";
/** What only says that something is to be asked there: "and answer this question there:", "and in it,". */
const SAID_THERE = new RegExp(
  String.raw`^(?:(?:and|then|also|please|where|in which|you|can you|${THERE})[,:\s]+)*` +
    String.raw`(?:(?:answer|ask|solve|reply to|respond to|send|say|do|handle)\b(?:\s+(?:me|yourself|you))?(?:\s+(?:(?:this|the|my|these|following|next)\s+)*(?:question|message|one|prompt|task|request|problem|thing)s?|\s+(?:this|these|the following))?` +
    String.raw`(?:\s+${THERE})?(?:\s+for me)?(?:\s*[:,–—-]+\s*|\s+(?=${ASKS}\b|["“])))?`,
  "i",
);
const LAST_THERE = new RegExp(String.raw`\s+${THERE}(?=\s*[.!?]*$)`, "i");

/** One request, with the conversation it is for said around it. */
const APART = [
  // "In a new conversation, …", "answer this in a new conversation: …"
  new RegExp(String.raw`^(?:(?:answer|ask|do|solve)\s+(?:(?:this|the|my|following)\s+)*(?:question|one)?\s*)?${IN_ONE}${TALK}\s*[,:]?\s+(?<rest>\S[^]*)$`, "i"),
  // "… Answer it in a new conversation."
  new RegExp(String.raw`^(?<rest>[^]*?\S)[\s,.;]+(?:(?:and|then|please)\s+)*(?:answer|reply(?:\s+to)?|respond(?:\s+to)?|do|put|solve)\s+(?:(?:it|this|that|them)\s+)?${IN_ONE}${TALK}\s*[.!]*$`, "i"),
  // "Tell me a joke in a new conversation."
  new RegExp(String.raw`^(?<rest>(?:tell|show|give|teach|write|explain|describe|answer)\s[^]*\S)\s+${IN_ONE}conversation\s*[.!]*$`, "i"),
];

/** What is to be said in the new conversation, without the words that only say so. */
function saidThere(rest: string): string {
  let text = rest.trim().replace(SAID_THERE, "").trim();
  // "Write a poem there", not "how many people are there", nor a longer text that ends so.
  if (!/[:\n]/.test(text) && !new RegExp(`^${ASKS}\\b`, "i").test(text)) text = text.replace(LAST_THERE, "").trim();
  return /^["“][^"”]*["”][.!?]*$/.test(text) ? bare(text.replace(/[.!?]+$/, "")) : text;
}

/** The new conversation a clause opens, and where the words for it end. Null: it opens none. */
function opens(clause: string): { name: string; about: string; end: number } | null {
  const polite = clause.match(POLITE)?.[0].length ?? 0;
  const m = clause.slice(polite).match(OPEN);
  return m && { name: upper(bare(m.groups!.name ?? m.groups!.about ?? "")), about: m.groups!.about?.trim() ?? "", end: polite + m[0].length };
}

// ------------------------------------------------------------------ what is a request by itself

/** The tool of mine that is surely asked for. */
const claimed = (text: string) => ROUTES.find((r) => r.claim?.(text))?.route ?? (FORECAST.test(text) ? "web" : /\w\s+what (?:time|day|date) it is\b/i.test(text) ? "time" : undefined);

const AUX = "(?:is|are|was|were|am|do|does|did|can|could|will|would|should|has|have)";
const OWN = "(?:i|you|he|she|it|they|we|this|that|these|those|the|an?|my|your|his|her|their|its|our)";
/** Asked, not told: "what is …", not "what he did". */
const QUESTION = new RegExp(
  String.raw`^(?:(?:what|who|whom|whose|where|when|why|how|which)\s+${AUX}\b|(?:what|who|where|when|how)(?:['’]s|['’]re|s)\s|how\s+(?:many|much|far|long|old|tall|big|often|fast)\s+(?!${OWN}\b)\S|(?:what|which|whose)\s+(?:(?!${OWN}\b)[\w'-]+\s+){1,3}?${AUX}\b)`,
  "i",
);
const YES_NO = new RegExp(String.raw`^${AUX}\s+(?:${OWN}|there|any\w*|\p{L}+)\s[^]*\?\s*$`, "iu");
/** Said to me, and never a part of what someone else is to do or of a text: "tell me", "show me". */
const TO_ME = /^(?:tell|show|give|teach|read|sing|find|get)\s+me\s+(?!(?:it|that|this|them|more|so|when|if|once)\b)\S+/i;
/** Work for the language model, by the verb it starts with. */
const WORK = /^(?:write|draft|compose|explain|describe|translate|summari[sz]e|list|name|suggest|recommend|define|compare|research|brainstorm|outline|solve|calculate|compute|convert|count|spell|review|analy[sz]e)\s+(?!(?:it|this|that|them|these|those|down)\b)\S+/i;

/** It leans on what was said before it: "summarize it", "what is its population". Not "what time is it". */
function leans(text: string): boolean {
  const own = text
    .replace(/\b(?:what|which)\s+(?:time|day|date|month|year)(?:\s+of the week)?\s+(?:is\s+it|it\s+is)\b|\bhow\s+(?:hot|cold|late|warm)\s+is\s+it\b|\b(?:is|will|does)\s+it(?:\s+be|\s+going to)?\s+(?=(?:rain|snow|hot|cold|sunny|windy|cloudy|warm|storm))/gi, " ")
    .replace(/\b(?:this|that)\s+(?=(?:morning|afternoon|evening|week|weekend|month|year|computer|device|pc)\b)/gi, " ");
  return (
    /\b(?:it|its|them|their|theirs|they|he|him|his|she|hers|these|those|the same|the (?:above|former|latter|result|answer|reply))\b/i.test(own) ||
    /^\S+\s+(?:me\s+)?(?:this|that)\b|\b(?:this|that|there|her|both|one)\s*[.!?]*$/i.test(own.replace(/\b(?:are|is) there\s*[.!?]*$/i, ""))
  );
}

/** A planner command short of what it is about: "mark my calendar", "remind me an hour before". It belongs to what was told. */
function beside(text: string): boolean {
  if (/^(?:mark|block)\s+(?:my|the|your)\s+\S+$|^save the date$|^remind me\b.*\b(?:before(?:hand)?|early|earlier|ahead|later)[.!?]*$/i.test(text)) return true;
  const c = plannerCommand(text);
  return c?.kind === "answer" || c?.kind === "unclear" || (c?.kind === "event" && !c.title) || (c?.kind === "remind" && !c.what);
}

type Kind = "tool" | "me" | "question" | "work";
/** What kind of request `text` is, taken alone, or null when it isn't a whole one. */
function request(text: string): Kind | null {
  const said = asked(text).replace(/^(?:i(?:'d| would) like to know|i want to know|do you know|let me know)\s+/i, "");
  if (!said || leans(said) || beside(said)) return null;
  const route = claimed(said);
  if (route && !/^https?:/i.test(said)) return "tool"; // a link alone is what was said before it is about
  if (QUESTION.test(said) || YES_NO.test(said)) return "question";
  return TO_ME.test(said) ? "me" : WORK.test(said) ? "work" : null;
}

const BROAD = new Set(["web", "device", "make", "studio", "script"]);
/** Surely said to me, whatever came before it: a question, "tell me …", or what only I have ("open the world map"). */
const forMe = (text: string, kind: Kind) => kind === "me" || kind === "question" || (kind === "tool" && !BROAD.has(claimed(asked(text)) ?? "web"));

/** Whether what follows "and" can still be the same request: `all`, whatever it is; `how` ("how do I open a file and …")
 *  and `most`, unless it is surely said to me. */
function takes(text: string): "all" | "how" | "most" | "" {
  const said = asked(text);
  const planned = plannerCommand(said)?.kind;
  if (planned === "job" || /^(?:type|say)\b/i.test(said)) return "all"; // "every day at 8 search the news and tell me the top one"
  if (planned === "remind" || planned === "note" || planned === "task" || planned === "draft" || planned === "agent" || planned === "branch") return "most";
  if (/^(?:why|how|what|where|when|who|which|can|could|should|would|is|are|do|does)\b[^]*\b(?:do|does|did|can|could|should|would|to|will)\b/i.test(said)) return "how";
  if (/\b(?:how (?:to|do|can)|instructions|steps (?:to|for))\b/i.test(said)) return "how";
  if (/^(?:tell|show|teach)\s+me\s+(?:how|what|why|when|where|about|that)\b|^(?:send|remember|make sure|imagine|pretend|act)\b/i.test(said)) return "most";
  if (/^\S+\s+(?:me\s+)?an?\s+(?:new\s+)?(?:folder|file)\b/i.test(said)) return "";
  return /^(?:write|draft|compose|explain|describe|translate|summari[sz]e|outline|create|make|build|generate|develop|code|plan|design|teach|research|compare|review|analy[sz]e|list)\b/i.test(said) ? "most" : "";
}

/** Whether two requests side by side are one that I do in one go: "open notepad and type hello", "go to youtube and search asmr". */
function together(first: string, both: string, next: string): boolean {
  if (deviceCommand(both)?.kind === "write") return true; // "open Notepad and write a shopping list"
  const [a, b] = [claimed(asked(first)), claimed(asked(next))];
  if ((a === "device" || a === "web") && (b === "device" || b === "web") && stepsIn(both)) return true;
  const call = a === "web" && /^(?:search|look\s*up|find)\b/i.test(next.trim()) ? commandTool(asked(both)) : null;
  return call?.name === "open_browser" && !!call.arguments.query && /^\S+$/.test(call.arguments.site ?? "");
}

const A_THING = /^an?\s+(?:new\s+)?(?:folder|file|task|reminder|meeting|appointment|event|note|board|artifact)\s+(?:named|called|to|for|with|about|that|saying|at|on)\b/i;
/** The verb said once for both: "a file named todo.txt" after "create a folder named Notes", "what time it is" after "tell me
 *  a joke". What is asked with it put back, or "". */
function shared(first: string, next: string): string {
  const said = next.trim();
  const verb = A_THING.test(said) ? /^(?:create|make|add|set|schedule)\b/i : /^(?:what|who|where|when|how)\b/i.test(said) ? /^(?:tell|show)\s+me\b/i : null;
  const whole = verb ? `${asked(first).match(verb)?.[0] ?? ""} ${said}`.trim() : "";
  return whole !== said && request(whole) === "tool" ? whole : "";
}

// ------------------------------------------------------------------ cutting a message

const HIDE = "\uE000";
/** `text` with what is quoted, code and links blanked out, each as long as it was: nothing in them is a request. */
const plain = (text: string) => text.replace(/```[^]*?(?:```|$)|"[^"\n]*"|“[^”\n]*”|(?<=^|\s)'[^'\n]+'(?=$|[\s,.;:!?])|https?:\/\/\S*[^\s.,;:!?]/g, (hidden) => HIDE.repeat(hidden.length));

const ITEM = String.raw`(?:\d{1,2}[.)]|[-*•])\s+`;
const CUT = new RegExp(
  String.raw`(?:\s*\n\s*|[.!?]+\s+|\s*;\s*)(?:${ITEM})?(?:(?:and|then|also|next|finally|lastly|after that|afterwards)[,\s]+)*` +
    String.raw`|[,\s]+(?:and\s+)?(?:then|after that|afterwards|finally|lastly)[,\s]+|\s*,\s+(?:and\s+)?(?:also\s+)?|\s+(?:and|plus|&)\s+(?:also\s+)?`,
  "gi",
);
const FIRST_ITEM = new RegExp(String.raw`^\s*${ITEM}(?=\S)`);
/** "Do these:", before a list. */
const HEADER = /^[^\n:]{0,80}\b(?:these|following|things|tasks|questions|to-?dos?)\b[^\n:]{0,40}:\s*/i;
const HAIL = /^(?:(?:hey|hi|hello|ok|okay)\b[\s,!]*)?(?:arcanus\b[\s,.!:]*)?/i;

/** How strongly a cut parts what is beside it: 3 a sentence or a line, 2 "then", 1 only "and" or a comma. */
const strength = (cut: string) => (/[.!?;\n]/.test(cut) ? 3 : /\b(?:then|after that|afterwards|finally|lastly)\b/i.test(cut) ? 2 : 1);
const goesOn = (cut: string) => /\b(?:then|after that|afterwards|next)\b/i.test(cut);

/** `from` and `to`: where it is in the message. `cut`: what parts it from the one before. */
type Piece = { text: string; from: number; to: number; cut: string; kind: Kind | null };

/** The requests in `input`, in order, or null when it asks for one thing (or for what can't be told from one). */
export function tasksIn(input: string): Task[] | null {
  let text = input.trim().replace(HAIL, "");
  for (const form of APART) {
    const rest = asked(text).match(form)?.groups?.rest;
    if (rest) return [{ text: rest.trim(), apart: { name: "" } }];
  }

  const header = text.match(HEADER)?.[0] ?? "";
  const listed = FIRST_ITEM.test(text.slice(header.length));
  if (listed) text = text.slice(header.length).replace(FIRST_ITEM, "").replace(/\s+(?=\d{1,2}[.)]\s+\S)/g, "\n");

  const hidden = plain(text);
  const pieces: Piece[] = [];
  const apart: Task[] = [];
  let open: { name: string; about: string; from: number } | null = null;
  const close = (to: number) => {
    if (!open) return;
    const said = saidThere(text.slice(open.from, to));
    // "Start a new chat about cooking and give me a recipe": what it is about is said with it, as nothing else there says it.
    apart.push({ text: said && open.about ? `About ${open.about}: ${said}` : said, apart: { name: open.name } });
  };

  let from = 0, cut = "";
  for (const m of [...hidden.matchAll(CUT), null]) {
    const at = m ? m.index : text.length;
    if (at < from) continue; // inside the words that opened a conversation
    const last = pieces.at(-1);
    const hold = last ? takes(last.text) : "", force = strength(cut);
    const given = !!last && /:\s/.test(hidden.slice(last.from, last.to)); // "translate this: …" has the rest for its text

    // Everything after "create a new conversation" is said there, until another one is opened.
    const talk = opens(text.slice(from));
    if (talk) {
      const mine = /conversation/i.test(text.slice(from, from + talk.end)); // my word for it: a chat is also an app's
      // "How do I open WhatsApp and start a new chat", "open whatsapp and start a new chat": theirs.
      const theirs = !!last && !open && (given || (hold === "all" || hold === "how" ? force < 3 : hold === "most" ? force < 2 && !mine : !mine && ["web", "device"].includes(claimed(asked(last.text)) ?? "")));
      if (!theirs) {
        close(from - cut.length);
        from += talk.end;
        open = { name: talk.name, about: talk.about, from };
        if (m && at < from) continue; // where its words end is a cut as well
      }
    }

    if (!open) {
      const end = at + (m?.[0].match(/^[.!?]+/)?.[0].length ?? 0); // its own "?" is part of it
      let own = text.slice(from, end), kind = request(own);
      const whole = last && !kind ? shared(last.text, own) : "";
      if (whole) [own, kind] = [whole, "tool"];
      const parted = (listed && cut.includes("\n")) || !!whole || !hold || force === 3 || (hold !== "all" && !!kind && forMe(own, kind));
      if (!last || (kind && last.kind && !given && parted && !together(last.text, text.slice(last.from, end), own))) pieces.push({ text: own, from, to: end, cut, kind });
      else {
        [last.to, last.text] = [end, text.slice(last.from, end)];
        // What opens a message without asking for anything ("I live in Digos.") goes with the first thing asked.
        if (!last.kind && force === 3) last.kind = kind;
      }
    }
    if (m) [from, cut] = [at + m[0].length, m[0]];
  }
  close(text.length);

  const asks = pieces.filter((p) => p.text.trim()).map((p, i) => ({ kind: p.kind, task: { text: p.text.trim(), ...(i && goesOn(p.cut) ? { after: true } : {}) } as Task }));
  if (apart.length) {
    // Said before it without asking for anything: a few words are a greeting, more is about what is asked there.
    const about = asks.filter((a) => !a.kind && a.task.text.split(/\s+/).length > 3).map((a) => a.task.text.replace(/(?<![.!?])$/, "."));
    if (apart[0].text && about.length) apart[0].text = `${about.join(" ")} ${apart[0].text}`;
    return [...asks.filter((a) => a.kind).map((a) => a.task), ...apart].slice(0, MOST);
  }
  if (asks.length < 2 || asks.length > MOST || (text.length > LONG && !listed) || asks.some((a) => !a.kind)) return null;
  const sure = listed || asks.some((a) => a.kind === "tool") || asks.every((a) => a.kind === "question") || asks.slice(1).every((a) => a.task.after);
  return sure ? asks.map((a) => a.task) : null;
}
