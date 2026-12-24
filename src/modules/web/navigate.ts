// Turn "go to youtube and search ASMR" into a real browser address. Pure: no browser, no network,
// so navigate.check.ts runs it in Node. ARC 1 fills site and query; this only builds the URL.

/** `sites`: for "open youtube and facebook", every site asked for, each to open in a tab of its own (`arguments.site`
 *  is the first). */
export type WebCall = { name: "open_browser" | "search_web" | "read_page"; arguments: Record<string, string>; sites?: string[] };

/** Offered to ARC 1. It picks one and anchors the fields in the message's own words. */
export const WEB_TOOLS = [
  {
    name: "open_browser",
    description: "Open a website in my browser. Use when they say go to, open, or navigate to a site, including searching on that site.",
    parameters: [
      { name: "site", type: "string", description: "The site to open, such as youtube, github, or a url", required: true },
      { name: "query", type: "string", description: "What to search for on that site", required: false },
    ],
  },
  {
    name: "search_web",
    description: "Search the internet and read pages so the answer has context from the web.",
    parameters: [{ name: "query", type: "string", description: "The words to search for", required: true }],
  },
  {
    name: "read_page",
    description: "Read one web page so the answer has that page as context.",
    parameters: [{ name: "url", type: "string", description: "The page address", required: true }],
  },
];

/** What browserUrl returns for words that are a web search, not a site: "search:<words>" (see toTarget in client.ts). */
export const WEB_SEARCH = "search:";

const SITES: { names: string[]; home: string; search: (q: string) => string }[] = [
  { names: ["youtube", "yt"], home: "https://www.youtube.com/", search: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` },
  // Google's own results page challenges an automated browser on sight (a CAPTCHA), so "google X" is a web search made by
  // Arcanus's relay, which asks your SearXNG (Google and the rest) first, else Google and DuckDuckGo. Its home page still
  // opens, for you to use by hand.
  { names: ["google"], home: "https://www.google.com/", search: (q) => `${WEB_SEARCH}${q}` },
  { names: ["github"], home: "https://github.com/", search: (q) => `https://github.com/search?q=${encodeURIComponent(q)}&type=repositories` },
  { names: ["wikipedia", "wiki"], home: "https://en.wikipedia.org/", search: (q) => `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(q)}` },
  { names: ["reddit"], home: "https://www.reddit.com/", search: (q) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}` },
  { names: ["maps"], home: "https://maps.google.com/", search: (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` },
];

const GO = /^(?:(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:pull up|open)|(?:please\s+)?(?:go\s*to|navigate to|take me to|browse to))\s+([\s\S]+)$/i;
const AND_SEARCH = /^(.*?)(?:\s+and\s+|\s*,\s*)(?:search(?:\s+for)?|look up|find)\s+(.+)$/i;
const ASK = /^(?:please\s+)?(?:search(?:\s+(?:the\s+)?(?:web|internet|online))?(?:\s+for)?|google|look\s+up|find\s+online)\s+([\s\S]+)$/i;

/** "Play halo by beyoncé", "listen to asmr on youtube", "watch the eclipse on youtube": a video, on YouTube. Not a game to
 *  play with me, nor "watch" alone, which is said of much else. */
const PLAY = /^(?:please\s+)?(?:(?:play|listen\s+to)\s+(?:me\s+)?([\s\S]+?)(?:\s+(?:on|in|from)\s+(?:youtube|yt))?|watch\s+([\s\S]+?)\s+(?:on|in|from)\s+(?:youtube|yt))[?.!]*$/i;
const NOT_A_VIDEO = /^(?:a |the |some )?(?:games?|chess|cards|tag|hide and seek|dead|dumb|along|with|this|that|it|me|my|your|again|next|a role|the role|devil'?s advocate)\b|\bwith (?:me|you)\b|\bgames?$/i;
/** What a message asks to have played, or "". */
export function playAsk(text: string): string {
  const m = text.trim().match(PLAY);
  const what = (m?.[1] ?? m?.[2] ?? "").replace(FILLER, "").trim();
  return NOT_A_VIDEO.test(what) ? "" : what;
}

const keyOf = (site: string) =>
  site.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").replace(/\.(?:com|org|net)$/, "");

const known = (site: string) => {
  const key = keyOf(site.split(/\s+and\s+|\s+search\b/i)[0] ?? site);
  return SITES.find((s) => s.names.includes(key));
};

/** A website Arcanus knows by name ("youtube"), so "open youtube" means the site, never an app. */
export const isSite = (site: string) => !!known(site);

/**
 * An address a browser can open, or "search:<words>" when the words name no site: a web search, made by the relay.
 * A known site with a query uses that site's search. Never a search engine's results page: those challenge an
 * automated browser with a CAPTCHA.
 */
export function browserUrl(site: string, query = ""): string {
  const q = query.trim().replace(/^(?:search(?:\s+for)?|look up|find)\s+/i, "").trim();
  const raw = site.trim();
  const hit = known(raw);
  // "github.com/gpbacay/arcane" is a page of it, not its home: opened as the address it is, below.
  if (hit && (q || !/^(?:https?:\/\/)?[\w.-]+\.[a-z]{2,}\/\S+$/i.test(raw))) return q ? hit.search(q) : hit.home;
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    const on = known(url.hostname);
    return q && on ? on.search(q) : q ? `${WEB_SEARCH}${url.hostname} ${q}` : url.href;
  }
  if (!q && /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(raw)) return `https://${raw}`;
  if (!q && /^[a-z0-9-]+$/i.test(raw)) return `https://www.${raw.toLowerCase()}.com/`;
  const words = [raw, q].filter(Boolean).join(" ");
  if (!words) throw new Error("Which site should I open?");
  return `${WEB_SEARCH}${words}`;
}

// Words after a site that say where or how to open it, not what to open: "open youtube to your browser", "open github
// for me", "open youtube and facebook at the same time in the brwoser". Left on, "youtube to your browser" is a site no
// one knows, and was searched for on the web. "br…" takes the browser however it is typed ("brwoser", "broswer").
const FILLER =
  /(?:\s+(?:(?:to|in|on|into|with)\s+(?:(?:your|my|the|a|new|separate|different|its own|their own)\s+)*(?:own\s+)?(?:web\s+)?(?:br\w{3,8}|tabs?|windows?|computer|pc|laptop|machine|device)|at the same time|at once|simultaneously|together|both|for me|please|now|right now|again))+$/i;

// ponytail: up to 6 sites from one message; the browser's own limit (12 tabs) is the real one.
const MAX_SITES = 6;
const LIST = /\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s+plus\s+|\s+(?:and\s+)?then\s+/i;

/**
 * The sites in "youtube and facebook", "youtube, facebook and github", "both reddit and wikipedia.org": two or more,
 * each one word (a site or an app), a domain or an address. Nothing for anything else, so "the terms and conditions
 * page" is still one thing to open.
 */
function sitesIn(rest: string): string[] {
  const parts = rest
    .replace(/^(?:both|all(?: of)?)\s+/i, "")
    .split(LIST)
    .map((part) => part.replace(/^(?:the|then)\s+/i, "").trim())
    .filter(Boolean);
  if (parts.length < 2) return [];
  const one = (part: string) => isSite(part) || /^https?:\/\/\S+$/i.test(part) || /^[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:\/\S*)?$/.test(part) || /^[\w-]+$/.test(part);
  return parts.every(one) ? [...new Set(parts)].slice(0, MAX_SITES) : [];
}

/** A search, unless it names a known site ("asmr on youtube", "youtube for asmr"): then that site's own search. */
function searchCall(query: string): WebCall {
  const q = query.replace(/[?.!]+$/, "").trim();
  const on = q.match(/^(.+?)\s+(?:on|in|at|from)\s+(\S+)$/i);
  if (on && known(on[2])) return { name: "open_browser", arguments: { site: on[2], query: on[1] } };
  const at = q.match(/^(\S+)\s+for\s+(.+)$/i);
  if (at && known(at[1])) return { name: "open_browser", arguments: { site: at[1], query: at[2] } };
  return { name: "search_web", arguments: { query: q } };
}

/**
 * The web action spelled out in the message, or null when it isn't a command.
 * Used when ARC 1 holds a tool back, and as the tool ARC 1 is asked to fill when the command is plain.
 */
export function commandTool(text: string): WebCall | null {
  const what = playAsk(text);
  if (what) return { name: "open_browser", arguments: { site: "youtube", query: what } };
  const go = text.trim().match(GO);
  if (go) {
    const rest = go[1].replace(/[?.!]+$/, "").replace(FILLER, "").trim();
    const and = rest.match(AND_SEARCH);
    if (and) return { name: "open_browser", arguments: { site: and[1].trim(), query: and[2].replace(FILLER, "").trim() } };
    // "open youtube and facebook": each in a tab of its own.
    const sites = sitesIn(rest);
    if (sites.length) return { name: "open_browser", arguments: { site: sites[0] }, sites };
    const link = rest.match(/\bhttps?:\/\/\S+/i)?.[0];
    return { name: "open_browser", arguments: link ? { site: link } : { site: rest } };
  }
  const link = text.match(/\bhttps?:\/\/[^\s<>"')\]]+/i)?.[0];
  if (link) return { name: "read_page", arguments: { url: link } };
  const ask = text.trim().match(ASK);
  if (ask) return searchCall(ask[1].replace(/\s+(?:online|on the (?:web|internet))\s*[?.!]*$/i, ""));
  if (/\b(?:search|google|look up|on the (?:web|internet)|online)\b/i.test(text)) {
    const query = text.replace(/\b(?:please\s+)?(?:search(?:\s+(?:the\s+)?(?:web|internet|online))?(?:\s+for)?|google|look up|find online)\b/gi, " ").replace(/\s+/g, " ").trim();
    return query ? searchCall(query) : null;
  }
  return null;
}

const filled = (args: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(args).flatMap(([k, v]) => (typeof v === "string" && v.trim() ? [[k, v.trim()]] : [])));

/**
 * ARC 1's tool, with arguments filled in. A command already names its fields ("go to youtube and search ASMR",
 * "search asmr"); those win, because ARC 1 anchors a span and can put the same word in both fields, or cut a word
 * short ("you" out of "youtube"). ARC 1 only fills what the command left out.
 */
export function mergeCall(arc: { name: string; arguments: Record<string, unknown> } | null, fallback: WebCall | null): WebCall | null {
  if (fallback) {
    const fromArc = arc?.name === fallback.name ? filled(arc.arguments) : {};
    return { name: fallback.name, arguments: { ...fromArc, ...fallback.arguments }, ...(fallback.sites ? { sites: fallback.sites } : {}) };
  }
  if (!arc || (arc.name !== "open_browser" && arc.name !== "search_web" && arc.name !== "read_page")) return null;
  return { name: arc.name, arguments: filled(arc.arguments) };
}
