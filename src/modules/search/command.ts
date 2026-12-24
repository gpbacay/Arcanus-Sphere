// The messages that ask to find something on this computer: "find my resume", "find all PDFs in my downloads", "which
// files mention the budget", then "open the second one". Pure: no browser, so command.check.ts runs it in Node and the
// router (brain/routes.ts) imports it. Arcanus's own files are fileSearch's there; the web is asked for by name.

/** What to look for on this computer. */
export type PcAsk = {
  /** Words, a file's name, or a glob ("*.pdf"). */
  query: string;
  what?: "file" | "folder" | "app";
  /** The kinds of file it was called ("photos", "spreadsheet"), as globs. */
  types?: string;
  /** The folder said, as said ("my downloads", "C:\\work"); "" is the whole computer. */
  place: string;
  /** Names (glob), the lines in files (grep), or both. */
  by: "name" | "lines" | "both";
  /** "My latest …": the one changed last comes first. */
  newest?: boolean;
};
/** Open one of what was found, or show where it is: the first is 1, the last -1. */
export type FoundCommand = { kind: "open" | "where"; nth: number };

// What "it" and "the second one" are: the last thing looked for, and how many were found. Forgotten once the talk moves
// on (brain.ts), like every other thing a follow-up points back to.
let sought: Pick<PcAsk, "query" | "what"> | null = null;
let found = 0;
/** Something was looked for: a bare "find it" is about it. `hits`: how many were found, to open by number. */
export const noteSought = (ask: Pick<PcAsk, "query" | "what">, hits = 0) => void ([sought, found] = [{ query: ask.query, what: ask.what }, hits]);
export const soughtMovedOn = () => void ([sought, found] = [null, 0]);

const POLITE = /^(?:(?:please|arcanus|hey arcanus|can you|could you|would you|will you|i (?:want|need) you to|i(?:'d| would) like you to|help me|go ahead and|now|then|just|ok|okay|so)[,\s]+)+/i;
const TAIL = /[,\s]+(?:for me|please|right now|now|then|again|quickly)$/i;
const unquoted = (s: string) => s.trim().replace(/^["“'‘]+|["”'’]+$/g, "").trim();

// ------------------------------------------------------------------ places

const MACHINE = "(?:computer|pc|laptop|machine|device|system|hard ?drive|disk)";
const WHOLE = String.raw`(?:anywhere\s+(?:on|in)\s+)?(?:my|this|the|your)\s+(?:whole\s+|entire\s+|local\s+)?${MACHINE}(?:'s\s+(?:files|disk|drives?))?`;
const FOLDER = String.raw`(?:(?:my|the|this)\s+(?:desktop|documents?|downloads?|pictures|music|videos|home)|desktop|documents|downloads)(?:\s+(?:folder|directory))?`;
const DRIVE = String.raw`(?:drive\s+)?[a-z]:(?:[\\/][^:*?"<>|]*)?|(?:(?:my|the)\s+)?[a-z]:?\s+drive`;
const NAMED_FOLDER = String.raw`(?:my|the)\s+(?!(?:whole|entire|same)\b)[\w.-]+(?:\s+[\w.-]+){0,2}?\s+(?:folder|directory)`;
const PLACE = `(?:${WHOLE}|${FOLDER}|${DRIVE}|${NAMED_FOLDER})`;
const AT_END = new RegExp(String.raw`^(.*?)\s+(?:in|on|inside|under|from|within)\s+(${PLACE})$`, "i");
const IS_WHOLE = new RegExp(`^${WHOLE}$`, "i");
/** Arcanus's own files are searched by its own route. */
const MINE_OWN = /^(?:(?:my|your|the|arcanus'?s?)\s+)?(?:own\s+)?(?:notes?|memor(?:y|ies)|source(?: code)?|code|skills?|books?|artifacts?|workspace|file ?system|scripts?|\.arcanus.*)$/i;

/** A place as the search takes it: "" for the whole computer, "D:" for "my D drive", else as said. */
function placeSaid(said: string): string {
  if (IS_WHOLE.test(said)) return "";
  const letter = said.match(/^(?:(?:my|the)\s+)?([a-z]):?\s+drive$/i)?.[1];
  return letter ? `${letter.toUpperCase()}:` : said.replace(/^drive\s+(?=[a-z]:)/i, "").trim();
}

/** "invoice in my documents" -> ["invoice", "my documents"]; the place undefined when none is said. */
function splitPlace(text: string): [string, string | undefined] {
  const m = text.match(AT_END);
  return m ? [m[1].trim(), placeSaid(m[2])] : [text.trim(), undefined];
}

// ------------------------------------------------------------------ kinds of file

const IMAGES = "*.jpg, *.jpeg, *.png, *.gif, *.webp, *.heic, *.bmp, *.svg";
const KINDS: [said: string, globs: string][] = [
  ["pdfs?", "*.pdf"],
  ["(?:ms |microsoft )?word (?:docs?|documents?|files?)|docx", "*.docx, *.doc"],
  ["(?:excel|spread) ?sheets?|excels?|xlsx", "*.xlsx, *.xls, *.csv, *.ods"],
  ["power ?points?|presentations?|slide ?shows?|slide decks?|slides|pptx", "*.pptx, *.ppt, *.odp"],
  ["documents?|docs?", "*.pdf, *.docx, *.doc, *.odt, *.rtf, *.txt, *.md"],
  ["photos?|pictures?|pics?|images?|screen ?shots?", IMAGES],
  ["videos?|movies?|clips?|screen recordings?", "*.mp4, *.mkv, *.mov, *.avi, *.webm, *.wmv"],
  ["songs?|mp3s?|audio|(?:voice )?recordings?", "*.mp3, *.wav, *.flac, *.m4a, *.ogg, *.aac"],
  ["zips?|archives?", "*.zip, *.rar, *.7z, *.tar, *.gz"],
  ["installers?|setup", "*.exe, *.msi, *.dmg"],
  ["python (?:scripts?|code)", "*.py"],
  ["text", "*.txt"],
];
const EXT = "pdf|docx?|xlsx?|pptx?|csv|tsv|txt|md|json|ya?ml|toml|ini|log|xml|html?|css|[jt]sx?|mjs|py|ps1|bat|cmd|java|cs|cpp|c|h|go|rs|rb|php|sql|sh|png|jpe?g|gif|webp|svg|heic|bmp|psd|ai|mp[34]|wav|flac|m4a|ogg|mkv|mov|avi|webm|zip|rar|7z|tar|gz|exe|msi|lnk|dll|iso|apk|epub|odt|ods|odp|rtf|blend|fbx|glb|stl|ttf|otf|db|sqlite|bak|env";
const FILE_NAME = new RegExp(String.raw`^[^\\/:*?"<>|]*[^\\/:*?"<>|\s]\.(?:${EXT})$`, "i");
/**
 * Whether what is typed in the box is a file's name, though it reads as an address too ("resume.pdf"). `surely`: not
 * one whose ending is as often a site's ("docs.rs", "claude.ai", "bun.sh"), which Enter opens.
 */
export const isFileName = (text: string, surely = false) => FILE_NAME.test(text.trim()) && !/^www\./i.test(text.trim()) && !(surely && /\.(?:ai|rs|sh)$/i.test(text.trim()));
const EXT_FILES = new RegExp(String.raw`^(?:\.?(${EXT}))(?:\s+files?|s)$`, "i");
const FILES = "(?:files?|folders?|director(?:y|ies))";
const ABOUT = "(?:called|named|titled|about|of|for|on|with|from)";
const ALL_KINDS = KINDS.map(([said]) => said).join("|");
const KIND_FIRST = new RegExp(String.raw`^(${ALL_KINDS})(\s+files?)?(?:\s+${ABOUT}\s+(.+))?$`, "i");
const KIND_LAST = new RegExp(String.raw`^(.+?)\s+(${ALL_KINDS})(\s+files?)?$`, "i");
const FILE_FIRST = new RegExp(String.raw`^(${FILES})(?:\s+${ABOUT}\s+(.+))?$`, "i");
const FILE_LAST = new RegExp(String.raw`^(.+?)\s+(${FILES})$`, "i");
const APP_LAST = /^(.+?)\s+(?:app|application|program|software|browser)$/i;
const globsFor = (said: string) => KINDS.find(([re]) => new RegExp(`^(?:${re})$`, "i").test(said))?.[1] ?? "";

/** What is plainly not a file: said of these, "find my …" is not about this computer. */
const NOT_A_FILE =
  /^(?:way|path|place)\b|^(?:i?phone|android|keys?|wallet|purse|glasses|car|bike|way|location|place|position|address|self|soul ?mate|passion|purpose|calling|path|dog|cat|pets?|friends?|family|mom|dad|mother|father|brother|sister|wife|husband|partner|air ?pods|headphones|watch|remote|tablet|laptop|computer|package|parcel|order|flight|hotel|job|name|voice|age|ip|love|peace|style|type|size|match|house|home|room|luggage|bag|shoes|answer|mistake|problem|error|bug)s?(?:\s+(?:address|number|again|online|please))*$/i;
/** Asked of the internet, whatever else it says. */
const ON_THE_WEB = /\b(?:online|on(?:line| the| youtube| google| wikipedia| reddit| amazon| spotify| facebook)?\s*(?:web|internet|net)|in the news|near me|nearby|on (?:youtube|google|wikipedia|reddit|amazon|spotify|facebook)|https?:|www\.)/i;

type Thing = Pick<PcAsk, "query" | "what" | "types" | "newest"> & { /** surely a file, a folder or an app */ sure: boolean; mine: boolean };

/** What a phrase asks for: "my latest tax pdf" -> tax, *.pdf, the newest first. */
function thing(said: string): Thing | null {
  let rest = unquoted(said);
  const lead = rest.match(/^(?:(all|any|every|some|each)(?:\s+of)?(?:\s+|$))?(?:(the|my|our|an?|this|that|these|those)(?:\s+|$))?/i);
  const all = !!lead?.[1], mine = /^(?:my|our)$/i.test(lead?.[2] ?? ""), loose = /^an?$/i.test(lead?.[2] ?? "");
  rest = rest.slice(lead?.[0].length ?? 0).trim();
  const newest = /^(?:latest|newest|most recent|recent|last)\s+/i.test(rest);
  if (newest) rest = rest.replace(/^(?:latest|newest|most recent|recent|last)\s+/i, "");
  const as = (query: string, more: Partial<Thing>): Thing => ({ query: unquoted(query).replace(/^(?:the|my|an?)\s+(?=\S)/i, ""), sure: true, mine, ...(newest ? { newest } : {}), ...more });
  const made = (about: string | undefined, types: string, sure: boolean): Thing => (about ? as(about, { what: "file", types, sure }) : as(types, { what: "file", sure }));
  if (!rest) return null;
  if (/^[^\s]*\*[^\s]*$/.test(rest) || FILE_NAME.test(rest)) return as(rest, { what: "file" });
  const ext = rest.match(EXT_FILES);
  if (ext) return as(`*.${ext[1].toLowerCase()}`, { what: "file" });
  let m = rest.match(FILE_FIRST);
  if (m) return as(m[2] ?? "*", { what: /^file/i.test(m[1]) ? "file" : "folder" });
  m = rest.match(KIND_FIRST);
  if (m) return made(/^screen ?shots?$/i.test(m[1]) && !m[3] ? "screenshot" : m[3], globsFor(m[1]), mine || !!m[2] || (all && !m[3]) || /\s(?:called|named|titled)\s/i.test(rest));
  m = rest.match(FILE_LAST);
  if (m) {
    const kind = m[1].match(KIND_LAST), last = kind?.[2] ?? m[1];
    const types = /^file/i.test(m[2]) ? globsFor(last) || (new RegExp(`^(?:${EXT})$`, "i").test(last) ? `*.${last.toLowerCase()}` : "") : "";
    if (types) return made(kind?.[1], types, true);
    return as(m[1], { what: /^file/i.test(m[2]) ? "file" : "folder" });
  }
  m = rest.match(KIND_LAST);
  if (m) return made(m[1], globsFor(m[2]), mine || newest);
  m = rest.match(APP_LAST);
  if (m) return as(/\sbrowser$/i.test(rest) ? rest : m[1], { what: "app", sure: !loose && !/\b(?:good|best|free|cheap|new|better|web)\b/i.test(rest) && m[1].split(/\s+/).length <= 3 });
  return as(rest, { sure: false });
}

// ------------------------------------------------------------------ the message

const LOOK = String.raw`(?:find|locate|search(?:\s+for)?|look\s+for|hunt\s+for|track\s+down)`;
const HEAD = String.raw`(?:files?|${ALL_KINDS})(?:\s+files?)?`;
const FIND_IT = new RegExp(String.raw`^(?:(?:try\s+to\s+|go\s+)?${LOOK}|where(?:'s|\s+is|\s+are)|look\s+(?:again|harder)(?:\s+for)?)(?:\s+(?:it|that|them|this|one|the\s+(?:app|file|folder|program)))?(?:\s+(?:in|on|inside)\s+(${PLACE}))?$`, "i");
const PLACE_FOR = new RegExp(String.raw`^(?:search|look|check|scan|go|grep)(?:\s+(?:through|in|inside|on|around|all\s+over))?\s+(${PLACE})\s+for\s+(.+)$`, "i");
const HOLDING = new RegExp(String.raw`^(?:(?:find|show|list|get|locate|search\s+for|look\s+for|which|what)(?:\s+me)?\s+)(?:(?:all|any|every)\s+)?(?:(?:the|my|of\s+my)\s+)?(${HEAD})(?:\s+(?:in|on|inside)\s+(${PLACE}))?\s+(?:(?:that|which)\s+)?(?:contain(?:s|ing)?|mention(?:s|ing)?|say(?:s|ing)?|include(?:s|ing)?|(?:has|have|having|with)\s+the\s+(?:words?|text|phrase|line)|talk(?:s|ing)?\s+about)\s+(.+)$`, "i");
const THE_WORDS = /^(?:find|search\s+for|look\s+for)\s+the\s+(?:words?|text|phrase)\s+(.+)$/i;
const GREP = /^grep\s+(?:for\s+)?(.+)$/i;
const INSTALLED = /^(?:where(?:'s|\s+is|\s+are)|is|do\s+i\s+have|find)\s+(.+?)\s+(?:already\s+)?installed$/i;
const WHERE_KEPT = /^where\s+(?:did|do|have)\s+i\s+(?:save|saved|put|keep|kept|leave|left|store|stored|download|downloaded)\s+(.+)$/i;
const WHERE_IS = /^(?:show\s+me\s+)?where(?:'s|\s+is|\s+are)?\s+(.+?)(?:\s+(?:is|are|located|saved|stored|kept))*$/i;
const HAVE = /^(?:is|are)\s+there\s+((?:an?|any)\s+.+)$|^(?:do|have)\s+i\s+(?:have|got)\s+((?:an?|any)\s+.+)$/i;
const FIND = new RegExp(String.raw`^${LOOK}(?:\s+me)?\s+(.+)$`, "i");
const LIST = /^(?:list|show\s+me|show|get\s+me|get)\s+(.+)$/i;

/** What a message asks to find on this computer, or null when it asks nothing of the kind. */
export function pcSearch(input: string): PcAsk | null {
  let text = input.trim().replace(/’/g, "'").replace(/(?<!\*)[.!?]+$/, "").replace(POLITE, "").trim();
  while (TAIL.test(text)) text = text.replace(TAIL, "").trim();
  if (!text || text.length > 200) return null;
  if (sought) {
    const it = text.match(FIND_IT);
    if (it) return { ...sought, place: it[1] ? placeSaid(it[1]) : "", by: "name" };
  }
  if (ON_THE_WEB.test(text) || /^find\s+out\b/i.test(text)) return null;

  // Words in files: grep.
  let m = text.match(PLACE_FOR);
  if (m) {
    const t = thing(m[2]);
    return t && { query: t.query, ...pick(t), place: placeSaid(m[1]), by: t.types || t.what || /[*]/.test(t.query) ? "name" : /^grep/i.test(text) ? "lines" : "both" };
  }
  m = text.match(HOLDING);
  if (m) {
    const [words, place] = m[2] ? [m[3], placeSaid(m[2])] : splitPlace(m[3]);
    const types = globsFor(m[1]);
    return { query: unquoted(words), what: "file", ...(types ? { types } : {}), place: place ?? "", by: "lines" };
  }
  m = text.match(GREP);
  if (m || THE_WORDS.test(text)) {
    const [words, place] = splitPlace((m ?? text.match(THE_WORDS)!)[1]);
    return place === undefined && !m ? null : { query: unquoted(words), place: place ?? "", by: "lines" };
  }

  // Names: glob.
  m = text.match(INSTALLED);
  if (m) {
    const t = thing(m[1]);
    return t && { query: t.query, what: "app", place: "", by: "name" };
  }
  const [said, place] = splitPlace(text);
  const kept = said.match(WHERE_KEPT), where = said.match(WHERE_IS), have = said.match(HAVE), look = said.match(FIND), list = said.match(LIST);
  const words = kept?.[1] ?? where?.[1] ?? have?.[1] ?? have?.[2] ?? look?.[1] ?? list?.[1];
  if (!words || MINE_OWN.test(words)) return null;
  const t = thing(words);
  if (!t || !t.query) return null;
  // Surely a file, a place on this computer said, or "find my resume": anything else may be the web's, or just talk.
  const bare = !!(look && t.mine) && t.query.split(/\s+/).length <= 5 && !NOT_A_FILE.test(t.query);
  if (list ? !(t.types || /\*/.test(t.query)) || !(t.sure || place !== undefined) : !(t.sure || place !== undefined || kept || bare)) return null;
  return { query: t.query, ...pick(t), place: place ?? "", by: place === undefined || t.sure || t.types ? "name" : "both" };
}
const pick = ({ what, types, newest }: Thing) => ({ ...(what ? { what } : {}), ...(types ? { types } : {}), ...(newest ? { newest } : {}) });

const NTH: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, seventh: 7, eighth: 8, last: -1 };
const ONE = String.raw`(?:it|that|this|(?:that|this|the)\s+(?:one|file|folder|app|result|document)|(?:the\s+)?(${Object.keys(NTH).join("|")})(?:\s+(?:one|file|folder|app|result|document))?|(?:the\s+)?(?:number|no\.?|#)\s*(\d+))`;
const OPEN_ONE = new RegExp(String.raw`^(?:open(?:\s+up)?|show(?:\s+me)?|launch|start|run|view|play|read)\s+${ONE}$`, "i");
const WHERE_ONE = new RegExp(String.raw`^(?:where(?:'s|\s+is)\s+${ONE}(?:\s+(?:saved|located|stored|at))*|(?:open|show(?:\s+me)?)\s+(?:its|the)\s+(?:containing\s+)?(?:folder|location)|(?:open|show(?:\s+me)?)\s+${ONE}\s+in\s+(?:its|the)\s+(?:folder|file\s+explorer))$`, "i");

/** "Open it", "open the second one", "where is it": about what was just found, or null when nothing was. */
export function foundCommand(input: string): FoundCommand | null {
  if (!found) return null;
  const text = input.trim().replace(/’/g, "'").replace(/[.!?]+$/, "").replace(POLITE, "").replace(TAIL, "").trim();
  const open = text.match(OPEN_ONE), where = open ? null : text.match(WHERE_ONE);
  const m = open ?? where;
  if (!m) return null;
  const word = m[1] ?? m[3], digits = m[2] ?? m[4];
  return { kind: open ? "open" : "where", nth: word ? NTH[word.toLowerCase()] : digits ? Number(digits) : 1 };
}
