// Arcanus's browser relay: the one part of the app that runs on a server. A browser page can't read other sites
// (CORS), so this fetches a page or a search for it and hands back text. It runs only when you browse, ask Arcanus
// to look something up, or ask a fact your books don't hold (the question alone is sent); your chats never come here.
//   GET /api/web?url=https://…  -> Page   (title + readable text with links)
//   GET /api/web?q=…            -> { results, engine, brief?, check? }   (free-search, else DuckDuckGo, else DuckDuckGo or Bing in
//                                   the live browser, else Wikipedia)
// Opening a page in the machine's own browser is not here: that acts on the computer, so it is /api/device's, which
// only this machine can call. This route also serves a phone on the same network (the AR page), so it can only be
// kept to Arcanus's own page: a request must carry the x-arcanus header, which another site in someone's browser
// can't send without a preflight this route never answers.
// ponytail: that header is no secret. Anyone who can reach the port can read public pages through the relay, so keep
// `npm run dev:https` to networks you trust, and add real authentication and a rate limit before putting it online.
// DNS is checked before each hop, not pinned for the connection (rebinding can slip through).
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { readBrief, readDuckDuckGo, readHtml, readWikipedia, type Page, type Result } from "@/shared/html";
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

/** The body as text, cut off at MAX_BYTES. */
async function body(res: Response) {
  const reader = res.body?.getReader();
  if (!reader) return "";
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
  return new TextDecoder().decode(Buffer.concat(chunks));
}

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

async function search(q: string): Promise<{ results: Result[]; engine: string; brief?: string; check?: string }> {
  try {
    const brief = (await freeSearch().research(q)).slice(0, 3500);
    const results = readBrief(brief);
    if (brief) return { results, engine: "free-search", brief };
  } catch {
    /* uvx missing, or the engines blocked this process: DuckDuckGo below */
  }
  const duck = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
  try {
    const { res } = await get(duck);
    const results = readDuckDuckGo(await body(res));
    if (results.length) return { results, engine: "DuckDuckGo" };
  } catch {
    /* DuckDuckGo sometimes answers bots with a challenge page: the live browser below */
  }
  // The same search in Arcanus's live browser (a real, headless Chromium on this computer). Before this only Wikipedia
  // answered when DuckDuckGo blocked the fetch: one site, which can never confirm an answer (brain/verify.ts), so every
  // fact came back "I don't know". The browser asks DuckDuckGo's own page, which let it through once it said it was
  // ordinary Chrome (pages/api/browser.ts); the HTML-only page showed it a picture check every time (2026-12-19).
  // When DuckDuckGo shows its check here too, Brave Search is asked next (it too lets ordinary Chrome through), then Bing.
  // `check`: DuckDuckGo showed the browser its check for a person. Nothing answered but Wikipedia, so the address goes
  // back with the results: Arcanus opens it in the search engine for you to clear (web/handoff.ts), then asks again.
  let check: string | undefined;
  try {
    const page = `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;
    const seen = await inBrowser<{ blocked: boolean; results: Result[] }>(page, DUCK);
    if (seen.results.length) return { results: seen.results, engine: "DuckDuckGo (live browser)" };
    if (seen.blocked) check = page;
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
