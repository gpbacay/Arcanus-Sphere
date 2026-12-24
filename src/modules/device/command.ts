// Turn "launch spotify", "click Save in Notepad" or "how much RAM do I have" into a device command, and read what open
// computer use reports back. Pure: no browser, no network, so command.check.ts runs it in Node.

export type Command =
  /** `explicit`: "launch X" or "open X app", surely an app, not a site. `here`: "my computer's X", an app of this one. */
  | { kind: "open"; app: string; explicit: boolean; here?: boolean }
  | { kind: "apps" }
  | { kind: "specs" }
  /** `role`: the kind of thing it was called ("the search field" -> field). `how`: a double or a right click. */
  | { kind: "click"; target: string; role?: string; how?: "double" | "right"; app?: string }
  | { kind: "type"; text: string; app?: string }
  /** "Write a shopping list in Notepad": `what` the language model writes, or with `exact` the words you quoted. */
  | { kind: "write"; what: string; app: "notepad"; exact?: boolean }
  | { kind: "key"; key: string; app?: string }
  /** A shortcut asked for by name. Without an app, only right after another command: "undo" is also something you say to a person. */
  | { kind: "shortcut"; name: keyof typeof SHORTCUTS; app?: string }
  | { kind: "scroll"; direction: "up" | "down" | "left" | "right"; pages?: number; app?: string }
  /** The last scroll, shortcut or key once more; `scale`: that much of the last scroll. Only right after it. */
  | { kind: "again"; scale: number }
  /** Yes or no to "Shall I click Delete?" (expectAnswer). */
  | { kind: "answer"; yes: boolean }
  | { kind: "read"; app?: string };

const POLITE = /^(?:(?:please|arcanus|hey arcanus|can you|could you|would you|will you|i (?:want|need) you to|i(?:'d| would) like you to|go ahead and|now|then)[,\s]+)*/i;
// "My computer's calculator", "the calculator on my pc", "use my computer to open …": which computer, not part of the
// app's name. Left on, "computer's calculator" is an app nobody has, and was searched for on the web.
const MACHINE = "(?:computer|pc|laptop|machine|device)";
const USING = new RegExp(`^use\\s+(?:my|this|the)\\s+${MACHINE}\\s+(?:to|and)\\s+(?=(?:open|launch|start)\\b)`, "i");
const ITS = new RegExp(`^(?:(?:my|this|the)\\s+)?${MACHINE}(?:['’]s|s)\\s+`, "i");
const ON_IT = new RegExp(`\\s+(?:on|in|from|of)\\s+(?:my|this|the)\\s+${MACHINE}$`, "i");
const TAIL = /\s+(?:for me|please|right now|now)$/i;
const APP_WORD = /\s+(?:app|application|program|window)$/i;
/** "Brave browser" is an app. "Youtube in my browser", "the web browser" and "a new browser" are not one's name. */
const A_BROWSER = /^(?:the\s+|my\s+)?(?!(?:a|the|my|your|own|new|web|internet|default|other)\b)[\w.+-]+(?:\s+(?!(?:in|on|to|with|using|via|by|a|the|my|your|own|new|web|and)\b)[\w.+-]+)?\s+browser$/i;
const SPEC = /\b(?:specs?|specifications|hardware|ram|cpu|processor|cores|gpu|graphics card|graphics|battery|storage|disk space|disks?|free space|operating system|os version|uptime|hostname|screen resolution)\b/i;
const MINE = /\b(?:my|this|i|i'm|am i)\b|\bthe (?:device|computer|pc|laptop|machine|system)\b/i;
const MODIFIER = "ctrl|control|alt|shift|win|windows|super|cmd|command|meta";
const KEY = new RegExp(`^(?:(?:${MODIFIER})\\s*[+-]\\s*)*(?:enter|return|tab|escape|esc|backspace|delete|del|space|spacebar|up|down|left|right|home|end|page ?up|page ?down|f\\d{1,2}|[a-z0-9])(?:\\s+key)?$`, "i");
const XDO: Record<string, string> = { enter: "Return", return: "Return", esc: "Escape", escape: "Escape", backspace: "BackSpace", delete: "Delete", del: "Delete", space: "space", spacebar: "space", tab: "Tab", up: "Up", down: "Down", left: "Left", right: "Right", home: "Home", end: "End", pageup: "Page_Up", pagedown: "Page_Down" };
const MOD: Record<string, string> = { control: "ctrl", windows: "super", win: "super", command: "cmd", meta: "super" };

// "mod" is ctrl, or cmd on a Mac (client.ts).
export const SHORTCUTS = {
  "next tab": "ctrl+Tab",
  "previous tab": "ctrl+shift+Tab",
  undo: "mod+z",
  back: "alt+Left",
  forward: "alt+Right",
  reload: "mod+r",
  "new tab": "mod+t",
} as const;
const SAID: [RegExp, keyof typeof SHORTCUTS][] = [
  [/^(?:(?:go|switch) to )?(?:the )?next tab$/i, "next tab"],
  [/^(?:(?:go|switch) to )?(?:the )?(?:previous|last) tab$/i, "previous tab"],
  [/^undo(?: that| it)?$/i, "undo"],
  [/^go back(?: a page)?$/i, "back"],
  [/^go forward(?: a page)?$/i, "forward"],
  [/^(?:reload|refresh)(?: (?:the|this) page)?$/i, "reload"],
  [/^(?:open )?(?:a )?new tab$/i, "new tab"],
];
const COUNT: Record<string, number> = { half: 0.5, a: 1, one: 1, once: 1, two: 2, twice: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const ROLE_WORD = "button|link|tab|menu|icon|option|item|checkbox|field|box|bar|input|result|row";

// What "yes", "again" and a bare "next tab" mean depends on what was just done. client.ts says so; the talk moving on
// to anything else (movedOn, from think()) makes them ordinary words again.
const ANSWER_MS = 60_000, RECENT_MS = 120_000;
let askedAt = -Infinity, usedAt = -Infinity, canRepeat = false, askedFor: string[] = [];
/** Arcanus asked "Shall I …?": for a minute, a bare yes or no is the answer to it. `apps`: those it asked to use, so
 *  "yes, open the calculator" is a yes too, and not the same request again. */
export const expectAnswer = (on: boolean, apps: string[] = []) => void ([askedAt, askedFor] = [on ? Date.now() : -Infinity, apps]);
/** Whether a message sent at `sentAt` came before the question now waiting, so it can't be its answer. */
export const sentTooSoon = (sentAt: number) => sentAt < askedAt;
/** A command was just carried out in an app. */
export const deviceUsed = (repeatable = false) => void ([usedAt, canRepeat] = [Date.now(), repeatable]);
/** When a command was last carried out, in an app or in Arcanus's browser: which of the two "click Save" is for. */
export const lastDeviceUse = () => usedAt;
export const movedOn = () => void ([askedAt, canRepeat] = [-Infinity, false]);
const YES = /^(?:yes|yeah|yep|sure|ok|okay|go ahead|do it|confirm|allow(?: it)?|you (?:can|may))(?:\s+(?:please|do it|go ahead|click it|press it|allow it|you (?:can|may)))?$/i;
const YES_TO = /^(?:yes|yeah|yep|sure|ok|okay)\s+(?:(?:please|you can|you may|go ahead and)\s+)*(?:open|launch|start|use)\s+(.+)$/i;
const NO = /^(?:no|nope|don'?t|cancel|stop|never ?mind)(?:\s+(?:please|thanks|thank you|don'?t|do it|click it|that))*$/i;

// Asked to write something into Notepad, named at the end ("… in Notepad") or first ("open Notepad and write …").
const NOTE = /^(?<first>open\s+(?:(?:the|a)\s+)?(?:new\s+)?notepad\s+(?:and|then)\s+)?(?:write|compose|draft|jot)(?:\s+down)?(?:\s+me)?\s+(?<what>.+?)(?<last>\s+(?:in|into|on)\s+(?:(?:the|my|a)\s+)?(?:new\s+)?notepad)?(?:,?\s+(?:for me|please))?$/i;

/** What a model wrote, as a page of plain text: no code fence, Markdown marks, "Here's your list:" or offer of more. */
export function plainText(reply: string): string {
  const lines = reply.replace(/^\s*```[\w-]*[ \t]*$/gm, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").trim().split("\n");
  if (lines.length > 1 && /^(?:sure|certainly|of course|absolutely|okay|ok|here(?:'s|’s| is| are))\b.*[:!.]$/i.test(lines[0].trim())) lines.shift();
  if (lines.length > 1 && /^(?:let me know|i hope|hope this|feel free|would you like)\b/i.test(lines[lines.length - 1].trim())) lines.pop();
  return lines.join("\n").trim();
}

const clean = (s: string) => s.trim().replace(/^(?:the|my)\s+/i, "").replace(APP_WORD, "").trim();

/** The app in "open …": its name alone, and whether you said it is this computer's. */
function openCommand(rest: string, explicit: boolean, here: boolean): Command {
  const said = rest.trim().replace(TAIL, "");
  const name = said.replace(ON_IT, "").replace(TAIL, "").replace(ITS, "");
  here ||= name !== said;
  return { kind: "open", app: clean(name), explicit: explicit || here || APP_WORD.test(name) || A_BROWSER.test(name), ...(here ? { here } : {}) };
}

// The apps you said yes to, until Arcanus is reloaded.
const allowed: string[][] = [];
const appWords = (app: string) => {
  const said = app.toLowerCase().replace(/\.exe$/, "").trim();
  return (ALIASES[said] ?? said).split(/[^\p{L}\p{N}+#]+/u).filter(Boolean); // "+" kept: Notepad is not Notepad++
};
/** Whether `said` is `app`, or a shorter name for it ("chrome" for Google Chrome). Never a longer one. */
const sameApp = (said: string, app: string) => {
  const words = appWords(said), full = appWords(app);
  return words.length > 0 && words.every((w) => full.includes(w));
};
/** You said yes: Arcanus may use this app until it is reloaded. */
export const allowApp = (app: string) => void allowed.push(appWords(app));
/** Whether you already let Arcanus use this app. */
export const appAllowed = (app: string) => allowed.some((words) => sameApp(app, words.join(" ")));

/** "save in notepad" -> ["save", "notepad"]: split at the last " in " (or `words`), when something follows it. */
function splitApp(rest: string, words = "in|on|inside"): [string, string | undefined] {
  const m = rest.match(new RegExp(`^(.+)\\s+(?:${words})\\s+(?:the\\s+|my\\s+)?(\\S.*)$`, "i"));
  return m ? [m[1].trim(), clean(m[2])] : [rest.trim(), undefined];
}

/** "ctrl+s", "page down", "Enter key" in the xdotool names open computer use takes ("ctrl+s", "Page_Down", "Return"). */
export function keyName(spoken: string): string {
  const parts = spoken.toLowerCase().replace(/\s+key$/, "").split(/\s*[+-]\s*/);
  const key = parts.pop()!.replace(/\s+/g, "");
  const named = XDO[key] ?? (/^f\d{1,2}$/.test(key) ? key.toUpperCase() : key);
  return [...parts.map((m) => MOD[m] ?? m), named].join("+");
}

/**
 * `text` as one key per character ("Hi 2" -> shift+h, i, space, 2), or null when it holds a character with no plain key.
 * ponytail: letters, digits and spaces only, up to 80 characters; punctuation needs its xdotool name checked on each OS.
 */
export function typedKeys(text: string): string[] | null {
  if (!/^[A-Za-z0-9 ]{1,80}$/.test(text)) return null;
  return [...text].map((c) => (c === " " ? "space" : /[A-Z]/.test(c) ? `shift+${c.toLowerCase()}` : c));
}

/** The device command in `text`, or null when it isn't one. */
export function deviceCommand(input: string): Command | null {
  const bare = input.trim().replace(/[.!?]+$/, "");
  if (Date.now() - askedAt < ANSWER_MS) {
    const answer = bare.replace(/’/g, "'").replace(/,/g, "");
    if (YES.test(answer)) return { kind: "answer", yes: true };
    if (NO.test(answer)) return { kind: "answer", yes: false };
    const to = askedFor.length ? answer.match(YES_TO)?.[1] : undefined;
    if (to && (/^(?:it|that|them)$/i.test(to) || askedFor.some((app) => sameApp((openCommand(to, false, false) as { app: string }).app, app)))) return { kind: "answer", yes: true };
  }
  const plain = bare.replace(POLITE, "").trim();
  const text = plain.replace(USING, "");
  const here = text !== plain; // "use my computer to open …"
  if (!text) return null;
  const note = text.match(NOTE)?.groups;
  if (note && (note.first || note.last)) {
    const quoted = note.what.match(/^["“'](.+)["”']$/)?.[1];
    return { kind: "write", what: quoted ?? note.what, app: "notepad", ...(quoted ? { exact: true } : {}) };
  }
  const [asked, where] = splitApp(text);
  const shortcut = SAID.find(([said]) => said.test(asked));
  const recent = Date.now() - usedAt < RECENT_MS;
  if (shortcut && (where || recent)) return { kind: "shortcut", name: shortcut[1], app: where };
  if (recent && canRepeat && /^(?:again|once more|one more time|keep going|keep scrolling|scroll more|more)$/i.test(text)) return { kind: "again", scale: 1 };
  if (recent && canRepeat && /^(?:a )?(?:little|bit|tiny bit|little bit) more$/i.test(text)) return { kind: "again", scale: 0.5 };
  if (/\b(?:what|which|list|show)\b.*\b(?:apps?|applications|programs|windows)\b.*\b(?:open|running)\b|^(?:list|show)(?: me)?(?: the| my)? (?:open|running) (?:apps|applications|programs|windows)$/i.test(text)) return { kind: "apps" };
  if (SPEC.test(text) && MINE.test(text) && !/\b(?:you|your|arcanus)\b/i.test(text)) return { kind: "specs" };

  let m = text.match(/^(?:launch|start|fire up|open up)\s+(?!a\b|an\b|over\b)(.+)$/i);
  if (m) return openCommand(m[1], true, here);
  m = text.match(/^open\s+(.+)$/i);
  if (m && !/^https?:|\s(?:and|then)\s/i.test(m[1])) return openCommand(m[1], false, here);

  m = text.match(/^type\s+["“'](.+?)["”']\s*(?:(?:in|into)\s+(.+))?$/i);
  if (m) return { kind: "type", text: m[1], app: m[2] ? clean(m[2]) : undefined };
  m = text.match(/^type\s+(?!of\b)(.+)$/i);
  if (m) {
    const [typed, app] = / into /i.test(m[1]) ? splitApp(m[1], "into") : splitApp(m[1], "in");
    return { kind: "type", text: typed, app };
  }

  m = asked.match(/^(?:scroll|page)\s+(up|down|left|right)(?:\s+(?:by\s+)?(?:(a\s+(?:little\s+)?bit|a\s+little)|(a\s+lot)|more|some|(half|an?|one|once|two|twice|three|four|five|six|seven|eight|nine|ten|\d{1,2})(?:\s+(?:a\s+)?(?:full\s+|whole\s+)?(?:times?|pages?|screens?))?))?$/i);
  if (m) {
    const pages = m[2] ? 0.3 : m[3] ? 3 : m[4] ? COUNT[m[4].toLowerCase()] ?? Number(m[4]) : undefined;
    if (pages === undefined || (pages > 0 && pages <= 20)) return { kind: "scroll", direction: m[1].toLowerCase() as "up", ...(pages === undefined ? {} : { pages }), app: where };
  }

  m = text.match(/^(?:(double|right)[\s-]+)?(?:click|tap|press|hit)\s+(?:on\s+)?(.+)$/i);
  if (m) {
    const how = m[1]?.toLowerCase() as "double" | "right" | undefined;
    const [target, app] = splitApp(m[2]);
    const bare = target.replace(/^(?:the\s+)/i, "");
    if (KEY.test(bare) && !/^(?:click|tap)/i.test(text)) return { kind: "key", key: keyName(bare), app };
    if (/^hit/i.test(text)) return null; // "hit me with a joke"
    const role = bare.match(new RegExp(`\\s(${ROLE_WORD})s?$`, "i"))?.[1].toLowerCase();
    return { kind: "click", target: role ? bare.replace(/\s+\S+$/, "") : bare, ...(role ? { role } : {}), ...(how ? { how } : {}), app };
  }

  if (/^(?:what(?:'s| is) on|read|look at|describe|check) (?:my |the |this )?(?:screen|page|web ?page|tab)$/i.test(text)) return { kind: "read" };
  m = text.match(/^(?:read|look at|check|inspect|describe|scan|what(?:'s| is| do you see)\s+(?:on|in))\s+(?:the\s+|my\s+)?(.+?)\s+(?:window|app|screen)$/i);
  if (m) return { kind: "read", app: clean(m[1]) };
  m = text.match(/^what do you see in\s+(.+)$/i);
  if (m) return { kind: "read", app: clean(m[1]) };
  return null;
}

// ------------------------------------------------------------------ several steps in one message

const VERB = String.raw`(?:open|launch|start|click|double[\s-]?click|right[\s-]?click|press|hit|tap|type|scroll|go back|go forward|reload|refresh|undo|read)\b`;
const AND_THEN = new RegExp(String.raw`(?:\s*[,;])?\s+(?:and\s+then|then|and)\s+(?=${VERB})`, "i");
const COMMA = new RegExp(String.raw`\s*[,;]\s*(?=${VERB})`, "i");

/**
 * "open Notepad, type hello and press enter": each step you listed, in order, or null when the message isn't a list of
 * steps (one command, or words that aren't all commands). Only your message is read: a step never comes from a window.
 * ponytail: unquoted text holding "and click …" is read as a step; quote what is to be typed when it does.
 */
export function deviceSteps(input: string): Command[] | null {
  const quoted: string[] = [];
  const text = input.trim().replace(/[.!?]+$/, "").replace(POLITE, "").replace(/["“][^"”]*["”]/g, (q) => `\u0000${quoted.push(q) - 1}\u0000`);
  const joined = text.split(AND_THEN);
  if (joined.length < 2) return null; // commas alone don't make a list: "type hello, press any key" is one thing to type
  const parts = joined.flatMap((p) => p.split(COMMA)).map((p) => p.replace(/\u0000(\d+)\u0000/g, (_, i) => quoted[Number(i)]));
  if (parts.length > 8) return null;
  const steps = parts.map((part, i) => {
    const said = SAID.find(([re]) => re.test(part));
    const command: Command | null = said ? { kind: "shortcut", name: said[1] } : deviceCommand(part);
    const fits = command && command.kind !== "apps" && command.kind !== "specs" && command.kind !== "again" && command.kind !== "answer" && command.kind !== "write";
    return fits && (command.kind !== "read" || i === parts.length - 1) ? command : null; // what was read is the reply
  });
  return steps.every((s) => s !== null) ? steps : null;
}

// ------------------------------------------------------------------ apps on this device

export type App = { name: string; id: string };

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const ALIASES: Record<string, string> = { "vs code": "visual studio code", vscode: "visual studio code", explorer: "file explorer", files: "file explorer", "file manager": "file explorer", calc: "calculator", cmd: "command prompt", terminal: "terminal", "control panel": "control panel", "task manager": "task manager" };

/**
 * The installed app `query` names. `exact` (an "open X" that may be a website) takes only the app's own name;
 * otherwise a name that starts with the words, then one holding them all, the shortest first. When none does, what
 * kind of app it was called is left out: "brave browser" is Brave, which no name search for "browser" would find.
 */
export function matchApp(apps: App[], query: string, exact = false): App | null {
  const named = appNamed(apps, query, exact);
  if (named) return named;
  const said = norm(query);
  const bare = said.split(" ").filter((w) => !KIND_OF_APP.test(w)).join(" ");
  return bare && bare !== said ? appNamed(apps, bare, exact) : null;
}
const KIND_OF_APP = /^(?:web|internet|browser|app|application|program|software|client|desktop|player|editor|launcher|ide)$/;
function appNamed(apps: App[], query: string, exact: boolean): App | null {
  const q = norm(ALIASES[norm(query)] ?? query);
  if (!q) return null;
  const named = apps.filter((a) => norm(a.name) === q);
  if (named.length || exact) return named[0] ?? null;
  const words = q.split(" ");
  const by = (test: (n: string) => boolean) => apps.filter((a) => test(norm(a.name))).sort((a, b) => a.name.length - b.name.length)[0];
  return by((n) => n.startsWith(`${q} `)) ?? by((n) => words.every((w) => n.split(" ").includes(w))) ?? null;
}

/**
 * The process id of the running window `app` names, from open computer use's list_apps: its process, else a window
 * titled so, else a title whose own app part ("Untitled - Notepad") holds the name. Null when there is none: open
 * computer use itself takes any title that merely mentions the name, such as a browser tab about Notepad.
 */
export function pickWindow(listed: string, app: string): string | null {
  const plain = (s: string) => s.replace(/[\u200b-\u200f\ufeff]/g, "").toLowerCase().trim();
  const said = plain(app).replace(/\.exe$/, "");
  const name = ALIASES[said] ?? said;
  const windows = [...listed.matchAll(/^(.+?) -- .*?\[running, pid=(\d+), window=(.*)\]\s*$/gm)].map((m) => ({ process: plain(m[1]), pid: m[2], title: plain(m[3]) }));
  const ranks: ((w: (typeof windows)[number]) => boolean)[] = [
    (w) => w.pid === said || w.process === said || w.process === name,
    (w) => w.title === name,
    (w) => {
      const parts = w.title.split(/\s+[-–—|]\s+/);
      return parts.length > 1 && ` ${parts[parts.length - 1]} `.includes(` ${name} `);
    },
  ];
  for (const is of ranks) {
    const hit = windows.find(is);
    if (hit) return hit.pid;
  }
  return null;
}

// ------------------------------------------------------------------ what open computer use reports

export type Element = { index: string; depth: number; role: string; title: string; actions: string[]; area: number };

// Windows UI Automation names its roles in words ("menu item"); the longest is tried first.
const ROLES = ["split button", "radio button", "check box", "combo box", "menu item", "menu bar", "list item", "tab item", "tree item", "title bar", "tool bar", "scroll bar", "data item", "data grid", "button", "hyperlink", "link", "edit", "document", "text", "pane", "window", "list", "tree", "tab", "group", "image", "menu", "table", "toolbar", "slider", "header"];
const CLICKABLE = /button|item|link|check box|tab|combo box/;

/** The numbered elements of a get_app_state tree: "\t5 button Save Secondary Actions: Invoke Frame: {x: 1, …}". */
export function parseTree(state: string): Element[] {
  return state.split("\n").flatMap((line) => {
    const m = line.match(/^(\t*)\s*(\d+) (.*)$/);
    if (!m) return [];
    let rest = m[3];
    const frame = rest.match(/\s*Frame: \{x: -?\d+, y: -?\d+, width: (\d+), height: (\d+)\}/);
    if (frame) rest = rest.replace(frame[0], "");
    const acts = rest.match(/\s*Secondary Actions: (.*)$/);
    if (acts) rest = rest.replace(acts[0], "");
    const role = ROLES.find((r) => rest.toLowerCase() === r || rest.toLowerCase().startsWith(`${r} `)) ?? rest.split(" ")[0];
    return [{ index: m[2], depth: m[1].length, role, title: rest.slice(role.length).trim(), actions: acts ? acts[1].split(/,\s*/) : [], area: frame ? Number(frame[1]) * Number(frame[2]) : 0 }];
  });
}

const FIELD = /^(?:edit|combo box|document)$/;
const ROLE_OF: Record<string, RegExp> = {
  button: /button/, link: /link/, tab: /tab/, menu: /menu/, checkbox: /check box/, option: /item|radio button/,
  field: FIELD, box: FIELD, bar: FIELD, input: FIELD,
  item: /item|link/, result: /item|link/, row: /item/,
};
const NTH: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, last: -1 };

/**
 * The element `target` names: its exact title, then one starting with it, then one holding it; of two alike, the one of
 * the kind it was called (`role`: "field", "link"), then a clickable one. "The second result" counts down the window.
 */
export function pickElement(elements: Element[], target: string, role = ""): Element | null {
  const t = norm(target);
  if (!t) return null;
  const called = ROLE_OF[role];
  // A button really named "Last" is that button, unless another kind of thing was asked for ("the last result").
  const exact = elements.find((e) => (norm(e.title) === t && (!called || called.test(e.role))) || (role && norm(e.title) === `${t} ${role}`));
  const words = t.split(" "), nth = NTH[words[0]];
  if (nth && !exact) {
    const rest = words.slice(1).join(" ");
    const group = elements.filter((e) => e.title && (called ?? CLICKABLE).test(e.role) && (!rest || ` ${norm(e.title)} `.includes(` ${rest} `)));
    return (nth < 0 ? group.at(-1) : group[nth - 1]) ?? null;
  }
  const score = (e: Element) => {
    const title = norm(e.title);
    const base = title === t ? 3 : title.startsWith(t) ? 2 : ` ${title} `.includes(` ${t} `) ? 1 : 0;
    return base && base + (called?.test(e.role) ? 0.7 : CLICKABLE.test(e.role) ? 0.5 : 0);
  };
  let best: Element | null = null, top = 0;
  for (const e of elements) {
    const s = score(e);
    if (s > top) [best, top] = [e, s];
  }
  return best;
}

// What can't be taken back: sending, deleting, paying, signing in. The words are Freefall's (decide/local.py, MIT © 2026
// Freefall contributors), in English. "Sent" and "Deleted Items" are places, not actions, so past forms stay out, and so do
// the things a list holds (an email called "Send me the report").
// ponytail: English names only. A Delete button in another language isn't asked about; add its words when one is used.
const RISKY =
  /\b(?:send(?:ing)?|submit|reply(?: all)?|publish|post|tweet|delete|remove|erase|discard|don'?t save|move to (?:trash|bin)|(?:empty|clear) (?:the )?(?:recycle bin|trash)|permanently|uninstall|reset|buy|purchase|pay|payment|checkout|check out|place (?:an? |the |your )?order|order now|transfer|unsubscribe|sign[\s-]?in|log[\s-]?in|shut ?down|restart|cancel (?:my |the |your )?(?:subscription|membership|plan|account|order))\b/i;
const RISKY_KEY = /^(?:(?:shift\+)?Delete|(?:ctrl|cmd|super)\+Return|alt\+F4|(?:ctrl|cmd|super)\+(?:w|q))$/;

/** Whether pressing something with this name, or this key, does what can't be taken back. Arcanus asks first. */
export const risky = (name: string, role = "") => !/^(?:list|tree|data) item$/.test(role) && RISKY.test(name.replace(/_/g, " ").replace(/’/g, "'"));
export const riskyKey = (key: string) => RISKY_KEY.test(key);

/**
 * A window's tree as a click should change it. Any click moves the focus, a dead button's too, so for a button the
 * focus doesn't count; for a field or a list item it is the effect, and often all the tree shows of it.
 */
export const looks = (state: string, role: string) =>
  state.split("\n").filter((l) => l.trim() && !/^Screenshot omitted/.test(l) && !(/button/.test(role) && /^The focused UI element/.test(l))).join("\n");

/** What to scroll: the biggest document, list or pane; else the window. */
export function scrollTarget(elements: Element[]): string {
  const fit = elements.filter((e) => e.index !== "0" && /document|list|tree|table|data grid|edit|pane/.test(e.role)).sort((a, b) => b.area - a.area)[0];
  return fit?.index ?? "0";
}

/** What to focus to bring a window forward: the text box first, else a button that isn't the title bar's. */
export function focusTarget(elements: Element[]): string | null {
  const edit = elements.find((e) => /^(?:edit|document)$/.test(e.role));
  const button = elements.find((e) => e.role === "button" && !/^(?:minimize|maximize|restore|close)\b/i.test(e.title));
  return (edit ?? button)?.index ?? null;
}

/** "notepad -- notepad [running, pid=1234, window=Untitled - Notepad]" -> "notepad: Untitled - Notepad". */
export function appLines(listed: string): string[] {
  return listed.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(.+?) -- .*?window=(.*)\]$/);
    return m ? `${m[1]}: ${m[2]}` : l;
  });
}

// ------------------------------------------------------------------ specs

export type Specs = {
  host: string;
  user: string;
  os: { name: string; release: string; arch: string };
  cpu: { model: string; cores: number };
  memory: { total: number; free: number };
  disks: { path: string; total: number; free: number }[];
  uptime: number;
  gpu?: string;
  battery?: { level: number; charging: boolean };
  screen?: { width: number; height: number; scale: number };
};

const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
function duration(seconds: number) {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return [d && `${d} d`, h && `${h} h`, `${m} min`].filter(Boolean).join(" ");
}

/** The spec lines a question asks about ("how much RAM"), or all of them. */
export function specLines(s: Specs, question = ""): string[] {
  const lines: [RegExp, string | null][] = [
    [/\b(?:name|hostname|user|signed)\b/i, `**Device:** ${s.host} (signed in as ${s.user})`],
    [/\b(?:os|operating system|windows|mac|linux|version)\b/i, `**System:** ${s.os.name} ${s.os.release} (${s.os.arch})`],
    [/\b(?:cpu|processor|cores?)\b/i, `**Processor:** ${s.cpu.model} · ${s.cpu.cores} threads`],
    [/\b(?:ram|memory)\b/i, `**Memory:** ${gb(s.memory.total)}, ${gb(s.memory.free)} free`],
    [/\b(?:storage|disks?|drives?|space)\b/i, s.disks.length ? `**Storage:** ${s.disks.map((d) => `${d.path} ${gb(d.total)}, ${gb(d.free)} free`).join(" · ")}` : null],
    [/\b(?:gpu|graphics)\b/i, s.gpu ? `**Graphics:** ${s.gpu}` : null],
    [/\b(?:battery|charging|power)\b/i, s.battery ? `**Battery:** ${Math.round(s.battery.level * 100)}%${s.battery.charging ? ", charging" : ""}` : null],
    [/\b(?:screen|display|resolution|monitor)\b/i, s.screen ? `**Display:** ${s.screen.width}×${s.screen.height} at ${Math.round(s.screen.scale * 100)}%` : null],
    [/\b(?:uptime|up|running)\b/i, `**Up for:** ${duration(s.uptime)}`],
  ];
  const asked = lines.filter(([topic, line]) => line && topic.test(question) && !/\bspecs?\b|specifications|hardware/i.test(question));
  return (asked.length ? asked : lines).flatMap(([, line]) => (line ? [line] : []));
}
