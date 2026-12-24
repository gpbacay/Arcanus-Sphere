// Arcanus offline-first service worker.
// - The whole app is kept on the first visit, not only what was opened: /offline.json lists every file of the build
//   (scripts/offline-files.mjs). The page itself is replaced last, once every file it needs is here, so a new deploy
//   cut short by the network leaves the version before it whole.
// - Pages: from the network, so a new deploy shows on the next visit; the kept copy when there is no network, when it
//   takes over SLOW, or when the server answers that it is down.
// - Same-origin assets (hashed Next.js chunks, fonts, ARC 1 weights, the ONNX Runtime files in /ort/<version>/):
//   cache first. They are versioned by URL, or by their print in /offline.json, so a kept copy never stays stale.
// - Files that change under the same URL (the orb's shape) go network first, like pages, so a new deploy shows at once.
// - Model files pass straight through, from Hugging Face or from /models/ here: Transformers.js
//   ("transformers-cache") and the Paradee voice worker ("paradee-v1.2") already keep them in Cache Storage and read
//   that before the network. Caching them here too would store ~250 MB twice.
const CACHE = "arcanus-v2"; // v2: the runtime moved from jsDelivr to /ort/, so the old CDN copies are dropped
const LIST = "/offline.json";
const PAGES = ["/", "/login", "/signup", "/ar"];
const SLOW = 4000; // ms: a network that is there but doesn't answer (a train, a hotel's Wi-Fi) is no network
const STALL = 30_000; // ms with no answer: the download is dropped, or everyone who asks for that file waits on it for good
const DOWN = 10_000; // ms a server that failed isn't asked again for a file that is kept
const AT_ONCE = 6; // files fetched together
// Map tiles you have looked at (streets, satellite and the 3D buildings), so those places still show offline. Not "arcanus-": a new deploy keeps them.
// ponytail: kept until the browser clears site data, never refreshed or capped. Expire them if the cache grows too big.
const TILES = "map-tiles-v1";
const isTile = (href) => ["tile.openstreetmap.org", "server.arcgisonline.com", "tiles.openfreemap.org"].includes(new URL(href).hostname);
const UNVERSIONED = new Set(["/orb.glb", "/artifacts/sphere.html", "/artifacts/graph-of-thought.html", "/artifacts/search-engine.html", "/artifacts/world-map.html", "/artifacts/planner-engine.html", "/geo/routes.json"]); // add a public file here when it is redrawn without changing its name

// /api/ is live (the browser relay): never cached. /models/ is kept by the model caches (above). Nor is a page as Next's
// links ask for it (?_rsc=): it names the files of its build, and offline the link loads the page itself instead.
const cacheable = (href) => {
  const url = new URL(href);
  return url.origin === self.location.origin && !url.searchParams.has("_rsc") && !/^\/(?:sw\.js|offline\.json|api\/|models\/)/.test(url.pathname);
};
const address = (path) => new URL(path, self.location.origin).href;
const kept = async (request, options) => (await caches.open(CACHE)).match(request, { ignoreVary: true, ...options });

const coming = new Map(); // address -> its download: a file the app and keepApp() want together comes once
/** Fetch and keep: { response, stored }. A file there is no room for is still answered: only offline use is lost. */
function download(request) {
  const url = typeof request === "string" ? request : request.url;
  let file = coming.get(url);
  if (!file) {
    const abort = new AbortController();
    const stalled = setTimeout(() => abort.abort(), STALL);
    file = fetch(request, { signal: abort.signal }).then(async (response) => {
      clearTimeout(stalled);
      const stored = response.status === 200 && (await (await caches.open(CACHE)).put(url, response.clone()).then(() => true, () => false));
      return { response, stored };
    });
    coming.set(url, file);
    const done = () => coming.delete(url);
    file.then(done, done);
  }
  return file;
}
const put = async (request) => (await download(request)).response.clone();

const down = new Map(); // server -> until when it is taken as down: SLOW is waited once, not for every file in turn
/** What `ask` gets from the network, or `copy` when that fails, takes over SLOW or says the server is down. A page is
 *  `always` asked for: reloading is how you see whether the network is back. */
async function freshOr(copy, url, ask, always = false) {
  if (!copy) return ask();
  const { origin } = new URL(url);
  if (!always && Date.now() < (down.get(origin) ?? 0)) return copy;
  const asked = ask();
  asked.catch(() => undefined); // it may still fail after the copy was given
  const late = new Promise((resolve) => setTimeout(resolve, SLOW, null));
  const response = await Promise.race([asked, late]).catch(() => null);
  const up = response && response.status < 500;
  down.set(origin, up ? 0 : Date.now() + DOWN);
  return up ? response : copy;
}

// Offline, a file asked for with a query it wasn't kept with (the tab's icon: /favicon.ico?<hash>) is the one kept without.
const cacheFirst = async (request) =>
  (await kept(request)) ??
  put(request).catch(async (err) => (await kept(request, { ignoreSearch: true })) ?? Promise.reject(err));
const networkFirst = async (request) => freshOr(await kept(request), request.url, () => put(request));
const load = (request) => (UNVERSIONED.has(new URL(request.url).pathname) ? networkFirst(request) : cacheFirst(request));

async function tile(request) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(request, { ignoreVary: true });
  // The list of the 3D buildings' tiles names the newest set of them: asked again, and the kept one only when offline.
  const list = new URL(request.url).pathname === "/planet";
  if (hit && !list) return hit;
  return freshOr(hit, request.url, async () => {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone()).catch(() => undefined);
    return response;
  });
}

/** A page: never kept from here, only by keepApp() once everything it needs is. Any other address, offline, is the app. */
async function page(request) {
  const copy = await kept(request, { ignoreSearch: true });
  if (copy) return freshOr(copy, request.url, () => fetch(request), true);
  return fetch(request).catch(async () => (await kept(address("/"))) ?? Response.error());
}

// ------------------------------------------------------------------ keeping the whole app

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });
/** Tell every open Arcanus how much of itself is on this device (modules/offline). */
const tell = async (have, total) => (await windows()).forEach((tab) => tab.postMessage({ type: "kept", have, total }));

let keeping = null;
/** One at a time, however many tabs ask. False: this build has no list. */
const keepApp = () => (keeping ??= keepAll().finally(() => (keeping = null)));

async function keepAll() {
  const cache = await caches.open(CACHE);
  const before = await cache.match(LIST).then((hit) => hit?.json());
  const answer = await fetch(LIST, { cache: "no-store" }).catch(() => null);
  const here = async () => new Set((await cache.keys()).map((request) => request.url));
  if (!answer || answer.status >= 500) {
    // Offline: say what is here, by the list these files came with.
    const paths = Object.keys(before?.files ?? {});
    const have = await here();
    if (paths.length) await tell(paths.filter((path) => have.has(address(path))).length, paths.length);
    return true;
  }
  if (!answer.ok) return false;
  const { files, later } = await answer.clone().json();
  const paths = Object.keys(files);
  const had = await here();
  // Missing, or changed under the same name since it was kept.
  const wanted = paths.filter((path) => !had.has(address(path)) || (before?.files[path] ?? "") !== files[path]);
  let left = wanted.length;
  await tell(paths.length - left, paths.length);
  const next = wanted.values();
  const worker = async () => {
    for (const path of next) {
      const request = new Request(address(path), files[path] ? { cache: "no-cache" } : {});
      if (!(await download(request).then(({ stored }) => stored, () => false))) continue;
      if (--left % 10 === 0) await tell(paths.length - left, paths.length);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  const now = await here();
  const missing = left || paths.some((path) => !now.has(address(path)));
  if (missing) return true; // cut short, or no room: the version before stays, and the next visit goes on from here

  // Every file is in: the pages that need them, read before any is replaced.
  const known = new Set([...paths, ...later]);
  const pages = await Promise.all(PAGES.map((path) => fetch(path, { cache: "no-store" }).catch(() => null)));
  for (const response of pages) {
    if (!response?.ok) return true;
    // Deployed again meanwhile: this page is of a newer build than the list. The next visit keeps that one.
    const html = await response.clone().text();
    if ([...html.matchAll(/\/_next\/static\/[\w./~%-]+\.(?:js|css|woff2)/g)].some(([path]) => !known.has(path))) return true;
  }
  for (const [i, path] of PAGES.entries()) await cache.put(address(path), pages[i]);
  await cache.put(LIST, answer);
  // Files of builds before this one, unless another tab may still be running it.
  if ((await windows()).filter((tab) => tab.frameType === "top-level").length < 2) {
    const all = new Set([...known, ...PAGES, LIST]);
    for (const request of await cache.keys()) {
      const { pathname, search } = new URL(request.url);
      if (search || !all.has(pathname)) await cache.delete(request);
    }
  }
  await tell(paths.length, paths.length);
  return true;
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  // Only the page, so this worker is in charge within moments and what the app loads next comes through it. A page kept
  // by the worker before is left: its files are here, and keepApp() replaces it when the new ones are too.
  event.waitUntil(kept(address("/")).then(async (copy) => copy ?? (await caches.open(CACHE)).add(address("/"))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key.startsWith("arcanus-") && key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});

// Every visit, and each time the network comes back, the page asks for the whole app to be kept. `urls`: the files it
// loaded before this worker controlled it, which are all there is to go by in a build without a list.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "keep") return;
  const urls = [...new Set(event.data.urls)].filter(cacheable);
  event.waitUntil(keepApp().then((listed) => listed || Promise.all(urls.map((url) => load(new Request(url)).catch(() => undefined)))));
});

// A reminder pressed (modules/planner): back to the Arcanus tab that gave it, or a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(([tab]) => (tab ? tab.focus() : self.clients.openWindow("/"))));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const answer = request.mode === "navigate" ? page : cacheable(request.url) ? load : isTile(request.url) ? tile : null;
  // Nothing kept and nothing to reach is a failed request, as without this worker: not an error of its own.
  if (answer) event.respondWith(answer(request).catch(() => Response.error()));
});
