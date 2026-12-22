# Arcanus OS: plan

Status: proposed, nothing built yet.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans or superpowers:subagent-driven-development, task by task. Steps use checkboxes.

**Goal:** Arcanus works like an OS of its own. The orb is the desktop, apps run in windows around it, idle apps and models give their memory back, storage is visible, and all of it can be run by talking.

**Architecture:** The Artifacts pane (the center section) becomes the desktop. Every caller already opens an app through `openArtifact()` in [pane.ts](src/shared/pane.ts), so the list of windows lives there and those callers don't change. The window rules are a pure file that Node can check. The chat and the File System pane stay docked at the sides.

**Tech stack:** What is here now: React 19, the `Store` in `src/shared/store.ts`, lucide icons, plain CSS. No new dependency.

## 1. The design

```
┌───────────────────────────────────────────────────────┐
│ Arcanus                                            ⏻  │  top bar, unchanged
├───────────┬───────────────────────────────┬───────────┤
│           │ ┌ World map ─── ⋮ _ □ × ┐     │ Operating │
│   chat    │ │                       │ .:. │ System    │
│           │ │                  ┌ Checklist ─┐ (files,  │
│           │ └──────────────────│            │  git,    │
│           │       the orb      └────────────┘  agents)│
│           │  (●)Map (●)Checklist (○)Search  Graph     │  app bar
├───────────┴───────────────────────────────┴───────────┤
│ Ready · SmolLM2 ready · 2 of 3 apps awake             │  status bar
└───────────────────────────────────────────────────────┘
   ● awake   ○ asleep   no mark: not open
```

What makes it its own OS, not a copy of one:

1. **Arcanus is the desktop.** There is no wallpaper. The orb is always there, behind the windows. With no window open the chat floats over it, as it does now.
2. **Minimizing is sleeping.** An app put down saves what it needs, then its page is removed and its memory freed. Pressing it wakes it. An app with work in progress, such as a running timer, can ask to stay awake.
3. **Apps and models share one memory.** The System app shows both and can put either to sleep.
4. **You can run it by talking.** "Put the map beside the search engine", "close everything but the map".
5. **Every app is a file you own.** This is already true of artifacts.
6. **Models are downloaded once and live on your device.** Loading, unloading, restarting and updating Arcanus all read the copy you already have.

### What exists and what is missing

| Part of an OS | Today | Missing |
| --- | --- | --- |
| Apps | Artifacts: one HTML file each, sandboxed, with permissions and a store of their own | Only one runs at a time. Switching tabs destroys the last one, so a running timer dies when you open the map. |
| Windows | Three fixed sections and a tab strip | Windows |
| Memory | Nothing is ever unloaded. The power switch keeps the models in memory on purpose. | Sleep for apps, unload for models |
| Storage | Private files per account, 1 MB kept per app | A view of what uses the space, and a way to clear it |
| Model files | Kept in the browser's cache after the first download | A download cut short starts again from zero. A failed save is ignored, so the model downloads again on every visit. Two tabs opened on a first visit can each download it. |
| Processes | None shown | The System app |

### What I measured before writing this

A throwaway page in headless Chrome on this laptop, with a worker holding 200 MB (standing in for a model) and a sandboxed frame holding 80 MB plus objects (standing in for an app). Memory is what Windows reported for that browser.

| Finding | What it decides |
| --- | --- |
| Hiding the app freed 8 to 15 MB of the roughly 175 MB it had added. Removing its frame freed all of it, in 6 to 20 seconds in the longer run. | A sleeping app must be removed from the page, not hidden. |
| Ending the worker freed its 200 MB within 6 seconds (496 MB to 293 MB). | Unloading a model works the same way. SmolLM2 is the largest thing loaded, so this ships too, not only app sleep. |
| A download of the real SmolLM2 file, cut off at 1.5 MB by a reload, continued from that byte. The contents matched. | Models are written to the device as they arrive, so nothing is fetched twice. |
| A new browser profile answered "no" to `navigator.storage.persist()`. | The browser may then clear the models if the disk runs low. Arcanus has to show this, not assume it. |
| `performance.measureUserAgentSpecificMemory()` took 19 to 60 seconds and reported 1 MB. | The meter does not use it. It shows what is awake, plus the computer's free memory when the device service runs. |

### Approaches

| | What it is | Trade-off |
| --- | --- | --- |
| **A. Windows inside the Artifacts pane** (chosen) | The tab strip becomes the app bar, tabs become windows, the orb is the layer behind | Smallest change. Every `openArtifact()` caller works as is. The chat and the files stay docked. |
| B. Everything is a window, the chat and files included | Replaces the three sections | Most like a usual desktop, but rewrites the layout, its phone version and about 500 lines of CSS before anything new shows. A can grow into B later. |
| C. A separate `/os` page | A second shell beside the current one | Nothing existing is at risk, but there are two shells to maintain and the models load again in each. |

### Calls I made, yours to overrule

- **Three apps awake at once**, changeable in the System app (1 to 6). Opening a fourth puts the least recently used one to sleep, and the status bar says so.
- **After a reload, windows come back asleep** except the last one used, so start-up stays as fast as now.
- **Models unload only when you ask.** SmolLM2 takes 5 to 10 seconds to load again from its cache, too long to surprise you with. They load by themselves when next needed, from your device, never by downloading again.
- **Models are kept in the browser's private storage on your device** (the Origin Private File System, where `.arcanus/` lives by default), in one folder shared by every account. Not in `.arcanus/` itself: models load before anyone signs in, and an opened folder needs permission again after a reload.
- **The limit on what one app keeps stays at 1 MB.** The System app shows it. It is not a setting.
- **On a phone every window fills the screen**, one at a time.
- **The files pane is called the File System** (it was the Operating System until 2026-12-23), so that name is free for Arcanus OS itself.

### Not in this plan

Linux or an emulator, a bootable image, windows for the chat or the files, several desktops, an app store.

## 2. Global constraints

- No new dependency, and the desktop works offline.
- **A model file is downloaded once per browser.** Nothing in this plan may cause a second download of a file that is already whole, and that includes the update that brings Task 0.
- Modules import each other only through `@/modules/<name>`. `src/shared/` imports no module. `npm run lint` enforces both.
- An app's frame stays `sandbox="allow-scripts"` under `SEALED_CSP`. No new call reaches files or the network.
- **A live frame is never moved in the page.** Moving or reordering an `<iframe>` in the DOM reloads it. Windows render in the order they were opened, and stacking is CSS `z-index` only.
- Every action a drag can do has a menu item and works by keyboard (WCAG 2.2, 2.5.7).
- Checks are plain `assert` files run by Node and added to `npm run check`.
- `npm run check`, `npm run lint` and `npm run build` pass at the end of each task.

## 3. Review focus

What is most likely to go wrong, and the task that pins it:

0. Someone who already has the models updates Arcanus: they are moved, not downloaded again. (Task 0)
1. An app is woken while it is still going to sleep: it must stay open, not vanish. (Task 4)
2. The saved layout names an app that was since deleted, or is damaged: the desktop opens without it. (Tasks 1 and 2)
3. The browser window shrinks: every window's title bar can still be reached. (Task 1)
4. A model is unloaded in the middle of a reply: refused, the reply finishes. (Task 5)
5. "Close notepad" or "minimize chrome": still about the computer, never taken by the desktop. (Task 7)

## 4. Files

| File | Job |
| --- | --- |
| `src/shared/models.ts` (new) | The one list of model files: repo, pinned revision, path, exact size |
| `src/shared/model-store.ts` (new), `model-store.check.ts` (new) | Keeps each file on the device, once |
| `src/shared/windows.ts` (new) | The window rules, pure: open, raise, put down, snap, tile, which to put to sleep, restore |
| `src/shared/windows.check.ts` (new) | Its check |
| `src/shared/pane.ts` | Holds the windows, and the actions on them |
| `src/modules/artifacts/Desk.tsx` (new) | The desktop: orb layer, windows, app bar |
| `src/modules/artifacts/Window.tsx` (new) | One window: title bar, drag, resize, menu, sleeping |
| `src/modules/artifacts/Artifacts.tsx` | Keeps loading the apps, and `Frame`. Its strip and tab panel move out, and shrink. |
| `src/modules/shell/System.tsx` (new) | The System app |
| `src/shared/storage.ts` (new) | Reads and clears what the browser keeps |
| `src/modules/artifacts/command.ts` | The window phrases |

---

## Phase 0: models kept once

### Task 0: download once, keep on the device

It depends on nothing else here and is worth having even if the rest is never built.

**Files:** create `src/shared/models.ts`, `src/shared/model-store.ts`, `src/shared/model-store.check.ts`; modify `llm.worker.ts`, `listen.worker.ts`, `turn.worker.ts`, `tts.worker.ts`, `store.ts`, `offline/index.ts`, `page.tsx`, `scripts/fetch-models.mjs`, `scripts/e2e.mjs`, `public/sw.js` (its comment), `package.json`, `README.md`.

**Interfaces, produced:**

```ts
// models.ts. Also read by scripts/fetch-models.mjs, whose own copy of this list goes.
export type ModelFile = { repo: string; revision: string; file: string; bytes: number };
export const MODEL_FILES: ModelFile[];

// model-store.ts
export interface Disk { size(path: string): Promise<number>; append(path: string, at: number, chunk: Uint8Array): Promise<void>; drop(path: string): Promise<void> }
/** Makes one file whole on `disk`. Returns the bytes it had to download: 0 when it was already there. */
export function keep(file: ModelFile, disk: Disk, get: typeof fetch, onBytes?: (have: number) => void): Promise<number>;
/** Every file of a repo, whole on this device. One tab at a time (Web Locks); the others wait, then find it there. */
export function keepModel(repo: string, onProgress: (loaded: number, total: number) => void): Promise<{ fetched: number }>;
export function modelFile(repo: string, file: string): Promise<File>;
/** For Transformers.js: `match` answers from the device, `put` does nothing. */
export const modelCache: { match(url: string): Promise<Response | undefined>; put(): Promise<void> };
```

`LoadState` gains `fetched?: number`, the bytes downloaded by the last load.

Decisions:

- **Where:** the folder `models/<repo>/<file>` at the root of the Origin Private File System, outside every account's folder. Written with `createSyncAccessHandle()`, which the workers have. `createWritable()` would not do: it saves nothing until it is closed.
- **From where:** Arcanus's own server first (`MODELS_PATH`), then Hugging Face, as now.
- **Whole means the exact size in `MODEL_FILES`.** A shorter file is continued with a `Range` request. Each revision is pinned to a commit, since continuing a file that changed would corrupt it.
- **Files kept by today's version are moved, not downloaded.** Before any request, look in `transformers-cache`, `paradee-v1.2` and `smart-turn-v3.2` under both addresses a file may have (this server's and Hugging Face's). Copy it, check its size, and only then delete the old one, one file at a time.
- **A full disk is said out loud:** "There isn't room on this device for SmolLM2 (182 MB)". Today that failure is hidden.
- **If the browser has no such storage** (some private windows), it loads as it does today.
- **The answer to `persist()` is kept** and shown in the System app (Task 6).

- [ ] **Step 1: Write the failing check**, with a `Disk` held in memory and a made-up `get`:

```ts
const file = { repo: "a/b", revision: "1", file: "m.onnx", bytes: 100 };
assert.equal(await keep(file, disk({ "a/b/m.onnx": 100 }), never), 0);              // whole: no request at all
assert.equal(await keep(file, disk({ "a/b/m.onnx": 40 }), server(206)), 60);       // asks for "bytes=40-"
assert.equal(await keep(file, disk({ "a/b/m.onnx": 40 }), server(200)), 100);      // Range ignored: from the start
assert.equal(await keep(file, disk({ "a/b/m.onnx": 130 }), server(200)), 100);     // too long: dropped, then fetched
const cut = disk({});
await assert.rejects(keep(file, cut, cutAfter(70)));
assert.equal(await cut.size("a/b/m.onnx"), 70);                                    // what arrived is kept
await assert.rejects(keep(file, fullDisk(), server(200)), /room on this device/);
```

- [ ] **Step 2:** Run `node src/shared/model-store.check.ts`. Expected: it fails, module not found.
- [ ] **Step 3:** Write both files. Sizes come from `public/models` (SmolLM2-135M is 182,068,553 bytes), and revisions from the commits those files belong to.
- [ ] **Step 4:** In the two Transformers.js workers, call `keepModel` before `from_pretrained` or `pipeline`, then set `env.useCustomCache = true` and `env.customCache = modelCache`. In the other two, replace `cached()` and `model()` with `keepModel` and `modelFile`.
- [ ] **Step 5: Add to the e2e**, after the reload it already does. `page.tsx` sets `window.arcanusEngines` only when the address has `?e2e`:

```js
const fetched = JSON.parse(await page(`JSON.stringify(window.arcanusEngines.map((e) => [e.name, e.state.state.fetched ?? 0]))`));
if (fetched.some(([, bytes]) => bytes > 0)) throw new Error(`A model was downloaded again: ${JSON.stringify(fetched)}`);
```

- [ ] **Step 6:** By hand, in a browser that already has the models from today's version: update, go offline, reload. Every model loads. Then in a fresh profile: reload halfway through the first download, and see the progress continue from where it was.
- [ ] **Step 7:** Run `npm run check`, then `npm run e2e`, `npm run e2e -- --offline` and `npm run e2e -- --voice`. Update the README's section on models. Commit.

**What a web page can't promise:** each browser keeps its own copy, and clearing the site's data deletes it. On the computer Arcanus runs from, `npm run models` covers both: the files sit in `public/models`, and every browser on it copies them from there with no internet.

---

## Phase 1: the desktop

### Task 1: window rules and their state

**Files:** create `src/shared/windows.ts`, `src/shared/windows.check.ts`; modify `src/shared/pane.ts`, `package.json` (`check`).

**Interfaces, produced:**

```ts
// windows.ts. A box is in fractions (0..1) of the desktop, so it survives a resize.
export type Box = { x: number; y: number; w: number; h: number };
export type Snap = "left" | "right" | "full" | "float";
/** `down`: put down. `keep`: it asked to stay awake. `used`: when it was last in front, ms. */
export type Win = { id: string; box: Box; z: number; used: number; down?: boolean; keep?: boolean; full?: boolean };

export const asleep: (w: Win) => boolean;                        // down && !keep
export const front: (wins: Win[]) => string;                     // highest z that isn't down, or ""
export function opened(wins: Win[], id: string, now: number): Win[];   // add at the end, or raise and wake
export function putDown(wins: Win[], id: string): Win[];
export function shut(wins: Win[], id: string): Win[];
export function placed(wins: Win[], id: string, to: Snap | Box): Win[];
export function beside(wins: Win[], a: string, b: string, now: number): Win[]; // b left, a right, both opened
export function tiled(wins: Win[]): Win[];                       // those not down, ceil(sqrt(n)) columns
export function overLimit(wins: Win[], max: number): string[];   // least recently used first; never the front, never `keep`
export function fitted(box: Box, desk: { w: number; h: number }): Box; // at least 280x180 px, title bar inside
export function restored(saved: unknown): Win[];                 // all down but the last used; [] if damaged

// pane.ts. State gains `windows: Win[]` and `awakeMax: number` (3).
export const closeWindow: (id: string) => void;
export const downWindow: (id: string) => void;
export const placeWindow: (id: string, to: Snap | Box) => void;
export const besideWindow: (a: string, b: string) => void;
export const keepWindow: (id: string, keep: boolean) => void;
export const tileWindows: () => void;
export const showDesktop: () => void;                            // puts every window down
export const closeOthers: (id: string) => void;
export const setAwakeMax: (n: number) => void;                   // held to 1..6
export const pruneWindows: (ids: string[]) => void;              // drops windows of apps that are gone; never "editor"
export function restoreDesk(key: string): void;                  // replaces restoreArtifactTab
```

`pickArtifact(id)` also opens or raises the window, then puts down what `overLimit` returns. `AR_ENGINE` and `""` are the desktop: they get no window. `state.artifact` stays the id in front (`AR_ENGINE` when none), because the chat reads it to know what you are looking at.

- [ ] **Step 1: Write the failing check**

```ts
let w = opened(opened(opened([], "map", 1), "search", 2), "graph", 3);
assert.equal(front(w), "graph");
assert.deepEqual(opened(w, "map", 4).map((x) => x.id), ["map", "search", "graph"]); // raised, not moved
assert.equal(front(opened(w, "map", 4)), "map");
assert.equal(front(putDown(w, "graph")), "search");
assert.equal(front([]), "");

// Over the limit: the least recently used goes, never the one in front or one that asked to stay awake.
assert.deepEqual(overLimit(opened(w, "notes", 4), 3), ["map"]);
assert.deepEqual(overLimit(opened(w.map((x) => (x.id === "map" ? { ...x, keep: true } : x)), "notes", 4), 3), ["search"]);
assert.deepEqual(overLimit(opened([], "map", 1), 0), []);
assert.equal(asleep({ ...w[0], down: true, keep: true }), false);

const pair = beside([], "map", "search", 5);
assert.deepEqual(pair.find((x) => x.id === "search")!.box, { x: 0, y: 0, w: 0.5, h: 1 });
assert.deepEqual(pair.find((x) => x.id === "map")!.box, { x: 0.5, y: 0, w: 0.5, h: 1 });

// A smaller desktop: the window is still inside it and still usable.
const small = fitted({ x: 0.9, y: 0.95, w: 0.6, h: 0.7 }, { w: 700, h: 500 });
assert.ok(small.x + small.w <= 1 && small.y >= 0 && small.y * 500 <= 500 - 36 && small.w * 700 >= 280);

// Restored: only the last used is up. Damaged or foreign data is an empty desktop, not a crash.
assert.deepEqual(restored(JSON.parse(JSON.stringify(w))).map((x) => !!x.down), [true, true, false]);
for (const bad of [null, "x", {}, [{ id: 3 }], [{ id: "map", box: { x: "a" } }]]) assert.deepEqual(restored(bad), []);
```

- [ ] **Step 2:** Run `node src/shared/windows.check.ts`. Expected: it fails, module not found.
- [ ] **Step 3:** Write `windows.ts`. A new window is `{ x: .06, y: .06, w: .62, h: .7 }`, moved .04 right and down for each window already open, starting over after six. `z` is the highest in use plus 1.
- [ ] **Step 4:** Wire `pane.ts`. Save `{ windows, awakeMax }` to localStorage under the key given to `restoreDesk`, at most every 300 ms, and only after the restore has run. Storage that is blocked is ignored, as elsewhere in that file.
- [ ] **Step 5:** Run `npm run check`. Expected: `windows ok`, and `pane ok` still passes.
- [ ] **Step 6:** Commit.

### Task 2: the desktop on screen

**Files:** create `src/modules/artifacts/Desk.tsx`, `src/modules/artifacts/Window.tsx`; modify `Artifacts.tsx`, `seal.ts`, `Center.tsx`, `page.tsx`, `globals.css`, `scripts/e2e.mjs`, `README.md`.

**Interfaces:**
- Consumes: everything in Task 1.
- Produces: `<Desk apps={App[]} orb={Artifact | undefined} ar={ReactNode} />` and `<Window win={Win} app={App} desk={{ w, h }} />`, where `type App = { id: string; label: string; hint?: string; icon: LucideIcon; file?: Artifact; view?: ReactNode }`. `Frame` gains `onFront?: () => void`.

Decisions:

- **The orb layer** is the sphere's `Frame`, always mounted behind the windows, with View in AR beside it as now. If the sphere is turned off, the desktop is plain and `showStage()` is called, so the greeting doesn't wait for it.
- **The chat** floats over the orb only while no window is up. With one up it is a column, as it is today for any other artifact. So `data-orb` is set when `front(windows) === ""`.
- **The editor is one window.** Its open files get the editor's own tab strip back: drop the `bare` prop in `Center.tsx` and the file tabs in `Artifacts.tsx`. The terminal stays at its foot.
- **Bringing a window forward by clicking inside it.** A click in a frame never reaches Arcanus, so the code in `seal.ts` posts `{ arcanus: "front" }` on `pointerdown` and `Frame` passes it on as `onFront`.
- **Dragging** uses pointer capture on the title bar and edges, as `Dock.tsx` does. Arrow keys on a focused title bar move by .02, Shift and arrows resize. Double-click fills the desktop.
- **A window's menu** (`PopMenu`): Left half, Right half, Fill the desktop, Float, Edit its code, Restore the original.
- **The app bar** lists every app, open or not. Its buttons keep their ids (`artifact-tab-<name>`) and their place in the header, and use `aria-pressed` for the one in front, since several show at once. A dot marks awake, a ring asleep, in words too in the `aria-label`.
- **On a phone** (767px and under) a window fills the desktop, in CSS alone.
- **The layout is saved per account:** `restoreDesk(scopedKey("desk"))`, called from `Artifacts.tsx`.

Steps:

- [ ] **Step 1:** In `scripts/e2e.mjs` change the `aria-selected` assertions on `artifact-tab-…` to `aria-pressed`, then add, after the artifact steps:

```js
// Windows: two apps run at once, and bringing one forward doesn't reload the other.
await ask("open the world map");
await ask("make a counter artifact");
const up = (id) => page(`!!document.querySelector('.win[data-app="${id}"]:not([data-down]) iframe')`);
if (!(await up("world-map.html")) || !(await up("counter.html"))) throw new Error("Two apps aren't open at once");
await page(`document.querySelectorAll(".win iframe").forEach((f) => f.addEventListener("load", () => (window.reloaded = true)))`);
await click("#artifact-tab-world-map\\.html");
await new Promise((r) => setTimeout(r, 1000));
if (await page("window.reloaded")) throw new Error("Bringing a window forward reloaded an app");
```

- [ ] **Step 2:** Write `Window.tsx` and `Desk.tsx`, then cut `Artifacts.tsx` down to loading the apps, pruning windows, and `Frame`.
- [ ] **Step 3:** In `page.tsx`, the `sphere` selector becomes `!!shownAt(s, "artifacts")`: the orb no longer depends on the tab.
- [ ] **Step 4:** Run `npm run build`, then `npm run e2e`. The plain e2e already fails today at "the refused artifact to be told no". Its check looks for a file tab titled `<path> — drag to move`, which only the editor's own strip has, so bringing that strip back should fix it. If it still fails there, report it and don't change the assertion.
- [ ] **Step 5:** By hand, at 1400x900 and 390x844: drag, resize, snap, keyboard only, the editor with a split, View in AR, and reload with three windows open.
- [ ] **Step 6:** Update the README's layout section. Commit.

### Task 3: the orb behind the windows must not slow anything

Today opening the map removes the orb. Now it stays, so without this task every app costs more than it does now.

**Files:** modify `src/modules/sphere/pace.ts`, `pace.check.ts`, `body.ts`, `src/app/page.tsx`.

**Interfaces, produced:** `capFor(o: { working: boolean; speaking: boolean; behind: "none" | "window" | "full" }): number`, with `DESK_FPS = 15` and `REST_FPS = 1`.

- [ ] **Step 1: Add to the check**

```ts
assert.equal(capFor({ working: false, speaking: false, behind: "none" }), 0);        // no limit, as now
assert.equal(capFor({ working: false, speaking: false, behind: "window" }), DESK_FPS);
assert.equal(capFor({ working: true, speaking: false, behind: "window" }), WORK_FPS); // the models come first
assert.equal(capFor({ working: true, speaking: true, behind: "none" }), TALK_FPS);
assert.equal(capFor({ working: true, speaking: true, behind: "full" }), REST_FPS);    // nobody can see it
```

- [ ] **Step 2:** Run `node src/modules/sphere/pace.check.ts`. Expected: fails, `capFor` is not exported.
- [ ] **Step 3:** Write it, use it in `useBody`, and have `page.tsx` pass `behind` from the windows.
- [ ] **Step 4:** Measure SmolLM2 before and after with the map open, on a prompt that writes 50 or more tokens, three runs each. Short replies swing too much to compare. If it is slower than before this plan, lower `DESK_FPS`. Put the numbers in the comment in `pace.ts`.
- [ ] **Step 5:** Run `npm run check`. Commit.

**Phase 1 is usable on its own.** It is a good place to stop and try it.

---

## Phase 2: memory

### Task 4: apps that sleep

**Files:** modify `seal.ts`, `bridge.ts`, `Window.tsx`, `Artifacts.tsx` (`Frame`), `StatusBar.tsx`, `templates.ts` (the timer, and the calls listed for new apps), `scripts/e2e.mjs`, `README.md`.

**Interfaces, produced:**
- For an app: `arcanus.on("sleep", fn)`, where `fn` may return a promise to finish saving, and `arcanus.call("awake", boolean)` to stay awake while it has work.
- `connect()` in `bridge.ts` also returns `sleep(): Promise<void>`. It resolves when the app has saved, or after 1 second.

How it goes: a window put down is hidden at once. Arcanus sends `sleep`; the code in `seal.ts` waits for the app's handlers and answers `slept`; then the frame is removed. **On that answer, check `asleep(win)` again**: if you opened it meanwhile, the frame stays. An app that never handles `sleep` loses only what it hadn't stored, which is what switching tabs does to it today.

The timer calls `awake(true)` on Start, and `awake(false)` on Pause and Reset only. It does not let go when the time is up, or "Time's up" would vanish before you saw it.

- [ ] **Step 1: Add to the e2e**

```js
// Sleep: the page is gone, what it saved is not, and waking during the save keeps it open.
await command(`/write .arcanus/artifacts/e2e-sleep.html <title>e2e-sleep</title><script>arcanus.on("sleep", async () => { await new Promise((r) => setTimeout(r, 400)); await arcanus.call("store.set", "slept", true); });</script>`);
const bar = "#artifact-tab-e2e-sleep\\.html", frame = `!!document.querySelector('.win[data-app="e2e-sleep.html"] iframe')`;
const down = '.win[data-app="e2e-sleep.html"] [aria-label^="Put down"]';
await ask("open the e2e-sleep artifact");
await click(down);
await click(bar); // before the 400 ms are over
await new Promise((r) => setTimeout(r, 1500));
if (!(await page(frame))) throw new Error("An app woken while going to sleep was removed");
await click(down);
await until("the app asleep", () => page(`!(${frame})`));
const slept = await script("e2e-slept", `return await arcanus.fs.read(".arcanus/artifacts/data/e2e-sleep.json");`);
if (!/"slept": true/.test(slept)) throw new Error(`It slept without saving: ${slept}`);
```

- [ ] **Step 2:** Run it. Expected: it fails at "the app asleep".
- [ ] **Step 3:** Build it. The status bar shows "2 of 3 apps awake", and for 6 seconds after an automatic sleep "World map is asleep, to free memory", with `role="status"`.
- [ ] **Step 4:** Run `npm run check`, then `npm run e2e`. By hand: start a 1 minute timer, open four more apps, and hear it ring.
- [ ] **Step 5:** Commit.

### Task 5: models that unload

**Files:** modify `src/shared/store.ts`, `llm/client.ts`, `voice/client.ts`, `listen/client.ts`, `StatusBar.tsx`, `ChatPanel.tsx`.

Unloading frees memory only. The file stays on the device (Task 0).

**Interfaces, produced:** `Engine` gains `rest?(): Promise<boolean>`. It ends the worker and returns true, or returns false if the model is loading or in use. `LoadState` gains `resting?: boolean`, cleared by `startWorker`.

| Engine | Refuses while |
| --- | --- |
| SmolLM2 | it is writing (`pending.size > 0`) or not `ready` |
| Paradee | it is speaking or has speech waiting |
| Moonshine, with Silero and Smart Turn | the microphone is open or it is writing down what was said |

The brain has no `rest`: it is 5.5 MB and answers everything. Loading again needs no new code, since `generate`, `say` and `converse` each call `start()` first. `rest()` must set the stored `worker` to null, or they would wait on an ended one. For Smart Turn it also resets `turnTried`, or it would never load again.

- [ ] **Step 1: Add to the e2e**, using `window.arcanusEngines` from Task 0:

```js
const engine = (name, call) => page(`window.arcanusEngines.find((e) => e.name === "${name}").${call}`);
await type(".composer textarea", "Tell me about the sea"); await enter();
await until("SmolLM2 writing", () => page(`!!document.querySelector('.msg[aria-busy]')`));
if (await engine("SmolLM2", "rest()")) throw new Error("SmolLM2 was unloaded while writing");
await until("the reply", () => page(`!document.querySelector('.msg[aria-busy]')`), 180);
if (!(await engine("SmolLM2", "rest()"))) throw new Error("SmolLM2 didn't unload");
if ((await engine("SmolLM2", "state.state.status")) !== "idle") throw new Error("It unloaded but doesn't say so");
const again = await ask("Tell me about the moon");
if (!again.reply) throw new Error("SmolLM2 didn't come back for the next message");
if ((await engine("SmolLM2", "state.state.fetched")) > 0) throw new Error("Waking SmolLM2 downloaded it again");
```

- [ ] **Step 2:** Build it. Where the interface says "Loading models" or "waiting" for an idle model, a resting one reads "asleep, wakes when you write".
- [ ] **Step 3:** Measure the browser's memory in Windows before and after `rest()` on SmolLM2, and put the number in the README.
- [ ] **Step 4:** Run `npm run check`, then `npm run e2e` and `npm run e2e -- --voice`. Commit.

---

## Phase 3: the System app

### Task 6: see and manage memory and storage

**Files:** create `src/shared/storage.ts`, `src/modules/shell/System.tsx`; modify `shell/index.ts`, `page.tsx` (`PAGES`), `artifacts/command.ts` and its check, `skills.ts`, `README.md`.

**Interfaces, produced:**

```ts
// storage.ts
export type Kept = { used: number; quota: number; parts: { id: string; label: string; bytes: number | null; clear?: string }[] };
export function storageUse(): Promise<Kept>;        // storage.estimate(), the models folder by file size, each cache by content-length
export function clearKept(id: string): Promise<void>;
```

`bytes` is null when the browser won't say, and the app then shows "unknown", not 0. `clear` is the question asked before clearing.

The page has three parts:

- **Apps:** each open app, awake or asleep, what it keeps out of 1 MB, and buttons to wake, put down and close. Then how many may be awake (1 to 6).
- **Models:** each engine, its state, its download size, and Unload or Load.
- **Storage:** used out of the quota, then Models, Arcanus itself, Map tiles, and Files and conversations. Map tiles can be cleared. A model can be deleted only when it isn't the one in use, such as SmolLM2-360M after you switched back, and it asks first, since using it again means downloading it again. Files and conversations have no clear button here. One line says whether the browser promised to keep all this, or may clear it if the disk runs low. In the second case it suggests installing Arcanus as an app, which makes Chrome more likely to agree.

The computer's free memory shows on top when the device service answers (`deviceSpecs()`), otherwise the line is left out.

- [ ] **Step 1:** Add `"system monitor"` and `"system app"` to `KNOWN` as `"system"`, with check cases: `open the system monitor` gives `{ kind: "open", name: "system monitor" }`, and `open task manager` gives `null`, since that is a Windows app. In `skills.ts`, the Graph Engine's special case becomes a small table of built-in pages: `knowledge-graph` and `system`.
- [ ] **Step 2:** Run `npm run check`. Expected: it fails on the new case, then passes once written.
- [ ] **Step 3:** Build `storage.ts` and `System.tsx`. It reads on opening and on a Refresh button, with no timer.
- [ ] **Step 4:** By hand: clear the map tiles and see the number fall, unload SmolLM2, and open it in a browser without `usageDetails` (Firefox).
- [ ] **Step 5:** Commit.

---

## Phase 4: run it by talking

### Task 7: window phrases

**Files:** modify `src/modules/artifacts/command.ts`, `command.check.ts`, `src/modules/brain/skills.ts`, `routes.ts` (the route's description), `README.md`.

**Interfaces, produced:** `ArtifactCommand` gains

```ts
| { kind: "close" | "down" | "full" | "only"; name: string }
| { kind: "place"; name: string; to: "left" | "right" }
| { kind: "beside"; name: string; other: string }
| { kind: "tile" | "desktop" }
```

I ran twelve phrases like these through today's `artifactCommand` and `deviceCommand`, and neither takes any of them. This route is read before the device's, so it must claim only what names an app of Arcanus, through the existing `named()`.

- [ ] **Step 1: Add to the check**

```ts
["close the world map", { kind: "close", name: "world map" }],
["put the map to sleep", { kind: "down", name: "map" }],
["minimize the map", { kind: "down", name: "map" }],
["maximize the search engine", { kind: "full", name: "search engine" }],
["move the map to the left", { kind: "place", name: "map", to: "left" }],
["put the map beside the search engine", { kind: "beside", name: "map", other: "search engine" }],
["close everything but the map", { kind: "only", name: "map" }],
["tile the windows", { kind: "tile" }],
["show the desktop", { kind: "desktop" }],
// and null for each of these: the computer's, or only talk
"close notepad", "minimize chrome", "close the window", "maximize profit", "put the milk beside the bread", "move to the left", "close the map of japan"
```

- [ ] **Step 2:** Run `node src/modules/artifacts/command.check.ts`. Expected: it fails on "close the world map".
- [ ] **Step 3:** Write the patterns, and carry them out in `manageArtifact` with Task 1's actions. Each answers in one short sentence, since it is spoken. For an app that isn't open, "close" and "put to sleep" say so and open nothing.
- [ ] **Step 4:** Run `npm run check`. `routing.check.ts` must not score lower than before.
- [ ] **Step 5:** Say three of them by voice. Commit.

---

## Phase 5: an experiment for ARCANE

### Task 8: can Hippocampus guess the next app?

If it can, Arcanus could wake an app before you ask for it. That is worth having only if it guesses better than a trivial rule, so this task measures and wakes nothing.

**Files:** create `src/modules/brain/next-app.ts`, `next-app.check.ts`, `next-app.eval.ts`; modify `page.tsx` (record each opening), `package.json` (`"eval:apps"`).

**Interfaces, produced:**

```ts
export type Opening = { app: string; after: string[]; hour: number };       // `after`: the last two apps, newest first
export function guess(past: Opening[], now: Omit<Opening, "app">): string | null;   // Hippocampus
export function usual(past: Opening[], now: Omit<Opening, "app">): string | null;   // the app most often opened after the last one
export function score(log: Opening[]): { n: number; guess: number; usual: number }; // each opening guessed from those before it
```

Openings are kept in `.arcanus/openings.json`, the last 500, on this device. Hippocampus replaces an example whose text it has seen before, so each text ends in its number to keep repeats.

- [ ] **Step 1:** Check with a made-up log where the map always follows the search engine: `guess` and `usual` both score over 0.9 from the 10th opening on. With an empty past both return `null`.
- [ ] **Step 2:** Build it, run `npm run check`, commit.
- [ ] **Step 3:** After at least 100 real openings, run `npm run eval:apps -- <path to openings.json>`. **Build early waking only if `guess` beats `usual` by 10 points or more.** Otherwise write the result down for ARCANE and stop.

---

## 5. Order

| Phase | What you get | Needs |
| --- | --- | --- |
| 0. Models (Task 0) | Downloaded once, kept on your device, a cut-off download continues | nothing |
| 1. Desktop (Tasks 1 to 3) | Windows around the orb, several apps at once | nothing |
| 2. Memory (Tasks 4 and 5) | Apps and models that sleep | Phase 1 |
| 3. System app (Task 6) | See and manage both, and storage | Phase 2 |
| 4. Talking (Task 7) | Window phrases | Phase 1 |
| 5. Experiment (Task 8) | Evidence for or against early waking | Phase 1, then 100 openings |

Don't stop for good after Phase 1. Several apps at once use more memory than today's single one, and Phase 2 is what pays for it.
