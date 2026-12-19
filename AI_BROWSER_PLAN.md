# An AI browser for Arcanus: plan

Status: implemented, phases 1 to 5, with the recommendations in section 7 taken. Where the build differs from this plan:

- **Resume is a re-ask.** The chat answers once per message, so "wait and carry on" can't hold one reply open for two minutes. Arcanus answers at once ("Tick the box in my browser and I'll carry on"), watches the live browser (`modules/web/handoff.ts`), and when the page on that site is a page again it sends your original message to the chat a second time. The answer is then written from the real page. An "open" request only stops waiting: seeing the page was all you asked.
- **The live reader reuses `readHtml`.** Section 4.5 planned a new in-page function; the build copies the rendered page, removes hidden elements, dialogs and cookie or consent banners from the copy, and runs `readHtml` on it, so the live browser and the relay produce one format. A page it leaves under 100 characters falls back to `innerText`.
- **Phase 5 is the user agent only.** The relay has no code path that fetches pages on its own after a search (the brief comes from free-search, which does its own fetching), so there is nothing for `robots.txt` to gate yet. Add it with the first such fetch.
- **`web.read` in a script refuses a challenge** with an error, so a script never reads one as a page.
- **The gate e2e** uses a local page on port 3112 that answers with a check until it is clicked, since the e2e can't reach a real CAPTCHA, and shouldn't.
- Checks: `navigate.check.ts` (phrasing, no Google results page), `html.check.ts` (`challenge()` on the Google page from the screenshot and its look-alikes), `harness.check.ts` (the guardrail), and `scripts/e2e.mjs`.

Source analyzed: Cloudflare Browser Run, `developers.cloudflare.com/browser-run/kitesurf/`, plus the Browser Run overview, FAQ, limits, pricing, automatic request headers, robots.txt and human-in-the-loop pages.

## 1. What Kitesurf is, and what it is not

Kitesurf is a small browser engine Cloudflare built for AI agents. It runs on Workers instead of shipping Chromium, and it trades away what only people need (tabs, extensions, pixel-perfect rendering, video, WebGL) for lower cost per page.

| Part | What it does |
| --- | --- |
| Light engine | One short-lived, isolated engine per task. About 3 to 4 times less CPU and 5 to 7 times less memory than Chromium for a screenshot or an HTML extraction, but 1.7 to 1.8 times slower in wall time. |
| Stateless | Nothing is kept between tasks. No logins, no long sessions. |
| Agent-shaped output | The same "Quick Action" endpoints as Browser Run: `/markdown`, `/accessibilityTree`, `/links`, `/content`, `/screenshot`, `/snapshot`. |
| Standard control | A CDP endpoint, so Puppeteer, Playwright and `chrome-devtools-mcp` drive it unchanged. |
| Fallback | For what it can't do, the docs send you to Browser Run's normal Chromium. |

**Kitesurf does not get past CAPTCHAs.** This matters for the goal, so plainly:

- The Kitesurf page lists "negotiate a bot-challenge handshake with real TLS fingerprints" under what it **cannot** do.
- Browser Run as a whole does the opposite of hiding. Its FAQ says its requests "are always identified as bot traffic", and it signs every request (Web Bot Auth: `Signature`, `Signature-Input`, `Signature-Agent` headers) so a site can verify who is calling.
- Its answer to a CAPTCHA is a person. The human-in-the-loop feature (`Cloudflare.handoff`, Live View) pauses the agent with an instruction such as "Please complete the CAPTCHA on this page", and resumes when the person presses Done.

So a copy of Kitesurf would not have changed the screenshot. Two of its ideas would: a light path that reads pages without a full browser, and a clean hand-off to you when a site asks for a human.

## 2. Why Arcanus hit that CAPTCHA

The address in the screenshot is `google.com/search?q=youtube to your browser`. Three things in Arcanus's own code produced it:

1. **A phrasing bug.** "open youtube to your browser" was read as a site called "youtube to your browser". No such site is known, so [navigate.ts:67](src/modules/web/navigate.ts#L67) fell back to a Google search for those words. The right answer was `youtube.com`.
2. **Google's results page was loaded in an automated browser.** Arcanus's browser is a headless Chromium driven over CDP ([browser.ts:138](src/pages/api/browser.ts#L138)). Google challenges that on sight. Arcanus already has a search path built for automated use (free-search, then DuckDuckGo's HTML page, then Wikipedia's API, in [route.ts:76](src/app/api/web/route.ts#L76)), but "open X" never uses it: three fallbacks in `browserUrl` point at `google.com/search` instead ([navigate.ts:30](src/modules/web/navigate.ts#L30), [:61](src/modules/web/navigate.ts#L61), [:67](src/modules/web/navigate.ts#L67)).
3. **The challenge page was treated as a page.** Nothing notices a CAPTCHA. Had this been a `read_page`, its text ("Our systems have detected unusual traffic…") would have gone to SmolLM2 as facts ([skills.ts:382](src/modules/brain/skills.ts#L382)).

Arcanus already has the hard part of a hand-off: the live view streams the page and sends your clicks back, and the browser keeps its own profile in `~/.arcanus-browser`. If you tick the box in that pane, the cookie stays and later pages load normally. What is missing is Arcanus noticing, stopping, and telling you.

## 3. What this plan will not do

No CAPTCHA solving, no solver services, no stealth flags, no spoofed fingerprints, no IP rotation. (One exception, chosen in December 2026: the live browser says it is ordinary Chrome rather than HeadlessChrome, the same browser and version underneath.) A CAPTCHA is a site saying "a person, please"; the plan answers it with a person or by going elsewhere. The reasons are practical as well as principled: evasion is an arms race a local app loses, it breaks sites' terms, and Google in particular escalates to blocking the IP address, which would hurt your own browsing too.

The goal "surf freely without CAPTCHAs like this" is met by **not triggering them** (sections 4.1 and 4.2) and by **a ten-second hand-off when one appears anyway** (4.3).

## 4. Arcanus's version

### 4.1 Never send a search to Google's results page

- `browserUrl` gets a "search the web" outcome instead of a Google address: unknown words return `search:<words>`, which `go()` already routes through the relay. The three `google.com/search` fallbacks go away.
- "google X" and "search google for X" also use the relay's search. The reply names the engine that answered, as it does today ("Searched DuckDuckGo").
- `open google` still opens Google's home page for you to use by hand. Only the automated results page is avoided.

### 4.2 Fix the phrasing bug

Trailing filler after a known site is dropped: "open youtube to your browser", "open youtube in the browser", "open github for me" all mean the site. One regex in [navigate.ts](src/modules/web/navigate.ts), checked in `navigate.check.ts`.

### 4.3 Notice a challenge, and hand it to you

Kitesurf's human-in-the-loop, with the pieces Arcanus already has.

- **Detect.** A pure function `challenge(page)` in `shared/html.ts`: true for known challenge addresses (`google.com/sorry`, `/cdn-cgi/challenge-platform`, `challenges.cloudflare.com`, `hcaptcha.com`, `recaptcha`) or tell-tale text in a short page ("unusual traffic", "verify you are human", "are you a robot", "just a moment…"). Checked in Node with saved samples.
- **Stop.** The web skill never passes a challenge page to the model as facts.
- **Go around first.** For a `read_page`, try the relay's reader for the same address before bothering you. Many sites that challenge a headless browser serve a plain fetch.
- **Hand off.** If that fails too: open the live view on the page and reply in fixed words, not SmolLM2's: "That site wants to know a person is here. Tick the box in my browser and I'll carry on." The thought trace shows a "Waiting for you" step.
- **Resume.** Poll the page (the existing `read` action) until it is no longer a challenge, up to two minutes, then finish what was asked. Past the limit, say so and stop.

The profile keeps the cookie, so one tick usually covers that site for a good while.

### 4.4 A light reader path first (the Kitesurf idea that transfers)

Kitesurf's point is that an agent rarely needs a full browser to *read*. Arcanus has the same split already (the relay's fetch versus the live browser) but uses it backwards: reading starts the heavy browser and falls back to the fetch.

- For `read_page` and for search results, use the relay first: fast, no rendering, no screencast, and it works when no Chromium is installed.
- Use the live browser when the fetch comes back empty or needs JavaScript, and always for "open/go to", where you asked to see the page.

Kitesurf's own numbers show the trade: far less CPU and memory, which on this machine is what SmolLM2 competes for (see the perf notes: the sphere already starves the models).

### 4.5 A page as a small model can use it

`READ` in [browser.ts:191](src/pages/api/browser.ts#L191) hands back up to 30,000 characters of `innerText`: menus, cookie banners and footers included. SmolLM2 reads 480 to 1,200 characters. Kitesurf's `/markdown` and `/accessibilityTree` exist for exactly this.

- Replace `innerText` with a short in-page function that returns the main content as lines: headings as `# `, list items as `- `, links inline, with `nav`, `header`, `footer`, `aside`, cookie and consent blocks, and hidden elements left out. `shared/html.ts` already defines this line format for the reader, so both paths would produce the same shape.
- Prefer `<main>` or `<article>` when the page has one.

This is the part most likely to cut wrong answers from web pages: the model would see the article, not the menu.

### 4.6 Say honestly who is browsing

Arcanus's browser sends the installed browser's own user agent, which in headless mode says so. Leave it. The relay's fetch should send a plain, truthful user agent naming Arcanus, and honour `robots.txt` for the addresses it fetches on its own (search follow-ups), though not for a page you asked for by address. Small, and it is what Browser Run itself does.

### 4.7 Deliberately left out

| Kitesurf / Browser Run feature | Why Arcanus skips it |
| --- | --- |
| A new browser engine | Arcanus runs on your computer, which already has Chromium. The cost Kitesurf saves is per-session cloud cost. The light path in 4.4 gets the same benefit with code that exists. |
| Stateless, one engine per task | Arcanus wants the opposite for hand-offs: a kept profile is why one tick lasts. |
| CDP endpoint for outside agents, MCP server | Nothing outside Arcanus drives its browser. Add when something should. |
| Web Bot Auth signatures | Needs a public key directory and a registered identity. Not meaningful for one person's local app. |
| Screenshots, PDFs for the model | SmolLM2 can't read images. |

## 5. Phases

Each phase ends with something that runs and a check that fails if it breaks.

**Phase 1: stop causing it.** Sections 4.1 and 4.2 in [navigate.ts](src/modules/web/navigate.ts), and the web skill handling a `search:` outcome from `open_browser`.
Check (`navigate.check.ts`): "open youtube to your browser" gives `youtube.com`; unknown words give a relay search; no path returns a `google.com/search` address.

**Phase 2: notice and hand off.** Section 4.3: `challenge()` in `shared/html.ts`, the web skill's stop, go-around, hand-off and resume, and the fixed replies.
Check (`html.check.ts`): saved challenge pages are caught; ordinary pages that merely mention "robot" or "captcha" are not. One e2e with a local page that imitates a challenge and clears itself on a click.

**Phase 3: light path first.** Section 4.4 in [client.ts](src/modules/web/client.ts) and the web skill.
Check: a `read_page` of a static page never starts the browser; a page with empty fetched text falls through to it.

**Phase 4: content, not chrome.** Section 4.5: the new `READ`.
Check (pure, on saved HTML): the article's text is kept; nav, footer and cookie-banner text is gone; output is in the reader's line format.

**Phase 5: honest fetches.** Section 4.6.
Check: the user agent string; a disallowed address is skipped in a search follow-up.

Phases 1 and 2 answer the screenshot. Phases 3 and 4 are the "AI browser" improvements. Phase 5 is small and can ride with any of them.

## 6. Files

| File | Change |
| --- | --- |
| `src/modules/web/navigate.ts`, `navigate.check.ts` | Phrasing fix; search outcomes instead of Google addresses. |
| `src/shared/html.ts`, `html.check.ts` | `challenge()`; the shared line format reused by the live reader. |
| `src/modules/brain/skills.ts` | The web skill: stop on a challenge, go around, hand off, resume. |
| `src/modules/web/client.ts` | Relay first for reading. |
| `src/pages/api/browser.ts` | The content-first `READ`. |
| `src/app/api/web/route.ts` | User agent; `robots.txt` for follow-ups. |
| `src/modules/harness/index.ts` | Guardrail line: "I don't solve or get around CAPTCHAs; I ask you." |
| `scripts/e2e.mjs` | The hand-off run. |

No new dependencies.

## 7. Decisions to make before building

1. **Should "google X" use the relay's engines, not Google?** Recommendation: yes. It is the only way that phrase works unattended. The reply says which engine answered.
2. **How long should a hand-off wait?** Recommendation: two minutes, then stop and say so. Longer leaves a reply hanging.
3. **Should the reader go first even for a link you paste (4.4)?** Recommendation: yes for "read/summarize this", no for "open/go to". You lose seeing the page render when you only asked for its content; you gain speed and fewer challenges.
