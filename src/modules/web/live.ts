"use client";

// The live side of Arcanus's browser: a real browser on this computer (src/pages/api/browser.ts), shown frame by
// frame in the search engine and driven by your mouse and keys. Where it can't run (Arcanus opened from another
// device off this computer's network, or no Chromium-based browser installed) pages fall back to the reader (client.ts).
//
// Tabs: the live browser has one page for each tab that has shown a live page (client.ts names them). `live` is the
// tab shown: its newest frame, address, title and history. What a call acts on is that tab, unless it names another.
import type { Page } from "@/shared/html";
import { Store } from "@/shared/store";

export const live = new Store({
  /** The newest frame of the tab shown, a JPEG as base64. */
  frame: "",
  url: "",
  title: "",
  back: false,
  forward: false,
  loading: false,
});

/** What the live browser tells the web client: any tab's address and title (it names its tab by them), and a page
 *  asking for a new tab (a link with target=_blank, Ctrl or middle click, window.open). Set by client.ts. */
export const liveEvents: {
  nav?: (tab: string, nav: { url: string; title: string; loading: boolean }) => void;
  open?: (url: string, from: string) => void;
} = {};

const HEADERS = { "x-arcanus": "browser", "content-type": "application/json" };
/**
 * Until when the live browser is not tried, and why. Arcanus opened from outside its network can never use it, so that
 * is for good. A browser that failed to start may start next time (it was busy, or closing), so after a failure it is
 * tried again RETRY_MS later. It used to be given up on for good, and every page after one failed start came up as
 * text in the reader until Arcanus was reloaded.
 */
let blockedUntil = 0;
let problem = "";
const RETRY_MS = 15_000;
const usable = () => Date.now() >= blockedUntil;
/** Why the last page couldn't open in the live browser, or "". */
export const liveProblem = () => problem;
/** The tab shown: what a call acts on, and which tab's frames are drawn. */
let shown = "";

const GLOBAL = new Set(["resize", "keep"]);

async function post<T>(body: Record<string, unknown>): Promise<T> {
  const sent = GLOBAL.has(String(body.action)) || "tab" in body ? body : { ...body, tab: shown };
  const res = await fetch("/api/browser", { method: "POST", headers: HEADERS, body: JSON.stringify(sent) });
  const data = await res.json().catch(() => ({ error: `The browser answered ${res.status}.` }));
  if (data.unavailable) [blockedUntil, problem] = [res.status === 403 ? Infinity : Date.now() + RETRY_MS, String(data.error ?? "")];
  else if (res.ok && body.action === "go") problem = "";
  if (!res.ok || data.error) throw Object.assign(new Error(data.error ?? `The browser answered ${res.status}.`), { unavailable: !!data.unavailable });
  return data as T;
}

/** Open an address in a tab of the live browser and read it once loaded. Null when the live browser can't run here. */
export async function openLive(url: string, tab: string): Promise<Page | null> {
  if (!usable()) return null;
  try {
    const page = await post<Page>({ action: "go", url, tab });
    // The tab shown is told again: if the browser was started anew since (it closed, or Arcanus restarted), its page
    // is a new one that knows nothing of being shown.
    if (tab === shown) void post({ action: "activate", tab }).catch(() => undefined);
    return page;
  } catch (err) {
    if ((err as { unavailable?: boolean }).unavailable) return null;
    throw err;
  }
}

/**
 * Show a tab of the live browser ("" for none: a tab that is results or a reader page, where no frames are needed).
 * The frame on screen is cleared first, so a tab never shows another's last picture while its own comes.
 */
export function showLive(tab: string) {
  if (tab === shown) return;
  shown = tab;
  live.set({ frame: "", url: "", title: "", back: false, forward: false, loading: false });
  if (usable()) void post({ action: "activate", tab }).catch(() => undefined);
}

/** Close a tab's page. */
export const closeLive = (tab: string) => (usable() ? post({ action: "close", tab }).catch(() => undefined) : Promise.resolve());

let sweeping: Promise<void> | null = null;
/** Close every page the browser still has from before Arcanus was loaded (the tabs are named again from the start).
 *  Once, and every caller waits for it: tabs opened together must not have their pages swept as they are made. */
export function sweepLive() {
  if (!usable()) return Promise.resolve();
  return (sweeping ??= post({ action: "keep", tabs: [] }).then(() => undefined, () => undefined));
}

/** Where on the shown tab's page the thing `target` names is, scrolled into view; `role`: link, button or field. With
 *  no target, the field to type in. Null when nothing there has that name. */
export const locateLive = (target: string, role = "") =>
  post<{ found: { x: number; y: number; label: string; field: boolean; width: number; height: number } | null }>({ action: "locate", target, role }).then((r) => r.found);

/** A tab's page as it is now, its text as shown. Without a tab, the one shown. */
export const readLive = (tab?: string) => post<Page>({ action: "read", ...(tab ? { tab } : {}) });
export const liveNav = (action: "back" | "forward" | "reload") => post({ action }).catch(() => undefined);
let size = { width: 1024, height: 700 }; // the server's own default, until the search engine says how big it is
/** How big the page is drawn, in its own pixels: where the middle of it is, and how far a screen scrolls. */
export const liveSize = () => size;
export const liveResize = (width: number, height: number, dpr: number) => ((size = { width, height }), post({ action: "resize", width, height, dpr }).catch(() => undefined));
/** One mouse, key or text event, as the server takes it, for the tab shown. */
export const liveInput = (event: Record<string, unknown>) => post(event).catch(() => undefined);

// —— Watching: one stream from the server, shared by everything that shows the browser ——
let watchers = 0;
let stop: AbortController | null = null;

async function stream(signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      const res = await fetch("/api/browser", { headers: HEADERS, signal });
      if (!res.ok || !res.body) return; // not on this computer: nothing to watch
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";
        for (const raw of events) {
          const { event, tab, ...data } = JSON.parse(raw.replace(/^data: /, ""));
          if (event === "frame") {
            if (tab === shown) live.set({ frame: data.data }); // a late frame of the tab left is not this tab's
          } else if (event === "nav") {
            if (tab === shown) live.set({ url: data.url, title: data.title, back: data.back, forward: data.forward, loading: data.loading });
            liveEvents.nav?.(tab, data);
          } else if (event === "open" && typeof data.url === "string") liveEvents.open?.(data.url, tab);
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    await new Promise((r) => setTimeout(r, 1500)); // the server restarted: watch again
  }
}

/** Watch the live browser while something shows it. Returns the way to stop. */
export function watchLive() {
  if (watchers++ === 0) {
    stop = new AbortController();
    void stream(stop.signal);
  }
  return () => {
    if (--watchers === 0) stop?.abort();
  };
}
