// Proves the app opens and works with nothing to reach: no internet and no server. It visits the built app once in a
// new Chrome profile, waits until all of it is kept, stops the server, opens it again and goes through every page. It
// tries Offline mode too (shared/net.ts): with a network there, nothing but this server may be asked for anything.
// scripts/e2e.mjs --offline blocks other sites but keeps this server up; here it is gone too.
// Run: npm run build && npm run e2e:offline      about half a minute; other sites are blocked and no model is downloaded
//      npm run e2e:offline -- --models           the models instead: the small ones are downloaded once (~540 MB, kept in
//                                                the temp folder for later runs), then Chrome is started anew with no
//                                                server and no internet, and Arcanus has to write a reply
//                                                and read a picture
//      --shot <file>                             a picture of the page at the end
// CHROME=<path> picks the browser.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const models = process.argv.includes("--models");
// Ports of their own, so both can run at once.
const [PORT, DEBUG] = models ? [3114, 9336] : [3113, 9335];
const ORIGIN = `http://localhost:${PORT}`;
const APP = `${ORIGIN}/login`; // "/" is the landing page until someone is signed in
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const chromePath =
  process.env.CHROME ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!chromePath) throw new Error("Chrome not found. Set CHROME to its path.");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
const log = (...a) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`, ...a);
const failures = [];
const check = (what, ok, detail = "") => {
  log(ok ? "ok  " : "FAIL", what, detail);
  if (!ok) failures.push(what);
};
const until = async (read, seconds = 15) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(200)) {
    const value = await read();
    if (value) return value;
  }
  return null;
};

const profile = models ? join(tmpdir(), "arcanus-offline-models-profile") : mkdtempSync(join(tmpdir(), "arcanus-offline-"));
const running = new Set();
const start = (...command) => {
  const child = spawn(...command);
  running.add(child);
  return child;
};
const kill = (child) => {
  running.delete(child);
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  else child.kill();
};

/** Chrome on the profile, as a page to drive. `alone`: no other site can be found. */
async function browser(alone) {
  const chrome = start(
    chromePath,
    ["--headless=new", "--no-first-run", "--window-size=1400,900", `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${profile}`, ...(alone ? ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] : []), "about:blank"],
    { stdio: "ignore" },
  );
  const target = await until(() => fetch(`http://127.0.0.1:${DEBUG}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page"), () => null));
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const waiting = new Map();
  const asked = new Map(); // the requests made, by id
  const errors = [];
  const missing = new Set(); // files of this app that could not be had (the tab icon aside: Chrome never asks the worker for it)
  const keepers = new Set(); // the service worker's sessions: it tries the server first, and answers from what it kept
  const outside = []; // other sites asked for anything, by the page or a worker of it
  const send = (method, params = {}, sessionId) => new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) }))));
  // Every worker is held until its requests can be seen, then let go. Sent together, not one after the other: a worker
  // that is held answers nothing until it is let go.
  const watch = (sessionId) => {
    const sent = [send("Runtime.enable", {}, sessionId), send("Network.enable", {}, sessionId), send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, sessionId)];
    if (sessionId) void send("Runtime.runIfWaitingForDebugger", {}, sessionId);
    return Promise.all(sent);
  };
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      waiting.get(m.id)?.(m.result ?? m);
      waiting.delete(m.id);
    } else if (m.method === "Target.attachedToTarget") {
      if (m.params.targetInfo.type === "service_worker") keepers.add(m.params.sessionId);
      void watch(m.params.sessionId);
    }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description?.split("\n")[0] ?? m.params.exceptionDetails.text);
    else if (m.method === "Network.requestWillBeSent") {
      const { url } = m.params.request;
      asked.set(m.params.requestId, url);
      if (/^https?:/.test(url) && !url.startsWith(ORIGIN)) outside.push(url);
    } else if (m.method === "Network.loadingFailed" && !m.params.canceled && !keepers.has(m.sessionId)) {
      const url = asked.get(m.params.requestId) ?? "";
      if (url.startsWith(ORIGIN) && !/\/(?:(?:api|models)\/|offline\.json|favicon\.ico)/.test(url)) missing.add(url.slice(ORIGIN.length));
    }
  };
  await send("Page.enable");
  await watch();
  const page = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  return {
    send, page, errors, missing, outside,
    async open(url) {
      await send("Page.navigate", { url: "about:blank" });
      errors.length = outside.length = 0;
      missing.clear();
      await send("Page.navigate", { url });
    },
    async signUp(name) {
      const next = () => page(`document.querySelector(".signin-pane .btn-primary").click()`);
      // React hears a field's change only through its own setter.
      const fill = (values) => page(`(() => { for (const [name, v] of Object.entries(${JSON.stringify(values)})) { const el = document.querySelector(\`.signin-pane [name=\${name}]\`); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v); el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true })); } })()`);
      await until(() => page(`!!document.querySelector(".signin-switch button")`));
      await page(`document.querySelector(".signin-switch button").click()`);
      await until(() => page(`!!document.querySelector(".signin-pane [name=gender]")`), 3);
      await fill({ gender: "male" });
      await next();
      await until(() => page(`!!document.querySelector(".signin-pane [name=confirm]")`), 3);
      await fill({ username: name, password: "not-my-password-and-more", confirm: "not-my-password-and-more" });
      await next();
      return until(() => page(`!!document.querySelector(".app-shell")`));
    },
    /** The tabs of the workbench, once the shipped artifacts are among them. */
    tabs: (seconds) =>
      until(async () => {
        const names = JSON.parse((await page(`JSON.stringify([...document.querySelectorAll(".art-tab")].map((b) => b.getAttribute("aria-label")))`)) ?? "[]");
        return names.length > 5 && names;
      }, seconds),
    tab: (name) => page(`[...document.querySelectorAll(".art-tab")].find((b) => b.getAttribute("aria-label") === ${JSON.stringify(name)}).click()`),
    /** Say something in the chat's own tab. */
    async say(message) {
      await page(`document.getElementById("artifact-tab-chat").click()`);
      await until(() => page(`!!document.querySelector(".composer textarea")?.checkVisibility()`), 5);
      await page(`document.querySelector(".composer textarea").focus()`);
      await send("Input.insertText", { text: message });
      await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
    },
    /** What was answered to it, once all of it is there; else "". */
    answer: (message) =>
      page(`(() => { if (document.querySelector(".msg[aria-busy]")) return ""; const all = [...document.querySelectorAll(".msg:not([data-kind])")]; const at = all.findLastIndex((m) => m.dataset.role === "user" && m.querySelector(".msg-bubble")?.textContent.trim() === ${JSON.stringify(message)}); return at < 0 ? "" : (all.slice(at + 1).find((m) => m.dataset.role === "assistant")?.querySelector(".msg-bubble")?.textContent ?? ""); })()`),
    status: () => page(`document.querySelector(".app-status")?.innerText.replace(/\\s+/g, " ") ?? ""`),
    /** A row of Settings, Offline: "On this device". */
    fact: (name) => page(`[...document.querySelectorAll(".settings-facts div")].find((d) => d.querySelector("dt").textContent === ${JSON.stringify(name)})?.querySelector("dd").textContent ?? ""`),
    async shot() {
      const at = process.argv.indexOf("--shot");
      if (at < 0) return;
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(process.argv[at + 1], Buffer.from(data, "base64"));
    },
    async close() {
      await send("Browser.close"); // not killed: what it was still writing to the profile is written
      await until(() => chrome.exitCode !== null, 10);
      kill(chrome);
    },
  };
}

async function serve() {
  const server = start(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], { cwd: root, stdio: "ignore" });
  if (!(await until(() => fetch(ORIGIN).then((r) => r.ok, () => false)))) throw new Error("The server didn't start: is there a build?");
  return server;
}
async function unplug(server) {
  kill(server);
  check("the server is gone", !(await fetch(ORIGIN).then(() => true, () => false)));
}

/** Every file the build lists is kept; the list itself goes in last (public/sw.js). */
const kept = (b, seconds) =>
  until(
    () =>
      b.page(`(async () => {
        const cache = await caches.open("arcanus-v2");
        const list = await (await cache.match("/offline.json"))?.json();
        if (!list) return "";
        const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
        const files = [...Object.keys(list.files), "/", "/login", "/signup", "/ar"];
        return JSON.stringify({ total: files.length, lacking: files.filter((f) => !have.has(f)) });
      })()`),
    seconds,
  ).then((said) => said && JSON.parse(said));

async function everyPage() {
  const server = await serve();
  const b = await browser(true);
  const { page, send } = b;

  // The one visit. Nobody has signed in or opened a page when its files are counted.
  await b.open(APP);
  const app = await kept(b, 40);
  check("the whole app is kept on the first visit", app && !app.lacking.length, app ? `${app.total} files ${app.lacking.join(", ")}` : "never finished");

  // Offline mode from the start, with a network there: no model asks Hugging Face, and no page anyone.
  await page(`localStorage.setItem("arcanus_offline_mode_v1", "on")`);
  await b.open(APP);
  await b.signUp("mode-tester");
  await b.tabs();
  await b.tab("World map");
  check("no worker or page crashed as it started", !b.errors.length, b.errors.splice(0).join(" | ").slice(0, 300));
  check("in Offline mode a model that isn't here says so", await until(async () => /didn't load/.test(await b.status()), 15), await b.status());
  await sleep(1500);
  check("and nothing outside is asked for", !b.outside.length, b.outside.slice(0, 3).join(", "));
  const asked = "search the web for the height of Mount Kilimanjaro";
  await b.say(asked);
  check("a web search says it is offline, without waiting for a model", await until(async () => /offline/i.test(await b.answer(asked)), 6), (await b.answer(asked)).slice(0, 110));
  await page(`document.querySelector(".status-net").click()`);
  const mode = `document.querySelector(".settings [role=switch]")`;
  check("the status bar opens the switch, which is on", await until(() => page(`!!${mode}?.checked && document.querySelector(".status-net").textContent === "Offline mode"`), 5));
  await page(`${mode}.click()`);
  check("switched off, the models are asked for again", await until(() => b.outside.some((url) => url.includes("huggingface.co")), 10), await b.status());
  await b.tab("World map");
  check("and the map's tiles", await until(() => b.outside.some((url) => url.includes("tile.openstreetmap.org")), 10));

  await unplug(server);
  await page("localStorage.clear()"); // the first account forgotten: a new one is made with nothing to reach
  await b.open(ORIGIN);
  const landed = () => until(async () => /^An AI/.test(await page(`location.pathname === "/" ? (document.querySelector(".landing")?.checkVisibility() ? document.querySelector("h1").textContent : "") : ""`)), 8);
  check("whoever isn't signed in is shown the landing page at /", await landed(), await page("location.pathname"));
  check("with its pictures", await until(() => page(`(() => { const all = [...document.querySelectorAll(".landing img")]; all.forEach((i) => (i.loading = "eager")); return all.length > 6 && all.every((i) => i.complete && i.naturalWidth > 0); })()`), 8));
  await b.open(APP);
  check("it opens, and signing up works", await b.signUp("offline-tester"), await page(`document.querySelector(".signin-error")?.textContent ?? ""`));
  const signedIn = Date.now();
  check("in, the address is /", await until(async () => (await page("location.pathname")) === "/", 3), await page("location.pathname"));
  const tabs = await b.tabs(10);
  check("the workbench has its tabs, soon", tabs && Date.now() - signedIn < 5000, `${((Date.now() - signedIn) / 1000).toFixed(1)} s · ${tabs?.join(", ") ?? "none"}`);
  for (const name of tabs ?? []) {
    await b.tab(name);
    await sleep(1200);
    // It drew: no note that it is still opening, no error at the top of an artifact.
    const note = () => page(`[...document.querySelectorAll(".artifacts-pane .pane-note, .artifacts-pane [role=alert]")].find((e) => e.checkVisibility())?.textContent ?? ""`);
    const stuck = (await until(async () => !(await note()), 5)) ? "" : await note();
    check(name, !b.errors.length && !stuck, [stuck, ...b.errors.splice(0)].filter(Boolean).join(" | ").slice(0, 300));
  }
  await page(`document.querySelector(".status-net").click()`);
  check("Settings says it opens with no network", await until(async () => /opens with no network/.test(await b.fact("Arcanus")), 5), await b.fact("Arcanus"));
  // Signed in, "/" is Arcanus, with no landing page flashed first; signed out, it is the landing page again.
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `window.flashed = false; new MutationObserver(() => { if (document.querySelector(".landing")?.checkVisibility()) window.flashed = true; }).observe(document, { childList: true, subtree: true });` });
  await b.open(ORIGIN);
  check("signed in, / opens Arcanus", await until(() => page(`!!document.querySelector(".app-shell")`), 8), await page("location.pathname"));
  check("without the landing page flashing first", (await page("window.flashed")) === false);
  await page(`document.querySelector('[aria-label="Account"]').click()`);
  const out = `[...document.querySelectorAll(".settings button")].find((e) => e.textContent.trim() === "Sign out")`;
  await until(() => page(`!!${out}`), 5);
  await page(`${out}.click()`);
  check("signing out goes back to the landing page", await landed(), await page("location.pathname"));
  await page(`document.querySelector(".landing .lp-actions a").click()`);
  check("Get started opens the form for a new account", await until(() => page(`location.pathname === "/signup" && /Create an account/.test(document.querySelector(".signin-pane")?.textContent ?? "")`), 8), await page("location.pathname"));
  check("every file it asked for was kept", !b.missing.size, [...b.missing].join(", "));
  await b.shot();
}

async function reply() {
  const server = await serve();
  let b = await browser(false);
  // SmolLM2-135M writes: Qwen3 is 570 MB and wants a graphics chip.
  await b.open(APP);
  await until(() => b.page(`!!document.querySelector(".signin-pane, .app-shell")`));
  await b.page(`localStorage.clear(); localStorage.setItem("arcanus_model_v1", "small")`);
  await b.open(APP);
  await b.signUp("models-tester");
  await b.tabs();
  await b.page(`document.querySelector(".status-net").click()`);
  const here = async () => (await Promise.all(["Language model", "Voice", "Speech to text", "Seeing pictures"].map(b.fact))).join(" / ");
  const ready = (text) => text.split("On this device").length === 5;
  check("online, the models are downloaded", await until(async () => ready(await here()), 600), await here());
  const app = await kept(b, 60);
  check("and the whole app", app && !app.lacking.length);
  await b.close();
  await unplug(server);

  // A cold start: a new Chrome, nothing in memory, nothing to reach.
  b = await browser(true);
  await b.open(APP);
  await until(() => b.page(`!!document.querySelector(".signin-pane, .app-shell")`));
  if (await b.page(`!document.querySelector(".app-shell")`)) check("a new account is made with nothing to reach", await b.signUp("models-tester-2"));
  await b.tabs();
  await b.page(`document.querySelector(".status-net").click()`);
  check("offline, the models load from this device", await until(async () => ready(await here()), 90), await here());
  for (const [message, right] of [["What's (12 + 8) * 3?", /\b60\b/], ["what is the capital of Japan?", /Tokyo/], ["Tell me a short story about a dragon.", /\w+(?:\W+\w+){12}/]]) {
    await b.say(message);
    const answer = await until(() => b.answer(message), 90);
    check(`"${message}" is answered`, right.test(answer ?? ""), (answer ?? "nothing").replace(/\s+/g, " ").slice(0, 160));
  }
  // A picture with a word on it, pasted: the models that see answer, from this device.
  await b.page(`(async () => { const c = document.createElement("canvas"); c.width = c.height = 500; const x = c.getContext("2d"); x.fillStyle = "#c00"; x.fillRect(0, 0, 500, 500); x.fillStyle = "#fff"; x.font = "bold 150px Arial"; x.textAlign = "center"; x.fillText("STOP", 250, 300); const d = new DataTransfer(); d.items.add(new File([await new Promise((r) => c.toBlob(r))], "image.png", { type: "image/png" })); document.querySelector(".composer textarea").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); })()`);
  check("a picture is attached", await until(() => b.page(`!!document.querySelector(".media-pill")`), 10));
  const read = "what does the sign say?";
  await b.say(read);
  const seen = await until(() => b.answer(read), 120);
  check("and read, offline", /stop/i.test(seen ?? ""), (seen ?? "nothing").replace(/\s+/g, " ").slice(0, 160));
  check("every file it asked for was kept", !b.missing.size, [...b.missing].join(", "));
  await b.shot();
  await b.close();
}

let failed = false;
try {
  await (models ? reply() : everyPage());
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  for (const child of [...running]) kill(child);
  await sleep(500);
  if (!models) rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
if (failures.length || failed) {
  console.error(`\n${failures.length} failed: ${failures.join(", ")}`);
  process.exit(1);
}
log("Works with no network and no server.");
