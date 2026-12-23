// Run: node src/shared/html.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { asLinks, challenge, dated, decode, plainText, readBrief, readDuckDuckGo, readGoogleCse, readHtml, readSearxng, readWikipedia } from "./html.ts";

assert.equal(decode("a &amp; b &#39;c&#x27; &bogus; &#0;"), "a & b 'c' &bogus; &#0;");

const page = readHtml(
  `<html><head><title>Sea &amp; Sky</title><script>alert(1)</script></head><body>
   <nav><a href="/menu">Menu</a></nav>
   <main><h1>Tides</h1><p>The <b>moon</b> pulls the sea. See <a href="/wiki/Moon">the Moon</a>.</p>
   <ul><li>High tide</li><li>Low tide</li></ul><a href="javascript:alert(1)">bad</a></main></body></html>`,
  "https://example.com/tides"
);
assert.equal(page.title, "Sea & Sky");
assert.equal(page.text, "# Tides\nThe moon pulls the sea. See [the Moon](https://example.com/wiki/Moon) .\n- High tide\n- Low tide\nbad");
assert.ok(!page.text.includes("Menu") && !page.text.includes("alert"));
assert.equal(plainText(page.text).split("\n")[1], "The moon pulls the sea. See the Moon .");

// Wikipedia's infobox: JSON with ">" inside an attribute was read as the tag's end, and showed as code. Code keeps its lines.
const infobox = readHtml(
  `<main><h2 id="x">Early life</h2><table data-mw='{"parts":[{"template":{"wt":"a > b","term":"June 30, 2016"}}]}' class="infobox"><tr><th>Born</th><td>March 28, 1945</td></tr></table>
   <pre class="js">if (a &lt; b) {
  go();
}</pre><p>After.</p></main>`,
  "https://en.wikipedia.org/wiki/X"
);
assert.equal(infobox.text, "## Early life\nBorn March 28, 1945\n```\nif (a < b) {\n  go();\n}\n```\nAfter.");

const ddg = readDuckDuckGo(
  `<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fen.wikipedia.org%2Fwiki%2FMount_Everest&amp;rut=x">Mount <b>Everest</b></a>
   <a class="result__snippet" href="#">8,849 m tall.</a>
   <a rel="nofollow" class="result__a" href="https://duckduckgo.com/y.js?ad_domain=x">Ad</a>`
);
assert.deepEqual(ddg, [{ title: "Mount Everest", url: "https://en.wikipedia.org/wiki/Mount_Everest", snippet: "8,849 m tall." }]);

const brief = readBrief("# Research\n- [1] Everest — <https://en.wikipedia.org/wiki/Mount_Everest>\nSee [NOAA](https://www.noaa.gov/).\n- [1] Everest — <https://en.wikipedia.org/wiki/Mount_Everest>");
assert.deepEqual(brief, [
  { title: "Everest", url: "https://en.wikipedia.org/wiki/Mount_Everest", snippet: "" },
  { title: "NOAA", url: "https://www.noaa.gov/", snippet: "" },
]);

// A challenge is noticed, by its address or its words. The Google page is the one that stopped Arcanus (its text as read).
const sorry = readHtml(
  `<html><head><title>https://www.google.com/search?q=youtube</title></head><body><div style="max-width:400px"><hr noshade size="1">
   <div class="g-recaptcha"><iframe src="https://www.google.com/recaptcha/enterprise/anchor"></iframe></div><hr>
   <div><b>About this page</b><br><br>Our systems have detected unusual traffic from your computer network. This page checks to see if it's really you sending the requests, and not a robot. <a href="#">Why did this happen?</a></div>
   IP address: 2405:8d40:4d12<br>Time: 2026-11-22T14:51:13Z<br>URL: https://www.google.com/search?q=youtube</div></body></html>`,
  "https://www.google.com/sorry/index?continue=https://www.google.com/search%3Fq%3Dyoutube"
);
assert.ok(challenge(sorry));
// DuckDuckGo's picture check, as its HTML page shows it (seen 2026-12-19).
assert.ok(challenge({ url: "https://html.duckduckgo.com/html/?q=x", title: "DuckDuckGo", text: "Unfortunately, bots use DuckDuckGo too. Please complete the following challenge to confirm this search was made by a human." }));
for (const [url, title, text] of [
  ["https://www.google.com/sorry/index?continue=x", "", ""], // by address alone, whatever it says
  ["https://www.google.co.uk/recaptcha/api2/anchor", "", ""],
  ["https://example.com/cdn-cgi/challenge-platform/h/b/orchestrate", "", ""],
  ["https://challenges.cloudflare.com/cdn-cgi/challenge-platform/x", "", ""],
  ["https://example.com/", "Just a moment...", "Checking if the site connection is secure\nexample.com needs to review the security of your connection before proceeding."],
  ["https://example.com/", "Attention Required! | Cloudflare", "Please complete the security check to access example.com"],
  ["https://example.com/", "Sign in", "Please verify you are human by completing the action below."],
  ["https://example.com/", "", "Are you a robot?\nPress & hold to confirm you are a human."],
] as const) {
  assert.ok(challenge({ url, title, text }), `${url} ${text.slice(0, 30)}`);
}
// A page that only talks about robots or CAPTCHAs, or is long, or has nothing read yet, is not one.
for (const page of [
  {},
  { url: "https://www.google.com/search?q=cats", title: "cats - Google Search", text: "# Results\nAbout 1,000 results\n- Cats - Wikipedia" },
  { url: "https://www.google.com/maps/place/Manila", title: "Manila", text: "Manila is the capital." },
  { url: "https://example.com/robots", title: "Robots", text: "# A short history of robots\nThe word robot comes from Czech. Are robots human? Not a topic for today." },
  { url: "https://en.wikipedia.org/wiki/CAPTCHA", title: "CAPTCHA", text: `# CAPTCHA\n${"A CAPTCHA asks are you a robot, and it detects unusual traffic. ".repeat(40)}` },
  { url: "https://example.com/", title: "Attention required", text: "Attention required: 3 invoices are overdue." },
]) {
  assert.ok(!challenge(page), JSON.stringify(page).slice(0, 80));
}

// Google's answer to its own embedded search box: JSON wrapped in a call, after a comment.
const cse = readGoogleCse(
  `/*O_o*/\n_({"results":[{"titleNoFormatting":"Mount Everest","unescapedUrl":"https://en.wikipedia.org/wiki/Mount_Everest","contentNoFormatting":"8,849 m (29,032 ft) high."},{"titleNoFormatting":"No address"}]});`
);
assert.deepEqual(cse, [{ title: "Mount Everest", url: "https://en.wikipedia.org/wiki/Mount_Everest", snippet: "8,849 m (29,032 ft) high." }]);
// A refusal (a stale token) and a page that isn't the answer are errors, so the caller takes a new token.
assert.throws(() => readGoogleCse(`_({"error":{"code":403,"message":"Unauthorized access to internal API."}});`), /Unauthorized/);
assert.throws(() => readGoogleCse("<!DOCTYPE html><style>body { color: #000; }</style>"));

const wiki = readWikipedia({ query: { search: [{ title: "Mount Everest", snippet: 'Earth&#039;s <span class="searchmatch">highest</span>' }] } });
assert.deepEqual(wiki, [{ title: "Mount Everest", url: "https://en.wikipedia.org/wiki/Mount_Everest", snippet: "Earth's highest" }]);
const searx = readSearxng({
  answers: ["a bare string answer", { answer: "122.4 million", url: "https://stat.go.jp/a" }],
  infoboxes: [{ infobox: "Japan", id: "https://en.wikipedia.org/wiki/Japan", content: "An island &amp; country" }],
  results: [
    { title: "Stats", url: "https://stat.go.jp/a", content: "dup", engines: ["google", "bing"] },
    { title: "No link", engines: ["google"] },
    { title: "Cloaked", url: "http:///go/v1/abc", engines: ["brave"] },
    { title: "UN", url: "https://un.org/jp", content: "122 M", engines: ["bing", "google"] },
  ],
});
assert.deepEqual(searx.results.map((r) => [r.url, r.snippet]), [["https://stat.go.jp/a", "122.4 million"], ["https://en.wikipedia.org/wiki/Japan", "An island & country"], ["https://un.org/jp", "122 M"]]);
assert.deepEqual(searx.engines, ["google", "bing", "brave"]);
assert.deepEqual(readSearxng(null), { results: [], engines: [] });

// A result's date is taken off its words; "days ago" is kept as the day it was.
const now = Date.UTC(2026, 11, 23, 12);
assert.deepEqual(dated("Dec 9, 2026 ... It is small.", now), { snippet: "It is small.", date: "2026-12-09" });
assert.deepEqual(dated("6 days ago ... It is small.", now), { snippet: "It is small.", date: "2026-12-17" });
assert.deepEqual(dated("30 minutes ago ... New.", now), { snippet: "New.", date: "2026-12-23" });
assert.deepEqual(dated("Dec 9, 2026 is the day it came out.", now), { snippet: "Dec 9, 2026 is the day it came out." });
// What the engines and the page itself give for a card: https pictures only.
const [rich] = readGoogleCse(`_({"results":[{"titleNoFormatting":"T","unescapedUrl":"https://a.com/x","contentNoFormatting":"Dec 9, 2026 ... Hi","richSnippet":{"cseThumbnail":{"src":"https://t.com/s.png"},"cseImage":{"src":"http://a.com/plain.png"}}}]});`);
assert.deepEqual(rich, { title: "T", url: "https://a.com/x", snippet: "Hi", image: "https://t.com/s.png", date: "2026-12-09" });
const card = readHtml(`<head><title>T</title><meta content='/og.png' property='og:image'><meta name="description" content="A &amp; B"></head><body><meta name="twitter:image" content="https://no.com/x.png"><p>Words</p></body>`, "https://a.com/p/");
assert.deepEqual([card.image, card.about, card.text], ["https://a.com/og.png", "A & B", "Words"]);
// An image search: the page it is on is the link, and the picture is what it shows. (A page's own address is all that opens.)
assert.deepEqual(
  readGoogleCse(`_({"results":[{"titleNoFormatting":"Cover","unescapedUrl":"https://i.co/a.jpg","contentNoFormatting":"x","originalContextUrl":"https://open.co/track","tbLargeUrl":"https://t.co/s"},{"titleNoFormatting":"No page","unescapedUrl":"https://i.co/b.jpg","originalContextUrl":"javascript:1"}]});`),
  [{ title: "Cover", url: "https://open.co/track", snippet: "", image: "https://t.co/s", cover: "https://i.co/a.jpg" }],
);
// Links read back from storage: only web addresses, once each, and only https pictures.
assert.deepEqual(asLinks([{ url: "javascript:alert(1)", title: "x" }, { url: "https://a.com", title: "A", snippet: 3, image: "data:image/png;base64,", date: "soon" }, { url: "https://a.com", title: "again" }, null]), [{ title: "A", url: "https://a.com", snippet: "" }]);
assert.equal(asLinks("nope"), undefined);
console.log("html ok");
