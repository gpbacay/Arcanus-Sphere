// What each route does: Arcanus answers what it can without the language model. The routes themselves, their seed
// phrasings and claims, are in routes.ts. To teach Arcanus a new capability, add a route there and its runner here:
// Hippocampus and the chat pick it up with no other change.
import type { ThoughtStep } from "@/shared/ui/chain-of-thought";
import { Hippocampus } from "gpbacay-arcane/hippocampus";
import { Occipital } from "gpbacay-arcane/occipital";
import { connectionNote, KNOWLEDGE, selfNotes } from "./knowledge";
import { callTool, connectMcp, featuresReply, introduction, listTools, matchTool, natureReply, personalityReply, smallTalk, type Tool } from "@/modules/harness";
import { actOnPage, browse, browser, browserUrl, checkLine, commandTool, emptyTab, isSite, liveProblem, liveShown, mergeCall, openMany, search, SEARCH, showCheck, siteOf, waitForPerson, WEB_SEARCH, WEB_TOOLS, findVideo, go, openLink, videoFor } from "@/modules/web";
import { videoId, videoUrl, youtubeSearch, type Video } from "@/shared/media";
import { askToUse, deviceCommand, deviceUsed, findApp, lastDeviceUse, openDocument, openInstalled, operate, operateSteps, risky, writeNote, type Command } from "@/modules/device";
import { artifacts, artifactTitle, BUILT_IN_ARTIFACTS, lastShown, located, lore, madeMovedOn, makeAction, makeCommand, memories, newArtifact, openFile, removeArtifactData, removeFile, restoreArtifact, TEMPLATE_KINDS, retitleArtifact, runAsked, scripts, searchFiles, shortPath, sourceAction, sourceCommand, switchArtifact, type Made, type Script } from "@/modules/workspace";
import { cardFor, coordinates, gps, hereCard, MAP, mapCard, noFixReason, showPlace, showWay, whereabouts, type MapCard } from "@/modules/location";
import { allFound, engine, findFiles, findPc, foundCommand, openFound, noteSought, pcSearch, showQuery, type FoundCommand, type Found, type FoundRow, type PcAsk } from "@/modules/search";
import { plannerAction, plannerCommand, type PlanCard } from "@/modules/planner";
import { studioAction, studioCommand, type StudioCard } from "@/modules/studio";
import { offlineMode, online } from "@/shared/net";
import { openArtifact, openPane, showWork } from "@/shared/pane";
import { challenge, plainText, type Page, type Result } from "@/shared/html";
import { spokenLine } from "@/modules/voice";
import { errorText } from "@/shared/store";
import { chooseTool, cityIn, schemaParameters, toolArguments } from "./arc1";
import { artifactCommand, ASK_WEB, builtInPage, fileSearch, loreSection, matchArtifact, ORIGIN, placeAsk, ROUTES, rememberTrip, scriptAsk, stepsIn, tripIn, type ArtifactCommand, type Route } from "./routes";
import { setSubject } from "./context";
import { recallNotes } from "./context";
import { calculate, clockLine, findExpression, tellTime, textAnswer, zoneFor } from "./tools";

/**
 * A skill's answer: a reply written without the language model, or facts for the language model to use. `source` names
 * where the facts came from (a web page, a search); without it they are facts about Arcanus. `map`: what the reply used
 * the world map for, shown under it as a small map that opens the real one; `planner` and `studio`: the same for the Planner and the AR Engine.
 */
export type Outcome = { step: ThoughtStep; reply?: string; facts?: string[]; source?: string; map?: MapCard; planner?: PlanCard; studio?: StudioCard; /** What was found on this computer, listed under the reply as rows to open. */ listed?: FoundRow[]; /** The page it opened, read or found, and the sites behind what it says. */ link?: Result; sources?: Result[]; /** Opens that page, or plays that video, for you: see Plan (brain.ts). */ open?: () => void };

export type Skill = Route & {
  /** Handle the message, or return null to hand it to the language model as plain chat. `guard` throws once the turn
   *  is over: call it right before doing anything outside Arcanus (a click, a page opened, a tool call). */
  run?(text: string, guard: () => void): Outcome | null | Promise<Outcome | null>;
};

const route = (name: string) => ROUTES.find((r) => r.route === name)!;

/** The search engine on my files, said as a reply: how many files hold it, and where. Composed from the results. */
async function findInFiles(query: string, label: string): Promise<Outcome & { found: number }> {
  // The search engine shows the same search: what Arcanus uses, you see.
  engine.set({ query });
  void findFiles(query);
  showWork(SEARCH);
  try {
    const { files, matches } = await searchFiles(query);
    if (!files.length) return { found: 0, step: { label, description: query, results: ["nothing found"] }, reply: `"${query}" isn't anywhere in my files.` };
    const top = files.slice(0, 3).map((f) => shortPath(f.path) + (f.lines[0] ? ` (line ${f.lines[0].line})` : ""));
    return {
      found: files.length,
      step: { label, description: `the search engine · ${query}`, results: files.slice(0, 6).map((f) => `${shortPath(f.path)} · ${f.lines.length || "name"}`) },
      reply: `"${query}" is in ${files.length} ${files.length === 1 ? "file" : "files"}${matches > files.length ? `, ${matches} matches` : ""}: ${top.join(", ")}${files.length > 3 ? ", and more" : ""}. The search engine pane shows them all.`,
    };
  } catch (err) {
    return { found: 0, step: { label, description: errorText(err) }, reply: `I couldn't search my files: ${errorText(err)}` };
  }
}

/** A document only its own app shows (Word, Excel): opened there, once you say yes. */
async function openInItsApp(done: Made & { launch: string }, text: string, guard: () => void): Promise<Outcome> {
  const name = done.launch.split("/").pop()!;
  const asked = askToUse([name], text, "open");
  if (asked) return asked;
  guard();
  await openDocument(done.launch);
  return { step: { label: "Opened in its own app", description: "This computer's app for that kind of file", results: done.results }, reply: `Opened ${name} in its own app.` };
}

const pathOf = (f: Found) => ("app" in f ? "" : located(f.hit.path));
const nameOf = (f: Found) => ("app" in f ? f.app : f.hit.path.split("/").pop()!);
const folderOf = (f: Found) => pathOf(f).slice(0, -nameOf(f).length).replace(/(?<=[^:\\/])[\\/]$/, "");

/**
 * The search engine on this computer: its installed apps, then its files by name (glob) and by line (grep), shown on
 * its page as they are found and said as a reply. `otherwise`: what to say first when nothing is there. `open`: what
 * was asked for is to be opened, so the one thing of exactly that name is.
 */
async function lookOnPc(ask: PcAsk, text: string, guard: () => void, { otherwise = "", open = false } = {}): Promise<Outcome> {
  emptyTab();
  showQuery(ask.query);
  void findFiles(ask.query);
  showWork(SEARCH);
  let view = await findPc(ask);
  // No name fits: it may be words in a file.
  if (view && !view.error && !allFound(view).length && ask.by === "name" && !ask.types && (!ask.what || ask.what === "file") && !/\*|\.\w+$/.test(ask.query)) view = await findPc({ ...ask, by: "lines" });
  guard();
  if (!view) return { step: { label: "Stopped looking", description: "Another search took its place" }, reply: "I stopped looking: another search started." };
  if (view.error || !view.end) return { step: { label: "This computer", description: view.error }, reply: [otherwise, `I couldn't search this computer: ${view.error}`].filter(Boolean).join(" ") };
  const { end } = view;
  const all = allFound(view);
  const by = view.ask.by === "lines" ? "grep in files" : view.ask.by === "both" ? "glob on names, grep in files" : "glob on names";
  const where = ask.place ? `in ${ask.place.replace(/^my /i, "your ")}` : "on this computer";
  const what = /\*/.test(ask.query) ? ask.query : `"${ask.query}"`;
  const step = { label: "Searched this computer", description: `the search engine · ${by} · ${what} · ${end.looked.toLocaleString("en-US")} files and folders in ${(end.ms / 1000).toFixed(1)} s`, results: all.slice(0, 6).map((f) => ("app" in f ? `${f.app} · app` : `${pathOf(f)}${f.hit.lines.length ? ` · line ${f.hit.lines[0].line}` : ""}`)) };
  const early = end.cut === "time" ? ` I stopped after ${Math.round(end.ms / 1000)} seconds, so there may be more: name a folder and I'll look through all of it.` : "";
  if (!all.length) {
    const unread = view.ask.by === "name" ? "" : " I read text files, not the words inside PDFs or Word documents.";
    return { step: { ...step, results: ["nothing found"] }, reply: `${otherwise ? `${otherwise} ` : ""}I looked through ${end.looked.toLocaleString("en-US")} files and folders ${where} and found nothing for ${what}.${early}${unread}` };
  }
  const exact = all.filter((f) => "app" in f || f.hit.named === 5);
  if (open && exact.length === 1 && !end.cut) return openOne(exact[0], text, guard);
  const first = all[0];
  if ("app" in first && (ask.what === "app" || all.length === 1)) return { step, reply: `Found it: ${first.app} is installed on this computer. Say open it and I will.` };
  if (all.length === 1) return { step, reply: `${otherwise ? `${otherwise} ` : ""}Found it ${where}: ${pathOf(first)}. Say open it and I will.${early}` };
  // The list itself is shown as rows under the reply (found), not read out: the reply is only the sentence about it.
  return { step, listed: all.slice(0, 8).map(rowOf), reply: `${otherwise ? `${otherwise} ` : ""}I found ${all.length}${end.cut === "limit" ? " or more" : ""} for ${what} ${where}. Say open the first one, or pick one in the search engine.${early}` };
}

/** A found thing as the answer lists it: what it is called, where it is, and how it is opened. */
const rowOf = (f: Found): FoundRow =>
  "app" in f
    ? { kind: "app", name: f.app, folder: "Installed app" }
    : { kind: f.hit.kind === "folder" ? "folder" : "file", name: nameOf(f), folder: folderOf(f), path: f.hit.path, line: f.hit.named || !f.hit.lines.length ? undefined : f.hit.lines[0].line };

/** Open one thing that was found, or show the folder it is in. An app is asked about first, as any app is. */
async function openOne(one: Found, text: string, guard: () => void, folder = false): Promise<Outcome> {
  if ("app" in one) {
    if (folder) return { step: { label: "An installed app", results: [one.app] }, reply: `${one.app} is an installed app: it's in your apps, not in a folder of yours. Say open it and I will.` };
    return (await openInstalled(one.app, true, text, guard)) ?? { step: { label: "No such app" }, reply: `I don't find ${one.app} any more.` };
  }
  guard();
  const done = await openFound(one.hit.path, folder);
  if (done.launch) return openInItsApp({ ...done, launch: done.launch }, text, guard);
  return { step: { label: done.label, description: "On this computer", results: done.results?.map((p) => located(p)) }, reply: done.reply };
}

function openFoundAt({ kind, nth }: FoundCommand, text: string, guard: () => void): Promise<Outcome> | Outcome {
  const all = allFound();
  const one = nth < 0 ? all.at(-1) : all[nth - 1];
  if (!one) return { step: { label: "Not that many", results: [`${all.length} found`] }, reply: all.length ? `I found only ${all.length}. Say which: open the first one, for example.` : "I have nothing found to open now. Tell me what to find." };
  return openOne(one, text, guard, kind === "where");
}

// "What can you do", "what are your features", "what can Arcanus do": answered from the harness's own list.
const FEATURES = /\bwhat (?:can|could) (?:you|arcanus) do\b|\b(?:your|arcanus'?s?) (?:features|abilities|capabilities|skills)\b|\b(?:features|abilities|capabilities) of (?:you|arcanus)\b/i;

/** Arguments for a harness tool: ARC 1's, when it chose the tool; otherwise it reads an MCP tool's fields. */
// "Click Sign in", "type cats", "scroll down" go to Arcanus's browser when it was used last, and to an app otherwise.
let webAt = -Infinity;
/** Arcanus's browser was just used. Also counted as a command carried out, so "go back" and "again" right after it
 *  are read as commands (device/command.ts). */
const usedBrowser = () => (deviceUsed(), (webAt = Date.now()));
const forBrowser = (c: Command) =>
  liveShown() && webAt >= lastDeviceUse() && c.kind !== "open" && c.kind !== "apps" && c.kind !== "specs" && c.kind !== "answer" && c.kind !== "again" && (!("app" in c) || !c.app || c.kind === "type");

/** MCP calls the user let run this session: a tool's name with its arguments. */
const allowedTools = new Set<string>();
// ponytail: 8 tools offered to ARC 1 when there are more. Measure ARC 1's pick on a long MCP list before changing it.
const SHORTLIST = 8;

async function argumentsFor(text: string, tool: Tool, arc: { name: string; arguments: Record<string, unknown> } | null) {
  if (arc?.name === tool.name) return arc.arguments;
  return tool.mcp ? toolArguments(text, tool) : {};
}

/**
 * Manage the artifacts like plugins: list, open, make, edit, rename, turn off and on, delete, restore. Done here, not
 * by the language model; deleting one of yours and restoring a shipped one ask you first.
 */
async function manageArtifact(c: ArtifactCommand): Promise<Outcome> {
  const step = (label: string, results?: string[]) => ({ label, description: "My artifacts, not the language model", results });
  const all = (await artifacts(true)).map((a) => ({ ...a, title: artifactTitle(a) }));
  const on = all.filter((a) => !a.off).map((a) => a.title);
  const off = all.filter((a) => a.off).map((a) => a.title);
  const listed = `My artifacts: ${on.join(", ") || "none"}.${off.length ? ` Turned off: ${off.join(", ")}.` : ""}`;
  if (c.kind === "list") {
    openPane("artifacts");
    return { step: step("Listed my artifacts", [...on, ...off.map((t) => `${t} (off)`)]), reply: listed };
  }
  if (c.kind === "new") {
    const { name, path, template } = await newArtifact(c.name);
    openArtifact(name);
    // What it really does, from the template it was made from: a blank page is not claimed to be a working one.
    if (template) return { step: step(`Made an artifact from my ${template.kind} template`, [path]), reply: `Made the ${c.name} artifact from my ${template.kind} template and opened it. ${template.about} It works offline.` };
    return {
      step: step("Made an artifact", [path]),
      reply: `Made the ${c.name} artifact and opened it. It's a blank page: say "edit the ${c.name} artifact" to write its code. I make working ones by name: a ${TEMPLATE_KINDS.slice(0, -1).join(", ")} or ${TEMPLATE_KINDS.at(-1)}.`,
    };
  }
  const a = matchArtifact(c.name, all);
  const page = a ? null : builtInPage(c.name);
  if (page) {
    if (c.kind === "open" || c.kind === "enable") {
      openArtifact(page.id);
      return { step: step("Opened an artifact", [page.title]), reply: `Opened the ${page.title}.` };
    }
    const thoughts = page.id === "knowledge-graph" ? ` The list of thoughts beside it can: say "edit the graph of thought".` : "";
    return { step: step("Built in", [page.title]), reply: `The ${page.title} is built into Arcanus, so it can't be edited or removed.${thoughts}` };
  }
  if (!a) return { step: step("Looked through my artifacts", on), reply: `I have no artifact called ${c.name}. ${listed}` };
  const mine = !BUILT_IN_ARTIFACTS.includes(a.name);
  switch (c.kind) {
    case "open":
      if (a.off) await switchArtifact(a.name, true);
      openArtifact(a.name);
      return { step: step("Opened an artifact", [a.name]), reply: a.off ? `${a.title} was turned off. I turned it on and opened it.` : `Opened ${a.title}.`, map: a.name === MAP ? await mapCard() : undefined };
    case "edit":
      if (!a.path) return { step: step("No file to edit"), reply: `${a.title} is running from the copy I ship, because my files couldn't be opened, so there is no file to edit.` };
      await openFile(a.path);
      return { step: step("Opened an artifact's code", [a.path]), reply: `Opened the code of ${a.title} in my editor.` };
    case "rename":
      await retitleArtifact(a, c.to);
      return { step: step("Renamed an artifact", [`${a.title} → ${c.to}`]), reply: `Renamed ${a.title} to ${c.to}.` };
    case "disable":
      if (a.off) return { step: step("Already off", [a.name]), reply: `${a.title} is already turned off.` };
      await switchArtifact(a.name, false);
      return { step: step("Turned an artifact off", [a.name]), reply: `Turned ${a.title} off. Its file stays; say "turn on the ${a.title} artifact" to bring it back.` };
    case "enable":
      if (a.off) await switchArtifact(a.name, true);
      openArtifact(a.name);
      return { step: step("Turned an artifact on", [a.name]), reply: a.off ? `Turned ${a.title} on and opened it.` : `${a.title} is already on. I opened it.` };
    case "restore":
      if (mine) return { step: step("Nothing to restore", [a.name]), reply: `${a.title} is one of yours, not one I ship, so there is no original to restore.` };
      if (!window.confirm(`Replace ${a.name} with the one Arcanus ships? Your edits to it are lost.`)) return { step: step("Left as it is", [a.name]), reply: `I left ${a.title} as it is.` };
      if (a.off) await removeFile(a.path);
      await restoreArtifact(a.name);
      openArtifact(a.name);
      return { step: step("Restored an artifact", [a.name]), reply: `Restored ${a.title} as I ship it.` };
    case "delete":
      // A shipped one would be copied back in at the next start, so it is turned off instead.
      if (!mine) {
        if (!a.off) await switchArtifact(a.name, false);
        return { step: step("Turned an artifact off", [a.name]), reply: `I ship ${a.title}, so I turned it off instead of deleting it. Say "turn on the ${a.title} artifact" to bring it back.` };
      }
      if (!window.confirm(`Delete the ${a.title} artifact (${a.name})? This can't be undone.`)) return { step: step("Kept", [a.name]), reply: `I kept ${a.title}.` };
      await removeFile(a.path);
      await removeArtifactData(a.name); // and what it kept: nothing would ever read it again
      return { step: step("Deleted an artifact", [a.name]), reply: `Deleted ${a.title} and what it kept.` };
  }
}

const scriptName = (s: string) => s.toLowerCase().replace(/\.js$/i, "").replace(/[-_\s]+/g, " ").trim();

/** The script a message wants: the one it names, or the one whose phrasings are nearest to it (Hippocampus, as recall). */
function pickScript(text: string, all: Script[]): Script | undefined {
  const named = scriptAsk(text);
  if (named) return all.find((s) => scriptName(s.name) === scriptName(named));
  const memory = new Hippocampus(null, { k: 1, occipital: new Occipital() });
  for (const s of all) for (const phrasing of [s.description, ...s.asks]) if (phrasing) memory.remember(phrasing, s.path);
  const near = memory.neighbors(text)[0]?.label;
  return all.find((s) => s.path === near);
}

/**
 * Run a script and answer with what it returned, word for word: a count, a list, a file's line. Nothing for the
 * language model to guess at. Its calls are the step's results, so what it read and changed is shown.
 */
async function runScriptSkill(text: string): Promise<Outcome | null> {
  const all = await scripts();
  const script = pickScript(text, all);
  const named = scriptAsk(text);
  if (!script) {
    if (!named) return null; // drawn by the phrasings of a script that is gone: plain chat
    return { step: { label: "Looked through my scripts", results: all.map((s) => s.name) }, reply: `I have no script called ${named}.${all.length ? ` My scripts: ${all.map((s) => s.name).join(", ")}.` : ""}` };
  }
  const { callLine, formatValue, runScript } = await import("@/modules/codemode"); // loaded when needed: it imports modules that import this one
  const run = await runScript(script.path);
  const calls = run.calls.map(callLine);
  return {
    step: {
      label: `Script · ${script.name}`,
      description: `${run.error ? "Failed" : "Ran"} sealed in ${run.ms} ms · ${run.calls.length} ${run.calls.length === 1 ? "call" : "calls"}`,
      results: calls.length > 8 ? [...calls.slice(0, 8), `… and ${calls.length - 8} more`] : calls,
    },
    reply: run.error ? `My ${script.name} script failed: ${run.error}` : formatValue(run.result, 1500) || `I ran ${script.name}. It finished without a result.`,
  };
}

/**
 * A site asked for a person. Arcanus doesn't solve or get around that: it says so in fixed words (a small model would
 * invent), leaves the check in its live browser for you, and waits for you to clear it. `again`: what you asked, to ask
 * once the page is a page; null for "open", where seeing the page was all you asked.
 */
function wantsPerson(page: Page, again: string | null): Outcome {
  const site = siteOf(page.url);
  const shown = browser.state.view?.kind === "page" && browser.state.view.live === true; // the check is in front of you
  if (shown) waitForPerson(page.url, again, browser.state.active);
  return {
    step: { label: "Waiting for you", description: `${site} asked for a person`, results: [page.title] },
    reply: shown
      ? `${site} wants to know a person is here. Tick the box in my browser${again ? " and I'll carry on" : ""}.`
      : `${site} wants to know a person is here, and I can only show you that check in my live browser, which isn't running here. Open the page in your own browser instead.`,
  };
}

/** A page as a link to it. What isn't on the web (a file, a page of ours) has none: conversation.ts leaves it out. */
const linkTo = (page: Page): Result => ({ title: page.title, url: page.url, snippet: page.about ?? "", cover: page.image });

/** A video found for you: said, given as a card, and played. */
function played(video: Video, by: string, words: string): Outcome {
  const link = { title: video.title, url: videoUrl(video.id), snippet: [video.channel, video.length, video.views && `${video.views} views`].filter(Boolean).join(" · "), cover: video.image };
  return {
    step: { label: "Found the video", description: `${by} · YouTube · ${words}`, results: [video.title] },
    reply: `Playing "${video.title}"${video.channel ? ` from ${video.channel}` : ""}.`,
    link,
    open: () => openLink(link.url),
  };
}

/** Opens the page a search's reply gives, in the tab that searched: Back is the results. */
const openFirst = (first?: Result) => first && (() => void go(first.url, { tab: "agent" }).then((view) => void (view.kind === "page" && view.live && usedBrowser()), () => undefined));

/** "a", "a and b", "a, b and c". */
const listed = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * "Open youtube and facebook": every site in a tab of its own, all loading at once, the first shown. Each is what
 * one site would be: an app of exactly that name first (not for a site Arcanus knows), else the site, else a search.
 * The reply names what opened and what didn't, from the tabs themselves.
 */
async function openSites(sites: string[], by: string, text: string, guard: () => void): Promise<Outcome> {
  const apps: string[] = [];
  const started: string[] = [];
  const targets: string[] = [];
  for (const site of sites) {
    const app = !/[./:]/.test(site) && !isSite(site) ? await findApp(site, true).catch(() => null) : null;
    if (app) apps.push(app);
    else targets.push(browserUrl(site, ""));
  }
  const asked = askToUse(apps, text, "open"); // before anything opens: a yes then opens it all
  if (asked) return asked;
  for (const app of apps) {
    const done = await openInstalled(app, true, text, guard);
    if (done?.reply) started.push(done.reply);
  }
  const results = targets.length ? await openMany(targets) : [];
  const opened: string[] = [];
  const failed: string[] = [];
  const checks: string[] = [];
  const links: Result[] = [];
  results.forEach((r, i) => {
    if (r.status === "rejected") return failed.push(`${targets[i].replace(/^search:|^https?:\/\/(?:www\.)?/g, "").replace(/\/$/, "")} (${errorText(r.reason)})`);
    const view = r.value;
    if (view.kind === "results") return opened.push(`a search for "${view.query}"`);
    if (challenge(view.page)) checks.push(siteOf(view.page.url));
    if (view.live) usedBrowser();
    opened.push(view.page.title || view.page.url);
    links.push(linkTo(view.page));
  });
  const said = [
    ...started,
    opened.length ? `Opened ${listed(opened)} in my browser${opened.length > 1 ? ", each in its own tab" : ""}.` : "",
    failed.length ? `I couldn't open ${listed(failed)}.` : "",
    checks.length ? `${listed(checks)} ${checks.length > 1 ? "want" : "wants"} to know a person is here: tick the box in ${checks.length > 1 ? "their tabs" : "its tab"}.` : "",
  ].filter(Boolean);
  return {
    step: { label: `Opened ${opened.length + apps.length} of ${sites.length}`, description: `${by} · open_browser · one tab each`, results: [...apps, ...opened, ...failed] },
    reply: said.join(" ") || "I couldn't open any of them.",
    sources: links,
  };
}

export const CHAT: Skill = {
  ...route("chat"),
  run(text) {
    const small = smallTalk(text);
    const reply = small ?? natureReply(text);
    return reply ? { step: { label: small ? "Small talk" : "What I am", description: "From the harness, not the language model" }, reply } : null;
  },
};

export const SKILLS: Skill[] = [
  CHAT,
  {
    ...route("personality"),
    run() {
      return { step: { label: "Personality", description: "From the harness, not the language model" }, reply: personalityReply() };
    },
  },
  {
    ...route("studio"),
    async run(text, guard) {
      const command = studioCommand(text);
      if (!command) return null;
      try {
        const done = await studioAction(command, guard);
        return { step: { label: done.label, description: done.by ?? "The AR Engine's modeller, not the language model", results: done.results }, reply: done.reply, studio: done.card };
      } catch (err) {
        return { step: { label: "The AR Engine", description: errorText(err) }, reply: `I couldn't do that: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("planner"),
    async run(text, guard) {
      const command = plannerCommand(text);
      if (!command) return null;
      try {
        // A new note is linked to the ones it bears on, as /remember does.
        const done = await plannerAction(command, guard, async (note) => recallNotes(note, await memories()).map((n) => n.id));
        return done && { step: { label: done.label, description: done.by ?? "My planner, not the language model", results: done.results }, reply: done.reply, planner: done.card };
      } catch (err) {
        return { step: { label: "My planner", description: errorText(err) }, reply: `I couldn't do that: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("make"),
    async run(text, guard) {
      const note = deviceCommand(text);
      if (note?.kind === "write") {
        madeMovedOn(); // "Shall I create …?" is dropped, or a later yes would answer it
        const asked = askToUse(["Notepad"], text);
        if (asked) return asked;
        if (!note.exact) return null; // the language model writes it, then it is typed (chat/conversation)
        try {
          const done = await writeNote(note.what, guard);
          return { step: { label: done.label, description: "The words you quoted, not the language model" }, reply: done.reply };
        } catch (err) {
          return { step: { label: "Notepad", description: errorText(err) }, reply: `I couldn't write it: ${errorText(err)}` };
        }
      }
      const command = makeCommand(text);
      if (!command) return null;
      try {
        const done = await makeAction(command, guard); // null for code: the language model writes it, then it is saved
        if (done?.launch) return await openInItsApp({ ...done, launch: done.launch }, text, guard);
        // Not among my files, nor right in your Desktop or Documents: the search engine looks through the whole computer.
        if (done?.missing) {
          const { name, what, place } = done.missing;
          madeMovedOn(); // "it" is the one opened now, if one is
          const found = await lookOnPc({ query: name, ...(what ? { what } : {}), place, by: "name" }, text, guard, { open: true });
          // Found by its name alone, somewhere on this computer: opened for you to see, and run once you say so.
          return command.kind === "run" && lastShown() ? { ...found, reply: `${found.reply} Say run it and I will.` } : found;
        }
        if (done?.run) {
          const ran = await runAsked(done.run, guard);
          return { step: { label: ran.label, description: "My terminal, not the language model", results: ran.results }, reply: [done.reply, ran.reply].filter(Boolean).join(" ") };
        }
        return done && { step: { label: done.label, description: "My files, not the language model", results: done.results }, reply: done.reply };
      } catch (err) {
        return { step: { label: "My files", description: errorText(err) }, reply: `I couldn't do that: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("about"),
    async run(text) {
      const nature = natureReply(text);
      if (nature) return { step: { label: "What I am", description: "From the harness, not the language model" }, reply: nature };
      if (FEATURES.test(text)) return { step: { label: "My abilities", description: "From the harness, not the language model" }, reply: featuresReply };
      // Who made Arcanus, where it comes from and why it is called Arcanus: facts for SmolLM2 to phrase, from lore.md
      // in its own files (so editing that file changes the answer), or the built-in notes when the file is gone.
      if (ORIGIN.test(text)) {
        // One section, the one that answers: "why are you called Arcanus" reads "my name", anything else "my origin".
        const sections = await lore().catch((): Record<string, string> => ({}));
        const heading = loreSection(text);
        const told = sections[heading] ?? Object.values(sections)[0];
        if (told) return { step: { label: "Recalled my lore", description: ".arcanus/lore.md", results: [heading in sections ? heading : "the first section"] }, facts: [told] };
        const about = KNOWLEDGE.filter((k) => k.id === "creator" || k.id === "origin");
        return { step: { label: "Recalled from memory", results: about.map((k) => k.title) }, facts: about.map((k) => k.content) };
      }
      const notes = selfNotes(text);
      // "Do you work offline": what it can do, and whether it is online now.
      const live = /\b(?:online|offline|internet|connection|wi-?fi)\b/i.test(text) ? [connectionNote(online(), offlineMode())] : [];
      if (!notes.length && !live.length) return null;
      const step = { label: "Recalled from memory", results: [...notes.map((k) => k.title), ...(live.length ? [online() ? "online now" : offlineMode() ? "offline mode" : "offline now"] : [])] };
      // Who it is stays a fixed introduction. Anything else, including who made it, is written by SmolLM2.
      if (/\b(who are you|what are you|introduce yourself|about yourself)\b/i.test(text)) return { step, reply: introduction };
      return { step, facts: [...live, ...notes.map((k) => k.content)] };
    },
  },
  {
    ...route("connection"),
    // Not what the browser assumes (online() is only "a network is plugged in"): it reaches the internet now,
    // and says how it went, in words fixed here rather than the language model's.
    async run() {
      if (!online()) return { step: { label: "Offline", description: offlineMode() ? "Offline mode is on" : "This device has no network" }, reply: connectionNote(false, offlineMode()) };
      const t0 = performance.now();
      const why = await fetch("https://en.wikipedia.org/w/api.php?action=query&meta=siteinfo&format=json&origin=*", { cache: "no-store", signal: AbortSignal.timeout(6000) }).then(
        (res) => (res.ok ? "" : `it answered ${res.status}`),
        (err) => (err instanceof DOMException && err.name === "TimeoutError" ? "it took over 6 seconds" : "it couldn't be reached"),
      );
      const ms = Math.round(performance.now() - t0);
      if (why) return { step: { label: "No internet", description: `Tried wikipedia.org: ${why}` }, reply: `This device says it's on a network, but I couldn't reach the internet just now: ${why}. Until it answers, I can't search the web. Everything else, I still do here.` };
      return {
        step: { label: "Online", description: `Reached wikipedia.org in ${ms} ms, just now`, results: ["checked live"] },
        reply: `Yes. I just checked: I reached the internet from this device in ${ms} ms. So I can search the web, read pages and check what sites say against each other. My thinking, voice and memory stay on this device.`,
      };
    },
  },
  {
    ...route("time"),
    async run(text) {
      // ARC 1 reads the city ("time in New York"); a zone named for it is the answer's zone. A named IANA zone
      // ("Asia/Tokyo") needs no model.
      const named = text.match(/\b[A-Za-z]+\/[A-Za-z_]+(?:\/[A-Za-z_]+)?\b/)?.[0];
      const city = !named && /\b(?:in|at|for)\s+\p{L}/iu.test(text) ? await cityIn(text) : null;
      const zone = named ?? (city ? zoneFor(city) : null);
      const now = tellTime(text, new Date(), zone);
      const line = clockLine(text, now, zone ? now.zone.split("/").at(-1)!.replace(/_/g, " ") : "");
      if (!line) return null; // not about now after all: the chat answers
      return {
        step: { label: "Read the clock", description: city ? `ARC 1 read the city: ${city}` : "Answered without the language model", results: [now.zone] },
        reply: city && !zone ? `I don't have a time zone for ${city}. Here, ${line[0].toLowerCase()}${line.slice(1)}` : line,
      };
    },
  },
  {
    ...route("location"),
    async run(text) {
      // From this device's GPS, said as it is: a small model would garble coordinates and minutes. Arcanus runs here,
      // so "where are you" is the same place, and "how far is Toril" is the way from here.
      const show = /\bmaps?\b/i.test(text) ? openArtifact : showWork; // "show me Lagos on the map" asks for the map itself
      const ask = tripIn(text); // a follow-up ("how long will it take") reuses the trip asked before
      rememberTrip(ask);
      if (ask) setSubject(ask.to); // "how far is it", "what's the weather there" next is about it
      if (ask) {
        show(MAP);
        const reply = await showWay(ask);
        return { step: { label: "Drew the way", description: ask.from ? `${ask.from} → ${ask.to}` : `you → ${ask.to}` }, reply, map: cardFor(reply) };
      }
      // A place anywhere in the world: pinned on the map and said from the geocoder. No such place: the chat answers.
      const place = placeAsk(text);
      if (place) {
        setSubject(place.place);
        const reply = await showPlace(place.place);
        if (!reply) return null;
        show(MAP);
        return { step: { label: "Found the place", description: place.place }, reply, map: cardFor(reply) };
      }
      const self = /\b(?:where (?:in the world )?are you|your (?:current |live |exact |gps )?(?:location|position|coordinates|whereabouts)|what (?:city|town|country|place) are you in)\b/i.test(text);
      show(MAP); // the map shows where
      const line = await whereabouts(self);
      const fix = gps.state.fix;
      return {
        step: { label: "Read this device's location", description: fix?.manual ? "Pinned on the world map" : fix ? `GPS · ±${Math.round(fix.accuracy)} m · ${gps.state.status}` : `no fix · ${gps.state.status}`, results: fix ? [coordinates(fix)] : undefined },
        reply: line ?? noFixReason(),
        map: await hereCard(),
      };
    },
  },
  {
    ...route("text"),
    run(text) {
      const said = textAnswer(text);
      return said && { step: { label: "Counted the letters", description: "Answered without the language model", results: [said.result] }, reply: said.reply };
    },
  },
  {
    ...route("math"),
    run(text) {
      const expression = findExpression(text);
      if (!expression) return null;
      const result = calculate(expression);
      return {
        step: { label: "Calculated", description: "Answered without the language model", results: [`${expression} = ${result}`] },
        reply: result.startsWith("Error") ? result : `${expression} = ${result}`,
      };
    },
  },
  {
    ...route("artifact"),
    async run(text) {
      const command = artifactCommand(text);
      if (!command) return null;
      try {
        return await manageArtifact(command);
      } catch (err) {
        return { step: { label: "My artifacts", description: errorText(err) }, reply: `I couldn't do that with my artifacts: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("source"),
    async run(text) {
      const command = sourceCommand(text);
      if (!command) return null;
      try {
        const { label, reply, results } = await sourceAction(command);
        return { step: { label, description: "My own source code, not the language model", results }, reply };
      } catch (err) {
        return { step: { label: "My source", description: errorText(err) }, reply: `I couldn't do that with my source: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("files"),
    async run(text, guard) {
      const query = fileSearch(text);
      try {
        if (query) {
          const mine = await findInFiles(query, "Searched my files");
          // "Find the file named plan.md", "search my files for rent": yours may be this computer's. "Your files" are mine.
          if (mine.found || !/\b(?:my files|files? (?:named|called))\b/i.test(text)) return mine;
          return await lookOnPc({ query, place: "", by: /\bnamed|called\b/i.test(text) ? "name" : "both" }, text, guard, { otherwise: "It isn't in my own files." });
        }
        const one = foundCommand(text); // before pcSearch: "where is it", once found, is its folder, not another search
        if (one) return await openFoundAt(one, text, guard);
        const ask = pcSearch(text);
        return ask && (await lookOnPc(ask, text, guard));
      } catch (err) {
        return { step: { label: "This computer", description: errorText(err) }, reply: `I couldn't do that: ${errorText(err)}` };
      }
    },
  },
  {
    // Before device and web, so "run the backup script" is never an app or a site.
    ...route("script"),
    run: runScriptSkill,
  },
  {
    ...route("device"),
    async run(text, guard) {
      const steps = stepsIn(text);
      const command = steps ? steps[0] : deviceCommand(text);
      if (!command) return null;
      try {
        if (steps) {
          if (forBrowser(command)) return { step: { label: "One at a time", description: "My browser takes one command per message" }, reply: "In my browser I do one thing per message. Say the first step." };
          return await operateSteps(steps, text, guard);
        }
        if (forBrowser(command)) {
          const acted = await actOnPage(command, risky, guard);
          if (acted) return (usedBrowser(), acted);
        }
        const done = await operate(command, text, guard);
        if (done || command.kind !== "open") return done;
        // No app of that name. Surely one of this computer's: the search engine looks for its program. Otherwise it may
        // be talk ("start explaining"), so it is only kept for "find it".
        if (command.here || / browser$/i.test(command.app)) return await lookOnPc({ query: command.app, what: "app", place: "", by: "name" }, text, guard, { otherwise: `No app called ${command.app} is in your installed apps.` });
        noteSought({ query: command.app, what: "app" });
        return null;
      } catch (err) {
        return { step: { label: "This device", description: errorText(err) }, reply: `I couldn't do that on this computer: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("web"),
    async run(text, guard) {
      // "Open notepad", "can you open my calculator?": an installed app of exactly that name comes before a website, and
      // before ARC 1 reads it as a search. A site Arcanus knows ("open youtube") never does: an app installed from it (a
      // browser's web app) would leave Arcanus's browser.
      const named = deviceCommand(text);
      if (named?.kind === "open" && !/[./:]/.test(named.app) && !isSite(named.app)) {
        const opened = await openInstalled(named.app, true, text, guard);
        if (opened) return opened;
      }
      // A plain command names the tool. Otherwise ARC 1 chooses among open, search, and read. SmolLM2 only writes
      // the answer from what the tool returned.
      const fallback = commandTool(text);
      const offered = fallback ? WEB_TOOLS.filter((tool) => tool.name === fallback.name) : WEB_TOOLS;
      const arc = await chooseTool(text, offered, fallback ? { [fallback.name]: 1 } : undefined);
      guard();
      const call = mergeCall(arc, fallback) ?? { name: "search_web" as const, arguments: { query: text.replace(ASK_WEB, "").trim() || text } };
      const by = arc?.name === call.name ? "ARC 1" : "the command";
      if (call.name === "search_web") setSubject(call.arguments.query); // "who founded it" next searches it again
      // Offline, a web search becomes a search of my own files: the search engine's other half, always there.
      if (call.name === "search_web" && !online()) {
        const query = call.arguments.query?.trim() || text;
        const found = await findInFiles(query, "Offline, so I searched my files");
        if (found.found) return { step: found.step, reply: `I'm offline, so I searched my files instead. ${found.reply}` };
        return { step: found.step, reply: connectionNote(false, offlineMode()) }; // said as it is: the language model may not be here yet
      }
      try {
        if (call.name === "open_browser" && call.sites && call.sites.length > 1) return await openSites(call.sites, by, text, guard);
        if (call.name === "open_browser") {
          // "Pull up notepad": an app too, by the name ARC 1 or the command read.
          const site = call.arguments.site ?? "";
          const app = named?.kind !== "open" && !call.arguments.query && site && !/[./:]/.test(site) && !isSite(site) ? await openInstalled(site, true, text, guard) : null;
          if (app) return app;
          const target = browserUrl(site, call.arguments.query ?? "");
          // Words that name no site are a web search, never a search engine's results page (those answer an automated
          // browser with a CAPTCHA): made by the relay, and shown in the search engine like any search.
          if (target.startsWith(WEB_SEARCH)) {
            const words = target.slice(WEB_SEARCH.length);
            const [found, video] = await Promise.all([search(words, { rich: true }), videoFor(words)]);
            if (video) return played(video, by, words);
            if (found.check && (await showCheck(found.check, text))) return { step: { label: "Waiting for you", description: `${by} · the search engine asked for a person` }, reply: checkLine(found.check) };
            return {
              step: { label: `Searched ${found.engine || "the web"}`, description: `${by} · ${words}`, results: found.results.slice(0, 4).map((r) => r.title) },
              reply: found.results.length || found.brief ? `I searched ${found.engine} for "${words}". The search engine shows what it found.` : `I searched the web for "${words}" and found nothing.`,
              link: found.results[0],
              sources: found.results,
              open: openFirst(found.results[0]),
            };
          }
          // YouTube's own results are a page of links to press: the first video is what was asked for, so it plays.
          const words = youtubeSearch(target);
          const video = words || videoId(target) ? await findVideo(target) : undefined;
          if (video) return played(video, by, words || target);
          // In Arcanus's own browser: the live one, a real browser shown in the search engine, which you and I can
          // both click and type in. Where that can't start, the page's text in the reader, and the reason said.
          const page = await browse(target, { open: true });
          if (challenge(page)) return wantsPerson(page, null);
          if (!page.live) {
            const why = liveProblem() || "it isn't available here";
            return {
              step: { label: "Opened as text", description: `${by} · my live browser couldn't open it: ${why}`, results: [page.url] },
              reply: `I couldn't open ${page.title || page.url} in my live browser (${why.replace(/\.$/, "")}), so the search engine shows its text instead. Press ↗ beside it to open it in your own browser.`,
              link: linkTo(page),
            };
          }
          usedBrowser();
          return {
            step: { label: "Opened in my browser", description: `${by} · open_browser · live`, results: [page.url] },
            reply: `Opened ${page.title || page.url} in my browser. You can click and type in it, or tell me what to click, type or scroll.`,
            link: linkTo(page),
          };
        }
        if (call.name === "read_page" && call.arguments.url) {
          const page = await browse(call.arguments.url);
          // A check in front of the page is not the page: the model never reads it as one.
          if (challenge(page)) return wantsPerson(page, text);
          return {
            step: { label: "Read a web page", description: `${by} · read_page`, results: [page.title] },
            facts: [plainText(page.text)],
            source: `The web page "${page.title}" (${page.url})`,
            link: linkTo(page),
          };
        }
        const query = call.arguments.query?.trim() || text;
        const [{ results, engine, brief, check }, video] = await Promise.all([search(query, { rich: true }), videoFor(query)]);
        if (video) return played(video, by, query);
        if (check && (await showCheck(check, text))) return { step: { label: "Waiting for you", description: `${by} · the search engine asked for a person` }, reply: checkLine(check) };
        if (!brief && !results.length) return { step: { label: "Searched the web", description: `${by} · ${query}` }, reply: `I searched the web for "${query}" and found nothing.` };
        // The first whose words say something: a snippet can start with a scrap of the page's menu ("spaces 31.").
        const best = results.slice(0, 4).find((r) => spokenLine(r.snippet).split(" ").length > 4) ?? results[0];
        const sources = best ? [best, ...results.filter((r) => r !== best)] : [];
        const top = sources.slice(0, 4);
        return {
          step: { label: `Searched ${engine}`, description: `${by} · ${query}`, results: top.map((r) => r.title) },
          facts: brief ? [brief] : top.map((r) => `${r.title}: ${r.snippet}`),
          source: `Web search results for "${query}"`,
          link: brief ? undefined : { ...top[0], snippet: "" }, // its words are the reply
          sources,
          open: openFirst(brief ? undefined : top[0]),
        };
      } catch (err) {
        // Offline, the reason is the connection.
        if (!online()) return { step: { label: "Offline", description: `The web needs a connection · ${errorText(err)}` }, reply: connectionNote(false, offlineMode()) };
        return { step: { label: "Web", description: errorText(err) }, reply: `I couldn't reach that: ${errorText(err)}` };
      }
    },
  },
  {
    ...route("tool"),
    claim(text) {
      if (/^connect mcp\s+https?:\/\//i.test(text)) return "mcp url";
      return matchTool(text) ? "a harness tool is named" : undefined;
    },
    async run(text, guard) {
      const url = text.match(/^connect mcp\s+(https?:\/\/\S+)/i)?.[1];
      if (url) {
        try {
          const names = await connectMcp(url);
          return {
            step: { label: "MCP", description: url, results: names },
            reply: names.length ? `Connected. Tools: ${names.join(", ")}.` : "Connected. That server listed no tools.",
          };
        } catch {
          return { step: { label: "MCP", description: url }, reply: "That server didn't connect." };
        }
      }
      const tools = listTools();
      const specs = tools.map((tool) => {
        const parameters = schemaParameters(tool.schema);
        return {
          name: tool.name,
          description: tool.description || tool.name,
          parameters: parameters.length ? parameters : [{ name: "input", type: "string", description: "The words from the message this tool should use", required: false }],
        };
      });
      // Nod finds MCP tools by search instead of listing every one, and ARC 1 also chooses worse from a long list. So
      // past SHORTLIST tools, Hippocampus offers the ones whose name and description share words with the message;
      // when none do, all of them.
      const named = specs.length > SHORTLIST ? recallNotes(text, specs.map((s) => ({ id: s.name, text: `${s.name.replace(/[_-]+/g, " ")}. ${s.description}`, spec: s })), SHORTLIST, "tools") : [];
      const arc = await chooseTool(text, named.length ? named.map((n) => n.spec) : specs);
      const tool = (arc && tools.find((item) => item.name === arc.name)) || matchTool(text);
      if (!tool) return null;
      const args = await argumentsFor(text, tool, arc);
      const read = Object.entries(args).map(([k, v]) => `${k} = ${String(v)}`);
      // An MCP tool runs on another server and can do anything it likes there. A yes covers that tool with those
      // arguments only, as Nod's trust check judges each action with its arguments: new arguments ask again.
      const call = `${tool.name} ${JSON.stringify(args)}`;
      if (tool.mcp && !allowedTools.has(call)) {
        const asked = `Run the ${tool.name} tool on ${new URL(tool.mcp).host}${read.length ? ` with ${read.join(", ")}` : ""}? I'll ask again if it needs different arguments.`;
        if (!window.confirm(asked)) return { step: { label: `Tool · ${tool.name}`, description: "You said no, so it did not run", kind: "tool" }, reply: `I didn't run ${tool.name}.` };
        allowedTools.add(call);
      }
      guard(); // the dialog may have stood open while you said stop
      const result = await callTool(tool.name, text, args);
      return {
        step: { label: `Tool · ${tool.name}`, description: arc?.name === tool.name ? "ARC 1 chose this tool" : tool.mcp ? `MCP ${tool.mcp}` : "Harness", results: read.length ? [`ARC 1 read: ${read.join(", ")}`] : undefined, kind: "tool", output: result.slice(0, 4000) },
        reply: result,
      };
    },
  },
];
