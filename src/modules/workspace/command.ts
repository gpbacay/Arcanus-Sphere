// The pure part of Arcanus's hold on its own source: which paths and git commands the source route (/api/source)
// accepts, and which messages ask for the source at all. No browser and no Node APIs, so command.check.ts runs it in
// Node, and both the server route and the router (brain/routes.ts) import it.

// ------------------------------------------------------------------ paths

/** What Arcanus never lists, reads or writes in its project: git's own store, installed packages, build output, secrets. */
const HIDDEN = /^(?:\.git|node_modules|\.next|\.env(?:\..*)?)$/i;
export const hidden = (name: string) => HIDDEN.test(name) && name.toLowerCase() !== ".env.example";

/**
 * "src/app/page.tsx" -> ["src", "app", "page.tsx"]. Throws on a path that climbs out of the project or names a hidden
 * place. Windows reads ".git." and ".git " as ".git", "GIT~1" as its short name, and "a:b" as a drive or a stream, so
 * those are refused too.
 */
export function sourceParts(path: string): string[] {
  const list = path.split(/[\\/]+/).filter(Boolean);
  for (const part of list) {
    if (/^\.+$|[. ]$|[:\0]|~\d/.test(part) || hidden(part)) throw new Error(`Not a path in my source: ${path}`);
  }
  return list;
}

/** Where This PC, the computer's own disks, is mounted in Arcanus's files: at the top, beside .arcanus. */
export const PC = "This PC";

/**
 * A place on This PC, the computer's own disks, as the parts path.join takes: "C:/Users/me" -> ["C:\\", "Users", "me"].
 * A drive is its letter and a colon; a computer without drive letters has one disk, "root", which is /. Throws on ".."
 * and on a first part that isn't a drive. "" is This PC itself: no place on a disk.
 */
export function diskParts(path: string): string[] {
  const [drive, ...rest] = path.split(/[\\/]+/).filter(Boolean);
  if (!drive) throw new Error("This PC is its drives: open one.");
  const top = /^[a-z]:$/i.test(drive) ? `${drive.toUpperCase()}\\` : drive === "root" ? "/" : "";
  if (!top || rest.some((part) => part === ".." || part.includes("\0"))) throw new Error(`Not a place on this computer: ${path}`);
  return [top, ...rest];
}

// ------------------------------------------------------------------ what a change touched

/**
 * Whether a change to `paths` can change the artifacts' pages: a path in `artifacts` (".arcanus/artifacts"), or a
 * folder holding it. What the artifacts keep (`artifacts`/data/) is not a page, so an artifact saving its data doesn't
 * make the pane read every page again. No paths means the change is unknown (a git command, another folder opened):
 * it may have touched them.
 */
export function artifactsTouched(paths: string[] | undefined, artifacts: string): boolean {
  if (!paths) return true;
  const data = `${artifacts}/data`;
  return paths.some((raw) => {
    const path = raw.split("/").filter(Boolean).join("/");
    if (path === data || path.startsWith(`${data}/`)) return false;
    return path === artifacts || path.startsWith(`${artifacts}/`) || artifacts.startsWith(`${path}/`) || !path;
  });
}

// ------------------------------------------------------------------ git

const GIT = ["status", "diff", "log", "show", "add", "restore", "commit", "branch", "switch", "checkout", "stash", "pull", "push", "fetch", "merge", "reset", "rm", "mv", "tag", "blame", "grep", "ls-files", "rev-parse", "remote"];
/** Options that run another program or write a file anywhere on the disk. */
const UNSAFE = /^(?:--output|--exec|--upload-pack|--receive-pack|--ext-diff|--textconv|--config|-c$)|ext::/i;

/** The arguments of one git command Arcanus may run on its source: a known subcommand first, so no global options. */
export function gitArgs(args: unknown): string[] {
  if (!Array.isArray(args) || !args.length || !args.every((a): a is string => typeof a === "string")) throw new Error("git needs a command, like status.");
  if (!GIT.includes(args[0])) throw new Error(`I don't run git ${args[0]}. I run: ${GIT.join(", ")}.`);
  const bad = args.find((a) => UNSAFE.test(a));
  if (bad) throw new Error(`I don't run git with ${bad}.`);
  return args;
}

/** A command line as arguments: `commit -m "fix the orb"` -> ["commit", "-m", "fix the orb"]. */
export const words = (line: string) => [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

// ------------------------------------------------------------------ messages that ask for the source

export type SourceCommand =
  | { kind: "open"; path?: string }
  | { kind: "status" }
  | { kind: "log" }
  | { kind: "find"; query: string }
  | { kind: "commit"; message: string };

const MINE = "(?:your|arcanus'?s?)\\s+(?:own\\s+)?";
const CODE = "(?:source(?:\\s+code)?|code(?:base)?|repo(?:sitory)?)";
const OPEN = new RegExp(`^(?:open|show(?: me)?|let me see|view|browse|edit|look at)\\s+${MINE}${CODE}(?:\\s+files?)?$`, "i");
const FILE = /^(?:open|read|show(?: me)?|edit|view)\s+(?:(?:your|the|my)\s+)?(?:own\s+)?(?:source\s+)?(?:file\s+)?((?:[\w.@()[\]-]+\/)*[\w.@()[\]-]+\.(?:tsx?|jsx?|mjs|css|json|md|txt))$/i;
const FIND = new RegExp(`^(?:find|search(?: for)?|grep|where is|where's|where do you)\\s+(.+?)\\s+in ${MINE}${CODE}$`, "i");
const STATUS = new RegExp(`^git status$|^(?:what|which)(?: git)? branch are you on$|^what(?:'s| has| have)?(?: you)? changed in ${MINE}${CODE}$|^(?:show(?: me)?|what are) your (?:uncommitted |code |source )?changes$`, "i");
const LOG = /^git log$|^(?:show(?: me)?|list|what (?:is|was|are|were)|what's) your (?:last|latest|recent|previous) commits?$|^(?:show(?: me)?|list) your (?:commits|git history|git log)$|^what did you (?:last )?commit(?: last)?$/i;
const COMMIT = /^(?:git\s+)?commit(?:\s+(?:all|your|the|my|these))?(?:\s+(?:code|source))?\s+(?:changes|code|work|everything)(?:\s+(?:with\s+(?:the\s+)?message|saying|as)\s+["“']?(.+?)["”']?)?$/i;

/**
 * What a message asks Arcanus to do with its own source, or null when it asks for nothing of the kind. Strict on
 * purpose: "where is your source code" and "who wrote your code" are questions about Arcanus (the about route), and
 * "open github" is the web. Only a message that names its code, git, or a source file by name is taken.
 */
export function sourceCommand(input: string): SourceCommand | null {
  const text = input.trim().replace(/[.!?]+$/, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").trim();
  let m = text.match(COMMIT);
  if (m) return { kind: "commit", message: m[1]?.trim() ?? "" };
  if (STATUS.test(text)) return { kind: "status" };
  if (LOG.test(text)) return { kind: "log" };
  m = text.match(FIND);
  if (m) return { kind: "find", query: m[1].replace(/^["“']|["”']$/g, "") };
  m = text.match(FILE);
  if (m && !/^[\w-]+\.[\w.-]*[a-z]{2,}\//i.test(m[1])) return { kind: "open", path: m[1] }; // "github.com/vercel/next.js" is a web page
  return OPEN.test(text) ? { kind: "open" } : null;
}

// ------------------------------------------------------------------ the terminal's command line

/**
 * A path as cmd reads it, from the folder it is typed in: "..\x", "/src", "a/b", "arcanus:\a". "" is the top of the
 * workspace. A drive ("C:\", "arcanus:") means the top, as it does in cmd; ".." never climbs out of it.
 */
export function resolve(cwd: string, arg: string): string {
  const drive = arg.match(/^([a-z][\w-]*):(.*)$/i);
  const absolute = drive ? true : /^[\\/]/.test(arg);
  // A drive letter is that disk of This PC: "C:\Users" is This PC/C:/Users, and ".." stops at the drive.
  const disk = drive?.[1].length === 1 ? [PC, `${drive[1].toUpperCase()}:`] : [];
  const out = absolute ? [...disk] : cwd.split("/").filter(Boolean);
  for (const part of (drive ? drive[2] : arg).split(/[\\/]+/).filter(Boolean)) {
    if (part === "..") {
      if (out.length > disk.length) out.pop();
    } else if (part !== ".") out.push(part);
  }
  return out.join("/");
}

/** "echo hi > a.txt" -> { command: "echo hi", to: "a.txt" }; ">>" appends. Only a ">" outside double quotes counts. */
export function redirect(line: string): { command: string; to?: string; append?: boolean } {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    else if (line[i] === ">" && !quoted) {
      const append = line[i + 1] === ">";
      return { command: line.slice(0, i).trim(), to: line.slice(i + (append ? 2 : 1)).trim().replace(/^"|"$/g, ""), append };
    }
  }
  return { command: line.trim() };
}

// ------------------------------------------------------------------ making files and folders

/** What a message asks Arcanus to make or open, or asks about what it made. `place` "" is none said: it goes in my own files. */
export type MakeCommand =
  | { kind: "folder"; name: string; place: string }
  /** `run`: "… and run it", here and for code: in my terminal, once it is saved. */
  | { kind: "file"; name: string; place: string; content: string; run?: true }
  /** Code: the language model writes it, then it is saved (make.ts saveCode). `name` "" is none said. */
  | { kind: "code"; name: string; place: string; run?: true }
  /** Run a file in my terminal. `name` "" is the one `which` means: just made, opened or run ("it"), or the one open in
   *  the editor ("open"); with neither, none was said. */
  | { kind: "run"; name: string; place: string; which?: "it" | "open" }
  /** `name` "" is the one just made ("delete it", "delete the folder"). */
  | { kind: "delete"; name: string; what: What; place: string }
  /** `to` "" is no new name said. */
  | { kind: "rename"; name: string; what: What; place: string; to: string }
  /** "Where is it?", or with `open`, "open it". */
  | { kind: "where"; open: boolean }
  /** Open what is there: `name` in `place`, or with no name the place itself ("my downloads", "C:\\Projects"). */
  | { kind: "open"; name: string; what: What; place: string }
  /** The folder, after "Which folder?". */
  | { kind: "place"; place: string }
  /** Yes or no to "Shall I create …?". */
  | { kind: "answer"; yes: boolean };

type What = "folder" | "file" | "";

let made = "", fresh = false, shown = "", waiting: "yes" | "place" | null = null, askedAt = 0;
const ASK_MS = 60_000;
/** A file or folder was just made: a bare "where is it" or "open it" is about it. */
export const noteMade = (path: string) => void ([made, fresh, shown] = [path, true, path]);
export const lastMade = () => made;
/** A file was just opened or run for you: "run it" is about it, as it is about one just made. */
export const noteShown = (path: string) => void (shown = path);
export const lastShown = () => shown;
/** It was deleted: there is no "it" now. */
export const forgetMade = () => void ([made, fresh, shown] = ["", false, ""]);
/** Arcanus asked for a yes or a folder: for a minute, the next message may be it. */
export const awaitReply = (what: "yes" | "place" | null) => void ([waiting, askedAt] = [what, Date.now()]);
/** Whether a message sent at `sentAt` came before the question now waiting, so it can't be its answer. */
export const madeSentTooSoon = (sentAt: number) => waiting !== null && sentAt < askedAt;
/** The talk moved on: "it" is no longer what I made, and what I asked is dropped. */
export const madeMovedOn = () => void ([fresh, shown, waiting] = [false, "", null]);

// A place as it is said: a folder the computer knows, my own files, a drive or a path, or "the X folder".
const KNOWN_PLACE = String.raw`(?:(?:my|the|this)\s+)?(?:desktop|documents?|downloads?|pictures|music|videos|home|computer|device|pc|laptop|machine|disk|hard drive)(?:\s+(?:folder|directory))?`;
const PLACE = String.raw`(?:${KNOWN_PLACE}|(?:(?:your|my|arcanus'?s?)\s+)?(?:own\s+)?(?:files|file system|filesystem|workspace)|(?:drive\s+)?[a-z]:(?:[\\/][^:*?"<>|]*)?|/[\w .\\/-]+|(?:[\w.-]+/)+[\w.-]*|(?:(?:the|my)\s+)?(?!(?:a|an|the|my|each|every|any|some|this|that|one|new)\s)[\w.-]+(?:\s+[\w.-]+)?\s+(?:folder|directory))`;
const PREP = "(?:in|on|inside|under|at|to|into)";
const PLACE_FIRST = new RegExp(String.raw`^${PREP}\s+(${PLACE})\s+((?:called|named)\s+.+)$`, "i");
const PLACE_LAST = new RegExp(String.raw`^(.*?)(?:^|\s+)${PREP}\s+(${PLACE})$`, "i");
const BARE_PLACE = new RegExp(String.raw`^(?:(?:save|put)\s+(?:it\s+)?)?(?:${PREP}\s+)?(${PLACE})(?:\s+please)?$`, "i");

const ASKED = /^(?:(?:please|arcanus|hey arcanus|can you|could you|would you|now|also)[,\s]+)+/i;
const YES_TO = /^(?:yes|yeah|yep|sure|ok|okay|go ahead|do it|confirm)(?:\s+(?:please|do it|go ahead))?$/i;
const NO_TO = /^(?:no|nope|don'?t|cancel|stop|never ?mind)(?:\s+(?:please|thanks|thank you|don'?t|do it))?$/i;
const MAKE = /^(?:make|create|add|start|new|set up)\s+(?:me\s+)?(?:(?:a|an|another)\s+)?(?:new\s+)?(?:(?:empty|blank)\s+)?(?:(text|python|javascript|typescript|html|css|json|markdown)\s+)?(folder|directory|file)(?![\w-])(?!\s+system)\s*(.*)$/i;
const CONTENT = /\s+(?:saying|containing|that says|with\s+(?:the\s+)?(?:text|content|words?))\s+([\s\S]+)$/i;
// "saying ship it in the Drafts folder": the place at the end is where the file goes, not part of its text.
const CONTENT_PLACE = /^([\s\S]*?)\s+(?:on|in|into|inside|to)\s+((?:my|the)\s+(?:desktop|documents?|downloads?)(?:\s+folder)?|(?:my|the)\s+[\w.-]+(?:\s+[\w.-]+)?\s+(?:folder|directory)|[a-z]:[\\/][^:*?"<>|]*)$/i;
const CODE_ASKED = /^(?:(?:write|code|create|make|build|generate|implement|develop|program)\s+(?:me\s+)?(?:(?!(?:about|on|for|of|with|to|in|that|which)\s)[\w+#.'-]+\s+){0,4}?(?:script|program|function|code|snippet|app|game|web ?page|website|component|regex|html|css)\b(?!\s+of\b)|code\s+(?:me\s+)?(?:up\s+)?(?:a|an)\s|(?:give|send|show)\s+me\s+(?:[\w+#.'-]+\s+){0,3}?(?:code|script)\b)/i;
const CODE_PLACE = new RegExp(String.raw`(?:\b(?:save|put|store|keep)(?:\s+(?:it|this|that|them|the (?:file|script|code)))?\s+${PREP}\s+(${PLACE})$|\b(?:script|program|code|app|page|website|function|file)\s+${PREP}\s+(${KNOWN_PLACE})\b)`, "i");
const CODE_NAME = /\b(?:called|named)\s+["“']?([\w.-]*\w)|\bsave\s+(?:it\s+|this\s+|that\s+)?(?:as|to)\s+["“']?([\w-]+\.\w+)/i;
const WHERE_MADE = /^(?:so\s+|and\s+)?where(?:'s|\s+is|\s+are|\s+was)?\s+(?:did\s+you\s+(?:save|put|create|make|store)\s+(?:it|that|them|(?:the|that|my)\s+(?:new\s+)?(?:file|folder|code|script))|(?:the|that|my)\s+(?:new\s+)?(?:file|folder|directory|code|script)(?:\s+you\s+(?:just\s+)?(?:made|created|saved|wrote))?(?:\s+(?:located|saved|stored|at))?)$/i;
const WHERE_IT = /^(?:so\s+|and\s+)?(?:where(?:'s|\s+is|\s+was)\s+(?:it|that)(?:\s+(?:located|saved|stored))?(?:\s+at)?|where\s+did\s+(?:it|that)\s+go|(?:what(?:'s|\s+is)\s+)?(?:its|the)\s+(?:file\s+|full\s+)?path(?:\s+(?:of|to)\s+it)?)$/i;
const OPEN_IT = /^(?:open|show(?:\s+me)?)\s+(?:it|that(?:\s+(?:file|folder))?|(?:the|that)\s+(?:new\s+)?(?:file|folder)(?:\s+you\s+(?:just\s+)?(?:made|created))?)$/i;
const EXT: Record<string, string> = { text: "txt", python: "py", py: "py", javascript: "js", js: "js", typescript: "ts", ts: "ts", tsx: "tsx", jsx: "jsx", html: "html", css: "css", json: "json", markdown: "md", bash: "sh", sh: "sh", shell: "sh", powershell: "ps1", java: "java", c: "c", cpp: "cpp", "c++": "cpp", csharp: "cs", "c#": "cs", go: "go", rust: "rs", ruby: "rb", php: "php", sql: "sql" };

const unquoted = (s: string) => s.trim().replace(/^["“']+|["”']+$/g, "").trim();

function splitPlace(input: string): [string, string] {
  const said = input.trim();
  const first = said.match(PLACE_FIRST);
  if (first) return [first[2].trim(), first[1].trim()];
  const last = said.match(PLACE_LAST);
  return last ? [last[1].trim(), last[2].trim()] : [said, ""];
}

const DELETE = /^(?:delete|remove|erase|trash|get rid of)\s+(.+)$/i;
// "rename the letters to mom folder to archive": a name may hold "to", so the folder or file word ends it when there is one.
const RENAME = [/^rename\s+(.+?\b(?:folder|directory|file)\b)\s+(?:to|as|into)\s+(.+)$/i, /^rename\s+(.+?)(?:\s+(?:to|as|into)\s+(.+))?$/i];
const NAME_OF = /^(?:change|edit|update)\s+(?:(?:the\s+)?name\s+of\s+(.+?)|(.+?)(?:'s|’s)?\s+name)(?:\s+(?:to|into)\s+(.+))?$/i;
const WHAT = "(folder|directory|file)";
const THE_ONE = new RegExp(`^(?:(?:the|that|this|my|your)\\s+)?(?:new\\s+)?${WHAT}(?:\\s+(?:that\\s+)?(?:you|i)\\s+(?:just\\s+)?(?:made|created|saved))?$`, "i");
const WHAT_FIRST = new RegExp(`^(?:(?:the|that|this|my|your|a)\\s+)?${WHAT}\\s+(?:(?:called|named)\\s+)?(.+)$`, "i");
const WHAT_LAST = new RegExp(`^(?:(?:the|that|this|my|your)\\s+)?(.+?)\\s+${WHAT}$`, "i");
/** A file's own name, by its extension. Not .html: "delete clock.html" is the artifacts'. */
const FILE_NAME = /^(?!.*\.html?$)[\w()-][\w.()-]*\.[a-z][a-z0-9]{0,4}$/i;
/** Words that are not a name: "delete the last line in notepad", "delete a file", "delete all files". */
const NOT_A_NAME = /^(?:(?:in|on|from|of|at|to|with|inside|under)\b|(?:a|an|the|my|your|all|every|each|any|some|one|yourself)$)/i;

// Where it is. Not "to" or "into": "the letters to mom folder" is a name.
const THERE = new RegExp(String.raw`^(.+?)\s+(?:in|on|inside|under)\s+(${PLACE})$`, "i");

/** The file or folder a phrase means: the one just made ("it", "the folder"), or a name with its place. */
function subject(said: string): { name: string; what: What; place: string } | null {
  const kind = (word: string): What => (word.toLowerCase() === "file" ? "file" : "folder");
  if (/^(?:it|that|its|the)$/i.test(said)) return fresh ? { name: "", what: "", place: "" } : null;
  const one = said.match(THE_ONE);
  if (one) return { name: "", what: kind(one[1]), place: "" };
  const where = said.replace(/\s+from\s+(?=(?:my|the)\s+(?:desktop|documents|downloads)\b)/i, " in ").match(THERE);
  const [thing, place] = where ? [where[1], where[2]] : [said, ""];
  const first = thing.match(WHAT_FIRST), last = thing.match(WHAT_LAST);
  const name = unquoted(first?.[2] ?? last?.[1] ?? thing);
  const what = first ? kind(first[1]) : last ? kind(last[2]) : FILE_NAME.test(name) ? "file" : "";
  // With no "folder" or "file" said, only a file name or what I just made is taken: "remove the background" is neither.
  if (!name || NOT_A_NAME.test(name) || (!what && made.split("/").pop()?.toLowerCase() !== name.toLowerCase())) return null;
  return { name, what, place };
}

function change(text: string): MakeCommand | null {
  const gone = text.match(DELETE);
  if (gone) {
    const s = subject(gone[1]);
    return s && { kind: "delete", ...s };
  }
  const renamed = text.match(RENAME[0]) ?? text.match(RENAME[1]);
  const called = renamed ? null : text.match(NAME_OF);
  if (!renamed && !called) return null;
  const s = subject(renamed ? renamed[1] : (called![1] ?? called![2]));
  return s && { kind: "rename", ...s, to: unquoted((renamed ? renamed[2] : called![3]) ?? "") };
}

const OPEN_THIS = /^(open(?:\s+up)?|show(?:\s+me)?|go\s+to|browse)\s+(.+)$/i;
const FILES_INSIDE = /^(?:(?:all|the|my|your)\s+)*(?:files|folders|contents|things)\s+(?:in|of|inside|on)\s+/i;
const ON_COMPUTER = /\s+(?:in|on|from)\s+(?:my|the|this|your)\s+(?:computer|device|pc|laptop|machine|file ?system|files|workspace)$/i;
const FILES_HOME = /^(?:(?:your|my|the|arcanus'?s?)\s+)?(?:own\s+)?(?:file ?system|workspace)$|^(?:your|my|arcanus'?s?)\s+(?:own\s+)?files(?:\s+folder)?$/i;
const KNOWN_FOLDER = /^(?:(my|your|this|the)\s+)?(desktop|documents?|downloads?|pictures|music|videos|home)(\s+(?:folder|directory))?$/i;
const PATH = /^(?:(?:drive\s+)?[a-z]:(?:[\\/].*)?|\/[\w .\\/()-]+|\.arcanus(?:[\\/].*)?|source[\\/].+)$/i;
/** File names by their extension. Not .sh, .rs or .zip, which are websites' too: those need the word "file". */
const A_FILE = /^[\w()[\] .-]*[\w)\]]\.(?:pdf|docx?|xlsx?|pptx?|csv|tsv|txt|md|json|ya?ml|toml|ini|log|xml|py|ps1|bat|java|cs?|cpp|h|rb|php|sql|png|jpe?g|gif|webp|svg|mp[34]|wav|webm|[jt]sx?|mjs|css|html?)$/i;
/** Documents neither my editor nor my browser can show: they open in the app this computer has for them. Never a
 *  program, a script or a file that may hold macros by its kind (.docm, .xlsm). */
export const OWN_APP = /\.(?:docx?|xlsx?|pptx?|od[tsp]|rtf|epub)$/i;
/** A folder whose name was said, so what is asked for in it needs no "file". Not the desktop: "open Photoshop on my desktop". */
const SURE_PLACE = /\s(?:folder|directory)$|^(?:my|the)\s+(?:documents?|downloads?|pictures|music|videos)$/i;
/** "show me how to open a file", "open file explorer", "open the file and type hello", "open the photos app". */
const NOT_TO_OPEN = /^(?:how|what|where|why|who|when|which|if)\b|^an?\s+(?!(?:file|folder|directory)\b)|^(?:the\s+)?(?:file|folder)\s+(?:explorer|manager|menu|options|settings|sharing|system)\b|\band\s+(?:then\s+)?(?:create|make|open|type|write|click|press|search|find|delete|rename|show|tell|read|play)\b|\b(?:apps?|application|program|website|site|page|tab|window)$/i;

/** The file or folder a message asks to open, or null: an app, a site and a source file by name are other routes'. */
function openCommand(text: string): MakeCommand | null {
  const m = text.match(OPEN_THIS);
  if (!m) return null;
  const open = /^open/i.test(m[1]);
  const inside = FILES_INSIDE.test(m[2]); // "show me the files in my downloads" is that folder
  const whole = unquoted(m[2].replace(FILES_INSIDE, ""));
  const at = (place: string): MakeCommand => ({ kind: "open", name: "", what: "", place });
  if (open && /^(?:my|this)\s+(?:computer|pc)$/i.test(whole)) return at("computer");
  const said = whole.replace(ON_COMPUTER, "");
  const drive = said.match(/^(?:(?:the|my)\s+)?([a-z]):?\s+drive$/i);
  if (drive) return at(`${drive[1].toUpperCase()}:`);
  if (FILES_HOME.test(said)) return at("my files");
  const known = said.match(KNOWN_FOLDER);
  if (known) {
    const yours = /^(?:my|your)$/i.test(known[1] ?? ""), sure = /^(?:desktop|doc|down)/i.test(known[2]);
    if (known[3] || inside || (open && (yours || sure)) || (yours && !/^home$/i.test(known[2]))) return at(said);
    return null;
  }
  if (open && PATH.test(said)) return at(said);
  if (NOT_TO_OPEN.test(said)) return null;
  const any = said.match(/^(?:an?\s+)?(folder|directory|file)$/i);
  if (any) return { kind: "open", name: "", what: /^file$/i.test(any[1]) ? "file" : "folder", place: "" };
  if (!open && /^(?:the\s+)?(?:file|folder|directory)\s+(?!called\b|named\b)/i.test(said)) return null; // "show me the folder structure"
  const where = said.match(THERE);
  const thing = unquoted(where?.[1] ?? said).replace(/^(?:the|my|your)\s+/i, "");
  const place = where?.[2] ?? "";
  if (A_FILE.test(thing) && !/^(?:file|folder)\s/i.test(thing)) return place || !sourceCommand(text) ? { kind: "open", name: thing, what: "file", place } : null;
  if (/\b(?:folder|directory|file)\b/i.test(where?.[1] ?? said)) {
    const s = subject(said);
    return s && s.what && (s.place || !sourceCommand(text)) ? { kind: "open", ...s } : null;
  }
  return open && SURE_PLACE.test(place) && !NOT_A_NAME.test(thing) ? { kind: "open", name: thing, what: "", place } : null;
}

// ------------------------------------------------------------------ running a file in the terminal

/** How a file of each kind is run, by the programs people install for it. */
export const RUNNERS: Record<string, string> = { js: "node", mjs: "node", cjs: "node", ts: "node", py: "python", rb: "ruby", php: "php", go: "go run", sh: "bash", ps1: "powershell -File", bat: "call", cmd: "call", java: "java", lua: "lua", pl: "perl", r: "Rscript", dart: "dart run" };
/** Whether a file is one I can run: a program of those kinds, or a page, which my browser opens. */
export const runnable = (name: string) => /\.html?$/i.test(name) || Object.hasOwn(RUNNERS, name.match(/\.(\w+)$/)?.[1].toLowerCase() ?? "");

const RUN = /^(?:(?:re)?run|execute|launch|start)\s+(.+)$/i;
const RUN_ONLY = /^(?:(?:re)?run|execute)\s/i; // "start it" and "launch the program" may be an app's
const IN_TERMINAL = /\s+(?:in|on|inside|from|with|using|through)\s+(?:(?:the|your|my|a|arcanus'?s?)\s+)?(?:new\s+)?(?:terminal|console|command (?:line|prompt)|shell)$/i;
const RUN_TAIL = /(?:,?\s+(?:again|now|right now|please|for me)|,?\s+(?:and|then)\s+(?:then\s+)?(?:tell|show|give)\s+me\s+.+)$/i;
/** The program that runs it, said before its name: "python hello.py". Only the file is taken: its kind says the program. */
const RUNNER_SAID = /^(?:python3?|py|node|ruby|php|go run|bash|sh|powershell(?:\s+-File)?|pwsh|java|lua|perl|rscript|dart(?:\s+run)?)\s+(?=\S.*\.\w+$)/i;
const RUN_IT = /^(?:it|that|(?:the|that)\s+(?:new\s+)?(?:file|script|program|code)(?:\s+(?:that\s+)?(?:you|i)\s+(?:just\s+)?(?:made|created|saved|wrote|opened))?)$/i;
const RUN_OPEN = /^(?:this(?:\s+(?:file|script|program|code))?|(?:the|my)\s+(?:open|current|active)\s+(?:file|script|program|tab)|(?:the\s+)?(?:file|script|program)\s+(?:(?:that\s+)?(?:is|i have)\s+)?open(?:\s+(?:now|in (?:the|my|your) (?:code )?editor))?|(?:the\s+)?(?:file|script|program|code)\s+in\s+(?:the|my|your)\s+(?:code\s+)?editor)$/i;
/** "… and run it", after a file or some code was asked for, or a file to open. */
const AND_RUN = /[,;]?\s+(?:and|then)\s+(?:then\s+)?(?:run|execute)\s+(?:it|that|(?:the|that)\s+(?:file|script|program|code))$/i;

/** What of a message asks for the running, taken off its end: "… in the terminal", "… again", "… and tell me what it says". */
function runTail(text: string): string {
  for (let was = ""; was !== text; ) [was, text] = [text, text.replace(RUN_TAIL, "").replace(IN_TERMINAL, "").trim()];
  return text;
}

/** The file a message asks to run in the terminal, or null: a test, an app and a script of mine by name are other routes'. */
function runCommand(text: string): MakeCommand | null {
  const m = runTail(text).match(RUN);
  if (!m) return null;
  const said = unquoted(m[1]);
  if (RUN_ONLY.test(text)) {
    if (RUN_IT.test(said)) return { kind: "run", name: "", place: "", which: "it" };
    if (RUN_OPEN.test(said)) return { kind: "run", name: "", place: "", which: "open" };
    if (/^(?:an?|some)\s+(?:file|script|program)$|^files?$/i.test(said)) return { kind: "run", name: "", place: "" };
  }
  const where = said.replace(/\s+from\s+/i, " in ").match(THERE);
  const [thing, place] = where ? [unquoted(where[1]), where[2]] : [said, ""];
  // Its name, with its kind: "hello.py", "the file my app.js", "C:\\work\\hello.py". Without one, the word "file" has to be there.
  const bare = thing.replace(/^(?:(?:the|my|your)\s+)?(?:(?:file|script|program)\s+)?(?:(?:called|named)\s+)?/i, "").replace(RUNNER_SAID, "").replace(/\s+(?:file|script|program)$/i, "");
  const name = unquoted(bare);
  if (runnable(name) && /^[^<>"|?*\n]+$/.test(name) && !/\s(?:and|then|every|at|when)\s/i.test(name)) return { kind: "run", name, place };
  if (!RUN_ONLY.test(text)) return null;
  const file = thing.match(WHAT_FIRST) ?? thing.match(WHAT_LAST);
  if (!file || !/\bfile\b/i.test(thing) || /\bfile\s+(?:explorer|manager|system)$/i.test(thing)) return null;
  const called = unquoted(/^(?:folder|directory|file)$/i.test(file[1]) ? file[2] : file[1]);
  return NOT_A_NAME.test(called) || /\s(?:and|then)\s/i.test(called) ? null : { kind: "run", name: called, place };
}

/** The error a shell answers with for a program it doesn't have: cmd's, and sh's. */
const NOT_INSTALLED = [9009, 127];
/** How a run ended: what it printed, its exit code, or that it is still going. */
export type Ran = { out: string; code: number; going?: boolean };

/** What I say of a file I ran: what it printed, word for word, or why it stopped. Its last lines, when it printed many. */
export function ranReply(name: string, { out, code, going }: Ran): string {
  const program = RUNNERS[name.match(/\.(\w+)$/)?.[1].toLowerCase() ?? ""]?.split(" ")[0];
  if (NOT_INSTALLED.includes(code) && program && program !== "call") return `I couldn't run ${name}: ${program} isn't installed on this computer, or isn't on its PATH.`;
  const rows = out.replace(/```/g, "'''").trimEnd().split("\n");
  const last = rows.slice(-12).join("\n").slice(-1200);
  const more = rows.length > 12 || last.length < rows.slice(-12).join("\n").length;
  const said = last.trim() ? `\n\n\`\`\`text\n${last}\n\`\`\`` : "";
  const part = more ? " The end of what it printed" : " It printed";
  if (going) return `${name} is running in my terminal. Ctrl+C there stops it.${said && `${more ? part : " So far it printed"}:${said}`}`;
  if (code) return `I ran ${name} in my terminal and it stopped with an error, code ${code}.${said && `${part}:${said}`}`;
  return `I ran ${name} in my terminal.${said ? `${part}:${said}` : " It finished without printing anything."}`;
}

function codeCommand(text: string): MakeCommand {
  const place = text.match(CODE_PLACE), name = text.match(CODE_NAME);
  return { kind: "code", name: name?.[1] ?? name?.[2] ?? "", place: place?.[1] ?? place?.[2] ?? "" };
}

/** The file or folder command in `input`, or null when it asks nothing of the kind. */
export function makeCommand(input: string): MakeCommand | null {
  const bare = input.trim().replace(/[.!?]+$/, "");
  if (waiting && Date.now() - askedAt < ASK_MS) {
    const said = bare.replace(/,/g, "").replace(/’/g, "'");
    if (YES_TO.test(said)) return { kind: "answer", yes: true };
    if (NO_TO.test(said)) return { kind: "answer", yes: false };
    const place = waiting === "place" ? said.match(BARE_PLACE)?.[1] : undefined;
    if (place) return { kind: "place", place };
  }
  const text = bare.replace(ASKED, "").replace(/\s+(?:please|for me)$/i, "").trim();
  if (WHERE_MADE.test(text) || (fresh && WHERE_IT.test(text))) return { kind: "where", open: false };
  if (fresh && OPEN_IT.test(text)) return { kind: "where", open: true };
  if (/\bartifact\b/i.test(text)) return null; // the artifact route's
  // "Write a script that … and run it": made as it is without those words, then run. Only a file I can run is.
  const asked = runTail(text);
  if (AND_RUN.test(asked)) {
    const first = makeCommand(asked.replace(AND_RUN, ""));
    if (first?.kind === "code" || (first?.kind === "file" && runnable(first.name))) return { ...first, run: true };
    if (first?.kind === "open" && runnable(first.name)) return { kind: "run", name: first.name, place: first.place };
  }
  const changed = change(text) ?? openCommand(text) ?? runCommand(text);
  if (changed) return changed;
  const m = text.match(MAKE);
  if (!m) return CODE_ASKED.test(text) ? codeCommand(text) : null;
  const folder = m[2].toLowerCase() !== "file";
  let rest = ` ${m[3]}`, content = "", place = "";
  const held = folder ? null : rest.match(CONTENT);
  if (held) {
    rest = rest.slice(0, held.index);
    content = held[1];
    const there = content.match(CONTENT_PLACE);
    if (there) [content, place] = [there[1], there[2]];
    content = unquoted(content);
  } else if (!folder && /\b(?:that|which)\s+\w+|\bwith\s+(?:a\s+|the\s+)?(?:code|function|script)\b/i.test(rest)) return codeCommand(text); // it says what the file should do
  rest = rest.trim();
  const [named, where] = splitPlace(rest);
  place ||= where;
  let name = named.replace(/^(?:called|named)\s+/i, "").replace(/^for\s+(?:(?:my|the)\s+)?/i, "");
  // Without "called", a long tail or one starting "in …" is a sentence about folders, not a name.
  if (name === named && (/^(?:in|on|to|at|of|and|so|with|from)\b/i.test(name) || name.split(/\s+/).length > 5)) return null;
  name = unquoted(name);
  if (folder) return { kind: "folder", name: name || "New folder", place };
  const ext = EXT[m[1]?.toLowerCase() ?? "text"];
  return { kind: "file", name: !name ? `untitled.${ext}` : name.includes(".") ? name : `${name}.${ext}`, place, content };
}

/** The longest fenced block of a reply: its code, its language, and whether the reply ended before the block did. */
export function codeBlock(reply: string): { lang: string; code: string; cut: boolean } | null {
  const blocks = [...reply.matchAll(/```([\w+#-]*)[^\n]*\n([\s\S]*?)(```|$)/g)].map((m) => ({ lang: m[1].toLowerCase(), code: m[2].replace(/\n*$/, "\n"), cut: !m[3] }));
  return blocks.filter((b) => b.code.trim()).sort((a, b) => b.code.length - a.code.length)[0] ?? null;
}

const SPOKEN = ["python", "javascript", "typescript", "html", "css", "java", "rust", "ruby", "php", "sql", "bash", "powershell"];
const FILLER = new Set("write code create make build generate implement develop program give send show me a an the some please simple small basic new that which to for of in on with and it save put my your i can you script function file app page website snippet component".split(" ").concat(SPOKEN));

/** The file name for code asked for with `ask`: the one said, else its own words. */
export function codeName(ask: string, lang: string, name = ""): string {
  const words = runTail(ask).replace(AND_RUN, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const ext = EXT[lang] ?? EXT[words.find((w) => SPOKEN.includes(w)) ?? ""] ?? "txt";
  if (name) return /\.\w+$/.test(name) ? name : `${name}.${ext}`;
  return `${words.filter((w) => !FILLER.has(w)).slice(0, 4).join("-") || "code"}.${ext}`;
}

const CLAIMS = /\bI(?:'ve|’ve| have)?\s+(?:(?:now|just|already|also|successfully)\s+)*(?:(?:created|saved|deleted|removed|moved|renamed)\b[^.!?\n]{0,60}\b(?:files?|folders?|director(?:y|ies))\b|(?:made|wrote|written)\s+(?:you\s+)?(?:a|an|the|that|your)\s+(?:new\s+)?(?:\w+\s+)?(?:file|folder|directory)\b)|\b(?:file|folder|directory)\b[^.!?\n]{0,60}\bhas been (?:created|saved|deleted|moved|renamed)\b/i;
/** Whether a reply says a file was made or changed. The language model can do neither, so from it, that is made up. */
export const claimsFileWork = (reply: string) => CLAIMS.test(reply);
