// Whether Arcanus may reach the internet, asked here by everything that would. Two things say no: this device has no
// network, or you switched Offline mode on (Settings, Offline), and then Arcanus keeps to this device even with a
// network there. No React and no other import, so the model workers and Node (model-store.check.ts) can read it too.
//
// What never leaves this computer or its own network is not the internet: Arcanus's own server, a page at
// localhost:3000, an Ollama on this machine. Those are reached in Offline mode as well (isLocal).

const KEY = "arcanus_offline_mode_v1";
let mode = false;
let leaving = new AbortController(); // aborted when Offline mode goes on: whatever is on its way out then stops
const told = new Set<() => void>();
const tell = () => told.forEach((fn) => fn());

function change(on: boolean) {
  if (on !== mode) {
    mode = on;
    if (on) leaving.abort(new Error(whyOffline()));
    else leaving = new AbortController();
  }
  tell();
}

// In a page only. Not `typeof window`: Next writes that as "object" in everything it builds for the browser, a worker
// too, where there is no window and every model would stop at this line.
if ("document" in globalThis) {
  const saved = () => {
    try {
      return localStorage.getItem(KEY) === "on";
    } catch {
      return mode; // storage blocked: the choice lasts this session
    }
  };
  mode = saved();
  window.addEventListener("online", tell);
  window.addEventListener("offline", tell);
  // Switched in another tab of Arcanus: this one follows, or it would go on reaching out.
  window.addEventListener("storage", (e) => {
    if (e.key === KEY || e.key === null) change(saved());
  });
} else if ("WorkerGlobalScope" in globalThis) {
  // A worker has no localStorage: the page tells it, as it starts and whenever that changes (tellWorker).
  globalThis.addEventListener("message", ({ data }: MessageEvent) => data?.type === "net" && change(data.offline === true));
}

/** Keep a worker that may reach out told of Offline mode. Call it before the worker is asked to load anything. Returns how to stop. */
export function tellWorker(worker: Worker) {
  const say = () => worker.postMessage({ type: "net", offline: mode });
  say();
  return watchNet(say);
}

/** Offline mode is on: you asked Arcanus to keep to this device. */
export const offlineMode = () => mode;

/** The internet may be reached now. `navigator.onLine` false is sure; true only says a network is there. */
export const online = () => !mode && globalThis.navigator?.onLine !== false;

export function setOfflineMode(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "on");
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the choice lasts this session */
  }
  change(on);
}

/** Told whenever `online()` or `offlineMode()` may have changed. */
export function watchNet(fn: () => void) {
  told.add(fn);
  return () => void told.delete(fn);
}

/** Run `fn` each time the internet comes back, or is allowed again. */
export function onReconnect(fn: () => void) {
  let was = online();
  return watchNet(() => {
    const now = online();
    if (now && !was) fn();
    was = now;
  });
}

const LOCAL = /^(?:localhost|127(?:\.\d+){3}|\[::1\]|10(?:\.\d+){3}|192\.168(?:\.\d+){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2})$/i;

/** `url` stays on this computer or its own network: Arcanus's own server, localhost, a private address, or no host at all. */
export function isLocal(url: string) {
  const here = globalThis.location?.href;
  if (!URL.canParse(url, here)) return false;
  const { protocol, origin, hostname } = new URL(url, here);
  if (!/^(?:https?|wss?):$/.test(protocol)) return true; // data:, blob:, file: and Arcanus's own disk:
  return origin === globalThis.location?.origin || LOCAL.test(hostname);
}

/** Why the internet can't be reached now, to be shown or said. */
export const whyOffline = () => (mode ? "Offline mode is on. Turn it off in Settings to use the internet." : "No connection to the internet.");

/** `fetch`, for an address that may be on the internet: refused in Offline mode, in words that can be shown, and stopped
 *  halfway if the mode goes on meanwhile. With no network it is still tried, and fails by itself: a download cut short
 *  keeps what came (model-store.ts). */
export function fetchOut(url: string, init?: RequestInit): Promise<Response> {
  if (isLocal(url)) return fetch(url, init);
  if (mode) return Promise.reject(new Error(whyOffline()));
  return fetch(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, leaving.signal]) : leaving.signal });
}

/** A map tile: from its server, and while offline the copy kept when that place was last looked at (public/sw.js). */
export async function mapTile(url: string): Promise<Response> {
  if (online()) return fetch(url);
  const kept = await globalThis.caches?.match(url, { ignoreVary: true });
  if (!kept) throw new Error(whyOffline());
  return kept;
}
