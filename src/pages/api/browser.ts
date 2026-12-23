// Arcanus's own web browser: a real Chromium-based browser on this computer, without a window, driven over the
// Chrome DevTools Protocol (CDP) with Node's own WebSocket. No dependency and no download: it uses a browser already
// installed (Chromium, Brave, Chrome or Edge; ARCANUS_BROWSER names another), started the first time a page is opened.
// The search engine artifact shows it live, frame by frame (CDP screencast), and sends your mouse and keys back.
//
// Tabs. One browser, one page (CDP target) per tab. The client names its tabs (modules/web/client.ts) and the server
// makes a tab's page the first time the tab is used, so a tab that only shows results or a reader page costs nothing.
// What keeps this fast: only the tab you are looking at streams frames (the others are stopped, and the last frame of
// each is kept, so switching shows it at once); a page is made when first used and closed with its tab; nothing is
// polled. A link that wants a new tab (target=_blank, Ctrl or middle click, window.open) is sent to the client as an
// "open" event, which makes the tab.
//
//   GET  /api/browser                                   -> an event stream (while you watch):
//                                                          { event: "frame", tab, data }       the shown tab's newest frame (JPEG, base64)
//                                                          { event: "nav", tab, url, title, back, forward, loading }  any tab
//                                                          { event: "open", tab, url }         a page asked for a new tab
//   POST /api/browser { action: "go", url, tab }        -> Page { url, title, text } once it has loaded (see address())
//   POST /api/browser { action: "activate", tab }       the tab being shown ("" for none: no frames are sent)
//   POST /api/browser { action: "close", tab }          close a tab's page
//   POST /api/browser { action: "keep", tabs: [id…] }   close every page not in the list (the client starts over on a reload)
//   POST /api/browser { action: "back" | "forward" | "reload" | "read", tab }   the tab's page; without tab, the shown one
//   POST /api/browser { action: "resize", width, height, dpr }
//   POST /api/browser { action: "mouse" | "key" | "text", tab, ... }   one input event (only the fields listed below)
//   POST /api/browser { action: "locate", tab, target, role }   -> { found: { x, y, label, field, width, height } | null }
//                                                          what a command names, scrolled into view (see LOCATE)
//
// This machine and devices on its network may drive it (shared/loopback.ts): Arcanus opened at this computer's network
// address, or on a phone or headset, browses here too. Driven from anywhere but localhost it can't reach into this
// computer: no files of it (file:, disk:) and no pages at localhost (Arcanus's own would give it hands here; see
// LOOPBACK_PAGES). The browser keeps its own profile (logins, cookies) in ~/.arcanus-browser (or
// ARCANUS_BROWSER_PROFILE), apart from yours.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { NextApiRequest, NextApiResponse } from "next";
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { diskParts, sourceParts } from "@/modules/workspace/command";
import { readHtml } from "@/shared/html";
import { fromOwnNetwork, fromThisMachine } from "@/shared/loopback";

export const config = { api: { responseLimit: false } };

type Json = Record<string, unknown>;
type Cdp = { send: (method: string, params?: Json, ms?: number) => Promise<Json>; on: (method: string, fn: (params: Json) => void) => void; close: () => void };
type Size = { width: number; height: number; dpr: number };
/** One page. `target`: Chrome's own id for it. `casting`: it is streaming frames. `frame`: its newest, kept for switching back to it. */
type Tab = { id: string; target: string; ws: string; page: Cdp; loading: boolean; closed: boolean; casting: boolean; frame: string; loaded?: () => void };
/**
 * `chrome`: the process started, or null for one already running on the profile (see launch). `closed`: the browser
 * exited; the next request starts it again. `spare`: a page Chrome has open that no tab uses
 * (the one it starts with, or the last one left when a tab closes: a browser with no page open exits). `active`: the
 * tab being shown.
 */
type Session = { chrome: ChildProcess | null; port: string; tabs: Map<string, Tab>; opening: Map<string, Promise<Tab>>; spare: { id: string; ws: string } | null; active: string; closed: boolean; ua: Json };
type Watcher = (event: "frame" | "nav" | "open", data: Json) => void;

// ARCANUS_BROWSER_PROFILE names another profile folder: two Arcanus servers on one computer (a dev server and a test
// run) can't share one, since a Chromium-based browser lets only one process use a profile.
const PROFILE = process.env.ARCANUS_BROWSER_PROFILE || path.join(os.homedir(), ".arcanus-browser");
const LOCAL = process.env.LOCALAPPDATA ?? "";
const PROGRAMS = [process.env.PROGRAMFILES, process.env["PROGRAMFILES(X86)"]].filter(Boolean) as string[];
/** Chromium first: the open one. Then the other Chromium-based browsers people have. */
const CANDIDATES =
  process.platform === "win32"
    ? [
        path.join(LOCAL, "Chromium", "Application", "chrome.exe"),
        ...PROGRAMS.map((p) => path.join(p, "Chromium", "Application", "chrome.exe")),
        ...[LOCAL, ...PROGRAMS].map((p) => path.join(p, "BraveSoftware", "Brave-Browser", "Application", "brave.exe")),
        ...[LOCAL, ...PROGRAMS].map((p) => path.join(p, "Google", "Chrome", "Application", "chrome.exe")),
        ...PROGRAMS.map((p) => path.join(p, "Microsoft", "Edge", "Application", "msedge.exe")),
      ]
    : process.platform === "darwin"
      ? ["Chromium", "Brave Browser", "Google Chrome", "Microsoft Edge"].map((app) => `/Applications/${app}.app/Contents/MacOS/${app}`)
      : ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium", "/usr/bin/brave-browser", "/usr/bin/google-chrome", "/usr/bin/microsoft-edge"];

// ponytail: 12 pages at once. Each is a renderer process; past this the computer, not Arcanus, is what is slow.
const MAX_TABS = 12;
// A page may ask for a new tab only soon after you pressed or typed in the browser: a page you have only loaded can't
// open tabs by itself (the pop-up a browser blocks).
const OPENS_WITHIN = 5_000;

// In every page, before its own scripts. A link that would open a window (target=_blank, Ctrl or middle click) or a
// script that calls window.open asks for a new tab, through the arcanusOpen binding (Runtime.addBinding), which the
// server turns into an "open" event. Chrome's own pop-ups never open: there is no window for them.
const NEW_TABS = `(() => {
  const open = (href) => { try { const u = new URL(href, location.href); if (/^https?:$/.test(u.protocol) && window.arcanusOpen) window.arcanusOpen(u.href); } catch {} };
  const link = (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented) return;
    const away = a.target && !/^_(?:self|top|parent)$/.test(a.target);
    if (away || e.ctrlKey || e.metaKey || e.button === 1) { e.preventDefault(); open(a.href); }
  };
  document.addEventListener("click", link, true);
  document.addEventListener("auxclick", (e) => e.button === 1 && link(e), true);
  window.open = (url) => { if (url) open(String(url)); return null; };
})();`;

// Pages at localhost, refused while the browser is driven from another device. Arcanus's own page there may use
// /api/device and /api/source, so loading it here and clicking through it would hand this computer to that device;
// other servers here (a database's page, a dev server) are this computer's too. From localhost they open as before.
// ponytail: the network itself (a router's page) stays reachable from it, as it is from the device anyway.
const LOOPBACK_PAGES = ["*://localhost:*", "*://localhost/*", "*://*.localhost:*", "*://*.localhost/*", "*://127.*", "*://[::1]*", "*://0.0.0.0*"].map((urlPattern) => ({ urlPattern }));

// Kept on globalThis: a dev server reloading this file must not lose the browser it started (or start a second one).
// `remote`: the last request came from another device than this one (LOOPBACK_PAGES).
type Shared = { session: Promise<Session> | null; watchers: Set<Watcher>; size: Size; lastInput?: number; remote?: boolean };
const state = globalThis as typeof globalThis & { arcanusBrowser?: Shared };
const shared = (state.arcanusBrowser ??= { session: null, watchers: new Set(), size: { width: 1024, height: 700, dpr: 1 } });

class Unavailable extends Error {}

/** `promise`, or a failure after `ms`: a browser that stops answering must not hold every request forever. Unavailable (the reader is used from then on) only for starting the browser:
 *  a page that is slow to answer is that page's trouble, not the browser's. */
function within<T>(promise: Promise<T>, ms: number, what: string, Failure: new (message: string) => Error = Unavailable) {
  return new Promise<T>((ok, fail) => {
    const timer = setTimeout(() => fail(new Failure(`${what} took too long.`)), ms);
    promise.then(ok, fail).finally(() => clearTimeout(timer));
  });
}

function connect(url: string, onClose: () => void): Promise<Cdp> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let seq = 0;
    const waiting = new Map<number, { ok: (r: Json) => void; fail: (e: Error) => void }>();
    const handlers = new Map<string, ((p: Json) => void)[]>();
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(String(data));
      if (m.id) {
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) w?.fail(new Error(m.error.message));
        else w?.ok(m.result ?? {});
      } else handlers.get(m.method)?.forEach((fn) => fn(m.params ?? {}));
    };
    ws.onerror = () => reject(new Unavailable("The browser's debugging connection failed."));
    ws.onclose = () => {
      waiting.forEach((w) => w.fail(new Error("The browser closed.")));
      onClose();
    };
    ws.onopen = () =>
      resolve({
        send: (method, params = {}, ms = 20_000) =>
          within(
            new Promise((ok, fail) => {
              waiting.set(++seq, { ok, fail });
              ws.send(JSON.stringify({ id: seq, method, params }));
            }),
            ms,
            method,
            Error,
          ),
        on: (method, fn) => handlers.set(method, [...(handlers.get(method) ?? []), fn]),
        close: () => ws.close(),
      });
  });
}

const broadcast: Watcher = (event, data) => shared.watchers.forEach((w) => w(event, data));

/** A page written out whole has its whole text for an address: it shows as data:text/html. */
const short = (url: string) => (url.startsWith("data:") ? "data:text/html" : url);

async function navState(t: Tab): Promise<Json> {
  const { entries, currentIndex } = (await t.page.send("Page.getNavigationHistory")) as { entries: { url: string; title: string }[]; currentIndex: number };
  const here = entries[currentIndex];
  return { tab: t.id, url: short(here?.url ?? ""), title: here?.title ?? "", back: currentIndex > 0, forward: currentIndex < entries.length - 1, loading: t.loading };
}

/** Tell the watchers where a tab is: its address, title and whether it can go back. Any tab, not only the one shown:
 *  the tab strip names each by it. */
const tell = (t: Tab) => void navState(t).then((nav) => broadcast("nav", nav), () => undefined);

/** Stream frames from the shown tab only, and none while no one watches. `restart`: the shown tab again (its size changed). */
async function cast(s: Session, restart = false) {
  const { width, height, dpr } = shared.size;
  const shown = shared.watchers.size ? s.active : "";
  await Promise.all(
    [...s.tabs.values()].map(async (t) => {
      const on = t.id === shown;
      if (t.casting && (!on || restart)) {
        t.casting = false;
        await t.page.send("Page.stopScreencast").catch(() => undefined);
      }
      if (on && !t.casting) {
        t.casting = true;
        await t.page.send("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: Math.round(width * dpr), maxHeight: Math.round(height * dpr) }).catch(() => (t.casting = false));
      }
    }),
  );
}

const resize = (t: Tab) => {
  const { width, height, dpr } = shared.size;
  return t.page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });
};

const targets = (port: string) =>
  fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()) as Promise<{ id: string; type: string; webSocketDebuggerUrl: string }[]>;

/**
 * What every tab says it is: ordinary Chrome of the same version, on this computer's system. Headless Chromium names
 * itself "HeadlessChrome" (in its user agent and its Sec-CH-UA brands), and search engines block that on sight; you
 * chose, in December 2026, that it look like the browser it is underneath. Arcanus's own fetches still say they are
 * Arcanus (app/api/web/route.ts).
 */
async function ordinary(port: string): Promise<Json> {
  const v = (await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json())) as { Browser: string; "User-Agent": string };
  const full = v.Browser.split("/")[1] ?? "";
  const major = full.split(".")[0];
  const brands = [
    { brand: "Google Chrome", version: major },
    { brand: "Chromium", version: major },
    { brand: "Not_A Brand", version: "24" },
  ];
  const platform = process.platform === "win32" ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux";
  return {
    userAgent: v["User-Agent"].replace("HeadlessChrome", "Chrome"),
    userAgentMetadata: {
      brands,
      fullVersionList: brands.map((b) => ({ ...b, version: b.version === major ? full : "24.0.0.0" })),
      fullVersion: full,
      platform,
      platformVersion: "",
      architecture: os.arch().startsWith("arm") ? "arm" : "x86",
      model: "",
      mobile: false,
    },
  };
}

/** A session over the browser answering on `port`: the page it has open becomes the first tab's. */
async function over(port: string, chrome: ChildProcess | null): Promise<Session> {
  const first = (await targets(port)).find((t) => t.type === "page");
  if (!first) throw new Unavailable("The browser has no page to show.");
  const s: Session = { chrome, port, tabs: new Map(), opening: new Map(), spare: { id: first.id, ws: first.webSocketDebuggerUrl }, active: "", closed: false, ua: await ordinary(port) };
  chrome?.once("exit", () => (s.closed = true));
  return s;
}

const answers = (port: string) => within(targets(port), 1500, "The browser", Error).then(() => true, () => false);

async function launch(): Promise<Session> {
  const portFile = path.join(PROFILE, "DevToolsActivePort");
  // A browser already running on this profile (one an Arcanus server left when it stopped without closing it) holds the
  // profile: a new one started on it hands over to it and exits at once, and the live browser was then reported
  // unavailable until the page was reloaded. That browser is used instead.
  const left = existsSync(portFile) ? readFileSync(portFile, "utf8").split("\n")[0].trim() : "";
  if (/^\d+$/.test(left) && (await answers(left))) return over(left, null);
  const exe = [process.env.ARCANUS_BROWSER, ...CANDIDATES].find((p) => p && existsSync(p));
  if (!exe) throw new Unavailable("No Chromium-based browser is installed. Install Chromium (free and open source), or set ARCANUS_BROWSER to one.");
  rmSync(portFile, { force: true });
  const chrome = spawn(
    exe,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check", "--disable-features=Translate", "about:blank"],
    { stdio: "ignore", windowsHide: true },
  );
  process.once("exit", () => chrome.kill());

  let port = "";
  for (let i = 0; i < 150 && !port; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (chrome.exitCode !== null) throw new Unavailable(`The browser (${path.basename(exe)}) closed as it started.`);
    if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  }
  if (!port) throw new Unavailable("The browser didn't open its debugging port.");
  return over(port, chrome);
}

/** The browser that is running, if one is and it still answers. */
const current = async () => (shared.session ? await within(shared.session, 30_000, "The browser").catch(() => null) : null);

/** The running browser, started (again) when there is none or it closed. */
async function session(): Promise<Session> {
  const running = await current();
  // One this server didn't start says it has closed only by no longer answering.
  if (running && !running.closed && (running.chrome || (await answers(running.port)))) return running;
  running?.chrome?.kill();
  shared.session = within(launch(), 30_000, "Starting the browser");
  shared.session.catch(() => (shared.session = null));
  return shared.session;
}

/** Connect to a page and set it up. The first tab takes the page Chrome started with; later ones are new pages. */
async function attach(s: Session, id: string): Promise<Tab> {
  let target = s.spare;
  s.spare = null;
  if (!target) {
    const made = (await within(fetch(`http://127.0.0.1:${s.port}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json()), 10_000, "A new tab")) as { id: string; webSocketDebuggerUrl: string };
    target = { id: made.id, ws: made.webSocketDebuggerUrl };
  }
  // eslint-disable-next-line prefer-const -- the connection's close handler needs the tab it belongs to
  let t: Tab;
  const page = await connect(target.ws, () => {
    if (!t) return;
    t.closed = true;
    if (s.tabs.get(id) === t) s.tabs.delete(id);
  });
  t = { id, target: target.id, ws: target.ws, page, loading: false, closed: false, casting: false, frame: "" };
  await Promise.all([page.send("Page.enable"), page.send("Runtime.enable"), page.send("Emulation.setUserAgentOverride", s.ua)]);
  page.on("Fetch.requestPaused", ({ requestId }) =>
    void (shared.remote ? page.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }) : page.send("Fetch.continueRequest", { requestId })).catch(() => undefined),
  );
  await Promise.all([page.send("Runtime.addBinding", { name: "arcanusOpen" }), page.send("Page.addScriptToEvaluateOnNewDocument", { source: NEW_TABS }), page.send("Fetch.enable", { patterns: LOOPBACK_PAGES })]);
  const { frameTree } = (await page.send("Page.getFrameTree")) as { frameTree: { frame: { id: string } } };
  const mainFrame = frameTree.frame.id;
  page.on("Page.loadEventFired", () => t.loaded?.());
  page.on("Page.screencastFrame", ({ data, sessionId }) => {
    void page.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
    t.frame = String(data);
    if (s.active === id) broadcast("frame", { tab: id, data });
  });
  page.on("Page.javascriptDialogOpening", () => void page.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => undefined));
  page.on("Page.frameStartedLoading", ({ frameId }) => frameId === mainFrame && ((t.loading = true), tell(t)));
  page.on("Page.frameStoppedLoading", ({ frameId }) => {
    if (frameId !== mainFrame) return;
    t.loading = false;
    tell(t);
    setTimeout(() => !t.closed && tell(t), 800); // a page that sets its title with a script, after it has loaded
  });
  page.on("Page.frameNavigated", ({ frame }) => !(frame as Json).parentId && tell(t));
  page.on("Page.navigatedWithinDocument", () => tell(t));
  page.on("Runtime.bindingCalled", ({ name, payload }) => {
    if (name !== "arcanusOpen" || Date.now() - (shared.lastInput ?? 0) > OPENS_WITHIN) return;
    try {
      const url = new URL(String(payload));
      if (/^https?:$/.test(url.protocol)) broadcast("open", { tab: id, url: url.href });
    } catch {
      /* not an address */
    }
  });
  await resize(t);
  s.tabs.set(id, t);
  return t;
}

/** A tab's page, made the first time it is asked for. */
function openTab(s: Session, id: string): Promise<Tab> {
  const known = s.tabs.get(id);
  if (known && !known.closed) return Promise.resolve(known);
  const pending = s.opening.get(id);
  if (pending) return pending;
  if (s.tabs.size + s.opening.size >= MAX_TABS) return Promise.reject(new Error(`${MAX_TABS} tabs are open. Close one to open another.`));
  const made = attach(s, id).finally(() => s.opening.delete(id));
  s.opening.set(id, made);
  return made;
}

/** The tab being shown: bring it forward, show its last frame at once, and stream it (and no other). */
async function activate(s: Session, id: string) {
  s.active = s.tabs.has(id) ? id : "";
  const t = s.tabs.get(s.active);
  if (t) {
    await t.page.send("Page.bringToFront").catch(() => undefined);
    if (t.frame) broadcast("frame", { tab: t.id, data: t.frame });
    tell(t);
  }
  await cast(s);
}

/** Close a tab's page. The last page Chrome has open is blanked and kept instead (a browser with no page exits, and
 *  the next page would wait for it to start again). */
async function retire(s: Session, id: string) {
  const t = s.tabs.get(id);
  if (!t) return;
  s.tabs.delete(id);
  t.closed = true;
  if (s.active === id) s.active = "";
  const last = s.tabs.size === 0 && !s.spare && s.opening.size === 0;
  if (last) {
    await t.page.send("Page.navigate", { url: "about:blank" }).catch(() => undefined);
    s.spare = { id: t.target, ws: t.ws };
    t.page.close();
    return;
  }
  t.page.close();
  await fetch(`http://127.0.0.1:${s.port}/json/close/${t.target}`).catch(() => undefined);
}

// What a page is read for is its content, not its chrome: SmolLM2 reads a thousand characters, and the first thousand of
// innerText are menus and a cookie banner. The page as drawn (scripts have run) is copied, what is noise is taken out of
// the copy, and the rest is read by readHtml (shared/html.ts), the same reader the relay uses: so a page read here and a
// page read there come back in one shape (# headings, - items, [links](…)), with <main> or <article> preferred.
// ponytail: noise is found by attribute (hidden, a dialog, a cookie or consent banner), not by what is drawn: a banner
// named something else stays. A page this leaves nearly empty falls back to its innerText.
const NOISE = [
  "script", "style", "noscript", "template", "[hidden]", '[aria-hidden="true"]', "dialog", '[role="dialog"]', '[role="alertdialog"]', '[role="banner"]', '[role="navigation"]', '[role="contentinfo"]',
  ...["cookie", "consent", "gdpr", "onetrust"].flatMap((word) => [`[id*="${word}" i]`, `[class*="${word}" i]`]),
].join(",");
const READ = `(() => {
  const copy = document.cloneNode(true);
  for (const el of copy.querySelectorAll(${JSON.stringify(NOISE)})) {
    // A class like "has-cookie-banner" on <body> must not empty the page, nor a wrapper that holds the article.
    if (el === copy.body || el === copy.documentElement || el.querySelector("main, article")) continue;
    el.remove();
  }
  return {
    url: location.protocol === "data:" ? "data:text/html" : location.href,
    title: document.title || location.hostname,
    html: copy.documentElement.outerHTML.slice(0, 2000000),
    inner: (document.body ? document.body.innerText : "").slice(0, 30000),
  };
})()`;
const MIN_READ = 100;
async function read(t: Tab) {
  const { result } = (await t.page.send("Runtime.evaluate", { expression: READ, returnByValue: true })) as { result: { value: { url: string; title: string; html: string; inner: string } } };
  const { url, title, html, inner } = result.value;
  const page = readHtml(html, url, 30_000);
  return { ...page, title, text: page.text.length >= MIN_READ ? page.text : inner };
}

// Finding what a command names on the page, for Arcanus's own clicks and typing (modules/web/act.ts): the element whose
// label (aria-label, its text, value, placeholder, title, alt) is the words asked for, then one starting with them,
// then one holding them; of those, the kind asked for (a link, a button, a field). With no words, a field: the one
// focused, else a search box, else the first. It is scrolled into view and its middle returned, so the click is a real
// mouse event at that point (Input.dispatchMouseEvent), which pages treat as a person's, not a script's el.click().
// ponytail: the page's own DOM only. A shadow root or an iframe hides what it holds; reach into them if a site needs it.
const LOCATE = `((target, role) => {
  const norm = (s) => String(s || "").toLowerCase().replace(/[^\\p{L}\\p{N}]+/gu, " ").trim();
  const FIELD = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=checkbox]):not([type=radio]):not([type=image]),textarea,[contenteditable=""],[contenteditable=true],[role=textbox],[role=searchbox],[role=combobox]';
  const KINDS = { link: "a[href],[role=link]", button: 'button,[role=button],input[type=submit],input[type=button],summary', field: FIELD };
  const ANY = 'a[href],button,input:not([type=hidden]),textarea,select,summary,label,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],' + FIELD + ',[onclick],[tabindex]:not([tabindex="-1"])';
  const label = (el) => norm(el.getAttribute("aria-label") || el.innerText || el.value || el.getAttribute("placeholder") || el.getAttribute("title") || el.getAttribute("alt") || el.querySelector("img[alt]")?.alt || el.getAttribute("name") || "");
  const shown = (el) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 1 && r.height > 1 && st.visibility !== "hidden" && st.display !== "none"; };
  const t = norm(target);
  const kind = KINDS[role] || "";
  let best = null, top = 0;
  if (!t) {
    const now = document.activeElement;
    best = now && now.matches(FIELD) && shown(now) ? now : [...document.querySelectorAll(FIELD)].filter(shown).sort((a, b) => /search/i.test(b.type + b.name + b.id + (b.getAttribute("aria-label") || "") + (b.placeholder || "")) - /search/i.test(a.type + a.name + a.id + (a.getAttribute("aria-label") || "") + (a.placeholder || "")))[0];
  } else {
    for (const el of document.querySelectorAll(ANY)) {
      if (!shown(el)) continue;
      const l = label(el);
      if (!l) continue;
      const base = l === t ? 4 : l.startsWith(t) ? 3 : (" " + l + " ").includes(" " + t + " ") ? 2 : l.includes(t) ? 1 : 0;
      const score = base && base + (kind && el.matches(kind) ? 0.5 : 0) - l.length / 10000;
      if (score > top) [best, top] = [el, score];
    }
  }
  if (!best) return null;
  best.scrollIntoView({ block: "center", inline: "center" });
  const r = best.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label: label(best).slice(0, 120), field: best.matches(FIELD), width: innerWidth, height: innerHeight };
})`;

async function locate(t: Tab, target: string, role: string) {
  const expression = `${LOCATE}(${JSON.stringify(target)}, ${JSON.stringify(role)})`;
  const { result } = (await t.page.send("Runtime.evaluate", { expression, returnByValue: true })) as { result: { value: Json | null } };
  return result.value ?? null;
}

/** A web address; an HTML page written out whole (data:text/html,…); or file:<path>, a file of Arcanus's source, as the
 *  file:/// address it has on this disk, so its own css, scripts and images load beside it; disk:<path>, the same for a
 *  file on This PC ("C:/Users/me/page.html"). Files only for this machine (`local`): they are this computer's. */
function address(url: string, local: boolean) {
  if (/^https?:\/\/|^data:text\/html[;,]/i.test(url)) return url;
  if (!local && /^(?:file|disk):/.test(url)) throw new Error("This computer's files open in my browser only in Arcanus opened at localhost on it.");
  if (url.startsWith("file:")) return pathToFileURL(path.join(process.cwd(), ...sourceParts(url.slice(5)))).href;
  if (url.startsWith("disk:")) return pathToFileURL(path.join(...diskParts(url.slice(5)))).href; // a file on This PC
  throw new Error(`${url.slice(0, 200)} isn't a web address.`);
}

async function go(t: Tab, target: string, local: boolean) {
  const url = address(target, local);
  const loaded = new Promise<void>((done) => {
    t.loaded = done;
    setTimeout(done, 15_000); // a page that never finishes loading is read as it is
  });
  // Navigate answers once the server starts sending the page. A dev server compiles a page on its first visit, which
  // can take a minute: it is given two.
  const { errorText, loaderId } = (await t.page.send("Page.navigate", { url }, 120_000).catch((err: Error) => {
    throw new Error(/took too long/.test(err.message) ? `${url} didn't answer in two minutes.` : err.message);
  })) as { errorText?: string; loaderId?: string };
  if (errorText) throw new Error(/BLOCKED_BY_CLIENT/.test(errorText) && !local ? `${url} is on this computer: it opens in my browser only in Arcanus opened at localhost on it.` : `${url} didn't open (${errorText}).`);
  if (loaderId) await loaded; // no loader: the same page, moved to an anchor
  // The search engine keeps each tab's history. What was open here before (another result, the blank start page) is
  // not behind this page: its Back goes to where it was opened from. Links followed on the page add to this again.
  await t.page.send("Page.resetNavigationHistory").catch(() => undefined);
  tell(t);
  return read(t);
}

/**
 * Open `url` in a tab of its own, run `expression` on the page once it has loaded, and close the tab. For the web
 * relay's search when DuckDuckGo blocks its plain fetch (app/api/web/route.ts): a search engine lets a real browser
 * through. `expression` must return something JSON can carry, or a promise of it (awaited: a page that draws its
 * results after loading is waited for).
 * ponytail: one tab per call, made and closed. Keep one open if searches come back to back often.
 */
export async function inBrowser<T>(url: string, expression: string): Promise<T> {
  const s = await session();
  const id = `relay-${crypto.randomUUID()}`;
  const t = await openTab(s, id);
  try {
    await go(t, url, false);
    const { result } = (await t.page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })) as { result: { value: T } };
    return result.value;
  } finally {
    await retire(s, id);
  }
}

async function step(t: Tab, delta: -1 | 1) {
  const { entries, currentIndex } = (await t.page.send("Page.getNavigationHistory")) as { entries: { id: number; url: string }[]; currentIndex: number };
  const to = entries[currentIndex + delta];
  if (to && !(shared.remote && to.url.startsWith("file:"))) await t.page.send("Page.navigateToHistoryEntry", { entryId: to.id }); // a file opened here earlier is this computer's
}

const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const MOUSE = new Set(["mousePressed", "mouseReleased", "mouseMoved", "mouseWheel"]);
const KEY = new Set(["keyDown", "keyUp", "rawKeyDown", "char"]);
const BUTTONS = new Set(["none", "left", "middle", "right"]);

async function input(t: Tab, body: Json) {
  if (body.action === "text") return t.page.send("Input.insertText", { text: String(body.text ?? "") });
  if (body.action === "mouse" && MOUSE.has(String(body.type))) {
    if (body.type === "mousePressed") shared.lastInput = Date.now();
    return t.page.send("Input.dispatchMouseEvent", {
      type: body.type,
      x: num(body.x),
      y: num(body.y),
      button: BUTTONS.has(String(body.button)) ? body.button : "none",
      buttons: num(body.buttons),
      clickCount: num(body.clickCount),
      deltaX: num(body.deltaX),
      deltaY: num(body.deltaY),
      modifiers: num(body.modifiers),
    });
  }
  if (body.action === "key" && KEY.has(String(body.type))) {
    if (body.type === "keyDown" || body.type === "rawKeyDown") shared.lastInput = Date.now();
    const text = str(body.text);
    return t.page.send("Input.dispatchKeyEvent", {
      type: body.type,
      key: str(body.key),
      code: str(body.code),
      windowsVirtualKeyCode: num(body.keyCode),
      nativeVirtualKeyCode: num(body.keyCode),
      modifiers: num(body.modifiers),
      ...(text ? { text, unmodifiedText: text } : {}),
    });
  }
  throw new Error("That isn't an input this browser takes.");
}

function watch(req: NextApiRequest, res: NextApiResponse) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", "content-encoding": "none", connection: "keep-alive" });
  const watcher: Watcher = (event, data) => res.write(`data: ${JSON.stringify({ event, ...data })}\n\n`);
  shared.watchers.add(watcher);
  res.write(`data: ${JSON.stringify({ event: "hello" })}\n\n`);
  // Watching doesn't start the browser; a running one starts sending frames of the tab shown, and says where it is.
  void shared.session?.then(async (s) => {
    if (shared.watchers.size === 1) await cast(s);
    const t = s.tabs.get(s.active);
    if (t) tell(t);
  }, () => undefined);
  req.on("close", () => {
    shared.watchers.delete(watcher);
    if (!shared.watchers.size) void shared.session?.then((s) => cast(s), () => undefined).catch(() => undefined);
  });
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const local = fromThisMachine(req, "browser");
  if (!local && !fromOwnNetwork(req, "browser")) return res.status(403).json({ error: "Arcanus's browser works only on the computer Arcanus runs from, or a device on its network.", unavailable: true });
  if (req.method === "GET") return watch(req, res);
  if (req.method !== "POST") return res.status(405).json({ error: "GET or POST." });
  shared.remote = !local;
  const body = (req.body ?? {}) as Json;
  const action = String(body.action ?? "");
  try {
    if (action === "resize") {
      shared.size = { width: Math.min(4096, Math.max(200, Math.round(num(body.width, 1024)))), height: Math.min(4096, Math.max(150, Math.round(num(body.height, 700)))), dpr: Math.min(3, Math.max(1, num(body.dpr, 1))) };
      const running = await current();
      if (running && !running.closed) {
        await Promise.all([...running.tabs.values()].map((t) => resize(t).catch(() => undefined)));
        await cast(running, true);
      }
      return res.json({});
    }
    if (!shared.session && action !== "go") return res.json({}); // nothing open yet: nothing to act on
    const s = await session();
    const id = str(body.tab) ?? s.active;
    if (action === "go") return res.json(await go(await openTab(s, id || "main"), String(body.url ?? ""), local));
    if (action === "activate") return res.json(await activate(s, str(body.tab) ?? "").then(() => ({})));
    if (action === "close") return res.json(await retire(s, id).then(() => ({})));
    if (action === "keep") {
      const keep = new Set(Array.isArray(body.tabs) ? body.tabs.filter((t): t is string => typeof t === "string") : []);
      for (const open of [...s.tabs.keys()]) if (!keep.has(open)) await retire(s, open);
      return res.json({});
    }
    const t = s.tabs.get(id);
    if (!t) return res.json({}); // that tab has no page yet: nothing to act on
    if (action === "read") return res.json(await read(t));
    if (action === "locate") return res.json({ found: await locate(t, String(body.target ?? "").slice(0, 200), String(body.role ?? "")) });
    if (action === "back" || action === "forward") return res.json(await step(t, action === "back" ? -1 : 1).then(() => ({})));
    if (action === "reload") return res.json(await t.page.send("Page.reload").then(() => ({})));
    await input(t, body);
    return res.json({});
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(err instanceof Unavailable ? 503 : 400).json({ error: message, unavailable: err instanceof Unavailable });
  }
}
