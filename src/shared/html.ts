// Reading the web as text: a page's words and links, and a search engine's results. Pure functions with no imports,
// so html.check.ts runs them in Node. The server route (src/app/api/web) and the browser pane both use them.
// ponytail: regex reader, not a DOM. Good on articles and docs; client-rendered apps come back nearly empty.

export type Page = {
  url: string;
  title: string;
  /** One block per line: "# " starts a heading, "- " a list item. Links are written inline as [text](url). */
  text: string;
};
export type Result = { title: string; url: string; snippet: string };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", copy: "©" };

export function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
}

/** Tags out, entities decoded, whitespace collapsed: one line of plain text. */
export const strip = (html: string) => decode(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

const DROP = /<(script|style|noscript|svg|nav|footer|header|aside|form|iframe|template|button|select)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK = /<\/?(p|div|section|article|main|br|tr|table|blockquote|pre|ul|ol|dl|dd|dt|figure|figcaption|hr)\b[^>]*>/gi;

// A tag read whole, its quoted attributes included. `<[^>]*>` ended a tag at the first ">" inside an attribute, and
// Wikipedia's infoboxes carry JSON with ">" in theirs (data-mw): the rest of it showed in the reader as code.
const TAG = /<(\/?)([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
/** Every tag down to its name and its href, the only attribute read here. */
const bare = (html: string) =>
  html.replace(TAG, (_, close: string, name: string, attrs: string) => {
    const href = attrs.match(/\bhref\s*=\s*("[^"]*"|'[^']*')/i)?.[1];
    return `<${close}${name}${href ? ` href=${href}` : ""}>`;
  });

/** A page as readable text with its links inline, capped at `max` characters. Code (<pre>) comes back fenced with ```,
 *  its lines as they were; a heading as "#" to "######" by its level. */
export function readHtml(html: string, url: string, max = 60_000): Page {
  const title = strip(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "") || url;
  let body = html.match(/<body[\s\S]*<\/body>/i)?.[0] ?? html;
  // The article itself, when the page marks it, without the site's menus around it.
  body = body.match(/<(main|article)\b[\s\S]*<\/\1>/i)?.[0] ?? body;
  const code: string[] = [];
  body = bare(body.replace(/<!--[\s\S]*?-->/g, " "))
    .replace(DROP, " ")
    // Kept aside so the lines below don't lose its indentation, and put back fenced.
    .replace(/<pre>([\s\S]*?)<\/pre>/gi, (_, inner: string) => `\n\u0000${code.push(decode(inner.replace(/<br>/gi, "\n").replace(/<[^>]*>/g, "")).replace(/^\n+|\s+$/g, "")) - 1}\u0000\n`)
    .replace(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      const label = strip(inner).replace(/[[\]]/g, "");
      try {
        const target = new URL(decode(href), url);
        if (/^#cite_note|[?&]action=edit\b/.test(target.hash + target.search)) return " "; // a footnote mark or an "edit" link
        if (label && /^https?:$/.test(target.protocol)) return ` [${label}](${target.href.replace(/\(/g, "%28").replace(/\)/g, "%29").replace(/\s/g, "%20")}) `;
      } catch {
        /* a broken href is just its words */
      }
      return ` ${label} `;
    })
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n: string) => `\n${"#".repeat(Number(n))} `)
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(BLOCK, "\n")
    .replace(/<[^>]*>/g, " ");
  const lines = decode(body)
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .filter((line) => line && !/^(?:-|#{1,6})$/.test(line))
    .map((line) => line.replace(/^\u0000(\d+)\u0000$/, (_, i: string) => `\`\`\`\n${code[Number(i)]}\n\`\`\``));
  return { url, title, text: lines.join("\n").slice(0, max) };
}

/** The page's words without link targets: what the language model reads. */
export const plainText = (text: string) => text.replace(/\[([^\]]*)\]\([^)\s]*\)/g, "$1");

// A site asking for a person: a CAPTCHA, or the "checking your browser" page in front of one. Arcanus doesn't get past
// these; it notices them, tells you, and waits for you to clear one (modules/web/handoff.ts).
const CHALLENGE_URL =
  /^https?:\/\/(?:[^/]*\.)?(?:challenges\.cloudflare\.com|hcaptcha\.com|arkoselabs\.com)\/|^https?:\/\/(?:www\.)?google\.[a-z.]+\/(?:sorry|recaptcha)\b|\/cdn-cgi\/(?:challenge-platform|l\/chk_captcha)/i;
const CHALLENGE_TEXT =
  /unusual traffic|verify (?:that )?you(?:'re| are) (?:a )?human|are you a (?:robot|human)|not a robot|just a moment|checking (?:if the site connection is secure|your browser before)|enable javascript and cookies to continue|complete the (?:captcha|security check)|press (?:&|and) hold|attention required! \| cloudflare|bots use duckduckgo too|confirm this search was made by a human/i;

/**
 * Whether `page` is a challenge and not the page that was asked for. By its address (the known challenge hosts and
 * paths), or by its words: a challenge is a short page, so a long article that mentions a CAPTCHA is not one.
 * Takes what a half-read page has (an empty `{}` is not one).
 */
export function challenge(page: Partial<Page>): boolean {
  if (CHALLENGE_URL.test(page.url ?? "")) return true;
  const text = page.text ?? "";
  return text.length < 1500 && CHALLENGE_TEXT.test(`${page.title ?? ""}\n${text}`);
}

/** Results from DuckDuckGo's HTML page (html.duckduckgo.com/html), ads left out. */
export function readDuckDuckGo(html: string): Result[] {
  return html
    .split(/(?=<a\b[^>]*class="result__a")/)
    .flatMap((part): Result[] => {
      const link = part.match(/^<a\b([^>]*class="result__a"[^>]*)>([\s\S]*?)<\/a>/);
      const href = decode(link?.[1].match(/href="([^"]+)"/)?.[1] ?? "");
      if (!link || !href) return [];
      let target: URL;
      try {
        target = new URL(href, "https://duckduckgo.com");
      } catch {
        return [];
      }
      const real = target.hostname.endsWith("duckduckgo.com") ? target.searchParams.get("uddg") : target.href;
      if (!real || !/^https?:/.test(real)) return [];
      return [{ title: strip(link[2]), url: real, snippet: strip(part.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? "") }];
    });
}

/** Links in a free-search brief: markdown [title](url) or "Title — <https://…>". */
export function readBrief(markdown: string): Result[] {
  const results: Result[] = [];
  const push = (title: string, url: string) => {
    const href = url.replace(/[).,]+$/, "");
    if (!/^https?:\/\//i.test(href) || results.some((r) => r.url === href)) return;
    results.push({ title: title.replace(/^\d+\s*/, "").replace(/\s+[—–-]\s*$/, "").trim() || href, url: href, snippet: "" });
  };
  for (const line of markdown.split("\n")) {
    const linked = line.match(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/);
    if (linked) push(linked[1], linked[2]);
    else {
      const auto = line.match(/^(?:[-*]\s*)?(?:\[\d+\]\s*)?(.+?)\s+[—–-]\s+<?(https?:\/\/[^\s>]+)>?/);
      if (auto) push(auto[1], auto[2]);
    }
    if (results.length >= 8) break;
  }
  return results;
}

type Searx = {
  results?: { title?: string; url?: string; content?: string; engines?: string[] }[];
  answers?: (string | { answer?: string; url?: string })[];
  infoboxes?: { infobox?: string; id?: string; content?: string; urls?: { url?: string }[] }[];
};

/** Results from SearXNG's JSON output (/search?format=json): its direct answers and infoboxes that name a site first,
 *  each under that site, then its results, best scored first (a page several engines found ranks higher). A site listed
 *  twice keeps its first words. `engines`: the engines that answered, most results first. */
export function readSearxng(json: unknown): { results: Result[]; engines: string[] } {
  const j = (json ?? {}) as Searx;
  const hits = [
    ...(j.answers ?? []).map((a) => (typeof a === "string" ? undefined : { title: a.answer, url: a.url, snippet: a.answer })),
    ...(j.infoboxes ?? []).map((b) => ({ title: b.infobox, url: /^https?:/.test(b.id ?? "") ? b.id : b.urls?.[0]?.url, snippet: b.content })),
    ...(j.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.content })),
  ];
  const results: Result[] = [];
  for (const h of hits) {
    // A site is needed: an engine that cloaks its links gave "http:///go/v1/…".
    if (!h?.title || !h.url || !/^https?:\/\/[^/\s]/.test(h.url) || results.some((r) => r.url === h.url)) continue;
    results.push({ title: strip(h.title), url: h.url, snippet: strip(h.snippet ?? "") });
    if (results.length >= 14) break;
  }
  const count = new Map<string, number>();
  for (const r of j.results ?? []) for (const e of r.engines ?? []) count.set(e, (count.get(e) ?? 0) + 1);
  return { results, engines: [...count].sort((a, b) => b[1] - a[1]).map(([e]) => e).slice(0, 4) };
}

/** Results from Google's embedded search box (cse.google.com/cse/element/v1): JSON wrapped in a call, `_({…});`.
 *  Throws on a refusal or any other page. */
export function readGoogleCse(jsonp: string): Result[] {
  const j = JSON.parse(jsonp.slice(jsonp.indexOf("{"), jsonp.lastIndexOf("}") + 1)) as {
    results?: { titleNoFormatting?: string; unescapedUrl?: string; contentNoFormatting?: string }[];
    error?: { message?: string };
  };
  if (j.error) throw new Error(`Google: ${j.error.message ?? "refused"}`);
  return (j.results ?? []).flatMap((r) =>
    r.titleNoFormatting && /^https?:\/\/[^/\s]/.test(r.unescapedUrl ?? "") ? [{ title: strip(r.titleNoFormatting), url: r.unescapedUrl!, snippet: strip(r.contentNoFormatting ?? "") }] : [],
  );
}

/** Results from the Wikipedia search API (list=search, format=json). */
export function readWikipedia(json: unknown, lang = "en"): Result[] {
  const hits = (json as { query?: { search?: { title?: string; snippet?: string }[] } })?.query?.search ?? [];
  return hits.flatMap((hit) =>
    hit.title
      ? [{ title: hit.title, url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(hit.title.replace(/ /g, "_"))}`, snippet: strip(hit.snippet ?? "") }]
      : []
  );
}
