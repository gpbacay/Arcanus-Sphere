// Boots the built app in a real Chrome and checks what no unit check can: signing up, the greeting, the models
// loading, a reply without the language model, a reply written by it, and conversations surviving a reload.
// Run: npm run build && npm run e2e      (add `-- --offline` to prove a boot with every outside host blocked;
//                                         run it online once first, so the models are in the profile's cache)
// It starts `next start` on port 3111 itself and drives Chrome over the DevTools protocol (Node 22 has WebSocket).
// CHROME=<path> picks the browser. The profile is kept in the temp folder, so later runs find the models cached.
// ponytail: one pass on a desktop-sized window. Live voice needs a fake microphone, and a phone layout its own run.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 3111, DEBUG = 9333, URL_ = `http://localhost:${PORT}/`;
const offline = process.argv.includes("--offline");
const chromePath =
  process.env.CHROME ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!chromePath) throw new Error("Chrome not found. Set CHROME to its path.");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
const log = (...a) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`, ...a);

const server = spawn(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], { cwd: root, stdio: "ignore" });
const chrome = spawn(
  chromePath,
  [
    // A real GPU, or software rendering starves the models and every timing is wrong.
    "--headless=new", "--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--no-first-run", "--window-size=1400,900",
    `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${join(tmpdir(), "arcanus-e2e-profile")}`,
    ...(offline ? ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] : []),
    "about:blank",
  ],
  { stdio: "ignore" },
);
const stop = (code) => (chrome.kill(), server.kill(), process.exit(code));

try {
  for (let i = 0; i < 60 && !(await fetch(URL_).then((r) => r.ok, () => false)); i++) await sleep(500);
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    target = await fetch(`http://127.0.0.1:${DEBUG}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page"), () => null);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      waiting.get(m.id)?.(m.result ?? m);
      waiting.delete(m.id);
    } else if (m.method === "Runtime.exceptionThrown") log("page error:", m.params.exceptionDetails.exception?.description?.slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params }))));
  const page = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  const text = (selector) => page(`[...document.querySelectorAll(${JSON.stringify(selector)})].at(-1)?.textContent ?? ""`);
  /** Wait until `read()` returns something truthy, and return it. */
  const until = async (what, read, seconds = 20) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) {
      const value = await read();
      if (value) return value;
    }
    throw new Error(`Timed out after ${seconds} s waiting for ${what}`);
  };
  const click = async (selector) => {
    const [x, y] = JSON.parse(await page(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`));
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  const type = async (selector, value) => {
    await page(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await send("Input.insertText", { text: value });
  };
  const enter = () => send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: String.fromCharCode(13) });
  const ask = async (message) => {
    const before = await page(`document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').length`);
    await type(".composer textarea", message);
    await enter();
    await until(`a reply to "${message}"`, () => page(`!document.querySelector('.msg[aria-busy]') && document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').length > ${before}`), 180);
    return { reply: await text(".msg[data-role=assistant]:not([data-kind]) .msg-bubble"), trace: await text(".msg[data-role=assistant]:not([data-kind]) .msg-trace") };
  };

  await send("Runtime.enable");
  await send("Page.enable");
  // A clean slate for accounts and conversations; the model caches (Cache Storage) are kept.
  await send("Storage.clearDataForOrigin", { origin: URL_.slice(0, -1), storageTypes: "local_storage,indexeddb,file_systems" });
  await send("Page.navigate", { url: URL_ });

  // Signing in: a wrong password is refused, a new account is let in.
  await until("the sign-in form", () => page(`!!document.querySelector('.signin-pane')`));
  await type(".signin-pane input", "e2e-tester");
  await type(".signin-pane input[type=password]", "not-my-password");
  await click(".signin-pane .btn-primary");
  await until("the wrong password to be refused", async () => /incorrect/.test(await text(".signin-error")));
  await click(".signin-switch button");
  await type(".signin-pane input[type=password]", "-and-more"); // "not-my-password-and-more": the same field, now a new password
  await click(".signin-pane .btn-primary");
  const signedIn = Date.now();
  const since = () => `${((Date.now() - signedIn) / 1000).toFixed(1)} s after signing in`;

  // The greeting waits for no model.
  const greeting = await until("the greeting", () => text(".msg[data-kind=boot] .msg-bubble"), 5);
  if (!/I'm Arcanus/.test(greeting)) throw new Error(`Not a greeting: ${greeting}`);
  log(`greeting ${since()}: ${greeting}`);

  // The models: a first run downloads them unless `npm run models` put them on this server.
  const boot = await until("the models to load", async () => ((await text(".msg[data-kind=boot] .msg-trace button")).startsWith("Boot log") ? text(".msg[data-kind=boot] .msg-trace button") : ""), offline ? 60 : 900);
  if (!/3\/4 ready/.test(boot)) throw new Error(`A model failed: ${boot} · ${await text(".msg[data-kind=boot] .msg-trace")}`);
  log(`models ready ${since()}: ${boot}`);

  // Answered without the language model, and right.
  const sum = await ask("What's (12 + 8) * 3?");
  if (!/\b60\b/.test(sum.reply)) throw new Error(`Wrong sum: ${sum.reply}`);
  log("math:", sum.reply);

  // Arcanus manages its artifacts like plugins, without the language model: makes, turns off and on, renames, deletes.
  const tab = (name) => `document.getElementById("artifact-tab-${name}")`;
  const made = await ask("Make a new artifact called e2e clock");
  if (!/Made the e2e clock artifact/.test(made.reply)) throw new Error(`No artifact made: ${made.reply}`);
  await until("the new artifact's tab, chosen", () => page(`${tab("e2e-clock.html")}?.getAttribute("aria-selected") === "true"`));
  await ask("hide the e2e clock artifact");
  await until("the artifact turned off", () => page(`!${tab("e2e-clock.html")}`));
  await ask("open the e2e clock artifact");
  await until("the artifact back on, chosen", () => page(`${tab("e2e-clock.html")}?.getAttribute("aria-selected") === "true"`));
  await ask("rename the e2e clock artifact to Big Clock");
  await until("the tab renamed", () => page(`${tab("e2e-clock.html")}?.textContent === "Big Clock"`));
  await page(`window.confirm = () => true`);
  await ask("delete the Big Clock artifact");
  await until("the artifact deleted", () => page(`!${tab("e2e-clock.html")}`));
  const shippedOff = await ask("delete the world map");
  if (!/turned it off instead/.test(shippedOff.reply)) throw new Error(`A shipped artifact was not kept: ${shippedOff.reply}`);
  await ask("turn on the world map");
  await until("the world map back", () => page(`!!${tab("world-map.html")}`));
  // Closed again, as the other steps run: an open pane redraws with every word and slows SmolLM2 past the timeout here.
  await click('[aria-label="Close Artifacts"]');
  await until("the Artifacts pane closed", () => page(`!document.querySelector(".artifacts-pane:not([hidden])")`));
  log("artifacts: made, turned off and on, renamed, deleted; a shipped one only turned off");

  // Scripts (modules/codemode): run sealed, reaching Arcanus's files only through the calls they are given.
  const command = async (line, seconds = 60) => {
    const sel = ".msg[data-role=assistant][data-kind=command]";
    const before = await page(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    await type(".composer textarea", line);
    await enter();
    await until(`an answer to ${line.slice(0, 60)}`, () => page(`document.querySelectorAll(${JSON.stringify(sel)}).length > ${before}`), seconds);
    return text(`${sel} .msg-bubble`);
  };
  const script = async (name, code, seconds) => (await command(`/write .arcanus/scripts/${name}.js ${code}`), command(`/script ${name}`, seconds));
  const listed = await command("/script");
  if (!/workspace-summary/.test(listed) || !/declare const arcanus/.test(listed)) throw new Error(`/script didn't list the scripts and their calls: ${listed.slice(0, 300)}`);
  const wrote = await script("e2e-files", `await arcanus.fs.write(".arcanus/e2e/out.txt", "from a script"); return await arcanus.fs.read(".arcanus/e2e/out.txt");`);
  if (!/^from a script/.test(wrote) || !/✓ fs\.write/.test(wrote)) throw new Error(`A script didn't write and read a file: ${wrote}`);
  const guarded = await script("e2e-guard", `return await arcanus.fs.write(".arcanus/guardrails/rules.md", "x").then(() => "WROTE", (e) => "refused: " + e.message);`);
  if (!/^refused: My guardrails/.test(guarded)) throw new Error(`A script reached the guardrails: ${guarded}`);
  const net = await script("e2e-net", `return await fetch("https://example.com").then(() => "REACHED", () => "blocked");`);
  if (!/^blocked/.test(net)) throw new Error(`A script reached the network: ${net}`);
  const loop = await script("e2e-loop", "while (true) {}", 60);
  if (!/ran out of time/.test(loop)) throw new Error(`An endless script wasn't stopped: ${loop}`);
  // Asked in plain words: the script that counts answers, with its count, not a guess.
  const counted = await ask("how many notes do I have?");
  if (!/^I have \d+ notes?, /.test(counted.reply) || !/Script · workspace-summary/.test(counted.trace)) throw new Error(`The question didn't reach its script: ${JSON.stringify(counted)}`);
  log(`scripts: listed, wrote and read a file, kept out of the guardrails and the network, a loop stopped; asked: ${counted.reply}`);

  // An artifact gets a script's calls only once allowed. Sealed, it shows what happened by the file it opens.
  const probe = (name) =>
    command(`/write .arcanus/artifacts/${name}.html <title>${name}</title><script>arcanus.call("fs.read", ".arcanus/self.md").then((t) => arcanus.call("file.open", t && t.startsWith("# Arcanus") ? ".arcanus/lore.md" : ".arcanus/AGENTS.md"), () => arcanus.call("file.open", ".arcanus/SKILL.md"));</script>`);
  const tabOpen = (path) => page(`[...document.querySelectorAll('button[role=tab]')].some((b) => b.title.startsWith(${JSON.stringify(`${path} — `)}))`);
  await probe("e2e-refused");
  await probe("e2e-granted");
  await page(`window.confirm = () => false`);
  await ask("open the e2e-refused artifact");
  await until("the refused artifact to be told no", () => tabOpen(".arcanus/SKILL.md"));
  if (await tabOpen(".arcanus/lore.md")) throw new Error("A refused artifact read my files");
  await page(`window.confirm = () => true`);
  await ask("open the e2e-granted artifact");
  await until("the allowed artifact to read my files", () => tabOpen(".arcanus/lore.md"));
  for (const name of ["e2e-refused.html", "e2e-granted.html"]) await command(`/rm .arcanus/artifacts/${name}`);
  await command("/rm .arcanus/e2e");

  // Made by name, an artifact works at once: from a template that ships in Arcanus's code.
  const counter = await ask("make a counter artifact");
  if (!/from my counter template/.test(counter.reply)) throw new Error(`No template used: ${counter.reply}`);
  await until("the counter's tab, chosen", () => page(`${tab("counter.html")}?.getAttribute("aria-selected") === "true"`));
  // What an artifact keeps is on this device, in its own file, with no question asked, and there when it opens again.
  // It counts its own openings: the first opens ARCANUS.md, the second self.md.
  await page(`window.confirm = () => { throw new Error("the store asked for permission"); }`);
  await command(`/write .arcanus/artifacts/e2e-store.html <title>e2e-store</title><script>arcanus.call("store.get", "opened").then((n) => arcanus.call("store.set", "opened", (n || 0) + 1).then(() => arcanus.call("file.open", n === 1 ? ".arcanus/self.md" : ".arcanus/ARCANUS.md")));</script>`);
  await ask("open the e2e-store artifact");
  await until("the store's first opening", () => tabOpen(".arcanus/ARCANUS.md"));
  await ask("open the world map");
  await ask("open the e2e-store artifact");
  await until("the store read back on its second opening", () => tabOpen(".arcanus/self.md"));
  const keptFile = await script("e2e-kept", `return await arcanus.fs.read(".arcanus/artifacts/data/e2e-store.json");`);
  if (!/"opened": 2/.test(keptFile)) throw new Error(`The artifact's data isn't in its file: ${keptFile}`);
  // A sealed page has no console: its error shows in its pane, with the line in its own file.
  await command(`/write .arcanus/artifacts/e2e-broken.html <title>e2e-broken</title><script>notDefinedAnywhere();</script>`);
  await ask("open the e2e-broken artifact");
  const shownError = await until("the artifact's error, shown", () => text(".art-error"));
  if (!/notDefinedAnywhere is not defined/.test(shownError) || !/line 1(?!\d)/.test(shownError) || !/Edit its code/.test(shownError)) throw new Error(`The error wasn't shown right: ${shownError}`);
  await page(`window.confirm = () => true`);
  for (const name of ["e2e-store.html", "e2e-broken.html", "counter.html", "data/e2e-store.json"]) await command(`/rm .arcanus/artifacts/${name}`);
  for (const file of ["ARCANUS.md", "self.md"]) {
    if (await page(`!!document.querySelector('[aria-label="Close ${file}"]')`)) await click(`[aria-label="Close ${file}"]`);
  }
  log(`artifacts: a counter made from its template; data kept on this device and read back; an error shown: ${shownError.replace(/\s+/g, " ").slice(0, 80)}`);
  // The files it opened are closed too: an open file is read with every message, and lore.md in front had SmolLM2
  // answer "why is the sky blue" with my biography. Then both panes: an open pane slows SmolLM2 past the next timeout.
  for (const file of ["SKILL.md", "lore.md"]) {
    if (await page(`!!document.querySelector('[aria-label="Close ${file}"]')`)) await click(`[aria-label="Close ${file}"]`);
  }
  await until("the files the artifacts opened closed", async () => !(await tabOpen(".arcanus/SKILL.md")) && !(await tabOpen(".arcanus/lore.md")));
  for (const pane of ["Artifacts", "Operating System"]) {
    if (await page(`!!document.querySelector('[aria-label="Close ${pane}"]')`)) await click(`[aria-label="Close ${pane}"]`);
  }
  await until("the Artifacts and Operating System panes closed", () => page(`!document.querySelector('[aria-label="Close Artifacts"], [aria-label="Close Operating System"]')`));
  log("artifacts: a script's calls refused until allowed, then answered");

  // Written by SmolLM2.
  const written = await ask("Why is the sky blue?");
  const speed = written.trace.match(/First word in [\d.]+ s[^·]*· \d+ tokens at [\d.]+ tok\/s/)?.[0];
  if (!written.reply.trim() || !speed) throw new Error(`SmolLM2 didn't write a reply: ${JSON.stringify(written)}`);
  log(`SmolLM2: ${speed}\n        ${written.reply.replace(/\s+/g, " ").slice(0, 200)}`);

  // A reload keeps the account signed in and its conversation saved.
  await sleep(800); // the save is batched
  await send("Page.reload");
  await until("the conversation after a reload", async () => /\b60\b/.test(await page(`document.querySelector('.thread')?.textContent ?? ""`)), 20);
  log("reload: still signed in, conversation kept");

  console.log(`e2e ok${offline ? " (offline)" : ""}`);
  stop(0);
} catch (err) {
  console.error(`e2e FAILED: ${err instanceof Error ? err.message : err}`);
  stop(1);
}
