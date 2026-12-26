# Arcanus Sphere

A fully local AI assistant embodied as an audio-reactive 3D sphere. Every model runs in your browser on ONNX Runtime Web. There is no API key, and nothing you type leaves the device. The one server part is a small relay for Arcanus's own browser, used only when you browse or ask it to look something up.

## The workbench

Arcanus is laid out like a code workbench. A sidebar on the left holds + for a new conversation, the three pages (chat, Artifacts, File System), your conversations (the ⋮ of each pins, renames or deletes it) and Settings, which opens as a tab of the center (Preferences, Models, Account, About); it folds to its icons, where Arcanus's mark at the top turns into the button that opens it again as you point at it. On a phone it is a drawer behind the menu button. Beside it are three sections:

- **Center: the chat and the Artifacts**, one strip of tabs. The chat is the first tab, and at its top the conversations you have open are tabs too, as in Cursor: drag them into order, close one with its ×, a middle click or Delete (it is put away, not deleted: the clock and the sidebar still have it), + for a new one. They are the same tabs, in the same order, wherever the chat is, and are kept. On a phone the chat has the one conversation's name there. The chat is also built into the code editor, as a column at its right (below). The search engine, the world map, the Graph Engine and the AR Engine (the orb, shown at the start) have only its message field, in the place of their own search field, and one bar does both: as you type it lists what the artifact finds with **Ask Arcanus** beside it, Enter takes the first row (a question goes to Arcanus, anything else is searched), and ↑ and ↓ pick another. The answer drops down under the bar; × or Escape puts it away, and its chat button unfolds the whole conversation in the same place, over the artifact you are using. Drag the strip's tabs into the order you like, as in VS Code (or Ctrl+Shift+← and →, or the ⋮ menu, which also puts them back); the order is kept. A new conversation starts with the message field in the middle and a few things to try under it; the field moves to the foot with your first message. The **Graph Engine** tab is your files as a 3D graph with Arcanus's thoughts in a web round them, and at its left the **Graph of Thought**, the list of every thought ("open the graph of thought" opens it here): point at a thought in the graph and the list shows it, and one picked in either is picked in both. Click a file or folder and the view comes in to it while the rest fades, with a card tied to it that shows where it is, what is in it, when it was changed and made and what it links to, and a button that opens it in the code editor. Close the card and the view goes back to where it was. The − in the list's bar minimizes it to that bar; the button in its place brings it back. A reply that searched the web or found a place stays in the chat, with a card or links that open the artifact. The tabs keep their names while there is room for them all; short of it, all but the open one are their icons.
- **The Code editor**, a tab of that strip from the start, laid out as Cursor's. The files you open, from the File System or the chat, are tabs inside it: drag them into order, close one with its ×, a middle click or Delete, and a dot marks unsaved changes (on the Code editor's own tab too). Beside them are Save, preview or run, split to the right, and the rest behind ⋮. The chat is a column at its right, with the conversations you have open as tabs, + for a new one and the clock for the rest. A new conversation starts with the message box at the top and your recent ones under it; the box moves to the foot with your first message. Drag the line between the code and the chat to resize it (a double-click puts it back), and hide or show it with the panel button in the strip. Drag one of its tabs onto the files' tabs, or onto the code, to move the chat into the main section, where the conversations are tabs among the files (the button at the end of the chat's strip does the same); the panel button there moves it back to the right. Where it is, is kept. Where the pane is narrow the chat goes under the code; on a phone it is a page of its own.
- **Bottom of the Code editor: the panel**, VS Code's: the **Terminal**, shown with the editor wherever you open it from, dragged taller or shorter by its top edge, closed with its ×. It is a page built into Arcanus, not an artifact file (it runs the shell, which a sealed page can't). Tell Arcanus to run a file ("run hello.py", "run it", "write a script that … and run it") and it opens the file, runs it there and answers with what it printed. That needs Arcanus opened at localhost. A file kept in the browser runs as a copy in a temporary folder, without the files beside it, and a program it found on your computer by its name alone is asked about first. While the File System draws the editor itself (expanded, or in the center), the panel moves to its foot.
- **Right: the File System**, with a view strip at its head: **Files** and **Source control** (what changed, a message Arcanus can write for you, commit, pull, push, and the commit graph under it: point at a commit for its details). The menu bar stays with both.

**Split terminals.** The terminal's split button (or Ctrl+Shift+5 in it) opens a terminal beside the one in use, in the same folder, and shows them side by side; + opens one on its own. With more than one open, the list down the right joins a split group's members (┌ ├ └), and picking one shows its group.

A slim status bar at the foot says what Arcanus is doing, its language model, whether it speaks, whether it is listening, the network, and who is signed in, and while the world map is open, whose map data it shows. Drag the line beside the sidebar or a side section to resize it (double-click puts it back; the sidebar dragged narrow folds to its icons). With the center empty, the page still open fills it. Any page moves to another section or closes (the buttons at the end of its header), a side page expands over the center, and a section with no page takes no room. A phone shows one page at a time.

## How it thinks

| Part | Model | Runs on | Job |
|---|---|---|---|
| Decide | [Hippocampus](https://gpbacay-arcane.vercel.app/docs/hippocampus) + [Occipital](https://gpbacay-arcane.vercel.app/docs/occipital) | main thread, <1 ms | Routes each message (chat, about Arcanus, personality, time, math, web, tool) by remembered phrasings, typo-tolerant; learns from `/teach` and keeps it in `.arcanus/routing.json`. Also recalls Arcanus's knowledge notes |
| Read arguments | [ARC 1](https://gpbacay-arcane.vercel.app/docs/arc-1) (1.3M params, 5.5 MB) | main thread, ~10 ms | Reads a skill's arguments from the message's own words: the city in "what time is it in New York". A second one, in its own Web Worker on one thread, ranks the Planner's suggestions |
| Write | [Qwen3-0.6B](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX), q4f16 (~570 MB), wherever there is WebGPU; otherwise, or chosen in Settings, [SmolLM2-135M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct), q4 (~180 MB), or [360M](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct), q4 (~390 MB) | Web Worker: WebGPU for Qwen3, multi-threaded WASM for SmolLM2 | Writes replies (text only) |
| See | [SmolVLM2-256M-Video-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM2-256M-Video-Instruct) (~210 MB, Apache-2.0) and [RF-DETR-Seg Nano](https://huggingface.co/Younicorn/rf-detr-seg-nano-ONNX) (62 MB, Apache-2.0) | a Web Worker each, multi-threaded WASM | SmolVLM2 answers questions about a picture or a video in words; RF-DETR finds, counts and outlines the things in it (see [Pictures and videos](#pictures-and-videos)) |
| Speak | [Paradee-8M](https://github.com/sahilmahendrakar/paradee) v1.2, int8 (8.5 MB), British male voice `bm_fable` | Web Worker, WASM, one thread | Speaks each sentence (or long clause) as soon as it is written |

Time and math are answered without the language model. The world's countries (capitals, leaders, currencies, population, size) are answered from an almanac on this device before your books or the web, so those questions need no internet; `npm run almanac` refreshes it from Wikidata, and `npm run routes` the airline routes the world map plans flights on (`public/geo/routes.json`; read the note on its source in `scripts/fetch-routes.mjs` before you publish it). Letters and words are counted in code too ("how many r in strawberry"), wherever the question sits in the message, because a language model reads tokens and can't see letters: Qwen3-0.6B answered 5, then 6. A question about letters that the counter can't read by itself goes to the model with the word spelled out and counted, and a wrong count in anything the model writes is put right before it is shown as the reply or spoken. A question about Arcanus that routing misses is still answered from its knowledge notes, so the model doesn't invent a self.

**Several things in one message** ("what time is it, and open the world map", "create a new conversation and answer this there: how many r in strawberry?") are split (`src/modules/brain/tasks.ts`) and carried out one after another. Each takes its own route and gets a reply of its own; one for a new conversation is answered in it; one that is heavy enough goes to the agents. If Arcanus has to ask something first ("Shall I open Calculator?"), the rest waits for your answer. Stop ends all of them. The split is strict: a message is cut only where what follows is a whole request by itself, so "remind me to buy milk and call Ana" stays one.
`npm run check` measures routing on held-out messages (`src/modules/brain/routing.check.ts`): ARC 1 was taken out of the routing vote because it routed 43% right alone and made Hippocampus worse when mixed in. Every reply carries a [Chain of Thought](https://gpbacay-arcane.vercel.app/docs/chain-of-thought) trace of what Arcanus did. That reasoning is kept apart from the response: in the chat it is its own quiet block above the reply (one line while the reply is written, closed until you open it), the Graph of Thought says what was done and never holds the reply's words, and only the response is spoken or read by a screen reader.

## Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A browser's first visit loads about 760 MB of models (Qwen3 570 MB and SmolLM2 180 MB, or SmolLM2 alone without WebGPU; Paradee 9 MB). Qwen3 then takes a minute or two at every start to get the GPU ready, so SmolLM2-135M (ready in about 17 s) answers until it is, and Qwen3 takes over between two replies. Smart Turn's 32 MB and Moonshine's 51 MB load once SmolLM2 is ready, before Qwen3, so the first thing you say is not kept waiting; the browser caches them for later visits. The two models that see (272 MB) download last, unless your browser says to save data; attach a picture sooner and they come at once. The models run on multi-threaded WebAssembly: the app sends cross-origin isolation headers (`next.config.ts`) so ONNX Runtime can use several cores.

```bash
npm run models              # optional, once: fetch the models into public/models (~1.7 GB, git-ignored; with Python and onnx, Qwen3 starts twice as fast in half the memory)
npm run models -- --large   # the larger SmolLM2 too (~390 MB more)
```

With that folder in place Arcanus serves the models itself, so a first visit loads them from your own server (at once on localhost) and needs no outside service. Without it each browser downloads them from Hugging Face. The ONNX runtime is always served by Arcanus: `npm install` copies it into `public/ort/`.

## Accounts

You come in through `/login` or `/signup` (`src/modules/account/SignIn.tsx`), one question at a time. An account that ticked "Remember me on this device" is named there next time and only asked for its password, and with several you pick one; any other account is never named, and a wrong username is answered like a wrong password. Accounts are local to the browser, in the style of OpenTill's offline accounts: there is no server, signing in and signing up work with no connection, and a password is kept only as an Argon2id hash (19 MiB, 2 passes, `hash-wasm`). Each account has its own conversations and its own `.arcanus/` files, so its instructions, memory, skills, books and what Hippocampus learned shape its own Arcanus. The models are shared and start loading behind the form. The account button on the top bar changes the name Arcanus greets you by and the password, and signs out.

Accounts keep people on a shared device apart. They do not encrypt anything: someone with the browser's developer tools can read every account's data.

## Files: `.arcanus/`

Like `.claude/` or `.cursor/` in a project, Arcanus keeps its own files in a `.arcanus/` folder (the File System, or `/files`):

```
.arcanus/
  ARCANUS.md            standing instructions, read before every reply (like CLAUDE.md); <!-- comments --> are never sent
  SKILL.md              Arcanus's own skill: what it is, and the brief every agent it leads reads before its role
  AGENTS.md             the roles its agents take, one "## name" section each, in the order they hand work on, with what each uses (see Agents below)
  skills/<name>/SKILL.md  a skill: frontmatter `name` and `description`, then instructions. Run it with /<name> <message>
  memory/*.md           notes; the ones a message is about are recalled into the reply's context
  artifacts/            its artifacts, the .html pages the Artifacts pane runs (the sphere, the Graph of Thought, the search engine, the world map, and any you add); data/ holds what each keeps
  planner/              the Planner Engine's: a markdown file for each board and the calendar, maps/ for mind maps, schedule.json, what runs by itself, habits.json, what its suggestions are learned from, automations.json, what the agents were put to work on, and lessons.json, what they learned from it
  saved/                what Arcanus saved: replies (/save), and what an artifact saves
  scripts/*.js          scripts: small programs that work through Arcanus's files and tools (see Scripts below)
  source/               Arcanus's own source code: this project, mounted from the server it runs from (localhost only)
```

Ask for a file or folder by name and Arcanus opens it: "open my downloads", "open the memory folder", "open resume.pdf in my documents", "open C:\Projects". It looks in its own files first, then (at localhost) in your Desktop, Documents and the like and in its source; when several have the name, it asks which.

By default the folder lives privately in the browser (the Origin Private File System). **Open a folder** in the File System (Chrome and Edge) and Arcanus works in that folder on your device instead, creating `<folder>/.arcanus/`; it asks for access again after a reload. You can open and edit any file there, and **Ask Arcanus** hands a file to the model to read with your messages.

From the chat: `/skill <name> <instructions>` makes a skill, `/remember <note>` keeps a note, `/save` saves the last reply, `/context` shows what the last reply read, `/teach <route>` corrects where your last message was routed (kept in `.arcanus/routing.json`). `/ls`, `/open`, `/read`, `/write`, `/replace`, `/mkdir`, `/mv` and `/rm` manage any file.

### Scripts

A script is a `.js` file in `.arcanus/scripts/`, written as the body of an async function. It reaches Arcanus's files and tools as functions on one global, `arcanus` (`arcanus.fs.read(path)`, `arcanus.memory.list()`, `arcanus.tools.<name>(args)`), and what it returns is the result. Its first comment line says what it does, and `// ask: a | b` lines say how you ask for it:

```js
// Count my notes, skills, books, artifacts and scripts.
// ask: how many notes do I have | how many skills do you have
const notes = (await arcanus.fs.list(".arcanus/memory")).length;
return `I have ${notes} notes.`;
```

`/script <name>` runs one (`script` in the terminal), and `/script` alone lists them with every call a script can make, as TypeScript declarations. Ask for what a script does ("how many notes do I have") and Arcanus runs it and answers with exactly what it returned, so a count or a list from its own files is never a guess. The language model never writes the code.

A script runs sealed: a sandboxed frame with no origin and no network, with the script in a worker inside it. It is stopped after 30 seconds of its own time or 500 calls, and every call it makes is checked and shown. It can't change the guardrails, touch This PC, or run the shell or git. It asks before it deletes a file, and before it reaches outside the device (the web, MCP tools). An artifact can make the same calls (`arcanus.call("fs.read", path)`) once you allow it, and anything but reading waits for a press in it.

### Artifacts

An artifact is an `.html` page in `.arcanus/artifacts/`, run as a tab of the Artifacts pane: sealed, with no network, reaching Arcanus only through `arcanus.on(topic, fn)` and `arcanus.call(name, ...args)` ([bridge.ts](src/modules/artifacts/bridge.ts) lists them all).

- **The AR Engine is one.** `sphere.html` manages your AR projects, and Arcanus's body, the orb in its 3D grid, is the first of them (see [3D studio and AR](#3d-studio-and-ar)): "edit the AR engine" opens its code, and a saved change is the new orb. What is in the projects comes as the `studio` topic and is changed with the `studio.*` calls ([studio.ts](src/modules/artifacts/studio.ts)); View in AR opens beside it (that part is app code: the camera and the QR code can't work sealed). It is told Arcanus's state, power, voice loudness and frame budget as the `orb` topic, and gets three.js with `arcanus.modules("three", [paths])`: the library's files, copied to `public/three/` at install, linked inside the sealed page as blob: modules (`src/modules/artifacts/modules.ts`). Its first frame is what the spoken greeting waits for.
- **So is the world map.** `world-map.html` is the map engine: search for a place (it offers places as you type: at once, and offline too, from the 7,000 cities Arcanus ships, then when you pause from [Transitous](https://transitous.org)'s search, which is told what you typed and where you are to about a kilometre) or press the map to drop a pin, get directions by car, public transport, foot, bike or plane from where you are or from a start you pin, and press Start for turn-by-turn (it follows your position and finds a new way if you leave this one; the arrows step through the turns, with a position or without, the map rides along the way from one to the next, and Re-center goes back to you). A trip abroad goes by the routes airlines fly: the airports to leave from, change at and land at, who flies each, and the way to and from them (by train or bus when you press Transit), with every station and airport marked on the map. Each flight is drawn on the path airliners usually take, with the jet streams and round closed airspace (`src/modules/location/airway.ts`), not on the shortest line over the globe. It knows the routes, not the timetables or the fares. Name no way of travel and it takes the one that makes sense: a flight rather than days of driving. It finds the nearest airport, train station, bus station or ferry terminal, and reads a country said with a place ("USA Boston"). Tilt it, or press 3D, and OpenStreetMap's buildings stand up. With the AR Engine or the map in the center, the chat floats over it. A reply that used the map carries it in small: press it and the world map opens on that place or way. A reply that used the web does the same with its pages: the one it opened or found is a card with its picture, the sites an answer rests on are a chip at its end that lists them, and each opens in the search engine.
- **So is the Planner Engine.** `planner-engine.html` is boards of tasks, a calendar, a schedule, automations (your team of agents), notes and mind maps (see [The Planner Engine](#the-planner-engine)).
- **Made by name.** "Make a timer artifact" gives a working one, not a blank page. The templates are a clock, timer, checklist, notes and counter. They ship inside Arcanus's code, so they work offline from the first visit. Any other name gets a blank starter page to write yourself.
- **Keeps its data on your device.** `arcanus.call("store.set", key, value)` and `("store.get", key)` keep what an artifact needs in its own file, `.arcanus/artifacts/data/<name>.json`, with no network and no permission asked: that file is all it reaches. Deleting the artifact deletes its data.
- **Shows its errors.** A sealed page has no console, so an error it doesn't catch appears at the top of its pane, with its line and a button that opens its code.
- **All your files only if you say so.** A script's calls reach all of Arcanus's files, so an artifact gets them only after you allow it.

### The Planner Engine

Where Arcanus and you plan. Both change the same files, so what you say in the chat is on the board, and what you drag on the board is what Arcanus answers from.

- **Say it or do it.** "Add a task to call Ana friday at 3pm", "schedule lunch with Sam tomorrow from 12 to 1", "move the website task to doing", "what's on this week?", "what should I do next?". The words are read by rules ([command.ts](src/modules/planner/command.ts), [when.ts](src/modules/planner/when.ts)), not by the language model, so the time said back is the one kept.
- **Tell it, typos and all.** "I have a meeting later in 10pm mark my claendar and remin me later" is one appointment with a reminder before it. "I have a meeting at 10pm" on its own is offered, not added. When a time or a name is missing Arcanus asks, and "10pm" is enough of an answer. What it can't read it says it can't; the language model never answers for the planner.
- **Every answer leads there.** A reply about the planner, and a reminder, has a card under it: what it is, when, and a way in. An appointment opens the calendar on its day, a task its board, a job the schedule, with the thing outlined ([card.ts](src/modules/planner/card.ts)). Aloud, times are said as people say them: "10 to 11 PM", "noon", "3 oh 5" ([text.ts](src/modules/voice/text.ts)).
- **Jobs run by themselves.** "Remind me every weekday at 8 to stretch", "every morning at 7 search the web for AI news", "run the cleanup script every 2 hours". A job reminds you, sends Arcanus a message as you would in the chat, or runs one of its scripts; its answers go in a conversation of their own. Cron works too (`0 9 * * 1-5`). The **heartbeat** looks over the plan every half hour and speaks up only about something new.
- **Automations put the team to work.** Give the agents a task and it is an automation: pick who works on it, or leave that to Arcanus. Start as many as you like; each is a row with who is on it and how far they are, and has its own Stop. Open one to read what came of it and each agent's session on it, right there. A task done more than once is one row, with its other runs inside it. Under them each agent in `AGENTS.md` is a column, in the order they hand work on, with what it works with, what it learned, and its sessions as cards. Add one, edit it, move it, or take it off. A switch says whether the chat may use them by itself for heavy tasks. See [Agents](#agents).
- **It catches up.** The clock is in the page, so it runs while Arcanus is open in a tab. Opened again, it lists the reminders you missed and runs each missed job once, marked late.
- **It suggests what comes next.** The grey words in an empty field are something you add again and again that is about due ("Call Ana friday 3pm"), what you usually add after the last thing, or something you said in the chat, wrote in a note or put on a mind map that is on no board yet. Tab writes it, Esc skips it; nothing learned yet, nothing is made up. ARC 1 ranks them in a Web Worker of its own, beside the other models ([suggest.ts](src/modules/planner/suggest.ts)), and each one you take or skip moves the weights. All of it stays in `.arcanus/planner/habits.json`. What ARC 1 adds over plain words: `node src/modules/planner/suggest.eval.ts`.
- **Plans are drafted, then yours.** "Make a plan for the product launch" has the language model write the steps; nothing is added until you keep them.
- **Connected.** A task links to files, pages, a place and the conversation it came from: each opens in the File System, the search engine, the world map or the chat. Boards and maps are markdown, so a file search finds them and the Graph Engine draws their links. Notes are Arcanus's memory (`.arcanus/memory/`), so it recalls them in a reply.

### The web

Arcanus reads and searches the web through its own browser (the search engine artifact). A real Chromium-based browser on this computer is shown live and takes your clicks; a plain fetch (the relay) reads pages as text.

- **Tabs, as in Chrome.** The search engine has a tab strip: **+** (or a double-click on the strip) opens a tab, **×** or a middle click closes one, the arrow keys move between them, and closing the one shown shows its neighbour. Each tab has its own Back and Forward. A link opens in its tab; Ctrl+click or a middle click opens it in a new one, and so does a page's own `target=_blank` link, next to the tab it came from. A page that tries to open a tab with no click from you opens nothing. Arcanus opens its own pages (the chat's "open" and "read") in a tab of its own, so they never replace yours.
- **Fast by design.** A tab costs a page in the browser only once it shows a live page. Only the tab you are looking at streams frames; the others are stopped, and the last frame of each is kept, so switching back shows it at once. Up to 12 tabs.
- **One row.** Back, Forward, Reload, the box (files, the web and addresses, with its toggles), the file filters and **Search** sit on one row, which keeps Search as its icon alone in a narrow pane.
- **Reading starts light.** "Read this page" uses the relay first, which is fast and needs no browser. The live browser takes over when that comes back empty (a page that draws itself with scripts) or as a check. "Open" goes straight to the live browser, since you asked to see the page.
- **Content, not chrome.** A page is read as headings, list items and links, with menus, footers, hidden elements and cookie banners left out, so the small model reads the article.
- **No Google results page.** Search engines answer an automated browser with a CAPTCHA, so a search that names no site is made by the relay, which asks Google the way its embedded search box does (see Browser below). "Open youtube to your browser" is youtube.com.
- **CAPTCHAs are handed to you, never solved.** When a site asks for a person, Arcanus stops, says so, leaves the check in its browser, and waits up to two minutes. When you have ticked the box it carries on by asking again, and the cookie stays in the browser's own profile (`~/.arcanus-browser`). It doesn't read a check as the page, Its fetches say they are Arcanus; its live browser says it is ordinary Chrome rather than HeadlessChrome, which search engines block on sight.

### Agents

The chat is Arcanus itself. The agents it leads have their own place, the Planner Engine's **Automations** tab. An agent answers as its role: its section of `AGENTS.md`, after the brief in `SKILL.md`, is in the context of every reply, the way a skill's instructions are. It can have any number of sessions at once, and they are read and written to in that tab, not in the chat's list.

- **Swarm mode.** `/agents <task>`, "use your agents to …" or a task given in Automations puts the team to work. So does a message that plainly asks for three kinds of work ("research electric bikes for commuting, write a report on them, then review it for mistakes") or for something large ("build a complete website for a bakery"), if the switch in Automations is on and a large enough model is writing: Qwen3-0.6B or a cloud model, not SmolLM2. Only the agents the task needs take part. Asked for in the chat, the reply lands in that conversation, with a card that opens the automation. Several can be at work at once, and Stop ends only the one it is on.
- **What was done isn't done over.** Asked for a task the agents did before, or are on right now, in the chat or in Automations and however it is typed, Arcanus gives you what came of it, says when that was, and starts no one. "Do it again", "…, again", Retry and **Run again** do it anew. So does Arcanus by itself when the result is more than a week old (an hour, for the latest news or prices), was deleted or never finished, when the agents or the model have changed since, and when the task is about a file, a page or something said before it. A scheduled job does its work every time ([automations.ts](src/modules/planner/automations.ts)).
- **Agents call on agents.** A researcher whose search left something out calls on another for each thing missed, and a writer handed no facts on a task that needs them calls on a researcher. A cloud model can also ask any agent on the team for what it needs. Who was called on is drawn under who called. It goes two deep at most, and an automation has three such calls that write on the device and six with a cloud model.
- **It works through the artifacts.** `Uses: web` looks an agent's part up in the search engine first, `Uses: files` saves the code it writes in the File System, `Uses: planner` puts its steps on a board. `Works beside the one before it.` has it work at the same time as that one.
- **You see one run in three places.** Automations shows who is on what, the Graph Engine draws each agent's thoughts as a fork that joins again, and the reply's Chain of Thought lists the steps, with what was checked. An agent's own Chain of Thought in Automations is drawn as the chat's is.
- **The result is the work.** What a reviewer writes is for Arcanus, not for you: on the device whoever made the work puts right what the review found, once, and a cloud model that writes the reply reads the review itself. It stays in the Chain of Thought and in the reviewer's session, and is only the reply when a review is what you asked for ("review this contract"). A report opens with the answer, then the details, each line with the site it is from beside it when a site says it, and the sites as cards underneath.
- `/agents` alone lists the roles. `/role <name>` opens a new session with that agent in Automations.

Add, remove or reorder roles in Automations, in `AGENTS.md`, or by asking ("add an agent called tester that writes unit tests"). There is one language model on the device, so there the agents take turns writing, across automations too; looking things up isn't held up by that, and a cloud model writes for several at once. While they work the screen stays on what you are doing.

**How their work is checked.** The task is read for what it must have: the things it names, a table, sources, code, a length. That is checked by code after each agent, not by another model, so it takes next to no time:

- What the first search says nothing of is looked up again by itself. On the device, the sites' own sentences are handed on as they are, without the model writing them over.
- Work that leaves something out, copies its notes, or has code that doesn't parse is sent back once, with what is missing named. A run has two such tries on the device, three with a cloud model.
- Figures handed on keep their site, or are dropped. What nobody found is said under the reply rather than filled in.
- A second version made from a review is kept only when code finds no more wrong with it than with the first: nothing left out, no new figure, most of its length. Otherwise the first one stands, and the Chain of Thought says so.

**What they learn.** When the same thing goes wrong twice for an agent, one change is tried on the next four tasks it works on, one at a time. It is kept only if that goes wrong less often, the rest is no worse, and the work isn't more than half as slow again; one that stops helping is dropped. A change is a switch in the code or one short line from a fixed list, never words from a task or a page, and each model learns its own. They are under **What it learned** in an agent's panel, where you can have it forget one, and stay on this device.

These checks catch what is missing, not what is untrue: a 0.6B model still writes opinions no site gave it and code that parses but doesn't do the job. Read what matters.

The checks follow [MASH](https://arxiv.org/abs/2611.38998) (trace a failure to where something first went missing, change one thing for it, keep it if it helps), and the learning also [Harnesses That Improve Themselves](https://arxiv.org/abs/2611.22299) (code does more than prompt rules, the more so for small models). Their measurements are theirs: Arcanus hasn't been benchmarked on either's tasks.

### Its own source, editor and git

Opened at `localhost` on the computer it runs from, Arcanus has its own source code in its files, at `.arcanus/source/` (the **Source** button in the File System). The browser can't reach the disk, so the files come through `/api/source`, a route that answers only this machine, never leaves the project folder, and never opens `.git`, `node_modules`, `.next` or a `.env` file. On a deployed copy the route refuses, and `source/` is not there.

Opened the same way, Arcanus has its own web browser: a Chromium-based browser already installed on this computer (Chromium first, then Brave, Chrome or Edge; `ARCANUS_BROWSER` names another), run without a window and driven over the Chrome DevTools Protocol by `/api/browser`, with no added dependency. The search engine shows it live and sends it your mouse and keys; the ↗ button opens the page in your own browser. It keeps its own profile in `~/.arcanus-browser`. Where it can't run, pages open as text in the reader.

- **Editor.** Files open as tabs in the Code editor (CodeMirror 6, bundled, so it works offline): line numbers, syntax colours for TypeScript, JavaScript, CSS, JSON, Markdown and HTML, undo, find with Ctrl+F, save with Ctrl+S, and a minimap whose mark is over exactly the lines on screen (press or drag it to scroll). The expand button in the pane's head puts the folder beside the editor. With `npm run dev`, a saved source file is the running code a moment later.
- **Git.** The branch button shows what changed, each change as a diff, **Commit all**, **Pull**, **Push**, discard, and the history. It is `git` on this computer, in this repository.
- **From the chat.** `/source` says what state the source is in, `/find <words>` searches it, `/replace <path> <old> => <new>` changes it, `/git <command>` runs git (`/git status`, `/git commit -m "…"`). A path under `source/` is the source: `/open source/src/app/page.tsx`. In plain words, typed or spoken: "open your source code", "open page.tsx", "find the greeting in your code", "what branch are you on", "what was your last commit", "commit your changes saying fix the orb".

Arcanus carries out one such request at a time, and only when you make it. SmolLM2 is too small to write working code, so the words of an edit are yours: Arcanus has the hands for its own code, not yet the authorship.

## Finding files on this computer

The search engine artifact also searches the computer Arcanus runs on, when it is opened at `localhost`. Results come under **This computer**, below Arcanus's own files, as they are found.

- **By name (glob).** Installed apps, files and folders. `*.pdf` and `report*.docx` are patterns; plain words match the name in any order. Typing looks once you pause, from three characters.
- **By line (grep).** Press Enter and text files are read too, with match case, whole word and regular expressions. The words inside PDFs and Word documents are not read.
- **From the chat.** "Find my resume", "find all PDFs in my downloads", "which files mention the budget", "where is Blender installed", "grep TODO in my D drive". Then "open the second one", "open it" or "where is it". When an app you ask for isn't installed under that name, the search engine looks for it, and "find it" is about that app.
- **Opening.** Text, pictures and PDFs open in the File System. Word, Excel, PowerPoint and similar files open in their own app, once you say yes. Anything else is shown in its folder: a program is never run from its file.
- **What it leaves alone.** `node_modules`, folders that are hidden or belong to the system, and links to other folders. It never shows lines from files that look like keys or passwords, and doesn't download files kept only in the cloud. There is no index: each search walks the disk (`src/modules/workspace/disk.ts`), for up to 12 seconds or 400 results, and says when it stopped early. It goes through `/api/source`, which answers only this machine.

## Browser

The search engine artifact is Arcanus's browser: type an address or a search. Paste a link in the chat or say "search for …" and Arcanus browses the same way, then answers from the page or the results. **Ask Arcanus** on a page keeps it in the model's context until you remove it.

- **The results page.** What you searched for comes first (its name, an overview, an About panel), then the links, with All, Videos, Images and Files across the top. A search for a song or a video is headed by its YouTube video, which plays by itself. Leave the page and it goes on playing small in a corner, until you press × or it ends.
- **The link opens by itself.** Ask in the chat to search the web and the first result opens in the search engine; Back is the results. "Play …" and "go to youtube and search …" play the first video. A question answered from its sources opens nothing, and neither does a scheduled job or a conversation you aren't looking at.
- **Where it comes from.** The relay reads videos from YouTube, a song's facts from iTunes and Deezer, its first four lines from LRCLIB (with a link to the rest), and the overview from Wikipedia. No key is needed, no model writes the overview, and each site is sent your search or the song's name. The player is YouTube's own, without its cookies, so YouTube sees what you watch. It needs Chrome or Edge; other browsers get a link to YouTube.

Pages arrive as text through `src/app/api/web/route.ts` (a browser page can't read other sites itself) and show in reader view: most sites refuse to be framed, and the app's cross-origin isolation blocks frames anyway. Search uses your SearXNG (`npm run searxng`, or `SEARXNG_URL`) when there is one, else Google through the request its own embedded search box makes (no key, no browser, so it works on a deployed copy; Google ends whole-web search for such engines on 2027-01-01), else DuckDuckGo and the engines behind it, and Wikipedia last. The relay refuses private and local network addresses and other sites' pages; add a rate limit before deploying it publicly. Offline, everything else still works.

## Context

Before each reply, the harness (`assemble` in `src/modules/harness`) fits what the model reads into a 3,200-character budget, most important first: the skill being run and the facts a skill found, then `ARCANUS.md`, then the page or file you handed Arcanus, then recalled notes. What doesn't fit is cut or left out, and the reply's chain of thought shows which. The budget sits far below SmolLM2's 8k tokens because on WebAssembly every token read delays the first word.

Three rules keep a cut from losing what you asked about, after [Agentic Context Management](https://arxiv.org/abs/2607.21503) (`src/modules/brain/context.ts`). No model runs for any of them, and nothing is reworded:

- **A cut is checked.** An earlier turn is cut to its first 600 characters. If that loses a word you asked by, it is cut by your question instead, with up to twice the room. A long file you attach or have open, and a page you show, are cut by your question too, so a question about line 300 is answered from line 300.
- **Recall brings back all it needs.** An answer can rest on more than one conversation, so the exchanges nearest your question share the room, the nearest getting the most, each with its date and the newest last. On this device that room is 800 characters for this conversation and 800 for the others, and your saved notes go in before other conversations do. What you said is searched apart from what I replied. Something about you that you have since told me otherwise is left out, unless you ask how it was.
- **Every turn is read or searched.** What the window leaves out or cuts short, typed or spoken, can be recalled.

Measured on [LongMemEval](https://arxiv.org/abs/2410.10813) (470 questions, each over about 50 conversations), by whether what is needed is in what the model reads. The answer rows count the questions whose answer was said word for word (214, and 99 within one conversation). This scores the context, not the replies:

| | Before | Now |
|---|---|---|
| Other conversations, model on this device: all the evidence | 22% | 56% |
| Other conversations, model on this device: the answer, word for word | 54% | 73% |
| Other conversations, cloud model: all the evidence | 22% | 83% |
| Other conversations, cloud model: the answer, word for word | 63% | 88% |
| This conversation, typed: the answer, word for word | 80% | 93% |
| This conversation, spoken: the answer, word for word | 53% | 71% |

`node src/modules/brain/recall.eval.ts <file>` measures it again (the file says where to get the questions).

## Pictures and videos

Attach a picture or a video with **+** in the message box, paste it, or drop it anywhere on the chat, and ask about it. Sent with no words, Arcanus says what is in it. Everything happens on the device: no picture is ever uploaded, not even with a cloud model chosen in Settings, and it works with no network once the two models are here.

- **Two small models, each asked what it is good at.** [ask.ts](src/modules/vision/ask.ts) reads what a message wants by rules. "Describe this" and "what colour is the car?" go to SmolVLM2. "Outline the people", "how many cats are there?" and "is there a dog?" go to RF-DETR, which draws the outline of each thing on the picture. "Describe" asks both. A 256M model can't point and miscounts; a detector can't talk.
- **Then keep asking.** Right after a picture, "what colour is the couch?" is about that picture; "the photo" is however long ago it was, and so is whichever picture is open in front in the editor.
- **Videos** are looked at in moments, not frame by frame, and without their sound: up to 20 seconds as four moments on one sheet, longer ones as three to six moments, each with its time. The card under the reply has the moments something was found in.
- **What it can't do.** RF-DETR knows 80 everyday kinds of thing (people, animals, vehicles, furniture, food, …) and says so when asked for another. SmolVLM2 reads a sign or a total, but gets small print wrong, so a long reading, or one with a figure in it, comes with a warning. HEIC photos and AVI videos don't open in a browser: Arcanus asks for a JPEG or an MP4.
- **Where they are kept.** A copy of what you attach goes to `.arcanus/media/`, up to 500 MB a file, and opens in the code editor like any file. With a text file attached beside a picture, or for an agent, what the picture shows is written out for the language model to read.

Measured in Chrome on an 8-core PC, on the CPU: the things in a picture are found and outlined in about a second, and the first word about it comes after 1.5 to 3.5 seconds, then 5 to 16 a second, the slower the more else the computer is doing. Reading text looks closer and takes three to five times as long to begin. SmolVLM2 writes gibberish on WebGPU with this ONNX Runtime, and RF-DETR's 8-bit build doesn't load, which is why both run as they do ([models.ts](src/modules/vision/models.ts)). Their memory is given back after three idle minutes.

## Speech to text

Tap the mic once and just talk: it's a hands-free, full-duplex conversation. The microphone stays open; each time you pause (about half a second) Arcanus sends what you said, answers aloud, and keeps listening. Talk over it and it stops mid-sentence to hear you. Tap the mic again to end the conversation.

Everything runs on the device. Every 32 ms of microphone audio is scored for speech by Silero VAD (2 MB), or by its loudness over the room's noise when Silero is busy; `src/modules/listen/segment.ts` cuts each utterance out of the stream; Moonshine tiny (English, about 51 MB, on the CPU) writes it down in a worker while the mic keeps listening. Moonshine encodes only the audio it is given, where Whisper always encodes 30 seconds: measured in Chrome on one thread, Whisper tiny took 2.6 s for 1.5 s of speech and Moonshine tiny 0.28 s. Its encoder stays full precision, because an 8-bit encoder mishears.

That speed is what makes it live:

- **Your words appear as you say them.** Every half second while you talk, what you have said so far is written again and shown.
- **Talking over Arcanus stops it mid-sentence.** Two words of yours that are not its own echo are enough; it does not wait for you to finish. Only clear, sustained speech counts while it speaks, and anything that is mostly Arcanus's own words is dropped, so it doesn't answer itself through your speakers.
- **"Stop" stops it.** "Stop", "never mind", "be quiet" and the like, said on their own, end the reply mid-word and are not answered. Opening the mic also ends whatever it was saying, so your first words aren't lost under its voice.
- **It hears when you've finished, not just that you paused.** A fifth of a second into each pause, [Smart Turn](https://github.com/pipecat-ai/smart-turn) v3.2 (pipecat-ai, BSD-2; the 32 MB GPU build, in its own worker) listens to the last 8 s of sound and says whether you are done. Done: the turn ends at about 0.3 s of quiet instead of 0.5 s. More coming ("I want to know, um, if…"): it waits up to 2 s for the rest, so the first half is never answered on its own. No answer within 0.6 s: the turn ends anyway. It runs on WebGPU because everything else runs on the CPU: in Chrome on an Intel UHD laptop it answers in 110 to 340 ms, where one WASM thread took 250 ms idle and over 900 ms beside Moonshine and SmolLM2, too late for its pause. With no WebGPU it isn't used. Its input, Whisper's log-mel, is computed in `src/modules/listen/turn.ts` (about 6 ms a second of sound, five times faster than Transformers' extractor, checked against it by `npm run check`). It loads once the language model has, so the first tap is ready; the Graph of Thought shows its verdict beside what it heard. Until it's ready, or without it, the pause alone decides, as before.
- **A sentence said in two breaths is one message.** Speak again within about a second of a turn ending and both halves are answered together, in place of the reply to the first half ("what time is it … in Tokyo"). With Smart Turn this is the fallback for when it guessed "done" too soon.
- **The words are ready when you stop.** Writing starts as soon as you begin to pause, and the voice begins synthesizing a reply at its first comma, and plays it once the whole reply is written and checked.

How the two audio channels are coordinated: [LIVE_CHAT.md](LIVE_CHAT.md). Headphones make barge-in the most reliable. The microphone needs HTTPS (or localhost).

### Staying real time

- **The sphere gives way to the models.** Drawing the sphere and running the models share one machine. Measured in Chrome on a 12-core laptop with integrated graphics, SmolLM2 wrote 2 tokens a second while the sphere drew 30 frames a second, and 10 to 12 at 5 frames. So while a model is working the sphere draws 12 frames a second (20 while it speaks), and goes back to full speed after (`src/modules/sphere/pace.ts` sets the rates; the sphere artifact is told them as `cap`). It draws only while its tab is shown: another artifact in front stops it.
- **A spoken reply reads only what is new.** Its prompt is one fixed system line, then the conversation exactly as the model read it last turn, then the new message with the notes Hippocampus and Occipital recall for it (`liveTurns` in `src/modules/harness`). SmolLM2's cache from the last reply covers everything but the new turn.
- **Each reply's trace says what it cost:** the route and how long Hippocampus took, SmolLM2's first word and tokens a second. That is where to look if it feels slow.

## 3D studio and AR

The AR Engine artifact manages your AR projects: what each one holds, at its real size, and how a phone shows it. Arcanus's orb is the first project. The page and the chat work on the same projects, so what you ask for is on the page at once, and undo takes back whatever was done last, wherever it was done.

- **Say it or do it.** "Create an AR project called Kitchen with a table and 4 chairs", "make a 3D table 120 cm wide with 6 legs", "add a lamp on the table", "make it taller", "paint the chairs blue", "open the Kitchen project", "delete it", "undo". The words are read by rules ([command.ts](src/modules/studio/command.ts)), not by the language model, so sizes are the ones you said, and a reply takes under a second.
- **90 things it can build** ([recipes.ts](src/modules/studio/recipes.ts)): solids, mechanical parts (gears, brackets, bolts, enclosures), furniture, things of the house, buildings, vehicles, toys and signs, each with its own sizes to set. Anything else ("a 3D dragon") is written as a list of solids by Qwen3 or your cloud model ([writer.ts](src/modules/studio/writer.ts)); SmolLM2 is too small for that, and Arcanus says so. You can also drop a `.glb` of your own on the page.
- **Floor plans.** "Draw a floor plan with 2 bedrooms, 12 by 9 m" lays out the rooms, with doors and windows, as a drawing and as a model ([floor.ts](src/modules/studio/floor.ts)).
- **Blueprints.** Front, top and right side views with hidden lines, sizes, hole diameters, a scale and a title block, of one thing or a whole project, on A3 ([drawing.ts](src/modules/studio/drawing.ts)). Save it as SVG to print, or DXF for a CAD program; the thing itself as STL for a 3D printer, or GLB.
- **Two pages.** The first has the projects, as cards or a list, with a picture of each. One opened has the editor, its sections docked side by side with nothing over anything else, and each can be folded away: the project's details and objects at the left; the view, with its tools over it (turn the view, or move, turn and resize what is picked with a gizmo, Shift to snap; undo, redo, fit, the blueprint); the inspector at the right, with the picked object's own sizes, colours, look, place and animation; and the timeline at the foot. On a phone the three are tabs under the view. Everything is saved as you go, in `.arcanus/ar/projects`.
- **The timeline.** Every object has its row. **Add a move** puts a clip on it: 17 ready ones, over and over (spin, float, bounce), coming in (grow, drop, slide) or going out (take off, shrink), and those a dropped `.glb` came with. Drag a clip to start it later, or its end to slow it down; the inspector has how far, how long, how fast and how often. For a movement of your own press **Record**, go to a moment and move the object: each place is a keyframe you can drag. Or ask: "make it spin", "make a rocket that takes off", "twice as fast", "stop the animation". The sums are in [motion.ts](src/shared/motion.ts), the same for the page, the phone and the GLB you save, which has the animation in it.
- **The kernel is [Manifold](https://github.com/elalish/manifold)** (`manifold-3d`, Apache-2.0), 0.6 MB of WebAssembly copied to `public/manifold` at install, in a worker of its own. It works offline, and what it makes is always watertight, so it prints. The sealed page never runs it: it is handed each model as GLB.

**View in AR** has the open project on your phone: "Put it on my phone" saves it on this computer (`~/.arcanus/ar`), and the QR code opens it there (`/ar?e=<id>`). In your room, tap a surface to place it at its own size (a house starts smaller, and the corner says how much), drag it to move, pinch to resize, twist to turn. Or on a picture: choose one, print it, and the project stands on it. AR uses the 8th Wall XR engine (`@8thwall/engine-binary`, copied to `public/external/xr` by `npm install`) for tracking. A project without the orb loads no models on the phone.

The phone's camera needs HTTPS. To try it on a phone, run `npm run dev:https` and open the computer's network address, or use a tunnel, then edit the link in the QR dialog (or set `NEXT_PUBLIC_APP_URL`).

## The landing page

`/` is the landing page (`src/modules/landing`) for whoever isn't signed in, and Arcanus for whoever is (`src/app/Door.tsx`). Its buttons go to `/signup` and `/login`, which are Arcanus behind its sign-in form; once you are in, the address becomes `/`, and signing out goes back to the landing page. A visitor loads none of Arcanus's code and no models until they press one. Its pictures (`public/landing`) are the app as it runs: take them again when the app's look changes. It works offline like the rest.

## Offline

Arcanus is an offline-first PWA, so you can install it from the browser's address bar. After one visit it works with no network at all and no server, and with `npm run models` even that first visit needs nothing but this server. Settings, Offline says what is on this device: Arcanus itself, the language model, the voice, speech to text and seeing pictures.

- **The whole app is kept, opened or not.** `npm run build` ends by listing every file it made in `public/offline.json` (`scripts/offline-files.mjs`), and `public/sw.js` keeps all of them (about 63 MB) on the first visit, so the code editor or the Graph Engine opens offline even if you never opened it before. Only the AR engine (30 MB, for a phone's camera) waits until it is used. Build with `npm run build`: `next build` alone makes no list, and then only what a page loaded is kept.
- **A new deploy never breaks the one you have.** Pages come from the network when there is one, but the kept page is replaced last, once every file the new one needs is here. Cut off halfway, you still open the version before, and the next visit goes on from there.
- **A bad network counts as none.** A page or file that takes over 4 seconds, or a server that answers 5xx, is answered from what is kept, and the wait is made once, not for every file.
- **Offline mode** (Settings, Offline; the network item in the status bar opens it) keeps Arcanus off the internet even when there is a network: no web pages, map downloads, model downloads, cloud model, MCP servers or GitHub. A download under way stops at once and goes on from there when you switch back. This computer and its own network are still reached (Arcanus's server, a page at localhost, an Ollama here). Everything that would reach out asks `src/shared/net.ts` first; use its `online()`, `fetchOut()` or `isLocal()` for anything new, never `navigator.onLine`. What you type in the terminal is yours: it isn't stopped.
- A model that couldn't download is asked for again when the internet is back, without a reload.
- The fonts are in the project, so the build needs no internet either.
- Transformers.js and the voice worker keep SmolLM2 and Paradee in their own Cache Storage, which they read before the network. The service worker leaves them alone, so nothing is stored twice.
- The engines start only after the service worker controls the page, so everything they download is kept. Paradee speaks one silent sentence at load to warm up.
- The app asks the browser for persistent storage, so the models aren't evicted.

What still needs a connection: web pages and searches, directions along real roads, and map areas you haven't looked at.

The service worker only registers in production builds (`npm run build && npm start`). `npm run dev` unregisters it, so stale caches never hide code changes.

## Architecture

Arcanus is a modular monolith: one Next.js app, split into feature modules that each own their state, workers and UI, and talk to each other only through a public API.

```
src/
  app/            composition root: Arcanus.tsx wires the modules together and boots the engines; page.tsx is the front page
  modules/
    brain/        routing (routes.ts, measured by routing.check.ts), skills (skills.ts), ARC 1 arguments (arc1.ts), knowledge.ts, ARCANE from `gpbacay-arcane`
    harness/      personality, tools, MCP, and context engineering (skill files, the context budget)
    workspace/    Arcanus's own files: .arcanus/ in the browser's private storage or a folder you open, its source mounted at .arcanus/source (through src/pages/api/source.ts), the File System with its code editor and git
    web/          Arcanus's browser: history, reader view, the Browser pane (pages come through src/app/api/web)
    llm/          SmolLM2: worker + client, with a cache of finished replies
    vision/       seeing pictures and videos: what a message wants of one (ask.ts), the two models (see.worker.ts, find.worker.ts, client.ts), opening one and taking moments of a video (media.ts), and the answer (look.ts)
    voice/        Paradee: worker + playback through the analyser, with a cache of spoken sentences
    listen/       speech to text, full duplex: microphone frames, Silero voice detection (vad.worker.ts), the utterance segmenter (segment.ts), Smart Turn end-of-turn detection (turn.ts, turn.worker.ts), Moonshine tiny (listen.worker.ts)
    mind/         the live Graph of Thought: every thought a node, its parents its edges, laid out as a graph (layout.ts)
    planner/      tasks, calendar, schedule and mind maps: times in words (when.ts), their spelling (spell.ts), the files (plan.ts, store.ts), what to suggest next (suggest.ts, ranked in suggest.worker.ts, fed by ideas.ts), the team of agents, what it works on and what it learned (team.ts, automations.ts, lessons.ts), what the chat asks (command.ts, act.ts), and the clock that runs what is due (clock.ts)
    artifacts/    the Artifacts pane: a tab for each artifact, the sealed frame a file artifact runs in (seal.ts), the bridge that is its only way in (bridge.ts), and the libraries it may import (modules.ts)
    chat/         conversations (store.ts), answering (conversation.ts), who works on a heavy task (swarm.ts) and what their work is checked for (contract.ts), the chat panel UI
    sphere/       what the sphere artifact is told (body.ts), its frame budget (pace.ts), and AR, which keeps its own copy of the orb (orb.ts)
    studio/       the AR projects (store.ts), what is asked of them (command.ts, act.ts), and what is built in them: recipes, floor plans, blueprints and files, by Manifold in a worker (kernel.worker.ts)
    offline/      service worker registration, what of the app is kept on this device, online status
    landing/      the front page, for whoever isn't signed in: its words (content.ts), its look (landing.css), how a reply is made beside the real orb (Reply.tsx, sphere's OrbStage.tsx), the sphere as dots behind the first picture (DotSphere.tsx)
  shared/         kernel every module may use: Store, Engine, Boundary, Lru, the HTML reader, the side-pane state, UI components
```

- **Boundaries.** A module is imported only as `@/modules/<name>` (its `index.ts`). `npm run lint` fails on deep imports, on relative imports between modules, and on `shared/` depending on a module.
- **Adding a skill.** Add a route with seed phrasings to `ROUTES` in `src/modules/brain/routes.ts`, and its `run` to `SKILLS` in `skills.ts`. Routing, memory and the chat pick it up; run `npm run check` to see routing hold up.
- **Adding an engine.** Export an `Engine` from its module and append it to `ENGINES` in `src/app/Arcanus.tsx`: it boots on its own and gets a status pill.
- **Graceful degradation.** Engines load independently. Routing needs no model; without ARC 1, a time question answers with this device's time; without SmolLM2, Arcanus still answers time, math and questions about itself (from recalled notes); without Paradee or Web Audio, replies are text only; without WebGL, the sphere artifact shows a CSS orb in its place, and an error in it shows at the top of its pane; if the chat crashes, an error boundary keeps the rest alive.
- **Loading.** The page is prerendered with skeletons: the conversation skeleton until saved chats are read; the sphere artifact shows a CSS orb until three.js and the orb have loaded. Each part of the chat reads only its own slice of state, so a streamed token re-renders the reply being written and nothing else.
- **Caching.** The service worker caches the app, ARC 1 and the ONNX runtime; Transformers.js and the voice worker cache the model weights. In memory, a text prompt seen before is answered from the reply cache (decoding is greedy, so the model would write the same words), and a sentence spoken before replays without running Paradee. Chats are saved to IndexedDB in the background, batched, and flushed when the tab is hidden or closed.
- **Optimistic updates.** Your message and a "thinking" reply appear the moment you send, even while models still load. Deletes apply at once and can be undone for six seconds instead of asking first.

Three checks, from fast to whole:

- `npm run check` runs the pure logic in Node: routing on held-out messages, retrieval, text handling, accounts.
- `npm run eval` scores what SmolLM2 writes for a fixed set of messages, built into the same prompts the app sends (needs `npm run models`). A prompt or model change has to beat its count; `npm run eval -- HuggingFaceTB/SmolLM2-360M-Instruct` scores the larger model.
- `npm run build && npm run e2e` boots the built app in Chrome and checks signing up, the greeting, the models loading, a sum, a written reply and a reload. Add `-- --offline` to prove a boot with every outside host blocked. `npm run e2e:offline` goes further, in half a minute: one visit, then the server is stopped too, and every page has to open; `-- --models` downloads the small models once and has a new Chrome answer with nothing to reach. `-- --shots <dir>` saves pictures of the app (desktop, a reply's trace, Settings, a phone) into `<dir>` and stops. `-- --voice` talks to it instead, through a fake microphone (Windows: System.Speech says the lines): a sentence said in two breaths must be one message. Add `--control` to keep Smart Turn from loading and see the pause alone decide.
