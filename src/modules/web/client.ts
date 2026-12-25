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
//
// A search you ask for brings more than links (`media`): the videos for it, the song it names, the encyclopedia's page.
// One for something to watch or hear plays its first video by itself (Player.tsx), and so does a YouTube address, which
// is shown as such a results page: YouTube's own is empty without its scripts.
import { challenge, type Page, type Result } from "@/shared/html";
import { Lru } from "@/shared/lru";
import { videoId, wantsVideo, youtubeSearch, type Media, type Video } from "@/shared/media";
import { isLocal, offlineMode, online, watchNet, whyOffline } from "@/shared/net";
import { openArtifact, showWork } from "@/shared/pane";
import { Store, errorText } from "@/shared/store";
import { closeLive, liveEvents, openLive, showLive, sweepLive } from "./live";
import { play, stopVideo } from "./Player";
import { MAX_TABS, afterClose, opened, tabTitle, type Strip } from "./tabs";

/** The search engine's tab: its file in .arcanus/artifacts/. */
export const SEARCH = "search-engine.html";

/** What was found for a search. `engine`: who found it, "" while the links are still on their way. `media`: undefined until
 *  it is asked for and here. `lead`: the search is for its first video, which heads the page. */
type Results = { kind: "results"; query: string; results: Result[]; engine: string; brief?: string; /** A search engine's check for a person, to clear in the live browser. */ check?: string; media?: Media; lead?: boolean; images?: Result[] };
/** `live`: the page is in the live browser, shown as it is; otherwise it is in the reader, as text. */
export type View = { kind: "page"; page: Page; live?: boolean } | Results;
/** How a target is opened. `light`: see fetchPage. `rich`: a search brings its `media` too. `play`: its video starts. */
type How = { light?: boolean; rich?: boolean; play?: boolean };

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
  if (!online()) throw new Error(whyOffline());
  let res: Response;
  try {
    res = await fetch(`/api/web?${params}`, { headers: { "x-arcanus": "web" } });
  } catch {
    throw new Error(whyOffline());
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
  if (!online() && !isLocal(url)) throw new Error(whyOffline()); // localhost and your own network still open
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

type Found = Pick<Results, "results" | "engine" | "brief" | "check">;
const searchWeb = (query: string) => relay<Found>(`q=${encodeURIComponent(query)}`);

/** The videos seen so far, by id: what may be played, and what it is called. */
const videos = new Map<string, Video>();
/** The pictures of what was found: the only ones the search engine may ask for (`picture`), so a page can't use one to
 *  send words out. ponytail: both grow with every search until Arcanus is reloaded. */
const pictures = new Set<string>();
const icon = (url: string) => (URL.canParse(url) ? `https://${new URL(url).host}/favicon.ico` : "");

function seen(results: Result[], media?: Media) {
  for (const r of results) for (const p of [r.image, r.cover, icon(r.url)]) if (p) pictures.add(p);
  for (const v of media?.videos ?? []) videos.set(v.id, v);
  for (const p of [...(media?.videos ?? []).map((v) => v.image), media?.song?.cover, media?.song?.photo, media?.about?.image, media?.about && icon(media.about.url)]) if (p) pictures.add(p);
}

const asked = new Lru<string, Promise<Media>>(20);
/** What a search shows besides links. Asked once for the same words, so the chat and the page share one answer. */
function mediaFor(query: string): Promise<Media> {
  const key = query.trim().toLowerCase();
  let media = asked.get(key);
  if (!media) {
    media = relay<Media>(`media=${encodeURIComponent(query)}`).then((m) => (seen([], m), m));
    media.catch(() => asked.delete(key)); // offline, say: asked again next time
    asked.set(key, media);
  }
  return media;
}
const leads = (query: string, media: Media) => !!media.videos.length && (!!media.song || wantsVideo(query));

// ponytail: a second for the videos to arrive with the links; later ones move the links down the page as they come.
const TOGETHER = 1000;

async function load(t: TabState, target: string, how: How = {}): Promise<View> {
  const mine = ++t.seq;
  const current = () => mine === t.seq;
  const start = (media?: Media) => how.play && t.id === activeId && media?.videos[0] && play(media.videos[0]);
  /** Add to the results shown, if they are still these. */
  const add = (more: Partial<Results>) => current() && t.view?.kind === "results" && patch(t, { view: { ...t.view, ...more } });
  patch(t, { loading: target, error: "" });
  try {
    const query = target.startsWith("search:") ? target.slice(7) : "";
    let view: View | null = null;
    if (query) {
      const rich = how.rich ? mediaFor(query).catch((): Media => ({ videos: [] })) : undefined;
      const found = await searchWeb(query);
      seen(found.results);
      const media = await Promise.race([rich, new Promise<undefined>((done) => setTimeout(done, rich ? TOGETHER : 0))]);
      const lead = !!media && leads(query, media);
      view = { kind: "results", query, ...found, media, lead };
      if (lead) start(media);
      else if (rich && !media)
        void rich.then((late) => {
          add({ media: late, lead: leads(query, late) });
          if (current() && leads(query, late)) start(late);
        });
    } else if (videoId(target) || youtubeSearch(target)) {
      view = await watchPage(target);
      if (view) {
        const { query: words, media } = view as Results;
        start(media);
        // Its video needn't wait for the links to the rest of the web.
        void searchWeb(words).then((found) => (seen(found.results), add(found)), () => add({ engine: "YouTube" }));
      }
    }
    view ??= await fetchPage(t, target, !!how.light);
    if (current()) patch(t, { view, loading: "", live: view.kind === "page" && !!view.live });
    return view;
  } catch (err) {
    // What was in the tab stays in it, and so does whether it was a live page.
    if (mine === t.seq) patch(t, { loading: "", error: errorText(err), live: t.view?.kind === "page" && !!t.view.live });
    throw err;
  }
}

/** A YouTube address as a results page headed by its video: the one it is of, or the first for the words it searches.
 *  Null when YouTube can't be read: the address then opens as any other. */
async function watchPage(target: string): Promise<Results | null> {
  try {
    const id = videoId(target);
    let video = videos.get(id);
    if (id && !video) {
      const { title, channel } = await relay<{ title: string; channel: string }>(`video=${id}`);
      video = { id, title, channel, length: "", views: "", age: "", image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` };
    }
    const query = video?.title || youtubeSearch(target);
    const found = await mediaFor(query).catch((err) => (video ? { videos: [] } : Promise.reject(err)) as Promise<Media>);
    const media = video ? { ...found, videos: [video, ...found.videos.filter((v) => v.id !== id)] } : found;
    if (!media.videos.length) return null;
    seen([], media);
    return { kind: "results", query, results: [], engine: "", media, lead: true };
  } catch {
    return null;
  }
}

/** Open `target` in `t`, as a new history entry. */
function visit(t: TabState, target: string, how: How) {
  patch(t, { history: [...t.history.slice(0, t.at + 1), target], at: t.at + 1 });
  return load(t, target, how);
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
 * opens the live browser. `aside`: Arcanus looks it up to answer you, so it doesn't take the chat off the screen; nothing
 * plays, and the question goes to no one but the search engines unless it is `rich`. `behind`: nothing on the screen
 * moves for it at all: an agent looks it up while you are elsewhere.
 */
export function go(input: string, { light = false, tab = "same", behind = false, aside = behind, rich = !aside }: { light?: boolean; tab?: "same" | "agent"; behind?: boolean; aside?: boolean; rich?: boolean } = {}): Promise<View> {
  const t = tab === "agent" ? agentTab() : here();
  if (!behind) (aside ? showWork : openArtifact)(SEARCH);
  return visit(t, toTarget(input), { light, rich, play: !aside });
}

export function step(delta: -1 | 1) {
  const t = here();
  if (!t.history[t.at + delta]) return;
  patch(t, { at: t.at + delta });
  load(t, t.history[t.at], { rich: true }).catch(() => undefined); // back on a page, not asking for its video again
}

export const reload = () => {
  const t = here();
  if (t.history[t.at]) load(t, t.history[t.at], { rich: true }).catch(() => undefined);
};

/** Show what the shown tab holds no longer: its results or page (a search with nothing to open on the web). */
export const clearView = () => patch(here(), { view: null, error: "", loading: "" });

/** Arcanus's own tab, shown with nothing in it: what it finds on this computer is drawn there, over no page of yours. */
export function emptyTab() {
  const t = agentTab();
  t.seq++; // what was still loading there isn't wanted any more
  patch(t, { view: null, error: "", loading: "", live: false });
}

// Offline mode switched on: what is already open stops reaching out too. A live page is a real browser's, which goes on
// loading by itself, so it is closed; its tab keeps the address, and Reload opens it again.
if (typeof window !== "undefined")
  watchNet(() => {
    if (!offlineMode()) return;
    stopVideo();
    for (const t of tabs.values()) {
      const at = named.get(t.id)?.url || (t.view?.kind === "page" ? t.view.page.url : t.loading);
      if (!t.live || (at && isLocal(at))) continue;
      t.seq++;
      void closeLive(t.id);
      patch(t, { view: null, live: false, loading: "", error: whyOffline() });
    }
  });

// —— Tabs ——

/** A new tab, shown, with `address` open in it when there is one. `after`: the tab it came from, which it goes next to
 *  (else it goes last). `background`: not shown. */
export function newTab(address = "", { after, background = false }: { after?: string; background?: boolean } = {}) {
  if (order.length >= MAX_TABS) return patch(here(), { error: `${MAX_TABS} tabs are open. Close one to open another.` });
  const t = add(after);
  if (!background) activeId = t.id;
  touch();
  if (address.trim()) void visit(t, toTarget(address), { rich: true, play: !background }).catch(() => undefined);
}

/** Show `url` in the search engine: in the tab that has it, else in the one shown if it is empty, else in a new one. A
 *  video already on a results page plays there. */
export function openLink(url: string) {
  openArtifact(SEARCH);
  const id = videoId(url);
  const on = id && [...tabs.values()].find((t) => t.view?.kind === "results" && t.view.lead && t.view.media?.videos.some((v) => v.id === id));
  if (on) {
    pickTab(on.id);
    return playVideo(id);
  }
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
    inputs.map((input, i) => (into[i] ? visit(into[i], toTarget(input), { rich: true }) : Promise.reject(new Error(`${MAX_TABS} tabs are open, so it wasn't opened.`)))),
  );
}

/** Read a page in Arcanus's browser: its words (light first), or `open`ed to be seen (the live browser first). In
 *  Arcanus's own tab. `live`: it is in the live browser; otherwise it is text in the reader (liveProblem says why). */
export async function browse(url: string, { open = false, behind = false } = {}): Promise<Page & { live: boolean }> {
  const view = await go(url, { light: !open, tab: "agent", aside: !open, behind });
  if (view.kind !== "page") throw new Error("That address didn't open a page.");
  return { ...view.page, live: !!view.live };
}

/** The tab shown holds a page in the live browser: Arcanus's clicks and typing (act.ts) can go there. */
export const liveShown = () => !!tabs.get(activeId)?.live;

/** Play a video that was found. */
export function playVideo(id: string) {
  const video = videos.get(id);
  if (video && !online()) return patch(here(), { error: whyOffline() });
  if (video) play(video);
}

/** The video a message asks for ("go to youtube and search asmr", "play halo by beyoncé"), found and shown on its
 *  results page in Arcanus's own tab, but not started: the reply does that, if you are there to see it. */
export async function findVideo(target: string): Promise<Video | undefined> {
  const found = await watchPage(target); // asked first: when YouTube can't be read, no tab is changed for it
  if (found) await go(target, { tab: "agent", aside: true });
  return found?.media?.videos[0];
}

/** The video `query` is a search for, if it is one for something to watch or hear. */
export const videoFor = (query: string): Promise<Video | undefined> =>
  mediaFor(query).then((media) => (leads(query, media) ? media.videos[0] : undefined), () => undefined);

/** Fetch more for the results shown, which weren't asked for with them: videos and what the search is about, or pictures. */
export async function searchMore(what: "media" | "images") {
  const t = here();
  const view = t.view;
  if (view?.kind !== "results" || view[what]) return;
  const more: Partial<Results> =
    what === "media"
      ? { media: await mediaFor(view.query).catch((): Media => ({ videos: [] })) }
      : { images: await relay<{ results: Result[] }>(`images=${encodeURIComponent(view.query)}`).then((r) => r.results, () => []) };
  seen(more.images ?? []);
  if (t.view?.kind === "results" && t.view.query === view.query) patch(t, { view: { ...t.view, ...more } });
}

/** A picture of something that was found, for the search engine: sealed, it can load none itself. */
export async function picture(url: string): Promise<Blob> {
  if (!pictures.has(url)) throw new Error("That picture isn't in what was found.");
  if (!online()) throw new Error(whyOffline());
  const res = await fetch(`/api/web?picture=${encodeURIComponent(url)}`, { headers: { "x-arcanus": "web" } });
  if (!res.ok) throw new Error(`The picture didn't come (${res.status}).`);
  return res.blob();
}

/** Search the web in Arcanus's browser. `brief` is the page text free-search read, when it ran. `rich`: you asked for this
 *  search, so its page shows all it can. */
export async function search(query: string, { rich = false, behind = false } = {}) {
  const view = await go(`search:${query}`, { tab: "agent", aside: true, rich, behind });
  return view.kind === "results" ? view : { results: [] as Result[], engine: "", query, brief: undefined as string | undefined, check: undefined as string | undefined };
}
