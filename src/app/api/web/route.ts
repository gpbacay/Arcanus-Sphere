// Arcanus's browser relay: the one part of the app that runs on a server. A browser page can't read other sites
// (CORS), so this fetches a page or a search for it and hands back text. It runs only when you browse, ask Arcanus
// to look something up, or ask a fact your books don't hold (the question alone is sent); your chats never come here.
//   GET /api/web?url=https://…  -> Page   (title + readable text with links)
//   GET /api/web?q=…            -> { results, engine, brief?, check? }   (your SearXNG, else Google by plain fetch (works deployed), else
//                                   Google in the live browser merged with DuckDuckGo, else DuckDuckGo, else free-search,
//                                   else DuckDuckGo, Brave or Bing in the live browser, else Wikipedia. Offline, nothing
//                                   comes here: Arcanus answers from its books and almanac)
//   GET /api/web?media=…        -> Media  (what the results page shows round the links: YouTube's videos for those words,
//                                   the song they name (iTunes, Deezer, LRCLIB) and Wikipedia's page about them)
//   GET /api/web?images=…       -> { results }   (Google's pictures)
//   GET /api/web?video=<id>     -> { title, channel }   (what YouTube says a video is)
//   GET /api/web?picture=https://… -> the picture itself: the search engine is a sealed page and can't load one
// Opening a page in the machine's own browser is not here: that acts on the computer, so it is /api/device's, which
// only this machine can call. This route also serves a phone on the same network (the AR page), so it can only be
// kept to Arcanus's own page: a request must carry the x-arcanus header, which another site in someone's browser
// can't send without a preflight this route never answers.
// ponytail: that header is no secret. Anyone who can reach the port can read public pages through the relay, so keep
// `npm run dev:https` to networks you trust, and add real authentication and a rate limit before putting it online.
// DNS is checked before each hop, not pinned for the connection (rebinding can slip through).
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { aboutIn, firstLines, isVideoId, readYouTube, songIn, videoUrl, type Media, type Video } from "@/shared/media";
import { readBrief, readDuckDuckGo, readGoogleCse, readHtml, readSearxng, readWikipedia, type Page, type Result } from "@/shared/html";
import { privateAddress } from "@/shared/loopback";
import { inBrowser } from "@/pages/api/browser";
import { freeSearch } from "./free-search";

export const dynamic = "force-dynamic";

const MAX_BYTES = 3_000_000;
// Says who is asking, in the form bots use ("Mozilla/5.0 (compatible; …)"): a site can tell Arcanus apart and treat it
// as it likes. Not a browser's name and not a spoofed one. (Arcanus's live browser is a real browser, and says it is ordinary Chrome: see ordinary() in pages/api/browser.ts.)
const UA = "Mozilla/5.0 (compatible; Arcanus/0.1; local assistant)";

/** Only public http(s) addresses: the relay must not become a way into the machine or network it runs on. */
async function checkTarget(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("Only http and https pages open.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(privateAddress)) throw new Error("Private and local network addresses don't open here.");
}

/** Fetch with each redirect checked the same way as the first address. */
async function get(href: string, accept = "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5") {
  let url = new URL(href);
  for (let hop = 0; hop < 6; hop++) {
    await checkTarget(url);
    const res = await fetch(url, { redirect: "manual", headers: { "user-agent": UA, accept, "accept-language": "en" }, signal: AbortSignal.timeout(12_000) });
    const next = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    return { res, url };
  }
  throw new Error("Too many redirects.");
}

/** The body, cut off at MAX_BYTES. */
async function bytes(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return Buffer.concat(chunks);
}
const body = async (res: Response) => new TextDecoder().decode(await bytes(res));

/** Bing's results as its page holds them. textContent, not innerText: a tab nobody looks at isn't laid out, and its
 *  innerText was empty. */
const BING = `[...document.querySelectorAll("#b_results > li.b_algo")].map((li) => { const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim(); return { title: text(li.querySelector("h2")), url: li.querySelector("h2 a")?.href ?? "", snippet: text(li.querySelector(".b_caption p, p")) }; })`;

/** DuckDuckGo's own page (not its HTML-only one, which shows the browser a picture check on sight) draws its results
 *  after it loads: waited for up to 6 s, or until it shows its check instead. A dated snippet holds the date in a span
 *  of its own before the text ("May 8, 2025There are…"): only the last span is read. */
const DUCK = `new Promise((done) => { const until = Date.now() + 6000; const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim(); const read = () => { const rows = [...document.querySelectorAll("article[data-testid=result]")]; const blocked = /anomaly\\.js|bots use DuckDuckGo too/i.test(document.documentElement.outerHTML); if (!rows.length && !blocked && Date.now() < until) return void setTimeout(read, 150); done({ blocked, results: rows.map((a) => { const link = a.querySelector("[data-testid=result-title-a]"); return { title: text(link), url: link?.href ?? "", snippet: text(a.querySelector("[data-result=snippet] span > span:last-child") ?? a.querySelector("[data-result=snippet]")) }; }).filter((r) => r.title && /^https?:/.test(r.url)) }); }; read(); })`;

/** Brave Search's results. Its links are cloaked on purpose (/go/v1#…, opened only by a click), so the address is the
 *  one it shows under the title ("https://en.wikipedia.org › wiki › World_War_II"), joined back with "/". When that
 *  line is page titles rather than path parts ("britannica.com › history › wars, battles & …") only the site is kept:
 *  the site is what verify.ts weighs. A dated snippet starts with its date in a span of its own, which is left out. */
const BRAVE = `[...document.querySelectorAll("[data-type=web]")].map((e) => { const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim(); const parts = text(e.querySelector(".snippet-url")).split(/\\s*›\\s*/); return { title: text(e.querySelector(".search-snippet-title")), url: parts.slice(1).every((p) => /^[^\\s?#]+$/.test(p)) ? parts.join("/") : parts[0], snippet: text(e.querySelector(".generic-snippet .content > span:not(.t-secondary)")) }; }).filter((r) => r.title && /^https?:\\/\\/[^\\s/]+/.test(r.url))`;

/** Google's results, read in the live browser (its plain HTML needs JavaScript since 2025, so a fetch gets nothing).
 *  A result is a link holding an <h3>; its snippet is the featured answer's text (.hgKElc) when Google shows one, else
 *  its usual snippet line. Google's class names change: when none match, the block's own words stand in. `blocked`:
 *  Google sent its "unusual traffic" check (/sorry/) or a consent page instead. */
const GOOGLE = `new Promise((done) => { const until = Date.now() + 6000; const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim(); const read = () => { const blocked = /\\/sorry\\//.test(location.pathname) || /^consent\\./.test(location.hostname) || !!document.querySelector("#captcha-form, form[action*=sorry]"); const links = [...document.querySelectorAll("#rso a:has(h3), #search a:has(h3)")]; if (!links.length && !blocked && Date.now() < until) return void setTimeout(read, 150); const seen = new Set(); done({ blocked, results: links.flatMap((a) => { const url = a.href; if (!/^https?:/.test(url) || /^https?:\\/\\/([^/]*\\.)?google\\.[a-z.]+\\//.test(url) || seen.has(url)) return []; seen.add(url); const title = text(a.querySelector("h3")); const box = a.closest(".MjjYud, div.g, [data-hveid]") ?? a.parentElement; const line = text(box?.querySelector(".hgKElc, .VwiC3b, [data-sncf], [style*=line-clamp]")) || text(box).replace(title, "").slice(0, 400); return title ? [{ title, url, snippet: line }] : []; }) }); }; read(); })`;

/** Bing's links go through bing.com/ck/a, with the address inside as "a1" and base64url: the address itself. */
function readBing(results: Result[] | null | undefined): Result[] {
  return (results ?? []).flatMap((r) => {
    let url = r.url;
    try {
      const inner = new URL(url).hostname.endsWith("bing.com") ? new URL(url).searchParams.get("u") : null;
      if (inner?.startsWith("a1")) url = Buffer.from(inner.slice(2), "base64url").toString("utf8");
    } catch {
      return [];
    }
    return /^https?:\/\//.test(url) && r.title ? [{ ...r, url }] : [];
  });
}

/** DuckDuckGo's HTML page by plain fetch: fast, and empty when it answers bots with its check. */
const duckHtml = (q: string) =>
  get(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`).then(async ({ res }) => readDuckDuckGo(await body(res)), () => [] as Result[]);

/** Google's results first, then DuckDuckGo's that Google didn't list: two engines put more independent sites in front
 *  of verify.ts than one does, and it confirms an answer only when sites agree. */
const both = (first: Result[], more: Result[]) => [...first, ...more.filter((r) => !first.some((f) => f.url === r.url))].slice(0, 14);

/** Arcanus's own SearXNG, as `npm run searxng` installs it (no Docker). */
const SEARXNG_PY = path.join(process.cwd(), ".searxng", "venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const searxSlot = globalThis as typeof globalThis & { __searxngAt?: number };

/** Start the installed SearXNG (searxng/run.py), at most once a minute: one left running from an earlier server holds
 *  its port, and a second one started then only exits. */
function startSearxng() {
  if (Date.now() - (searxSlot.__searxngAt ?? 0) < 60_000) return;
  searxSlot.__searxngAt = Date.now();
  const child = spawn(SEARXNG_PY, [path.join(process.cwd(), "searxng", "run.py")], { stdio: "ignore", windowsHide: true });
  child.on("error", () => undefined);
  process.once("exit", () => child.kill());
}

/** SearXNG (docs.searxng.org), a metasearch engine: Google (its "google cse" engine), Bing, DuckDuckGo and Brave in one
 *  answer, ranked by how many of them found each page, with no key and no account. Yours at SEARXNG_URL, else Arcanus's
 *  own on 127.0.0.1:8888, started here when it isn't answering (the first search meanwhile goes to the engines below).
 *  Plain fetch, not get(): it is on this machine, which get() refuses on purpose, and its address is yours, not a
 *  page's. Google's own results page shows a headless browser its CAPTCHA on sight (seen 2026-12-20), and its free
 *  Custom Search JSON API ends on 2027-01-01. */
async function searxng(q: string): Promise<{ results: Result[]; engines: string[] }> {
  const mine = process.env.SEARXNG_URL?.replace(/\/+$/, "");
  const base = mine || (existsSync(SEARXNG_PY) ? "http://127.0.0.1:8888" : "");
  if (!base) return { results: [], engines: [] };
  try {
    const res = await fetch(`${base}/search?q=${encodeURIComponent(q)}&format=json&language=en&safesearch=0`, { signal: AbortSignal.timeout(12_000) });
    return res.ok ? readSearxng(await res.json()) : { results: [], engines: [] };
  } catch (err) {
    if (!mine) startSearxng();
    throw err;
  }
}

// Google's results with no browser, no process and no key: the request Google's own embedded search box makes, which
// shows no CAPTCHA, so it works on a deployed copy. SearXNG's "google cse" engine does the same. The engine ID is
// blackle.com's public one (as SearXNG ships it), because a new one of your own searches at most 50 sites.
// ponytail: Google ends whole-web search for these engines on 2027-01-01. Whether that takes this one isn't known; when
// it stops answering, the engines below do, and SEARXNG_URL is the way to add more.
const CSE = "partner-pub-8993703457585266:4862972284";
let cse: { token: string; version: string; until: number } | null = null;

async function google(q: string, pictures = false): Promise<Result[]> {
  if (!cse || Date.now() > cse.until) {
    // cse.js ends with its settings, ({…}); — the token for the search is in them.
    const js = await body((await get(`https://www.google.com/cse/cse.js?cx=${CSE}`, "*/*")).res);
    const set = JSON.parse(js.slice(js.lastIndexOf("({") + 1, js.lastIndexOf("});") + 1)) as { cse_token: string; cselibVersion: string };
    cse = { token: set.cse_token, version: set.cselibVersion, until: Date.now() + 60 * 60_000 };
  }
  // cselibv and rurl must be there, or Google answers 403.
  const ask = new URLSearchParams({ cx: CSE, q, num: "20", hl: "en", cse_tok: cse.token, cselibv: cse.version, rurl: "", callback: "_", ...(pictures && { searchtype: "image" }) });
  try {
    return readGoogleCse(await body((await get(`https://cse.google.com/cse/element/v1?${ask}`, "*/*")).res));
  } catch (err) {
    cse = null; // a token Google no longer takes: a new one next time
    throw err;
  }
}

// When Google last showed the live browser its check. Asked again before this long has passed, it only checks again.
// ponytail: a fixed 30 min; Google's own lockouts vary.
let googleBlocked = 0;
const GOOGLE_REST = 30 * 60_000;

async function search(q: string): Promise<{ results: Result[]; engine: string; brief?: string; check?: string }> {
  // SearXNG first when you run one: Google and the other engines in one answer. Else Google by plain fetch. Else Google
  // in the live browser, whose profile is kept (once you clear Google's check in it, the `check` handoff below, it lets
  // it through for a while), with DuckDuckGo's fetch asked at the same time and merged in.
  const meta = await searxng(q).catch(() => ({ results: [] as Result[], engines: [] as string[] }));
  if (meta.results.length) return { results: meta.results, engine: `SearXNG${meta.engines.length ? ` (${meta.engines.join(", ")})` : ""}` };
  const direct = await google(q).catch(() => [] as Result[]);
  if (direct.length) return { results: direct.slice(0, 14), engine: "Google" };
  const page = `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=en`;
  const duck = duckHtml(q);
  let check: string | undefined;
  let found: Result[] = [];
  if (Date.now() - googleBlocked > GOOGLE_REST) {
    try {
      const seen = await inBrowser<{ blocked: boolean; results: Result[] }>(page, GOOGLE);
      found = seen.results;
      if (seen.blocked) {
        googleBlocked = Date.now();
        check = page;
      }
    } catch {
      /* no Chromium-based browser here: the engines below */
    }
  }
  if (found.length) {
    const more = await duck;
    return { results: both(found, more), engine: more.length ? "Google + DuckDuckGo" : "Google" };
  }
  const ducked = await duck;
  if (ducked.length) return { results: ducked, engine: "DuckDuckGo" };
  try {
    const brief = (await freeSearch().research(q)).slice(0, 3500);
    const results = readBrief(brief);
    if (brief) return { results, engine: "free-search", brief };
  } catch {
    /* uvx missing, or the engines blocked this process: the live browser below */
  }
  // Google and DuckDuckGo's fetch both turned Arcanus away: DuckDuckGo's own page in the live browser (it lets ordinary
  // Chrome through, pages/api/browser.ts), then Brave Search, then Bing. Wikipedia only when none answer: one site, which
  // can never confirm an answer (brain/verify.ts).
  // `check`: Google (or DuckDuckGo) showed the browser its check for a person, so the address goes back with the
  // results: Arcanus opens it for you to clear (web/handoff.ts), then asks again.
  try {
    const own = `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;
    const seen = await inBrowser<{ blocked: boolean; results: Result[] }>(own, DUCK);
    if (seen.results.length) return { results: seen.results, engine: "DuckDuckGo (live browser)" };
    if (seen.blocked) check ??= own;
    const brave = (await inBrowser<Result[] | undefined>(`https://search.brave.com/search?q=${encodeURIComponent(q)}`, BRAVE)) ?? [];
    if (brave.length) return { results: brave, engine: "Brave Search (live browser)" };
    const bing = readBing(await inBrowser<Result[]>(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en`, BING));
    if (bing.length) return { results: bing, engine: "Bing (live browser)" };
  } catch {
    /* no Chromium-based browser here: Wikipedia below */
  }
  const { res } = await get(`https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=8&srsearch=${encodeURIComponent(q)}`, "application/json");
  return { results: readWikipedia(JSON.parse(await body(res))), engine: "Wikipedia", check };
}

/** JSON from one of the open catalogues below, or null: each only adds to a results page, so none may fail it. */
const catalogue = (url: string): Promise<unknown> =>
  get(url, "application/json").then(async ({ res }) => (res.ok ? JSON.parse(await body(res)) : null)).catch(() => null);

const oembed = (id: string) => get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(videoUrl(id))}`, "application/json");

/** YouTube's videos for `q`, from its own results page. One whose owner doesn't let it play on other sites (YouTube
 *  answers 401 or 403 for it) goes after those that do: the first is the one Arcanus plays. */
async function youtube(q: string): Promise<Video[]> {
  const page = await get(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`).then(({ res }) => body(res), () => "");
  const videos = readYouTube(page);
  const refused = new Set<Video>();
  await Promise.all(videos.slice(0, 3).map((v) => oembed(v.id).then(({ res }) => void ((res.status === 401 || res.status === 403) && refused.add(v)), () => undefined)));
  return [...videos.filter((v) => !refused.has(v)), ...refused];
}

/** What a results page shows round its links. Four open catalogues, none with a key; Deezer and LRCLIB are asked only
 *  about a song that was recognised. */
async function media(q: string): Promise<Media> {
  const e = encodeURIComponent;
  const [videos, songs, wiki] = await Promise.all([
    youtube(q),
    catalogue(`https://itunes.apple.com/search?entity=song&limit=8&term=${e(q.replace(/^(?:play|listen to)\s+/i, ""))}`),
    catalogue(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=1&prop=extracts|pageimages|description|info&inprop=url&exintro=1&explaintext=1&exsentences=3&piprop=thumbnail&pithumbsize=480&format=json&gsrsearch=${e(q)}`),
  ]);
  const song = songIn(q, songs, videos);
  if (song) {
    const [artists, lyrics] = await Promise.all([
      catalogue(`https://api.deezer.com/search/artist?limit=5&q=${e(song.artist)}`),
      catalogue(`https://lrclib.net/api/search?track_name=${e(song.title)}&artist_name=${e(song.artist)}`),
    ]);
    const them = (artists as { data?: { name?: string; picture_medium?: string }[] } | null)?.data?.find((a) => a.name?.toLowerCase() === song.artist.toLowerCase());
    song.photo = them?.picture_medium;
    song.lyrics = firstLines(lyrics, song.artist);
  }
  return { videos, song, about: aboutIn(q, wiki) };
}

/** A picture's own bytes. Never an SVG: it is a document, and could run a script as if it were Arcanus's. */
async function picture(url: string) {
  const { res } = await get(url, "image/avif,image/webp,image/*;q=0.8");
  const type = res.headers.get("content-type")?.split(";")[0].trim() ?? "";
  if (!res.ok || !/^image\/(?!svg)/.test(type)) return reply({ error: "That isn't a picture." }, 415);
  return new Response(new Uint8Array(await bytes(res)), { headers: { "content-type": type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } });
}

function pageFromMarkdown(url: string, markdown: string): Page {
  const title = markdown.match(/^#\s+(.+)$/m)?.[1]?.trim() || new URL(url).hostname;
  return { url, title, text: markdown.slice(0, 60_000) };
}

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

export async function GET(request: Request) {
  // Only Arcanus's own page may use the relay, so other sites can't borrow it from a visitor's browser.
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || request.headers.get("x-arcanus") !== "web") return reply({ error: "Not available to other sites." }, 403);
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 300);
  const target = params.get("url")?.trim();
  try {
    if (q) return reply(await search(q));
    const about = params.get("media")?.trim().slice(0, 300);
    if (about) return reply(await media(about));
    const images = params.get("images")?.trim().slice(0, 300);
    if (images) {
      // The same picture of the same page comes more than once, at other sizes.
      const seen = new Set<string>();
      const once = ({ url, cover }: Result) => !seen.has(`${url} ${cover?.split("?")[0]}`) && !!seen.add(`${url} ${cover?.split("?")[0]}`);
      return reply({ results: (await google(images, true)).filter(once) });
    }
    const shown = params.get("picture");
    if (shown) return await picture(shown);
    const video = params.get("video");
    if (isVideoId(video)) {
      const { res } = await oembed(video);
      if (!res.ok) return reply({ error: `YouTube answered ${res.status}.` }, 502);
      const { title, author_name } = JSON.parse(await body(res)) as { title?: string; author_name?: string };
      return reply({ title: title ?? "", channel: author_name ?? "" });
    }
    if (!target) return reply({ error: "Pass ?url= or ?q=." }, 400);
    try {
      const markdown = await freeSearch().fetch(target);
      if (markdown.trim()) return reply(pageFromMarkdown(target, markdown));
    } catch {
      /* the relay's own fetch below */
    }
    const { res, url } = await get(target);
    if (!res.ok) return reply({ error: `The site answered ${res.status}.` }, 502);
    const type = res.headers.get("content-type") ?? "";
    const text = await body(res);
    if (/html|xml/.test(type) || /^\s*</.test(text)) return reply(readHtml(text, url.href));
    if (/^text\/|json/.test(type)) return reply({ url: url.href, title: url.pathname.split("/").pop() || url.hostname, text: text.slice(0, 60_000) });
    return reply({ error: `That isn't a text page (${type.split(";")[0] || "unknown type"}).` }, 415);
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : String(err) }, 502);
  }
}
