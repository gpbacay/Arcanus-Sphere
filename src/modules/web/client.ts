"use client";

// Arcanus's browser: tabs, each with its own history and the page or results in view. A page opens in the live browser
// (live.ts), a real one on this computer, and is read from what it shows; where that can't run, the relay
// (src/app/api/web) brings its text for the reader. Searches always go through the relay. The chat's web skill drives
// the same browser, so what Arcanus reads is what the search engine (an artifact) shows.
//
// Tabs, as Chrome has them: each is its own place with its own Back and Forward; a link that asks for a new tab (target
// =_blank, Ctrl or middle click) opens one next to the tab it came from; closing the one shown shows its neighbour. A
// tab costs a page in the live browser only once it shows a live page, and only the tab shown streams frames.
// `browser.state` is the tab shown, as the one browser was before there were tabs, so what read it still does.
import { challenge, type Page, type Result } from "@/shared/html";
import { openArtifact, showWork } from "@/shared/pane";
import { Store, errorText } from "@/shared/store";
import { closeLive, liveEvents, openLive, showLive, sweepLive } from "./live";
import { MAX_TABS, afterClose, opened, tabTitle, type Strip } from "./tabs";

/** The search engine's tab: its file in .arcanus/artifacts/. */
export const SEARCH = "search-engine.html";

/** `live`: the page is in the live browser, shown as it is; otherwise it is in the reader, as text. */
export type View = { kind: "page"; page: Page; live?: boolean } | { kind: "results"; query: string; results: Result[]; engine: string; brief?: string; /** A search engine's check for a person, to clear in the live browser. */ check?: string };

/** One tab. `live`: its page is (or is being opened) in the live browser. `seq`: the newest load, so an older one that
 *  finishes late doesn't replace it. */
type TabState = { id: string; view: View | null; loading: string; error: string; history: string[]; at: number; live: boolean; seq: number };

const tabs = new Map<string, TabState>();
let order: string[] = [];
let activeId = "";
/** The tab Arcanus opens its own pages in (the chat's "open" and "read"), so they never replace one of yours. */
let agentId = "";
let made = 0;
/** What the live browser says each tab is now: its address and title (it follows a page that changes them). */
const named = new Map<string, { url: string; title: string; loading: boolean }>();

function add(after?: string): TabState {
  const t: TabState = { id: `t${++made}`, view: null, loading: "", error: "", history: [], at: -1, live: false, seq: 0 };
  tabs.set(t.id, t);
  order = opened(order, t.id, after);
  return t;
}

export const browser = new Store({
  view: null as View | null,
  /** The address or search being loaded, if any. */
  loading: "",
  error: "",
  /** Addresses, and searches as "search:<words>". */
  history: [] as string[],
  at: -1,
  /** Every tab, in order, as the strip draws them; and the id of the one shown. The fields above are that tab's. */
  tabs: [] as Strip[],
  active: "",
});

function strip(t: TabState): Strip {
  const n = named.get(t.id);
  const page = t.view?.kind === "page" ? t.view.page : null;
  return {
    id: t.id,
    title: tabTitle({ loading: t.loading, live: t.live ? n?.title : "", page: page?.title, query: t.view?.kind === "results" ? t.view.query : "" }),
    url: (t.live ? n?.url : "") || page?.url || "",
    loading: !!t.loading || (t.live && !!n?.loading),
    live: t.live,
    blank: !t.view && !t.loading && !t.error && !t.history.length,
  };
}

let stripSig = "";
/** Bring `browser` up to date with the tab shown and the strip, and the live browser with which tab is shown. Only a
 *  change is published: every set reaches the artifact, and a set per live event would flood it. */
function touch() {
  const t = tabs.get(activeId)!;
  const list = order.map((id) => strip(tabs.get(id)!));
  const sig = list.map((s) => `${s.id}\t${s.title}\t${s.url}\t${s.loading}\t${s.live}\t${s.blank}`).join("\n");
  const now = browser.state;
  if (sig !== stripSig || now.active !== activeId || now.view !== t.view || now.loading !== t.loading || now.error !== t.error || now.history !== t.history || now.at !== t.at) {
    stripSig = sig;
    browser.set({ view: t.view, loading: t.loading, error: t.error, history: t.history, at: t.at, tabs: list, active: activeId });
  }
  showLive(t.live ? t.id : ""); // only a tab with a live page is streamed
}

function patch(t: TabState, fields: Partial<TabState>) {
  Object.assign(t, fields);
  touch();
}

const first = add();
activeId = first.id;
touch();

// What the live browser says: a tab's address and title, and a page that asks for a new tab.
liveEvents.nav = (tab, nav) => {
  named.set(tab, nav);
  if (tabs.has(tab)) touch();
};
liveEvents.open = (url, from) => newTab(url, { after: from });

/** "example.com/x" or "https://…" is an address; anything else is a search. file:<path> (a file of my source), disk:<path> (a file on This PC) and
 *  data:text/html,… (a page from my other files) are pages only the live browser opens: see openFile in workspace. */
export function toTarget(input: string): string {
  const text = input.trim();
  if (/^(?:search|file|disk):/.test(text) || /^https?:\/\/|^data:text\/html[;,]/i.test(text)) return text;
  // This computer and the network it is on (localhost:3001, 192.168.1.5:8080) answer plain http; the web, https.
  if (/^(?:localhost|127(?:\.\d+){3}|\[::1\]|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2})(:\d+)?(\/\S*)?$/i.test(text)) return `http://${text}`;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text)) return `https://${text}`;
  return `search:${text}`;
}

async function relay<T>(params: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/web?${params}`, { headers: { "x-arcanus": "web" } });
  } catch {
    throw new Error("No connection to the internet.");
  }
  const data = await res.json().catch(() => ({ error: `The browser relay answered ${res.status}.` }));
  if (!res.ok || data.error) throw new Error(data.error ?? `The browser relay answered ${res.status}.`);
  return data as T;
}

// A page read by the relay with less than this many characters of text is read again in the live browser: it is empty
// until its scripts run, or it is a page that says it wants a person. ponytail: fixed. Raise it if short real pages
// (a login, a one-line status) keep opening the heavy browser.
const THIN = 200;

/**
 * A page. Reading starts light, the way Cloudflare's Kitesurf does it: an agent that only wants the words rarely needs
 * a whole browser, and the relay's fetch is fast, draws nothing, and works with no Chromium installed. The live browser
 * (a real one, shown in the search engine) takes over when that comes back empty or as a challenge, and is where
 * "open" goes first, since you asked to see the page.
 */
async function fetchPage(t: TabState, url: string, light: boolean): Promise<View> {
  const web = /^https?:/i.test(url);
  let quick: Page | null = null;
  if (light && web) {
    quick = await relay<Page>(`url=${encodeURIComponent(url)}`).catch(() => null);
    if (quick && !challenge(quick) && quick.text.length >= THIN) return { kind: "page", page: quick };
  }
  await sweepLive();
  // Marked live before it is, so that the tab is streamed as its page loads, not after: the picture is there when the
  // page is. Undone if the live browser can't run here.
  patch(t, { live: true });
  const shown = await openLive(url, t.id).catch((err: unknown) => {
    patch(t, { live: false });
    throw err;
  });
  if (!shown && !web) throw new Error("A file opens only in my live browser: Arcanus at localhost, with a Chromium-based browser installed.");
  if (shown) return { kind: "page", page: shown, live: true };
  return { kind: "page", page: quick ?? (await relay<Page>(`url=${encodeURIComponent(url)}`)) };
}

async function load(t: TabState, target: string, light = false): Promise<View> {
  const mine = ++t.seq;
  patch(t, { loading: target, error: "" });
  try {
    const query = target.startsWith("search:") ? target.slice(7) : "";
    const view: View = query
      ? { kind: "results", query, ...(await relay<{ results: Result[]; engine: string; brief?: string; check?: string }>(`q=${encodeURIComponent(query)}`)) }
      : await fetchPage(t, target, light);
    if (mine === t.seq) patch(t, { view, loading: "", live: view.kind === "page" && !!view.live });
    return view;
  } catch (err) {
    // What was in the tab stays in it, and so does whether it was a live page.
    if (mine === t.seq) patch(t, { loading: "", error: errorText(err), live: t.view?.kind === "page" && !!t.view.live });
    throw err;
  }
}

/** Open `target` in `t`, as a new history entry. */
function visit(t: TabState, target: string, light: boolean) {
  patch(t, { history: [...t.history.slice(0, t.at + 1), target], at: t.at + 1 });
  return load(t, target, light);
}

const here = () => tabs.get(activeId)!;
const blank = (t: TabState) => !t.view && !t.loading && !t.history.length;

/** The tab Arcanus opens its own pages in. The tab shown if nothing is open in it, else one of its own. */
function agentTab(): TabState {
  let t = tabs.get(agentId);
  if (!t) {
    t = blank(here()) || order.length >= MAX_TABS ? here() : add();
    agentId = t.id;
  }
  if (activeId !== t.id) {
    activeId = t.id;
    touch();
  }
  return t;
}

/**
 * Open an address or a search as a new history entry, and show the search engine. In the tab shown, unless `tab` is
 * "agent": Arcanus's own tab, which the chat uses so what it opens or reads never replaces a page of yours. `light`:
 * read it with the relay first (see `fetchPage`), for when what is wanted is its words. Stepping back or reloading
 * opens the live browser. `aside`: Arcanus looks it up to answer you, so it doesn't take the chat off the screen.
 */
export function go(input: string, { light = false, tab = "same", aside = false }: { light?: boolean; tab?: "same" | "agent"; aside?: boolean } = {}): Promise<View> {
  const t = tab === "agent" ? agentTab() : here();
  (aside ? showWork : openArtifact)(SEARCH);
  return visit(t, toTarget(input), light);
}

export function step(delta: -1 | 1) {
  const t = here();
  if (!t.history[t.at + delta]) return;
  patch(t, { at: t.at + delta });
  load(t, t.history[t.at], false).catch(() => undefined);
}

export const reload = () => {
  const t = here();
  if (t.history[t.at]) load(t, t.history[t.at]).catch(() => undefined);
};

/** Show what the shown tab holds no longer: its results or page (a search with nothing to open on the web). */
export const clearView = () => patch(here(), { view: null, error: "", loading: "" });

// —— Tabs ——

/** A new tab, shown, with `address` open in it when there is one. `after`: the tab it came from, which it goes next to
 *  (else it goes last). `background`: not shown. */
export function newTab(address = "", { after, background = false }: { after?: string; background?: boolean } = {}) {
  if (order.length >= MAX_TABS) return patch(here(), { error: `${MAX_TABS} tabs are open. Close one to open another.` });
  const t = add(after);
  if (!background) activeId = t.id;
  touch();
  if (address.trim()) void visit(t, toTarget(address), false).catch(() => undefined);
}

/** Show `url` in the search engine: in the tab that has it, else in the one shown if it is empty, else in a new one. */
export function openLink(url: string) {
  openArtifact(SEARCH);
  const has = browser.state.tabs.find((t) => t.url === url);
  if (has) pickTab(has.id);
  else if (blank(here())) void go(url).catch(() => undefined); // why it didn't open is said in its tab
  else newTab(url);
}

/** Close a tab, with its page in the live browser. The one shown after it is its neighbour, as in Chrome; the last tab
 *  is never closed, it is replaced by a new one. */
export function closeTab(id: string) {
  const t = tabs.get(id);
  if (!t) return;
  const left = afterClose(order, id, activeId);
  order = left.order;
  activeId = left.active;
  tabs.delete(id);
  named.delete(id);
  t.seq++; // a page still loading in it is not wanted any more
  void closeLive(id);
  if (agentId === id) agentId = "";
  if (!order.length) activeId = add().id;
  touch();
}

/** Show a tab. */
export function pickTab(id: string) {
  if (!tabs.has(id) || id === activeId) return;
  activeId = id;
  touch();
}

/**
 * Open several addresses at once, each in a tab of its own: the first in Arcanus's own tab, the others in new tabs
 * beside it, all loading together. The first is shown. Resolves with what each tab opened, or why it didn't; an address
 * past the tab limit isn't opened, and says so.
 */
export function openMany(inputs: string[]): Promise<PromiseSettledResult<View>[]> {
  const first = agentTab();
  const into = [first];
  for (let i = 1; i < inputs.length && order.length < MAX_TABS; i++) into.push(add(into[i - 1].id));
  touch();
  openArtifact(SEARCH);
  return Promise.allSettled(
    inputs.map((input, i) => (into[i] ? visit(into[i], toTarget(input), false) : Promise.reject(new Error(`${MAX_TABS} tabs are open, so it wasn't opened.`)))),
  );
}

/** Read a page in Arcanus's browser: its words (light first), or `open`ed to be seen (the live browser first). In
 *  Arcanus's own tab. `live`: it is in the live browser; otherwise it is text in the reader (liveProblem says why). */
export async function browse(url: string, { open = false } = {}): Promise<Page & { live: boolean }> {
  const view = await go(url, { light: !open, tab: "agent", aside: !open });
  if (view.kind !== "page") throw new Error("That address didn't open a page.");
  return { ...view.page, live: !!view.live };
}

/** The tab shown holds a page in the live browser: Arcanus's clicks and typing (act.ts) can go there. */
export const liveShown = () => !!tabs.get(activeId)?.live;

/** Search the web in Arcanus's browser. `brief` is the page text free-search read, when it ran. */
export async function search(query: string) {
  const view = await go(`search:${query}`, { tab: "agent", aside: true });
  return view.kind === "results" ? view : { results: [] as Result[], engine: "", query, brief: undefined as string | undefined, check: undefined as string | undefined };
}
