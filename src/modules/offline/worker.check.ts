// The service worker (public/sw.js) on a cache, a server and tabs made up: the whole app is kept at once, a new deploy
// replaces it only when all of it has come, and a server that hangs or is down is answered for from what is kept.
// Run: node src/modules/offline/worker.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const ORIGIN = "https://arcanus.test";
const href = (asked: string | Request) => new URL(typeof asked === "string" ? asked : asked.url, ORIGIN).href;

// ------------------------------------------------------------------ a browser

const stores = new Map<string, Map<string, Response>>();
let room = Infinity; // files the device still has room for
const open = async (name: string) => {
  if (!stores.has(name)) stores.set(name, new Map());
  const files = stores.get(name)!;
  const bare = (url: string) => url.replace(/\?.*/, "");
  return {
    match: async (asked: string | Request, { ignoreSearch = false } = {}) =>
      (files.get(href(asked)) ?? (ignoreSearch ? [...files].find(([url]) => bare(url) === bare(href(asked)))?.[1] : undefined))?.clone(),
    put: async (asked: string | Request, response: Response) => {
      const body = await response.arrayBuffer(); // a body cut short rejects here, as in a browser
      if (!files.has(href(asked)) && room-- <= 0) throw new Error("QuotaExceededError");
      files.set(href(asked), new Response(body, { status: response.status }));
    },
    add: async (asked: string) => {
      const response = await server(asked);
      if (!response.ok) throw new Error("add failed");
      files.set(href(asked), response);
    },
    keys: async () => [...files.keys()].map((url) => ({ url })),
    delete: async (asked: { url: string }) => files.delete(asked.url),
  };
};
const app = () => stores.get("arcanus-v2")!;
const text = async (path: string) => (await app().get(ORIGIN + path)?.clone().text()) ?? null;

let asked: string[] = [];
let site: Record<string, string> = {}; // what is deployed
let state: "up" | "gone" | "hangs" | "503" = "up";
let cutAfter = Infinity; // files served before the network goes
const server = async (request: string | Request, init?: RequestInit): Promise<Response> => {
  const path = href(request).slice(ORIGIN.length);
  asked.push(path);
  if (state === "hangs") return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
  if (state === "gone" || cutAfter-- <= 0) throw new TypeError("Failed to fetch");
  if (state === "503") return new Response("down", { status: 503 });
  return path in site ? new Response(site[path]) : new Response("", { status: 404 });
};

let clock = 1_000_000; // the worker's own time: a wait is over at once, and the clock is moved by as much
const tabs = [{ frameType: "top-level", said: [] as { have: number; total: number }[], postMessage(m: { have: number; total: number }) { this.said.push(m); } }];
const on: Record<string, (event: object) => void> = {};
class PageRequest extends Request {
  constructor(input: string, init?: RequestInit) {
    super(new URL(input, ORIGIN), init);
  }
}
const world: Record<string, unknown> = {
  URL, Response, Request: PageRequest, Promise, Set, Map, Array, Object, JSON, Error,
  Date: { now: () => clock },
  // A long wait is over after a short one, as in life.
  setTimeout(fn: (value: unknown) => void, ms: number, value: unknown) {
    const over = clock + ms;
    return setTimeout(() => ((clock = Math.max(clock, over)), fn(value)), ms / 500);
  },
  clearTimeout,
  AbortController,
  fetch: server,
  caches: { open, keys: async () => [...stores.keys()], delete: async (key: string) => stores.delete(key) },
  location: new URL(ORIGIN),
  clients: { matchAll: async () => tabs, claim: async () => {} },
  skipWaiting() {},
  addEventListener: (type: string, fn: (event: object) => void) => (on[type] = fn),
};
world.self = world;
vm.runInNewContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), world);

const run = async (type: string, event: object = {}) => {
  let work: Promise<unknown> = Promise.resolve();
  on[type]({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
  await work;
};
const keep = (urls: string[] = []) => run("message", { data: { type: "keep", urls } });
/** What the worker answers a page or a file with: its text, or null when it leaves the request to the browser. */
const get = async (path: string, mode = "cors") => {
  let answer: Promise<Response> | null = null;
  on.fetch({ request: { url: href(path), method: "GET", mode, headers: new Headers() }, respondWith: (p: Promise<Response>) => (answer = p) });
  return answer ? (await (answer as Promise<Response>)).text() : null;
};

// ------------------------------------------------------------------ builds

const build = (n: number, lazy = `lazy-${n}`) => {
  const files: Record<string, string> = { [`/_next/static/chunks/main-${n}.js`]: "", [`/_next/static/chunks/${lazy}.js`]: "", "/ort/1/rt.wasm": "", "/orb.glb": `orb-${n}`, "/geo/places.json": "same" };
  const html = `<script src="/_next/static/chunks/main-${n}.js"></script>`;
  return {
    "/": `home ${n} ${html}`,
    "/ar": `ar ${n} ${html}`,
    "/login": `login ${n} ${html}`,
    "/signup": `signup ${n} ${html}`,
    ...Object.fromEntries(Object.keys(files).map((path) => [path, `${path} of ${n}`])),
    "/offline.json": JSON.stringify({ files, later: ["/external/xr/xr.js"] }),
    "/external/xr/xr.js": "camera",
  };
};
const last = () => tabs[0].said.at(-1);

// The first visit: the page at once, then everything, opened or not. What waits for later isn't fetched.
site = build(1);
await run("install");
assert.match((await text("/"))!, /home 1/);
await run("activate");
await keep();
assert.deepEqual([...app().keys()].map((url) => url.slice(ORIGIN.length)).sort(), Object.keys(site).filter((path) => !path.startsWith("/external")).sort());
assert.deepEqual([last()!.have, last()!.total], [5, 5]);

// Again with nothing new: only the list and the pages are asked for.
asked = [];
await keep();
assert.deepEqual(asked.sort(), ["/", "/ar", "/login", "/offline.json", "/signup"]);

// No server at all: every page and file, a page with a query, and an address that isn't one. The relay is left alone.
state = "gone";
assert.match((await get("/", "navigate"))!, /home 1/);
assert.match((await get("/ar?e=abc", "navigate"))!, /ar 1/);
assert.match((await get("/login", "navigate"))!, /login 1/);
assert.equal(await get("/?_rsc=1x2y3"), null, "a link's own request for a page is never kept");
assert.match((await get("/nowhere", "navigate"))!, /home 1/);
assert.match((await get("/_next/static/chunks/lazy-1.js"))!, /of 1/);
assert.match((await get("/orb.glb"))!, /of 1/);
assert.match((await get("/geo/places.json?v=2"))!, /of 1/);
assert.equal(await get("/api/web?q=x"), null);
assert.equal(await get("/models/x/model.onnx"), null);
await keep();
assert.deepEqual([last()!.have, last()!.total], [5, 5], "offline, it still says what is here");

// A server that is down, and a network that never answers: the kept copy, and the wait is made once, not for each file.
clock += 60_000;
state = "503";
assert.match((await get("/", "navigate"))!, /home 1/);
clock += 60_000;
state = "hangs";
const before = clock;
for (const path of ["/orb.glb", "/orb.glb", "/orb.glb"]) assert.match((await get(path))!, /of 1/);
assert.ok(clock - before <= 4000, `one wait, not three: ${clock - before} ms`);

// A download that hung is let go of: the file can be asked for again.
await new Promise((done) => setTimeout(done, 80));

// A deploy cut short: the page served is the new one, but the one kept stays with the files it needs, all of them here.
clock += 60_000;
state = "up";
site = build(2);
cutAfter = 3; // the list and two files
await keep();
assert.match((await text("/"))!, /home 1/);
assert.ok(await text("/_next/static/chunks/main-1.js"));
assert.ok(await text("/_next/static/chunks/lazy-1.js"));
assert.ok(last()!.have < last()!.total);
state = "gone";
assert.match((await get("/", "navigate"))!, /home 1/);

// The next visit finishes it: only what is missing, or changed under the same name, is fetched. The old build goes.
state = "up";
cutAfter = Infinity;
asked = [];
await keep();
assert.ok(!asked.includes("/ort/1/rt.wasm") && !asked.includes("/geo/places.json"), "what didn't change isn't fetched again");
assert.match((await text("/"))!, /home 2/);
assert.match((await text("/orb.glb"))!, /of 2/);
assert.equal(await text("/_next/static/chunks/main-1.js"), null);
assert.deepEqual([last()!.have, last()!.total], [5, 5]);

// Deployed again between the list and the page: a page whose files aren't in the list isn't kept.
site = { ...build(3), "/offline.json": build(2)["/offline.json"] };
await keep();
assert.match((await text("/"))!, /home 2/);

// Another tab may still run the build before: its files stay until it is the only one.
tabs.push({ ...tabs[0], said: [] });
site = build(4);
await keep();
assert.match((await text("/"))!, /home 4/);
assert.ok(await text("/_next/static/chunks/main-2.js"));
tabs.pop();
await keep();
assert.equal(await text("/_next/static/chunks/main-2.js"), null);

// No room on the device: files are still answered, and it is never taken for whole.
room = 1;
site = build(5);
await keep();
assert.match((await text("/"))!, /home 4/);
assert.ok(last()!.have < last()!.total);
assert.match((await get("/_next/static/chunks/lazy-5.js"))!, /of 5/);
room = Infinity;

// A build without a list keeps what the page loaded, as before there was one.
stores.clear();
site = { "/": "home", "/_next/static/chunks/a.js": "a" };
await keep([`${ORIGIN}/_next/static/chunks/a.js`, "https://elsewhere.test/x.js"]);
assert.deepEqual([...app().keys()], [`${ORIGIN}/_next/static/chunks/a.js`]);

console.log("worker.check: ok");
