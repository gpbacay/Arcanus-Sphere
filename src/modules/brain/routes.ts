// The routes a message can take, and how one is chosen. Pure (no browser, no models), so routing.check.ts measures
// routing in Node. skills.ts adds what each route does.
//
// Hippocampus (remembered example phrasings) with Occipital (letter matching, for typos) decides. ARC 1 is not in
// the vote: measured on held-out messages it routed 43% right alone, and mixing it in made Hippocampus worse (70% to
// 68%). It reads arguments instead (skills.ts), where it is reliable. Re-measure with routing.check.ts before
// putting a retrained ARC 1 back into the vote.
//
// Also measured and left out, on set 3 (written before it was tried):
// - ARC 1 embeddings as Hippocampus's model (nearest seeds by meaning): routing up 1 to 3 messages on some sets, down
//   on others, and chat messages wrongly answered as questions about Arcanus went from 3 of 37 to 11-15.
// - Occipital tuned (minCoverage .15, weight .7): +5 on sets 1 and 2, 0 on set 3, so fitted to sets 1 and 2.
//   Occipital at its defaults is within one message of no Occipital at all, typos included; it stays because it is
//   cheap and is what lets a misspelled seed word still count.
import { Hippocampus, type Neighbor } from "gpbacay-arcane/hippocampus";
import { Occipital } from "gpbacay-arcane/occipital";
import { findExpression, numerals, spoken, textAnswer } from "./tools.ts"; // with its extension, so Node runs routing.check.ts
import { pastAsked } from "./context.ts";
// eslint-disable-next-line no-restricted-imports -- as above: location/geo.ts is pure
import { placeAsk, rememberTrip, tripAsk, tripIn } from "../location/geo.ts";

export { placeAsk, rememberTrip, tripAsk, tripIn };
// eslint-disable-next-line no-restricted-imports -- Node runs routing.check.ts and can't resolve "@/"; command.ts is pure
import { deviceCommand, deviceSteps } from "../device/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: web/navigate.ts is pure
import { isSite, playAsk } from "../web/navigate.ts";
// eslint-disable-next-line no-restricted-imports -- as above: workspace/command.ts is pure
import { makeCommand, sourceCommand } from "../workspace/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: artifacts/command.ts is pure
import { artifactCommand, builtInPage, matchArtifact, type ArtifactCommand } from "../artifacts/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: search/command.ts is pure
import { foundCommand, pcSearch } from "../search/command.ts";

// eslint-disable-next-line no-restricted-imports -- as above: planner/command.ts is pure
import { plannerCommand, type PlannerCommand } from "../planner/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: studio/command.ts is pure
import { studioCommand, type StudioCommand } from "../studio/command.ts";

export { artifactCommand, builtInPage, matchArtifact, type ArtifactCommand };

/** What the trace says of a planner command: why it was taken before the vote. */
const PLANNING: Record<PlannerCommand["kind"], string> = {
  remind: "asked for a reminder", job: "asked to do something on a schedule", heartbeat: "asked about my heartbeat", event: "an appointment", task: "a task",
  move: "a task moved on", reschedule: "asked to reschedule something", remove: "asked to take something off the planner", agenda: "asked what is planned", when: "asked when something is",
  tasks: "asked about the tasks", jobs: "asked what is scheduled", open: "asked for the planner", board: "asked for a board", note: "a note to keep", map: "asked for a mind map",
  branch: "added to a mind map", draft: "asked for a plan", answer: "answered what I asked", snooze: "snoozed a reminder",
  nudge: "asked for a reminder before something", offer: "told me of something coming up", unclear: "about the planner, but not clear", agent: "asked about my agents",
};

/** The same of an AR Engine command. */
const STUDIO: Record<StudioCommand["kind"], string> = {
  make: "asked for a 3D object", plan: "asked for a floor plan", model: "asked for a 3D object", change: "a change to a 3D object", remove: "asked to take a 3D object out",
  copy: "asked for a copy of a 3D object", size: "asked how big a 3D object is", things: "asked what is in the AR project", abilities: "asked what I can make in 3D", undo: "asked to undo in the AR Engine",
  animate: "asked for a 3D object to move", still: "asked for a 3D object to stand still", pace: "asked for another pace in the AR Engine", play: "asked to play the animation",
  redo: "asked to redo in the AR Engine", projects: "asked about the AR projects", blueprint: "asked for a blueprint", export: "asked to save a 3D file", project: "about an AR project",
};

export type Route = {
  route: string;
  /** What kind of message belongs here. */
  description: string;
  /** Remembered examples; Hippocampus votes with them at every request. Add a line to teach a phrasing, no retraining. */
  seeds: string[];
  /** Take a message before the vote, for what words can't show (a bare "12*7"). Returns the reason, or nothing. */
  claim?(text: string): string | undefined;
};

/** A list of steps for apps on this device. One that starts by opening a site I know is the browser's (web). */
export function stepsIn(text: string) {
  const steps = deviceSteps(text);
  return steps && !(steps[0].kind === "open" && isSite(steps[0].app)) ? steps : null;
}

export const LINK = /\bhttps?:\/\/[^\s<>"')\]]+/i;
export const ASK_WEB = /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?(?:web|internet|online))?(?:\s+for)?|google|look\s+up|browse(?:\s+to)?|find\s+online)\s+/i;
/** The weather now or to come, which only a forecast knows: without this it was voted to the clock of the city it
 *  names, and answered with the time there. Not "how does rain form" or a haiku about it. */
export const FORECAST =
  /\b(?:what|how)(?:'s| is| will) (?:the )?weather\b|\bweather (?:in|at|for|today|tonight|tomorrow|this|like|forecast)\b|\b(?:(?:will|is|does|would) it|(?:if|whether) it(?:'s| is| will)?)\b[^?.!]{0,20}\b(?:rain|snow|storm|sunny|cloudy|windy)/i;
export const FORECASTED = "asked about the weather";
/** "go to youtube", "open github", "browse to wikipedia.org": open the user's browser, not the reader. */
export const GO = /^(?:please\s+)?(?:go\s*to|navigate to|take me to|pull up|open|browse to)\b/i;

/** A question about the present moment: the time, the day, the date, the month or the year it is now. */
const NOW =
  /\b(?:what|which) (?:time|day|date|month|year)(?: of the week)? (?:is it|is this|is today|are we in)\b|\bwhat(?:'s| is) the (?:time|date|day)(?: (?:today|now|right now))?\s*\??$|\bis it (?:mon|tues|wednes|thurs|fri|satur|sun)day\b/i;
/** A question about where the user or Arcanus is right now. "Where are you from" is about its origin, not this. */
export const WHERE =
  /\bwhere (?:am i|are (?:you|we)(?! from)|is (?:this|here)|in the world are (?:you|we))\b|\b(?:my|your|our) (?:current |live |exact |gps )?(?:location|position|coordinates|whereabouts)\b|\bwhat (?:city|town|country|place) (?:am i|are (?:you|we)) in\b/i;
/** Who made Arcanus, where it comes from, or why it has its name: answered from its lore (.arcanus/lore.md). */
export const ORIGIN =
  /\b(?:who (?:made|created|built|designed|programmed) you|your (?:creator|maker|origin|story|lore|backstory)|who(?:'s| is) (?:your )?(?:creator|maker|gianne)|where (?:do|did) you come from|where are you from|how (?:were|was) you (?:made|born|created)|why (?:are|were) you (?:named|called)|why (?:is )?your name|(?:your|arcanus'?s?) name (?:mean|come from)|what does (?:your name|arcanus) mean|named (?:you )?(?:after|arcanus)|what is arcane)\b/i;
/**
 * The lore.md section that answers an origin question. "# My name" only for my own name: "what is the name of your
 * creator" holds "name" but asks who made me, and given "# My name" SmolLM2 answered "Arcanus".
 */
export const loreSection = (text: string): "my name" | "my origin" =>
  /\b(?:your name|named|called|name (?:mean|come)|arcane|arcanus)\b/i.test(text) ? "my name" : "my origin";
/** A question about whether Arcanus, or this device, is online right now. "Do you work offline" asks what it can do,
 *  and stays with about. */
export const CONNECTED =
  /\b(?:are|am) (?:you|we|i) (?:online|offline|connected|on the internet)\b|\b(?:do|does) (?:you|we|i|this device) have (?:an? )?(?:internet|connection|wi-?fi|network)\b|\b(?:is|are) (?:the |my |your |this )?(?:internet|connection|wi-?fi|network)(?: connection)? (?:on|off|down|up|working|connected)\b|\b(?:internet|network|connection) status\b|\b(?:do|does|can|could) (?:you|we|i|this device) (?:have |get )?(?:any )?(?:access|connect|go|browse|search|use|reach|surf|get)\b[^?.!]{0,24}\b(?:internet|web|online)(?: access)?(?: (?:right )?now| at all| yet)?\s*[?.!]*$/i;
/** A message about Arcanus itself ("do you access the internet", "what can you search"): asked of me, not of the web.
 *  A request is not ("can you look up the news", "do you know who won"): its "you" is only the way it asks. */
export const toMe = (text: string) =>
  /\b(?:you|your|yours|yourself|arcanus)\b/i.test(
    text
      .trim()
      .replace(/^(?:(?:hey|hi|ok|okay|so)[,\s]+)?(?:please\s+)?(?:(?:can|could|would|will) you\s+(?:please\s+)?(?:tell|show) me\s+|(?:can|could|would|will) you\s+(?:please\s+)?|do you (?:happen to )?know\s+)/i, ""),
  );
const MY_FILES =String.raw`(?:(?:your|my|the|arcanus'?s?)\s+)?(?:own\s+)?(?:files|file system|filesystem|notes|workspace|\.arcanus(?: folder)?)`;
const FILES_FOR = new RegExp(String.raw`^(?:search|look|find|grep)(?:\s+(?:through|in))?\s+${MY_FILES}\s+for\s+(.+)$`, "i");
const IN_FILES = new RegExp(String.raw`^(?:find|search(?:\s+for)?|look\s+for|grep|where\s+is|where's|where\s+are)\s+(.+?)\s+in\s+${MY_FILES}$`, "i");
const NAMED = /^(?:find|where\s+is|where's|look\s+for|search\s+for)\s+(?:the\s+|a\s+)?files?\s+(?:named|called)\s+(.+)$/i;

/** What a message asks to find in Arcanus's files ("search your files for lore", "find greeting in my notes"), or null. */
export function fileSearch(input: string): string | null {
  const text = input.trim().replace(/[.!?]+$/, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").trim();
  const m = text.match(FILES_FOR) ?? text.match(IN_FILES) ?? text.match(NAMED);
  return m ? m[1].trim().replace(/^["“']|["”']$/g, "") || null : null;
}

const SCRIPT_ASK = /^(?:run|start|execute|launch)\s+(?:(?:the|my|your|a)\s+)?(?:script\s+(?:called\s+|named\s+)?(.+)|(.+?)\s+script)$/i;

/** The script a message asks to run by name ("run the workspace summary script", "run script recent-notes"), or null. */
export function scriptAsk(input: string): string | null {
  const text = input.trim().replace(/[.!?]+$/, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").trim();
  const m = text.match(SCRIPT_ASK);
  return m ? (m[1] ?? m[2]).trim().replace(/^["“']|["”']$/g, "") || null : null;
}

/** The words a sum is asked with. */
const ASKING = /^(?:what|what's|whats|how|much|many|is|are|do|does|you|get|from|calculate|compute|solve|work|out|the|answer|result|to|of|equals?|please|tell|me|can|could)$/i;

export const ROUTES: Route[] = [
  {
    route: "chat",
    description: "Conversation, writing, advice, or a general question answered from general knowledge",
    seeds: [
      "hi there",
      "good morning, how are you",
      // Small talk, as it is said aloud. Without these, "how are you today" was answered with the date ("today")
      // and "what's up" with a web search ("up": "look up the latest news online").
      "hello, how are you today",
      "how are you doing today",
      "hey, what's up",
      "nice to meet you",
      "okay, thanks a lot",
      "goodbye for now",
      "tell me a joke",
      "write a short poem about the sea",
      "what is the capital of france",
      "explain photosynthesis simply",
      "give me ideas for dinner",
      "how do I center a div in css",
    ],
  },
  {
    route: "personality",
    description: "Asks what Arcanus is like: its personality, character, tone, or how it behaves",
    seeds: [
      "what's your personality",
      "describe your personality",
      "what are you like",
      "how do you behave",
      "what's your character",
      "are you nice",
      "what's your attitude",
      "are you funny or serious",
      "what's your mood like",
    ],
  },
  {
    // Before everything it could be read as: "make a box 10 cm wide" is no file, "export it as STL" no document, and "undo"
    // right after a chair is about the chair.
    route: "studio",
    description: "Asks for a 3D object, a CAD part, a blueprint or a floor plan, for a change to one, or for an AR project",
    // No seeds, and no vote, like make: studioCommand() reads every request it can carry out.
    seeds: [],
    claim(text) {
      const command = studioCommand(text);
      return command ? STUDIO[command.kind] : undefined;
    },
  },
  {
    // Before make, about, device and web: "remind me to search for flights at 5" is a reminder, not a search, and
    // "every weekday at 8 open spotify" is for later, not now.
    route: "planner",
    description: "Asks for a reminder, an appointment, a task or a board, a note, a mind map or a plan, what is planned, or to do something at a time",
    // No seeds, and no vote, like make: plannerCommand() reads every request it can carry out.
    seeds: [],
    claim(text) {
      const command = plannerCommand(text);
      return command ? PLANNING[command.kind] : undefined;
    },
  },
  {
    // Before about and location: "a folder named arcanus" is not a question about my name, nor "where did you save
    // it" a place to find on the map.
    route: "make",
    description: "Asks Arcanus to open, make, run, rename or delete a file or folder or to write code, or where what it made is",
    // No seeds, and no vote, like source: makeCommand() reads every request it can carry out.
    seeds: [],
    claim(text) {
      // Before about, web and device: the model writes it, so no search or note about me answers it instead.
      if (deviceCommand(text)?.kind === "write") return "asked to write into Notepad";
      const command = makeCommand(text);
      if (!command) return undefined;
      if (command.kind === "run") return "asked to run a file";
      if (command.kind === "delete" || command.kind === "rename" || command.kind === "open") return `asked to ${command.kind} a file or folder`;
      return command.kind === "where" ? "asked where what I made is" : command.kind === "code" ? "asked for code" : command.kind === "answer" || command.kind === "place" ? "answered what I asked" : `asked to make a ${command.kind}`;
    },
  },
  {
    route: "about",
    description: "A question about Arcanus itself: who it is, who created it, what it can do, its source code, its files, its models, voice, sphere, memory or privacy",
    seeds: [
      "who are you",
      "who made you",
      "who created you",
      "who is your creator",
      "who is gianne bacay",
      "what can you do",
      "what model do you run on",
      "how does your voice work",
      "are my messages sent to a server",
      "what is the sphere",
      "how do you remember things",
      "what is arc 1",
      "tell me about yourself",
      "who programmed you",
      "what are your features",
      "do you work offline",
      "is my data private",
      "which ai model are you",
      "what is the orb",
      "are you an assistant",
      "where is your source code",
      "can you edit your own files",
    ],
    // Its origin and its name are always about it, however they are asked: "why are you named arcanus" shares few
    // words with the seeds.
    claim(text) {
      return ORIGIN.test(text) ? "asked about my origin" : undefined;
    },
  },
  {
    route: "time",
    description: "Asks for the current time, date, or day of the week",
    seeds: ["what time is it", "what's today's date", "what day is it today", "current time in Asia/Tokyo", "what time is it in london"],
    // The seeds say "time", "date" and "day"; a question about the month or the year shares only "what is it" with
    // them, which every route's seeds hold. Only a question about now is taken: "what year did the war end" is not.
    claim(text) {
      return NOW.test(text) ? "asked about now" : undefined;
    },
  },
  {
    route: "location",
    description: "Asks where the user or Arcanus is, where a place in the world is, or how far a place is and the way there on the world map",
    // No seeds, and no vote, like device: WHERE and tripIn read every such question (tripIn also a follow-up on the last trip: "how long will it take"). Seeds would pull "where"
    // questions about other things ("where are my notes kept") off their routes.
    seeds: [],
    claim(text) {
      if (pcSearch(text) || foundCommand(text)) return undefined; // "where is the Projects folder", "where is the first one": the files route's
      return tripIn(text) ? "asked the way" : WHERE.test(text) ? "asked where we are" : placeAsk(text) ? "asked where a place is" : undefined;
    },
  },
  {
    route: "connection",
    description: "Asks whether Arcanus or this device is online or offline right now",
    // No seeds, like location: CONNECTED reads every such question, and the answer is the browser's live state.
    seeds: [],
    claim(text) {
      return CONNECTED.test(text) ? "asked if we are online" : undefined;
    },
  },
  {
    // Before math, so "how many words in 2 + 2" is not a sum. No seeds, and no vote, like location: textAnswer() reads
    // every question it can answer exactly (a model can't count letters: it reads tokens).
    route: "text",
    description: "Counts or reverses the letters and words of a text: how many r in strawberry, spell or reverse a word, is it a palindrome",
    seeds: [],
    claim(text) {
      return textAnswer(text) ? "letters and words, counted exactly" : undefined;
    },
  },
  {
    route: "math",
    description: "Arithmetic to compute",
    seeds: ["what is 12 * 7", "calculate (3 + 4) * 2", "what's 144 / 12", "compute 2^10", "what is 5 times 3", "multiply 4 by 9", "add 10 and 15"],
    // Digits and operators share no words with remembered examples, so a bare expression is caught here.
    // So is a sum wrapped only in the words of asking ("how much is 9 times 8"): "is" and "how" vote for every route.
    // A sentence that merely holds one ("the score was 3 - 1") is left to the vote.
    claim(text) {
      const expression = findExpression(text);
      if (expression === null) return undefined;
      const rest = spoken(text).replace(expression, "").split(/\s+/).map((w) => w.replace(/[^\p{L}']/gu, "")).filter(Boolean);
      return rest.length <= 2 || rest.every((w) => ASKING.test(w)) ? "arithmetic spotted" : undefined;
    },
  },
  {
    // Before source, device and web, so "open the world map" is its artifact, not a site, and "edit the clock artifact"
    // is not a file of its source.
    route: "artifact",
    description: "Asks Arcanus to list, open, make, edit, rename, turn off or on, delete or restore one of its artifacts",
    // No seeds, and no vote, like source: artifactCommand() reads every request it can carry out.
    seeds: [],
    claim(text) {
      const command = artifactCommand(text);
      return command ? `asked to ${command.kind} ${command.kind === "list" ? "my artifacts" : "an artifact"}` : undefined;
    },
  },
  {
    // Before device and web, so "open your source code" and "open page.tsx" are Arcanus's own files, not an app or a site.
    route: "source",
    description: "Asks Arcanus to open, search or commit its own source code, or for its git status or history",
    // No seeds, and no vote, like device: sourceCommand() reads every request it can carry out. "Where is your source
    // code" and "who wrote your code" are questions, and stay with about.
    seeds: [],
    claim(text) {
      const command = sourceCommand(text);
      return command ? `asked to ${command.kind === "open" ? "open" : command.kind === "find" ? "search" : command.kind === "commit" ? "commit" : "read the git " + command.kind + " of"} my source` : undefined;
    },
  },
  {
    // The search engine, on Arcanus's own file system ("search your files for lore", "find the file named self.md") and
    // on this computer ("find my resume", "find it" after an app that wasn't there, then "open the second one").
    // Before device and web, so "find X in my files" is never an app or a web search.
    route: "files",
    description: "Asks Arcanus to find words, a file or an app in its own files or on this computer, or to open one it found",
    // No seeds, and no vote, like device: fileSearch(), pcSearch() and foundCommand() read every request it can carry out.
    seeds: [],
    claim(text) {
      return fileSearch(text) ? "asked to search my files" : pcSearch(text) ? "asked to search this computer" : foundCommand(text) ? "about what I just found" : undefined;
    },
  },
  {
    // A script in .arcanus/scripts: asked for by name ("run the recent notes script"), or by what it does. Each script's
    // phrasings (its description and "// ask:" lines) are taught to the vote while it is there (brain.ts), so "how
    // many notes do I have" reaches the script that counts them and is answered with what it returns, not a guess.
    route: "script",
    description: "Asks for what one of Arcanus's scripts does, or to run a script by name",
    seeds: [],
    claim(text) {
      return scriptAsk(text) ? "asked to run a script" : undefined;
    },
  },
  {
    // Before web, so "launch spotify" and "open the calculator app" are apps. A plain "open X" stays with web, which
    // opens an installed app of exactly that name and a website otherwise.
    route: "device",
    description: "Asks about this computer's hardware, or to open an app, or to click, type, press, scroll or read in an app on it",
    // No seeds, and no vote: measured, seeds like "how much ram do i have" pulled "how much is 9 times 8" off math and
    // "does anything leave my computer" off about. Every command it can carry out is one deviceCommand() reads, so
    // the claim alone decides.
    seeds: [],
    claim(text) {
      if (stepsIn(text)) return "asked for several steps on this device";
      const command = deviceCommand(text);
      // "Open youtube on my computer" is still the site.
      if (!command || (command.kind === "open" && (!command.explicit || (command.here && isSite(command.app))))) return undefined;
      return command.kind === "specs" ? "asked about this device" : command.kind === "open" ? "asked to open an app" : command.kind === "answer" ? "answered what I asked" : command.kind === "again" ? "asked for the same again" : `asked to ${command.kind === "apps" ? "list apps" : command.kind} on this device`;
    },
  },
  {
    route: "web",
    description: "Asks to search the internet, look something up online, or open or read a web page or link",
    seeds: [
      "search the web for electric cars",
      "look up the latest news online",
      "google the weather in manila",
      "open https://example.com",
      "find this on the internet",
      "browse to wikipedia.org",
      "summarize this article https://example.com/post",
      "go to youtube and search asmr",
      "open github",
      "take me to wikipedia",
    ],
    claim(text) {
      if (/^connect mcp\s/i.test(text)) return undefined; // an MCP server's address belongs to the tool skill
      if (GO.test(text)) return "asked to open a site";
      if (playAsk(text)) return "asked to play something";
      return LINK.test(text) ? "a link" : ASK_WEB.test(text) ? "asked to search the web" : undefined;
    },
  },
  {
    route: "tool",
    description: "A request that names a harness tool from a plugin or an MCP server",
    seeds: ["run the echo tool", "call the weather tool", "use the plugin tool"],
  },
];

// Below this share of the vote, the memory isn't sure enough to skip the language model.
export const SURE = 0.35;
// A chat message that talks to "you" and either draws this share of "about" votes, or matches no example at all
// ("who built you": every word but one is a stop word), is likely about Arcanus. It is answered as chat, but grounded
// in Arcanus's knowledge notes, so the model doesn't invent a self.
export const SELF_SHARE = 0.15;
const TO_YOU = /\b(?<!thank )you\b|\b(your|yours|yourself|arcanus)\b/i; // "translate thank you" is about words, not Arcanus
// Asked of me, but not about me: "can you write …" is a request, "can you see images" a question about what I am.
const DO_FOR_ME = /^(?:(?:hey|hi|ok|okay|please|kindly|arcanus)[,\s]+)*(?:can|could|would|will) you\s+(?:please\s+)?(?=(?:tell|give|show|teach|write|make|create|draft|compose|generate|build|design|explain|describe|translate|summari[sz]e|answer|solve|list|suggest|recommend|find|name|compare|count|spell|calculate)\b)/i;
// Something to be made or written. "Create" shares its letters with "who created you", so "create a poem" was read as a
// question about me: it was answered from my own notes, and what was asked for in it was guessed at.
const TO_MAKE = /^(?:(?:hey|hi|ok|okay|please|kindly|arcanus)[,\s]+)*(?:create|make|write|compose|draft|generate|build|design|invent|prepare|produce|come up with)\s+(?:me\s+|us\s+)?(?:an?|the|some|another|new|one|two|three|four|five|\d+)\b/i;

/** A router memory: every route's seeds, plus what it learned before (`learned`, saved toJSON() output). */
export function routerMemory(routes: Route[] = ROUTES, learned: { text: string; label: string | null; source?: string }[] = []) {
  // ponytail: learned examples capped at 500; past that observe() drops its oldest.
  const memory = new Hippocampus(null, { occipital: new Occipital(), maxSize: 500, memory: learned });
  for (const r of routes) for (const seed of r.seeds) memory.remember(seed, r.route);
  return memory;
}

export type Decision = {
  route: string;
  /** Set when a claim took the message before the vote: why. */
  claimed?: string;
  /** The vote's own pick and its share, before SURE and claims. */
  label: string | null;
  confidence: number;
  /** A chat message that is likely about Arcanus (see SELF_SHARE). */
  aboutSelf: boolean;
  neighbors: Neighbor[];
};

// The words of asking, which every script's phrasings share with every other question: "how many", "list", "show".
const ASKS = new Set("how many much what which who whom whose when where why do does did have has had am is are was were be been the a an of to in on at for with and or my your our me you i we it its this that these those show list tell give count find get let can could would will please some any all about from there here ask".split(" "));
const subject = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\d']+/u).filter((w) => w.length > 2 && !ASKS.has(w)));

/**
 * Whether a message voted to a script is about what that script works on: it shares a word, other than the words of
 * asking, with the script phrasings that voted. Measured on the example scripts: without this, "how many legs does a
 * spider have", "count to ten", "list the planets" and "recommend a book" went to a script, which answered with a
 * count of notes. A script's answer is exact, so it must only answer what it was written for. A script returns data,
 * not reasons or places, so "where are my notes kept" and "why …" are left to the notes about Arcanus.
 */
export function aboutScript(text: string, phrasings: string[]): boolean {
  if (/^\s*(?:where|why)\b/i.test(text)) return false;
  const said = subject(text);
  return phrasings.some((p) => [...subject(p)].some((w) => said.has(w)));
}

/** Route `text`: a claim if one applies, else the memory's vote if sure enough, else chat. */
export async function decide(memory: Hippocampus, text: string, routes: Route[] = ROUTES): Promise<Decision> {
  const labels = routes.map((r) => r.route);
  // Numbers said aloud are read as digits ("twelve times seven" -> "12 times 7"), so a spoken sum votes like a typed one.
  const voted = await memory.classify(numerals(text), labels);
  const claim = routes.map((r) => ({ route: r.route, why: r.claim?.(text) })).find((c) => c.why);
  let route = claim?.route ?? (voted.label && voted.confidence >= SURE ? voted.label : "chat");
  // Seeds hold numbers ("what is 12 * 7"), so any "12" votes math. Math with nothing to compute is chat.
  if (route === "math" && !findExpression(text)) route = "chat";
  if ((route === "device" || route === "source" || route === "artifact" || route === "location" || route === "connection" || route === "files" || route === "make" || route === "planner" || route === "studio") && !claim) route = "chat";
  if (route === "script" && !claim && !aboutScript(text, voted.neighbors.filter((n) => n.label === "script").map((n) => n.text))) route = "chat";
  // Looked up, unless a tool or a script of yours does it: it votes above the clock and the model, which would guess.
  let claimed = claim?.why;
  if (!claimed && (route === "chat" || route === "time" || route === "web") && FORECAST.test(text)) [route, claimed] = ["web", FORECASTED];
  // "What did we chat about today?" is for the model and its memory: by its words it voted for the clock.
  const past = !claim && pastAsked(text) !== null;
  if (past) [route, claimed] = ["chat", undefined];
  const request = text.replace(DO_FOR_ME, ""), toMe = TO_YOU.test(request);
  if (!claim && route === "about" && !toMe && TO_MAKE.test(request)) route = "chat";
  const unmatched = !voted.neighbors.length;
  const aboutSelf = !past && route === "chat" && toMe && (unmatched || (voted.distribution.about ?? 0) >= SELF_SHARE);
  return { route, claimed, label: voted.label, confidence: voted.confidence, aboutSelf, neighbors: voted.neighbors };
}
