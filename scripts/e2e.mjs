// Boots the built app in a real Chrome and checks what no unit check can: signing up, the greeting, the models
// loading, a reply without the language model, a reply written by it, and conversations surviving a reload.
// Run: npm run build && npm run e2e      (add `-- --offline` to prove a boot with every outside host blocked;
//                                         run it online once first, so the models are in the profile's cache)
//      npm run e2e -- --smollm            SmolLM2-135M writes the replies, not Qwen3 (with --voice too)
//      npm run e2e -- --shots <dir>       pictures (desktop, trace, web-trace, settings, files, editor, terminal, scm, agents, the center's tabs,
//                                         docked chats, phone, long-phone, ar) saved into <dir>, then stop
//      npm run e2e -- --voice             live voice instead, through a fake microphone (Windows: System.Speech says
//                                         the lines). Add --control to block Smart Turn and see the pause alone decide.
// It starts `next start` on port 3111 itself and drives Chrome over the DevTools protocol (Node 22 has WebSocket).
// CHROME=<path> picks the browser. The profile is kept in the temp folder, so later runs find the models cached.
// ponytail: one pass on a desktop-sized window. Live voice needs a fake microphone, and a phone layout its own run.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 3111, DEBUG = 9333, URL_ = `http://localhost:${PORT}/`;
const offline = process.argv.includes("--offline");
const voice = process.argv.includes("--voice"), control = process.argv.includes("--control");
// --smollm: SmolLM2-135M writes the replies (Settings' choice), not the default Qwen3-0.6B on WebGPU.
// --shots <dir>: save pictures of the app into <dir> and stop (it implies --smollm: Qwen3 costs 1.3 GB and 90 s to load).
const shots = process.argv.includes("--shots") ? process.argv[process.argv.indexOf("--shots") + 1] : null;
if (process.argv.includes("--shots") && !shots) throw new Error("--shots needs a folder: npm run e2e -- --shots <dir>");
const smollm = process.argv.includes("--smollm") || !!shots;
const chromePath =
  process.env.CHROME ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);
if (!chromePath) throw new Error("Chrome not found. Set CHROME to its path.");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const started = Date.now();
const log = (...a) => console.log(`${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`, ...a);

// What the fake microphone plays, once: lines said by System.Speech, and seconds of near-silence between them.
const LINES = [2.5, "I want to know, um, if", 1.6, "it will rain in Tokyo tomorrow.", 3, "What time is it in Tokyo?", 7, "Tell me a story about a dragon and a knight.", 14, "Stop.", 5, "What is twelve times four?", 6];
function speech(parts) {
  const dir = join(tmpdir(), "arcanus-e2e-voice");
  mkdirSync(dir, { recursive: true });
  const lines = parts.filter((p) => typeof p === "string");
  const say = lines.map((t, i) => `$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;$s.SetOutputToWaveFile('${join(dir, `${i}.wav`)}',$f);$s.Speak('${t}');$s.Dispose()`);
  const made = spawnSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Speech;$f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000,[System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,[System.Speech.AudioFormat.AudioChannel]::Mono);${say.join(";")}`]);
  if (made.status !== 0) throw new Error(`System.Speech failed: ${made.stderr}`);
  const pcm = (file) => {
    const b = readFileSync(file);
    const at = b.indexOf("data") + 8; // the samples follow the "data" chunk's header, wherever the header puts it
    const x = new Int16Array(b.buffer.slice(b.byteOffset + at, b.byteOffset + b.length - ((b.length - at) % 2)));
    let from = 0, to = x.length;
    while (from < to && Math.abs(x[from]) < 330) from++; // the synthesizer's own silence is left out: the gaps are ours
    while (to > from && Math.abs(x[to - 1]) < 330) to--;
    return x.subarray(from, to);
  };
  let n = 0, seed = 1;
  const chunks = parts.map((p) => (typeof p === "string" ? pcm(join(dir, `${n++}.wav`)) : new Int16Array(Math.round(p * 16000))));
  const out = new Int16Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const c of chunks) out.set(c, (at += c.length) - c.length);
  for (let i = 0; i < out.length; i++) out[i] += ((seed = (seed * 16807) % 2147483647) % 50) - 25; // a mic is never digitally silent
  const header = Buffer.alloc(44);
  header.write("RIFF", 0), header.writeUInt32LE(36 + out.length * 2, 4), header.write("WAVEfmt ", 8), header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20), header.writeUInt16LE(1, 22), header.writeUInt32LE(16000, 24), header.writeUInt32LE(32000, 28);
  header.writeUInt16LE(2, 32), header.writeUInt16LE(16, 34), header.write("data", 36), header.writeUInt32LE(out.length * 2, 40);
  const file = join(dir, "lines.wav");
  writeFileSync(file, Buffer.concat([header, Buffer.from(out.buffer)]));
  return file;
}
const microphone = voice ? speech(LINES) : null;
// --control: Smart Turn can't load (its file set aside for the run, Hugging Face unreachable, its cached copy dropped
// below), so the pause alone decides, as before it.
const turnModel = join(root, "public", "models", "pipecat-ai", "smart-turn-v3", "smart-turn-v3.2-gpu.onnx");
const setAside = control && existsSync(turnModel);
if (setAside) renameSync(turnModel, `${turnModel}.off`);

// Its own live-browser profile, new for every run: a dev server running on this computer already holds ~/.arcanus-browser,
// a Chromium-based browser lets only one process use a profile, and a cookie kept from an earlier run (the gate below
// is cleared by one) would let this run through it.
const liveProfile = join(tmpdir(), `arcanus-e2e-live-browser-${Date.now()}`);
const server = spawn(process.execPath, [join(root, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT)], {
  cwd: root,
  stdio: "ignore",
  env: { ...process.env, ARCANUS_BROWSER_PROFILE: liveProfile },
});
const chrome = spawn(
  chromePath,
  [
    // A real GPU, or software rendering starves the models and every timing is wrong.
    "--headless=new", "--enable-gpu", "--use-angle=d3d11", "--ignore-gpu-blocklist", "--no-first-run", "--window-size=1400,900",
    `--remote-debugging-port=${DEBUG}`, `--user-data-dir=${join(tmpdir(), "arcanus-e2e-profile")}`,
    ...(offline || control ? ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost"] : []),
    // The /ar page's picture needs a camera: Chrome's fake one (a test pattern) answers, with no prompt.
    ...(shots ? ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] : []),
    ...(microphone ? ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${microphone}%noloop`, "--autoplay-policy=no-user-gesture-required"] : []),
    "about:blank",
  ],
  { stdio: "ignore" },
);
// A site that asks for a person: it answers with a check until the page is clicked (which sets a cookie), then with a
// page. Stands in for a CAPTCHA, on this machine, with no network: Arcanus must notice it, say so, wait, and carry on.
const GATE_PORT = 3112;
const GATE = `<!doctype html><title>Just a moment...</title><body style="margin:0"><p style="margin:20px">Checking if the site connection is secure</p><p style="margin:0 20px">This site needs to review the security of your connection before proceeding.</p><div id="b" style="position:absolute;left:20px;top:100px;width:200px;height:60px;background:#ccc;cursor:pointer">I am not a robot</div><script>b.onclick=()=>{document.cookie="ok=1";location.reload()}</script>`;
const GATE_OPEN = `<!doctype html><title>Gate opened</title><main><h1>Gate opened</h1><p>${"The gate lets people through once a person has clicked it. ".repeat(6)}</p></main>`;
// Any other path is a plain page called "Page <path>", for the tabs opened together.
const gate = createServer((req, res) => {
  res.setHeader("content-type", "text/html");
  const name = `Page ${req.url.slice(1)}`;
  if (!req.url.startsWith("/gate")) return res.end(`<!doctype html><title>${name}</title><main><h1>${name}</h1><p>${"A page of the test site, opened in a tab of its own. ".repeat(6)}</p></main>`);
  res.end(/\bok=1\b/.test(req.headers.cookie ?? "") ? GATE_OPEN : GATE);
}).listen(GATE_PORT);
// The server's whole tree, on Windows: it starts the live browser, which would otherwise outlive it and keep its profile.
const kill = (child) => (process.platform === "win32" ? spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" }) : child.kill());
const stop = (code) => (chrome.kill(), kill(server), gate.close(), rmSync(liveProfile, { recursive: true, force: true, maxRetries: 5 }), setAside && renameSync(`${turnModel}.off`, turnModel), process.exit(code));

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
  const contexts = new Map(); // the page's JavaScript worlds, frames in its own process excepted
  const sessions = new Set(); // the frames that are in a process of their own: an artifact is sealed, only reachable this way
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      waiting.get(m.id)?.(m.result ?? m);
      waiting.delete(m.id);
    } else if (m.method === "Runtime.exceptionThrown") log("page error:", m.params.exceptionDetails.exception?.description?.slice(0, 200));
    else if (m.method === "Runtime.executionContextCreated" && !m.sessionId) contexts.set(m.params.context.id, m.params.context);
    else if (m.method === "Runtime.executionContextDestroyed" && !m.sessionId) contexts.delete(m.params.executionContextId);
    // A sealed frame has no origin, so Chrome runs it in a process of its own: it is reached through its own session.
    else if (m.method === "Target.attachedToTarget") {
      sessions.add(m.params.sessionId);
      void send("Runtime.enable", {}, m.params.sessionId);
    }
    else if (m.method === "Target.detachedFromTarget") sessions.delete(m.params.sessionId);
  };
  const send = (method, params = {}, sessionId) => new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) }))));
  const page = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
  /** Run `expression` in the sealed frame of the artifact whose page is titled `title`, and return its value. */
  const inArtifact = async (title, expression) => {
    // A worker's thread can be blocked for good (the runtime's pool threads wait on a lock): never wait on one.
    const evaluate = (params, sessionId) => Promise.race([send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, ...params }, sessionId), sleep(3000).then(() => ({}))]);
    for (const sessionId of sessions) {
      if ((await evaluate({ expression: "document.title" }, sessionId)).result?.value === title) return (await evaluate({ expression }, sessionId)).result?.value;
    }
    for (const c of [...contexts.values()].reverse()) {
      if (!c.auxData?.isDefault || c.auxData.frameId === undefined) continue;
      if ((await evaluate({ expression: "document.title", contextId: c.id })).result?.value === title) return (await evaluate({ expression, contextId: c.id })).result?.value;
    }
    throw new Error(`The ${title} artifact's frame wasn't found`);
  };
  const inSearchEngine = (expression) => inArtifact("Search engine", expression);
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
    const [x, y] = JSON.parse(await page(`(()=>{const r=[...document.querySelectorAll(${JSON.stringify(selector)})].find((e)=>e.checkVisibility()).getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`));
    for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  };
  /** A row of the sidebar, which on a phone is behind the menu button. */
  const nav = async (label) => {
    if (await page(`document.querySelector('[aria-label="Menu"]').checkVisibility()`)) {
      await click('[aria-label="Menu"]');
      await sleep(500);
    }
    await click(`.app-side [aria-label="${label}"]`);
  };
  const type = async (selector, value) => {
    // The chat is a tab of the Artifacts: behind another artifact its composer can't take the focus.
    if (!(await page(`document.querySelector(${JSON.stringify(selector)})?.checkVisibility()`)) && selector.startsWith(".composer")) {
      await page(`document.getElementById("artifact-tab-chat").click()`);
      await sleep(300);
    }
    await page(`document.querySelector(${JSON.stringify(selector)}).focus()`);
    await send("Input.insertText", { text: value });
  };
  const enter = () => send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: String.fromCharCode(13) });
  const ask = async (message, seconds = 180) => {
    await type(".composer textarea", message);
    await enter();
    // By the message, not a count: a new topic moves it into a conversation of its own, where the count starts over.
    await until(`a reply to "${message}"`, () => page(`(() => { if (document.querySelector('.msg[aria-busy]')) return false; const all = [...document.querySelectorAll('.msg:not([data-kind])')]; const at = all.findLastIndex((m) => m.dataset.role === "user" && m.querySelector('.msg-bubble')?.textContent.trim() === ${JSON.stringify(message)}); return at >= 0 && all.slice(at + 1).some((m) => m.dataset.role === "assistant"); })()`), seconds);
    return { reply: await text(".msg[data-role=assistant]:not([data-kind]) .msg-bubble"), trace: await text(".msg[data-role=assistant]:not([data-kind]) .msg-trace") };
  };

  await send("Runtime.enable");
  await send("Page.enable");
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  // A clean slate for accounts and conversations; the model caches (Cache Storage) are kept.
  await send("Storage.clearDataForOrigin", { origin: URL_.slice(0, -1), storageTypes: "local_storage,indexeddb,file_systems" });
  if (control) await send("Storage.clearDataForOrigin", { origin: URL_.slice(0, -1), storageTypes: "cache_storage" }); // the models come back from /models/
  await send("Page.navigate", { url: `${URL_}login` }); // "/" is the landing page until someone is signed in

  // Signing in: a wrong password is refused, a new account is let in.
  await until("the sign-in form", () => page(`!!document.querySelector('.signin-pane')`));
  if (smollm) {
    await page(`localStorage.setItem("arcanus_model_v1", "small")`);
    await send("Page.reload");
    await sleep(1000);
    await until("the sign-in form, SmolLM2 chosen", () => page(`!!document.querySelector('.signin-pane')`));
  }
  if (shots) {
    // The sign-in pane is only there before the first sign-in, so its picture is taken here, not with the others.
    mkdirSync(shots, { recursive: true });
    await sleep(800);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(shots, "signin.png"), Buffer.from(data, "base64"));
    log(`shot ${join(shots, "signin.png")}`);
  }
  const next = () => click(".signin-pane .btn-primary");
  const step = (name) => until(`the form's ${name}`, () => page(`!!document.querySelector(".signin-pane [name=${name}]:not([aria-hidden])")`), 5);
  await type(".signin-pane [name=username]", "e2e-tester");
  await next();
  await step("password");
  await sleep(400); // the step slides in: a press is aimed at where the button stands
  await type(".signin-pane [name=password]", "not-my-password");
  await next();
  await until("the wrong password to be refused", async () => /incorrect/.test(await text(".signin-error")));
  await click(".signin-who"); // back to who, and from there to a new account
  await until("the way to a new account", () => page(`!!document.querySelector(".signin-switch button")`), 5);
  await sleep(400);
  await click(".signin-switch button");
  await step("gender");
  await sleep(400);
  // Signing up asks for a gender (Sir or Ma'am in replies). React hears a select's change only through its own setter.
  await page(`(() => { const s = document.querySelector(".signin-pane select"); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(s, "male"); s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
  await next();
  await step("confirm");
  await sleep(400);
  await type(".signin-pane [name=password]", "not-my-password-and-more"); // the username typed before is still there
  await type(".signin-pane [name=confirm]", "not-my-password-and-more");
  await next();
  const signedIn = Date.now();
  const since = () => `${((Date.now() - signedIn) / 1000).toFixed(1)} s after signing in`;

  // The greeting waits for no model.
  const greeting = await until("the greeting", () => text(".msg[data-kind=boot] .msg-bubble"), 5);
  if (!/I'm Arcanus/.test(greeting)) throw new Error(`Not a greeting: ${greeting}`);
  log(`greeting ${since()}: ${greeting}`);

  // The models: a first run downloads them unless `npm run models` put them on this server.
  // The heading is the first button of the trace; its rows are buttons too.
  const heading = () => page(`document.querySelector(".msg[data-kind=boot] .msg-trace button")?.textContent ?? ""`);
  // Three, or more when those that load after them (speech to text, then the eyes) are already here.
  const boot = await until("the models to load", async () => ((await heading()).startsWith("Boot log") ? heading() : ""), offline && smollm ? 60 : offline ? 300 : 900);
  if (!/[3-6]\/6 ready/.test(boot)) throw new Error(`A model failed: ${boot} · ${await text(".msg[data-kind=boot] .msg-trace")}`);
  log(`models ready ${since()}: ${boot}`);

  if (shots) {
    // Pictures for judging the look by eye, then out: nothing after this block runs.
    mkdirSync(shots, { recursive: true });
    const shoot = async (name) => {
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(shots, name), Buffer.from(data, "base64"));
      log(`shot ${join(shots, name)}`);
    };
    const sumShot = await ask("What's (12 + 8) * 3?");
    log("shots: math:", sumShot.reply);
    // Before the almanac this one may take a web search (and a check or two), so give it a minute and go on either way.
    const capital = await ask("what is the capital of the Philippines?", 60).catch((err) => ({ reply: `(no reply: ${err.message})`, trace: "" }));
    log(`shots: capital: ${capital.reply} · trace: ${capital.trace.replace(/\s+/g, " ").slice(0, 300)}`);
    // The Artifacts pane opens its tabs a moment after the chat: wait for the AR Engine, or the chat isn't drawn yet.
    await until("the AR Engine tab", () => page(`!!document.querySelector(".artifacts-pane[data-flush]")`), 30).catch(() => log("shots: the AR Engine tab never showed"));
    await sleep(500);
    await shoot("desktop.png");
    // A message's actions show on hover: the mouse over the first of the two user messages.
    const [hx, hy] = JSON.parse(await page(`(() => { const r = [...document.querySelectorAll('.msg[data-role=user]')].at(-2).getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: hx, y: hy });
    await sleep(300);
    log(`shots: hovering ${await page(`(document.querySelector(".msg:hover")?.textContent ?? "nothing").slice(0, 60) + " / opacity " + getComputedStyle(document.querySelector(".msg:hover .msg-actions") ?? document.body).opacity`)}`);
    await shoot("hover.png");
    // The composer with a draft in it and the focus ring, then a pop-up menu (a section's "Move to another section"). Both are put back.
    await type(".composer textarea", "Tell me a little about the sphere");
    await sleep(300);
    await shoot("composer.png");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2 });
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await click(".art-head .pane-move");
    await sleep(400);
    await shoot("menu.png");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(300);
    // The chat in its own tab.
    const tab = (name) => page(`[...document.querySelectorAll(".art-tab")].find((b) => b.getAttribute("aria-label") === ${JSON.stringify(name)})?.click()`);
    await tab("Chat");
    await sleep(600);
    await shoot("docked.png");
    await tab("AR Engine");
    await sleep(800);
    // The last reply's trace, opened: its heading is the first button of the last trace (the rows after it are buttons too).
    const openTrace = async () => {
      await page(`(() => { document.querySelector("[data-shot]")?.removeAttribute("data-shot"); const b = [...document.querySelectorAll('.msg[data-role=assistant]:not([data-kind]) .msg-trace')].at(-1).querySelector("button"); b.scrollIntoView({ block: "center" }); b.setAttribute("data-shot", ""); })()`);
      await click("[data-shot]");
      await sleep(500);
      // The opened steps grow downward: bring the end of the reply into view, so the last step is in the picture.
      await page(`document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').item(document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').length - 1).scrollIntoView({ block: "end" })`);
      await sleep(300);
    };
    await openTrace();
    await shoot("trace.png");
    // A web answer has the search row, its seconds and the card of what the sites said. Needs the internet.
    if (!offline) {
      const everest = await ask("how tall is mount everest?", 90).catch((err) => ({ reply: `(no reply: ${err.message})`, trace: "" }));
      log(`shots: everest: ${everest.reply} · trace: ${everest.trace.replace(/\s+/g, " ").slice(0, 300)}`);
      await openTrace();
      // Open its search row, the one that holds the sites' lines.
      await page(`(() => { const b = [...document.querySelectorAll('.msg[data-role=assistant]:not([data-kind]) .msg-trace')].at(-1).querySelectorAll("button"); [...b].find((x) => /Checked the web|Searched/.test(x.textContent))?.click(); })()`);
      await sleep(500);
      await page(`document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').item(document.querySelectorAll('.msg[data-role=assistant]:not([data-kind])').length - 1).scrollIntoView({ block: "end" })`);
      await sleep(300);
      await shoot("web-trace.png");
    }
    // The File System and the artifacts, one picture each: files, an open file, the terminal, version control, the git
    // graph, the agents, and the tabs of the center. Each step is allowed to fail: the picture is taken either way.
    const clickWhere = async (selector, re) => {
      const found = await page(`(() => { document.querySelector("[data-shot]")?.removeAttribute("data-shot"); const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => ${re}.test(x.textContent + " " + (x.getAttribute("aria-label") ?? ""))); b?.scrollIntoView({ block: "center" }); b?.setAttribute("data-shot", ""); return !!b; })()`);
      if (found) await click("[data-shot]");
      return found;
    };
    const step = (what, run) => run().catch((err) => log(`shots: ${what}: ${err.message}`));
    await step("the file tree", async () => {
      await clickWhere(".tree-row", /\.arcanus/);
      await sleep(600);
      await shoot("files.png");
    });
    await step("a file open in the editor", async () => {
      // Under .arcanus: ARCANUS.md, then self.md.
      if (!(await clickWhere(".tree-row", /ARCANUS\.md/)) && !(await clickWhere(".tree-row", /self\.md/))) throw new Error("no file to open");
      await sleep(1200);
      await shoot("editor.png");
    });
    await step("the terminal", async () => {
      // Opening a file may already have opened the panel.
      if (!(await page(`!!document.querySelector(".term-prompt input")`))) await click('[aria-label="Show the terminal"]');
      await until("the terminal prompt", () => page(`!!document.querySelector(".term-prompt input")`), 10);
      await type(".term-prompt input", "help");
      await enter();
      await sleep(1500);
      await shoot("terminal.png");
      await click('[aria-label="Hide the terminal"]');
    });
    await step("version control", async () => {
      await click('.fs-view[aria-label="Source control"]');
      await sleep(2000);
      await shoot("scm.png");
      // Pointing at a commit opens the card about it.
      const [gx, gy] = JSON.parse(await page(`(() => { const r = document.querySelector(".scm-graph li:nth-child(2) > button").getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: gx, y: gy });
      await until("the commit's card", () => page(`!!document.querySelector(".scm-card:popover-open")`), 10);
      await shoot("scm-graph.png");
    });
    await step("the agents", async () => {
      await click('.fs-view[aria-label="Files"]');
      await tab("Planner Engine");
      await sleep(1500);
      await inArtifact("Planner Engine", `document.getElementById("tab-automations").click()`);
      await sleep(500);
      await shoot("agents.png");
    });
    for (const [name, file] of [["Search engine", "search.png"], ["World map", "map.png"], ["Graph Engine", "graph-engine.png"]]) {
      await step(name, async () => {
        await tab(name);
        await sleep(name === "World map" ? 6000 : 1500);
        await shoot(file);
      });
    }
    // The chat's tab in a narrower window.
    await tab("Chat");
    await send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 804, deviceScaleFactor: 1, mobile: false });
    await sleep(800);
    await shoot("docked-280.png");
    await send("Emulation.clearDeviceMetricsOverride");
    await tab("AR Engine");
    await sleep(800);
    await nav("Settings");
    await until("the Settings tab", () => page(`!!document.querySelector(".settings")?.checkVisibility()`), 5);
    await sleep(500);
    await shoot("settings.png");
    await click('[aria-label="Close Settings"]');
    await until("the Settings tab closed", () => page(`!document.querySelector(".settings")`), 5);
    // Settings on its Account category: text fields and a filled button.
    await click('[aria-label="Account"]');
    await until("the Account category", () => page(`document.querySelector(".settings-page h2")?.textContent === "Account"`), 5);
    await sleep(500);
    await shoot("account.png");
    await click('[aria-label="Close Settings"]');
    await until("the Settings tab closed", () => page(`!document.querySelector(".settings")`), 5);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    // A phone has a finger, not a mouse: the touch sizes are under (hover: none), which a phone-sized window doesn't match until touch is emulated.
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await sleep(800);
    // A phone shows one pane at a time, and the one that was open last is not always the chat.
    // A web answer opens the search engine, which can stay in front of the chat: press Chat (on a phone that brings an open pane to the front) until the thread is what shows.
    for (let tries = 0; tries < 3 && !(await page(`!!document.elementFromPoint(195, 400)?.closest(".thread")`)); tries++) {
      await nav("New conversation");
      await sleep(800);
    }
    log(`shots: touch emulated: ${await page(`matchMedia("(hover: none)").matches + " · actions opacity " + getComputedStyle([...document.querySelectorAll(".msg-actions")].at(-1)).opacity + " · icon button " + (document.querySelector(".panel-head .icon-btn")?.getBoundingClientRect().width)`)}`);
    await shoot("phone.png");
    log(`shots: sideways scroll on the phone: ${await page(`document.documentElement.scrollWidth > innerWidth`)}`);
    // The phone's two other faces: Settings, its categories in a row, and the File System page (touch sizes).
    await step("Settings on the phone", async () => {
      await nav("Settings");
      await until("the Settings tab", () => page(`!!document.querySelector(".settings")?.checkVisibility()`), 5);
      await sleep(600);
      await shoot("phone-settings.png");
      await click('[aria-label="Close Settings"]');
      await until("the Settings tab closed", () => page(`!document.querySelector(".settings")`), 5);
    });
    await step("the File System on the phone", async () => {
      await nav("File System");
      await sleep(900);
      await shoot("phone-files.png");
      log(`shots: sideways scroll on the phone's File System: ${await page(`document.documentElement.scrollWidth > innerWidth`)}`);
      for (let tries = 0; tries < 3 && !(await page(`!!document.elementFromPoint(195, 400)?.closest(".thread")`)); tries++) {
        await nav("New conversation");
        await sleep(800);
      }
    });
    // A seeded long step, on the phone: a 300-letter label and description, and 4,000 characters in a card, must stay one
    // line and six lines until opened. Only the page is changed (React isn't told), and nothing after this runs.
    await page(`(() => {
      const trace = [...document.querySelectorAll('.msg[data-role=assistant]:not([data-kind]) .msg-trace')].at(-1);
      const rows = trace.querySelectorAll("li > button, li > div.flex");
      rows[1].children[0].textContent = "A very long label ".repeat(17);
      rows[1].children[1].textContent = "and a very long description ".repeat(11);
      const pre = trace.querySelector(".cot-output");
      if (pre) pre.textContent = Array.from({ length: 80 }, (_, i) => "line " + i + " of a tool result that is a good deal longer than the column is wide, so it wraps").join("\\n");
    })()`);
    await sleep(500);
    await shoot("long-phone.png");
    log(`shots: sideways scroll with the long step: ${await page(`document.documentElement.scrollWidth > innerWidth`)}`);
    // The AR page, on the phone: its camera is the fake one. Its own page, so nothing after this is shot.
    await send("Page.navigate", { url: `${URL_}ar` });
    await sleep(7000);
    await shoot("ar.png");
    log(`shots: sideways scroll on /ar: ${await page(`document.documentElement.scrollWidth > innerWidth`)}`);
    console.log(`e2e shots ok${offline ? " (offline)" : ""}`);
    stop(0);
  }

  if (voice) {
    // Smart Turn (listen/turn.worker.ts) hears whether a pause ends what was being said. "I want to know, um, if" and
    // 1.6 s later the rest must be one message; the plain pause would answer the first half on its own. "What time is
    // it in Tokyo?" is finished, and its turn must end without the long wait.
    // Every conversation's, from where they are saved: a new topic said aloud goes to a conversation of its own.
    const said = async () => JSON.parse(await page(`new Promise((done) => { const open = indexedDB.open("arcanus-workspace", 1); open.onsuccess = () => { const all = open.result.transaction("handles").objectStore("handles").getAll(); all.onsuccess = () => done(JSON.stringify(all.result.filter(Array.isArray).flat().flatMap((c) => c?.messages ?? []).filter((m) => m.role === "user" && !m.kind).sort((a, b) => a.at - b.at).map((m) => m.text.trim()))); }; })`));
    // The detectors load once the models have; Smart Turn's first run compiles its GPU shaders (2 to 12 s here).
    if (!control) await until("Smart Turn to be ready", () => page(`!!document.querySelector(".app-status[data-turn]")`), 60);
    await click('[aria-label="Talk to Arcanus"]');
    const opened = Date.now();
    let last = "", still = 0;
    await until("what was said, written down", async () => {
      const now = JSON.stringify(await said());
      still = now === last && Date.now() - opened > 50000 ? still + 1 : 0;
      last = now;
      return still >= 16; // 4 s with nothing new, after the lines have all been played
    }, 120);
    const messages = await said();
    await click('[aria-label="End the voice conversation"]');
    // What Smart Turn said about each pause is in the Graph of Thought, beside the Graph Engine: its rows are the mind's thoughts.
    await until("the replies to finish", () => page(`!document.querySelector('.msg[aria-busy]')`), 180);
    await type(".composer textarea", "open the graph of thought");
    await enter();
    // The lag you feel: from your last sound to Arcanus's first, and where it went.
    const marks = JSON.parse(await page(`JSON.stringify(performance.getEntriesByType("mark").filter((m) => m.name.startsWith("arcanus:")).map((m) => ({ name: m.name.slice(8), at: m.startTime, detail: m.detail })))`));
    const spokes = marks.filter((m) => m.name === "spoke");
    spokes.forEach((s, i) => {
      const next = (name) => marks.find((m) => m.name === name && m.at >= s.at && m.at < (spokes[i + 1]?.at ?? Infinity));
      const ms = (m) => (m ? `${Math.round(m.at - s.at)} ms` : "-");
      log(`lag: turn ${ms(next("turn"))}, heard ${ms(next("heard"))}, say ${ms(next("say"))}, voice ${ms(next("voice"))}  ${JSON.stringify(next("heard")?.detail ?? "")} -> ${JSON.stringify(next("voice")?.detail ?? "")}`);
    });
    const turns = await until("the Graph of Thought", () => inArtifact("Graph of Thought", "document.body.innerText").catch(() => ""), 20);
    const verdicts = [...String(turns ?? "").matchAll(/Smart Turn[^\n·]*/g)].map((m) => m[0]);
    log(`heard ${messages.length} messages${control ? " (Smart Turn blocked)" : ""}:\n        ${messages.map((m) => JSON.stringify(m)).join("\n        ")}`);
    if (process.argv.includes("--trace")) log(JSON.parse(await page(`JSON.stringify([...document.querySelectorAll(".msg")].map((e) => e.innerText.replace(/\\s+/g, " ").slice(0, 900)))`)).join("\n        "));
    log(`turns: ${verdicts.length ? verdicts.join(" | ") : "(not found in the Graph of Thought)"}`);
    if (!control) {
      const joined = messages.find((m) => /know/i.test(m));
      if (!joined || !/tokyo/i.test(joined) || !/rain/i.test(joined)) throw new Error(`The sentence said in two breaths was not one message: ${JSON.stringify(messages)}`);
      if (messages.some((m) => /^stop\W*$/i.test(m))) throw new Error(`"Stop." was answered instead of obeyed: ${JSON.stringify(messages)}`);
      if (!messages.some((m) => /time/i.test(m) && /tokyo/i.test(m))) throw new Error(`The finished question was not heard: ${JSON.stringify(messages)}`);
    }
    console.log(`e2e voice ok${control ? " (control)" : ""}`);
    stop(0);
  }

  // Answered without the language model, and right.
  const sum = await ask("What's (12 + 8) * 3?");
  if (!/\b60\b/.test(sum.reply)) throw new Error(`Wrong sum: ${sum.reply}`);
  log("math:", sum.reply);

  // Point of view, without the language model: my own name in a question is me, "are you hearing me" is known from how
  // it arrived, and "my name" is yours, never mine.
  const who = await ask("Who is Arcanus?");
  if (!/^I'm Arcanus\b/.test(who.reply)) throw new Error(`Asked who Arcanus is: ${who.reply}`);
  const heardMe = await ask("Am I talking to you right now?");
  if (!/you're talking to me\b.*typing/i.test(heardMe.reply)) throw new Error(`Asked if I'm talking to it: ${heardMe.reply}`);
  await ask("Call me Sam.");
  const myName = await ask("What is my name?");
  if (!/^You're Sam\b/.test(myName.reply)) throw new Error(`Asked my name: ${myName.reply}`);
  log(`point of view: ${who.reply} | ${heardMe.reply} | ${myName.reply}`);

  // A message sent while a reply is being written waits its turn: the reply isn't cut, and both are answered in order.
  await type(".composer textarea", "Tell me a short story about a lighthouse.");
  await enter();
  await until("the story being written", () => page(`!!document.querySelector('.msg[aria-busy]')`));
  await type(".composer textarea", "What's 6 * 7?");
  await enter();
  await until("the second message queued", () => page(`/Queued/.test(document.querySelector('.composer .attachment')?.textContent ?? "") && document.querySelector('.composer textarea').value === ""`), 5);
  await until("both answered", () => page(`!document.querySelector('.msg[aria-busy], .composer .attachment') && /\\b42\\b/.test([...document.querySelectorAll('.msg[data-role=assistant]:not([data-kind]) .msg-bubble')].at(-1)?.textContent ?? "")`), 420);
  const thread = JSON.parse(await page(`JSON.stringify([...document.querySelectorAll('.msg:not([data-kind]) .msg-bubble')].slice(-4).map((e) => e.textContent.trim()))`));
  if (!/lighthouse/.test(thread[0]) || !/6 \* 7/.test(thread[2]) || /^Stopped|…$/.test(thread[1])) throw new Error(`The queue lost the order or cut the reply: ${JSON.stringify(thread)}`);
  log("queue: the reply finished, then the waiting message:", thread[3]);

  // A new topic gets a conversation of its own; a follow-up stays in it.
  const yours = () => page(`[...document.querySelectorAll('.msg[data-role=user]:not([data-kind]) .msg-bubble')].map((e) => e.textContent.trim()).join(" | ")`);
  await ask("How do I cook chicken adobo?");
  if ((await yours()) !== "How do I cook chicken adobo?") throw new Error(`A new topic stayed in the old conversation: ${await yours()}`);
  await ask("How long should I marinate it?");
  if ((await yours()) !== "How do I cook chicken adobo? | How long should I marinate it?") throw new Error(`A follow-up left its conversation: ${await yours()}`);
  // Something never said is not made up.
  const unsaid = await ask("What is my birthday?");
  if (!/haven.t told me your birthday/.test(unsaid.reply)) throw new Error(`A birthday it was never told: ${unsaid.reply}`);
  log("topics: a new one got its own conversation, the follow-up stayed; nothing invented:", unsaid.reply);
  // Half a question (a mis-heard one) is asked for again, not searched for.
  const half = await ask("What is?");
  if (!/only caught part/.test(half.reply)) throw new Error(`Half a question: ${half.reply}`);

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
  // Not ask(): once the map opens the chat is its search bar, which shows the answer without the message it answers.
  await type(".composer textarea", "turn on the world map");
  await enter();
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
  for (const pane of ["Artifacts", "File System"]) {
    if (await page(`!!document.querySelector('[aria-label="Close ${pane}"]')`)) await click(`[aria-label="Close ${pane}"]`);
  }
  await until("the Artifacts and File System panes closed", () => page(`!document.querySelector('[aria-label="Close Artifacts"], [aria-label="Close File System"]')`));
  log("artifacts: a script's calls refused until allowed, then answered");

  // The web (modules/web): a page is read for its content, not its chrome, and a check that asks for a person is
  // noticed, handed to you, and never read as the page. Arcanus doesn't solve it: a click in its browser does.
  const api = (body) => page(`fetch("/api/browser", { method: "POST", headers: { "x-arcanus": "browser", "content-type": "application/json" }, body: JSON.stringify(${JSON.stringify(body)}) }).then((r) => r.json())`);
  const article = `<title>Tides</title><div id="cookie-banner">We use cookies. Accept all cookies</div><nav>Menu Home About</nav><div hidden>Secret hidden text</div><main><h1>Tides</h1><p>${"The moon pulls the sea twice a day. ".repeat(5)}</p><ul><li>High tide</li><li>Low tide</li></ul></main><footer>Copyright Tides Inc</footer>`;
  const read = await api({ action: "go", url: `data:text/html,${encodeURIComponent(article)}` });
  if (read.error) throw new Error(`The live browser didn't open a page: ${read.error}`);
  if (!/^# Tides\n/.test(read.text) || !/^- High tide$/m.test(read.text) || /cookies|Menu|Secret|Copyright/.test(read.text)) throw new Error(`A page wasn't read for its content: ${JSON.stringify(read.text)}`);
  log(`web: a page read for its content, without its banner, menu and footer: ${JSON.stringify(read.text.slice(0, 40))}`);
  const checked = await ask(`read http://localhost:${GATE_PORT}/gate`);
  if (!/wants to know a person is here\. Tick the box in my browser and I'll carry on\./.test(checked.reply) || !/Waiting for you/.test(checked.trace)) throw new Error(`The check wasn't handed to a person: ${JSON.stringify(checked)}`);
  if (/Just a moment|Checking if the site/.test(checked.reply)) throw new Error("The check was read as the page");
  // The pane that shows the live browser is closed first: its frames starve SmolLM2, which writes the answer that follows.
  if (await page(`!!document.querySelector('[aria-label="Close Artifacts"]')`)) await click('[aria-label="Close Artifacts"]');
  await until("the Artifacts pane closed", () => page(`!document.querySelector('[aria-label="Close Artifacts"]')`));
  // The person clicks, in Arcanus's browser. Arcanus sees the page is a page again, and asks for what was asked.
  for (const type of ["mousePressed", "mouseReleased"]) await api({ action: "mouse", type, x: 100, y: 130, button: "left", clickCount: 1 });
  let carried;
  try {
    carried = await until(
      "Arcanus to carry on by itself once the check was cleared",
      () => page(`!document.querySelector('.msg[aria-busy]') && [...document.querySelectorAll('.msg[data-role=assistant]:not([data-kind]) .msg-trace')].map((t) => t.textContent).find((t) => t.includes("Read a web page")) || ""`),
      300,
    );
  } catch (err) {
    const live = await api({ action: "read" });
    const thread = await page(`[...document.querySelectorAll('.msg')].slice(-4).map((m) => m.textContent.slice(0, 160)).join(" | ")`);
    throw new Error(`${err.message}. The live browser shows ${JSON.stringify(live).slice(0, 240)}. The thread ends: ${thread}`);
  }
  if (!/Gate opened/.test(carried)) throw new Error(`It carried on, but not from the page: ${carried.slice(0, 200)}`);
  log("web: a check was noticed and handed to a person, not read as the page; after the click it carried on from the real page");

  // Tabs (src/pages/api/browser.ts): each is its own page in the live browser. Only the tab shown streams frames, and
  // coming back to one shows its last frame at once. A link that asks for a new tab says so, a page that opens one by
  // itself is ignored, and closing a tab (even the last) leaves the browser running.
  await page(`window.__ev = []; (async () => { const rd = (await fetch("/api/browser", { headers: { "x-arcanus": "browser" } })).body.pipeThrough(new TextDecoderStream()).getReader(); let buf = ""; for (;;) { const { value, done } = await rd.read(); if (done) break; buf += value; const parts = buf.split("\\n\\n"); buf = parts.pop(); for (const p of parts) { try { window.__ev.push(JSON.parse(p.replace(/^data: /, ""))); } catch {} } } })(); 1`);
  // Pages that repaint all the time, so a tab that streams is told from one that doesn't.
  const tabPage = (title, extra = "") =>
    `data:text/html,${encodeURIComponent(`<title>${title}</title><body style="margin:0"><main><h1>${title}</h1><p>${`This is the ${title} tab. `.repeat(12)}</p></main><script>setInterval(() => (document.body.style.background = "#" + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, "0")), 40)</script>${extra}`)}`;
  const frames = (tab) => page(`window.__ev.filter((e) => e.event === "frame" && e.tab === ${JSON.stringify(tab)}).length`);
  const [pageA, pageB] = [await api({ action: "go", tab: "e2e-a", url: tabPage("Alpha") }), await api({ action: "go", tab: "e2e-b", url: tabPage("Beta") })];
  if (!/^# Alpha/.test(pageA.text) || !/^# Beta/.test(pageB.text)) throw new Error(`Tabs didn't each open their own page: ${JSON.stringify([pageA.text?.slice(0, 30), pageB.text?.slice(0, 30)])}`);
  if (!/Alpha/.test((await api({ action: "read", tab: "e2e-a" })).text)) throw new Error("Opening a second tab replaced the first");
  await api({ action: "activate", tab: "e2e-a" });
  await until("frames from the tab shown", async () => (await frames("e2e-a")) > 3, 10);
  const betaFrames = await frames("e2e-b");
  await sleep(800);
  if ((await frames("e2e-b")) !== betaFrames) throw new Error("A tab that isn't shown streamed frames");
  await api({ action: "activate", tab: "e2e-b" });
  await until("frames from the tab chosen", async () => (await frames("e2e-b")) > betaFrames, 10);
  const alphaFrames = await frames("e2e-a");
  await api({ action: "activate", tab: "e2e-a" });
  await sleep(250); // its kept frame comes at once; a new one would take longer than this to be asked for and drawn
  if ((await frames("e2e-a")) <= alphaFrames) throw new Error("Coming back to a tab didn't show its last frame at once");
  log("tabs: each its own page; only the tab shown streams, and coming back shows its last frame at once");

  // A page that opens a tab by itself, with no click or key from you, opens nothing. (Its events are looked at from here.)
  await sleep(5500);
  await page(`window.__ev.length = 0`);
  await api({ action: "go", tab: "e2e-a", url: tabPage("Popup", `<script>setTimeout(() => window.open("https://example.com/blocked"), 100)</script>`) });
  await sleep(1000);
  if (await page(`window.__ev.some((e) => e.event === "open")`)) throw new Error("A page opened a tab without a click");
  // A link that asks for a new tab, clicked, says so, and the page stays where it was.
  await api({ action: "go", tab: "e2e-a", url: tabPage("Link page", `<a href="https://example.com/x" target="_blank" style="position:absolute;left:10px;top:10px;width:300px;height:40px;display:block;background:#ccc">open</a>`) });
  for (const type of ["mousePressed", "mouseReleased"]) await api({ action: "mouse", type, tab: "e2e-a", x: 50, y: 30, button: "left", clickCount: 1 });
  await until("the link to ask for a new tab", () => page(`window.__ev.some((e) => e.event === "open" && e.tab === "e2e-a" && e.url === "https://example.com/x")`), 10);
  if (!/Link page/.test((await api({ action: "read", tab: "e2e-a" })).title)) throw new Error("A link that asks for a new tab also moved its own");
  log("tabs: a link asks for a new tab and the page stays; a page can't open one by itself");

  // Closing: a closed tab has no page; the pages not named in a sweep close; closing every one leaves the browser running.
  await api({ action: "close", tab: "e2e-b" });
  if ((await api({ action: "read", tab: "e2e-b" })).text) throw new Error("A closed tab still had its page");
  await api({ action: "go", tab: "e2e-d", url: tabPage("Delta") });
  await api({ action: "keep", tabs: ["e2e-d"] });
  if ((await api({ action: "read", tab: "e2e-a" })).text) throw new Error("A sweep left a page it was not told to keep");
  await api({ action: "close", tab: "e2e-d" });
  const gamma = await api({ action: "go", tab: "e2e-c", url: tabPage("Gamma") });
  if (gamma.error || !/^# Gamma/.test(gamma.text)) throw new Error(`The browser didn't survive its last tab closing: ${JSON.stringify(gamma).slice(0, 200)}`);
  await api({ action: "close", tab: "e2e-c" });
  log("tabs: closed, swept and replaced without losing the browser");

  // The search engine's own page: the toolbar is one row (Search inline with the box), and its tabs open and close.
  await ask("open the search engine");
  const tabCount = () => inSearchEngine(`document.querySelectorAll("#tabs .tab").length`).catch(() => 0);
  try {
    await until("the search engine's tab strip", async () => (await tabCount()) >= 1, 20);
  } catch (err) {
    const seen = [];
    for (const c of contexts.values()) {
      const r = await send("Runtime.evaluate", { expression: "document.title", contextId: c.id, returnByValue: true });
      seen.push(`${c.id}:${c.origin}:${JSON.stringify(c.auxData)}=${JSON.stringify(r.result?.value ?? r.exceptionDetails?.text ?? r.error?.message)}`);
    }
    throw new Error(`${err.message}. Sessions: ${sessions.size}. Contexts: ${seen.join(" | ").slice(0, 900)}. Pane open: ${await page(`!!document.querySelector('[aria-label="Close Artifacts"]')`)}; frames: ${await page(`document.querySelectorAll("iframe").length`)}`);
  }
  const tops = JSON.parse(await inSearchEngine(`JSON.stringify(["back", "query", "filter", "go"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top + document.getElementById(id).getBoundingClientRect().height / 2)))`));
  if (Math.max(...tops) - Math.min(...tops) > 4) throw new Error(`The toolbar isn't one row: centres at ${tops}`);
  const tabsBefore = await tabCount();
  await inSearchEngine(`document.getElementById("new-tab").click()`);
  await until("a new tab in the strip", async () => (await tabCount()) === tabsBefore + 1, 10);
  if (!(await inSearchEngine(`document.querySelector("#tabs [data-active] .truncate")?.textContent === "New tab"`))) throw new Error("The new tab wasn't the one shown");
  await inSearchEngine(`document.querySelector("#tabs [data-active] [data-close]").click()`);
  await until("the tab closed", async () => (await tabCount()) === tabsBefore, 10);
  log(`tabs: the search engine's toolbar is one row (centres ${tops}); a tab opened from + and closed from ×`);
  // Several sites in one message open together, each in a tab of its own (it opened only the first, before).
  const both = await ask(`open http://localhost:${GATE_PORT}/one and http://localhost:${GATE_PORT}/two at the same time in the brwoser`);
  if (!/Opened Page one and Page two in my browser, each in its own tab\./.test(both.reply)) throw new Error(`Two sites didn't open together: ${JSON.stringify(both)}`);
  const strip = await until("both tabs in the strip", async () => {
    const titles = await inSearchEngine(`[...document.querySelectorAll("#tabs .tab .truncate")].map((e) => e.textContent).join(" | ")`).catch(() => "");
    return /Page one/.test(titles) && /Page two/.test(titles) ? titles : "";
  });
  log(`tabs: "open … and … at the same time" opened both, one tab each: ${strip}`);
  if (await page(`!!document.querySelector('[aria-label="Close Artifacts"]')`)) await click('[aria-label="Close Artifacts"]');
  await until("the Artifacts pane closed", () => page(`!document.querySelector('[aria-label="Close Artifacts"]')`));

  // Written by the language model. SmolLM2 answers until Qwen3 is ready, then Qwen3 takes over.
  if (!smollm) {
    await until("Qwen3 to take over from SmolLM2", () => page(`document.querySelector(".app-status")?.textContent.includes("Qwen3-0.6B · ready")`), 600);
    log(`Qwen3 took over ${since()}`);
  }
  const written = await ask("Why is the sky blue?");
  const speed = written.trace.match(/First word in [\d.]+ s[^·]*· \d+ tokens at [\d.]+ tok\/s/)?.[0];
  if (!written.reply.trim() || !speed) throw new Error(`The language model didn't write a reply: ${JSON.stringify(written)}`);
  log(`${smollm ? "SmolLM2" : "Qwen3"}: ${speed}\n        ${written.reply.replace(/\s+/g, " ").slice(0, 200)}`);

  // A reload keeps the account signed in and its conversation saved.
  await sleep(800); // the save is batched
  await send("Page.reload");
  await until("the conversation after a reload", async () => /Why is the sky blue/.test(await page(`document.querySelector('.thread')?.textContent ?? ""`)), 20);
  log("reload: still signed in, conversation kept");

  console.log(`e2e ok${offline ? " (offline)" : ""}`);
  stop(0);
} catch (err) {
  console.error(`e2e FAILED: ${err instanceof Error ? err.message : err}`);
  stop(1);
}
