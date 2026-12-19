// Working artifacts Arcanus makes by name: "make a timer artifact" gives a timer that runs, not an empty page. The
// language model is too small to write one, so they are written here. Pure text, no imports: templates.check.ts runs
// in Node, and the templates ship inside Arcanus's own code, so they work offline from the first visit. What they
// keep (a checklist's items, a note) goes through arcanus.call("store.…"), into a file on this device.

export type Template = {
  kind: string;
  /** What it does, as a reply says it. */
  about: string;
  html: (title: string) => string;
};

/** What every template shares: how it reaches Arcanus, and the Material 3 look of Arcanus's own panes (the tokens are
 *  handed in by seal.ts: outlined buttons, a filled one for the main action, outlined fields, the primary colour for focus). */
const head = (title: string, does: string, extra = "") => `<!--
  ${title}: an Arcanus artifact, made from its ${does} template. Edit it freely.
  It runs sealed in the Artifacts pane: no network, none of Arcanus's files. What it keeps goes to its own file on
  this device, through the bridge (the full list is in src/modules/artifacts/bridge.ts):
    await arcanus.call("store.get", key)          what it kept under key, or null
    await arcanus.call("store.set", key, value)   keep value (anything JSON can hold)
    await arcanus.call("store.remove", key)       forget it
    await arcanus.call("store.keys")              every key it keeps
  An error in this page shows at the top of its pane, with a button to its code.
-->
<title>${title}</title>
<meta name="description" content="${does[0].toUpperCase()}${does.slice(1)}, made by Arcanus. It works offline.">
<style>
  main { box-sizing: border-box; min-height: 100%; padding: 20px; display: grid; gap: 14px; align-content: start; }
  h1 { margin: 0; font: var(--title-medium); }
  .muted { color: var(--on-surface-variant); }
  .big { font: 600 44px/1.1 var(--font-mono); font-variant-numeric: tabular-nums; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button { height: 32px; padding: 0 16px; border: 1px solid var(--outline); border-radius: var(--shape-md); background: transparent; color: var(--primary); font: var(--label-large); cursor: pointer; }
  button:hover { background: color-mix(in srgb, var(--primary) var(--state-hover), transparent); }
  button:disabled { opacity: var(--disabled); cursor: default; }
  button.primary { border-color: transparent; background: var(--primary); color: var(--on-primary); }
  button.primary:hover { background: color-mix(in srgb, var(--on-primary) var(--state-hover), var(--primary)); }
  input, textarea { height: 40px; padding: 0 12px; border: 1px solid var(--outline); border-radius: var(--shape-sm); background: transparent; color: var(--on-surface); font: var(--body-medium); box-sizing: border-box; }
  textarea { height: auto; padding: 10px 12px; }
  input:focus, textarea:focus { border-color: var(--primary); outline: 2px solid var(--primary); outline-offset: -2px; }
  input[type="checkbox"] { width: 18px; height: 18px; padding: 0; accent-color: var(--primary); }
  @media (hover: none) { button { height: 40px; padding: 0 24px; } input, textarea { height: 48px; } textarea { height: auto; } }
${extra}</style>
`;

/** In a page: what it kept under `key`, or `fallback` when nothing was kept (or the page runs outside Arcanus). */
const KEEP = `const kept = (key, fallback) => arcanus.call("store.get", key).then((v) => v ?? fallback, () => fallback);
const keep = (key, value) => arcanus.call("store.set", key, value).catch(() => undefined);
const $ = (id) => document.getElementById(id);`;

const clock: Template = {
  kind: "clock",
  about: "It shows the time and date on this device.",
  html: (title) => `${head(title, "clock")}<main>
  <h1>${title}</h1>
  <div id="time" class="big"></div>
  <div id="date" class="muted"></div>
</main>
<script>
const $ = (id) => document.getElementById(id);
const tick = () => {
  const now = new Date();
  $("time").textContent = now.toLocaleTimeString();
  $("date").textContent = now.toLocaleDateString(undefined, { dateStyle: "full" });
};
tick();
setInterval(tick, 1000);
</script>
`,
};

const timer: Template = {
  kind: "timer",
  about: "Set the minutes and start it; it rings when time is up, and remembers the minutes you last used.",
  html: (title) => `${head(title, "timer", "  .done .big { color: var(--error); animation: pulse 1s infinite; }\n  #minutes { width: 6em; }\n")}<main id="page">
  <h1>${title}</h1>
  <div id="left" class="big" role="timer" aria-live="off">00:00</div>
  <div class="row">
    <label class="muted" for="minutes">Minutes</label>
    <input id="minutes" type="number" min="0.1" max="1440" step="any" value="5">
    <button id="go" class="primary" type="button">Start</button>
    <button id="reset" type="button">Reset</button>
  </div>
  <div id="status" class="muted" aria-live="polite"></div>
</main>
<script>
${KEEP}
let left = 0, ends = 0, ticking = null;
const ms = () => Math.max(0.1, Number($("minutes").value) || 5) * 60000;
const show = () => {
  const s = Math.max(0, Math.ceil(left / 1000));
  $("left").textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
};
const stop = () => { clearInterval(ticking); ticking = null; $("go").textContent = "Start"; };
const ring = () => {
  try {
    const audio = new AudioContext(), tone = audio.createOscillator(), gain = audio.createGain();
    tone.connect(gain).connect(audio.destination);
    gain.gain.setValueAtTime(0.2, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 1.2);
    tone.start();
    tone.stop(audio.currentTime + 1.2);
  } catch {}
};
const reset = () => { stop(); left = ms(); $("page").classList.remove("done"); $("status").textContent = ""; show(); };
$("go").addEventListener("click", () => {
  if (ticking) return stop();
  if (left <= 0) reset();
  keep("minutes", Number($("minutes").value) || 5);
  ends = Date.now() + left;
  $("go").textContent = "Pause";
  $("status").textContent = "";
  ticking = setInterval(() => {
    left = ends - Date.now();
    if (left <= 0) {
      left = 0;
      stop();
      $("page").classList.add("done");
      $("status").textContent = "Time's up.";
      ring();
    }
    show();
  }, 200);
});
$("reset").addEventListener("click", reset);
$("minutes").addEventListener("change", () => ticking || reset());
kept("minutes", 5).then((m) => { $("minutes").value = m; reset(); });
</script>
`,
};

const checklist: Template = {
  kind: "checklist",
  about: "Add items and tick them off. It keeps them on this device.",
  html: (title) =>
    `${head(title, "checklist", "  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }\n  li { display: flex; gap: 8px; align-items: center; min-height: 40px; padding: 4px 0; border-bottom: 1px solid var(--outline-variant); }\n  li label { flex: 1; display: flex; gap: 8px; align-items: center; cursor: pointer; }\n  li.done span { color: var(--on-surface-variant); text-decoration: line-through; }\n  li button { height: 28px; padding: 0 12px; }\n  #text { flex: 1; min-width: 10em; }\n")}<main>
  <h1>${title}</h1>
  <form id="add" class="row">
    <input id="text" placeholder="Add an item" aria-label="New item" autocomplete="off">
    <button class="primary" type="submit">Add</button>
  </form>
  <ul id="list"></ul>
  <div class="row">
    <span id="count" class="muted" aria-live="polite"></span>
    <button id="clear" type="button" hidden>Remove done</button>
  </div>
</main>
<script>
${KEEP}
let items = [];
const save = () => keep("items", items);
const draw = () => {
  $("list").replaceChildren(...items.map((item, i) => {
    const li = document.createElement("li");
    li.className = item.done ? "done" : "";
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = item.done;
    box.addEventListener("change", () => { item.done = box.checked; save(); draw(); });
    const text = document.createElement("span");
    text.textContent = item.text;
    label.append(box, text);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "✕";
    remove.setAttribute("aria-label", "Remove " + item.text);
    remove.addEventListener("click", () => { items.splice(i, 1); save(); draw(); });
    li.append(label, remove);
    return li;
  }));
  const done = items.filter((item) => item.done).length;
  $("count").textContent = items.length ? done + " of " + items.length + " done" : "Nothing yet.";
  $("clear").hidden = !done;
};
$("add").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  items.push({ text, done: false });
  $("text").value = "";
  save();
  draw();
});
$("clear").addEventListener("click", () => { items = items.filter((item) => !item.done); save(); draw(); });
kept("items", []).then((saved) => { items = Array.isArray(saved) ? saved : []; draw(); });
</script>
`,
};

const notes: Template = {
  kind: "notes",
  about: "Write in it; it saves as you type, on this device.",
  html: (title) => `${head(title, "notes", "  main { grid-template-rows: auto 1fr auto; height: 100%; }\n  textarea { width: 100%; height: 100%; min-height: 12em; resize: none; line-height: 1.5; }\n")}<main>
  <h1>${title}</h1>
  <textarea id="text" aria-label="${title}" placeholder="Write here. It saves as you type." disabled></textarea>
  <div id="status" class="muted" aria-live="polite"></div>
</main>
<script>
${KEEP}
let pending = null;
$("text").addEventListener("input", () => {
  $("status").textContent = "Saving…";
  clearTimeout(pending);
  pending = setTimeout(() => keep("text", $("text").value).then(() => ($("status").textContent = "Saved on this device.")), 400);
});
kept("text", "").then((text) => {
  $("text").value = text;
  $("text").disabled = false;
  $("text").focus();
});
</script>
`,
};

const counter: Template = {
  kind: "counter",
  about: "Count up and down; it keeps the count on this device.",
  html: (title) => `${head(title, "counter", "  .big { font-size: 64px; }\n  .row button { min-width: 3em; font-size: 18px; }\n")}<main>
  <h1>${title}</h1>
  <div id="count" class="big" aria-live="polite">0</div>
  <div class="row">
    <button id="down" type="button" aria-label="Count down">−</button>
    <button id="up" class="primary" type="button" aria-label="Count up">+</button>
    <button id="reset" type="button">Reset</button>
  </div>
</main>
<script>
${KEEP}
let count = 0;
const set = (n) => { count = n; $("count").textContent = count; keep("count", count); };
$("up").addEventListener("click", () => set(count + 1));
$("down").addEventListener("click", () => set(count - 1));
$("reset").addEventListener("click", () => set(0));
kept("count", 0).then((n) => { count = Number(n) || 0; $("count").textContent = count; });
</script>
`,
};

/** The templates, and the words that ask for each. A timer before a clock: "timer clock" is a timer. */
const WANTS: [RegExp, Template][] = [
  [/\b(?:timer|countdown|pomodoro)\b/i, timer],
  [/\b(?:clock|time)\b/i, clock],
  [/\b(?:check ?list|to-?do(?:s| list)?|tasks?)\b/i, checklist],
  [/\b(?:notes?|notepad|scratch ?pad|journal|memo)\b/i, notes],
  [/\b(?:counter|tally)\b/i, counter],
];

/** The template an artifact's name asks for ("pomodoro timer" -> the timer), or null for a blank starter page. */
export const templateFor = (title: string): Template | null => WANTS.find(([re]) => re.test(title))?.[1] ?? null;

/** Every template's kind, for a reply that lists them. */
export const TEMPLATE_KINDS = WANTS.map(([, t]) => t.kind);
