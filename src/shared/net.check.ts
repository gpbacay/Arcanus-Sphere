// Offline mode keeps to this device and its own network, and nothing else is reached. Run: node src/shared/net.check.ts
import assert from "node:assert/strict";

const store = new Map<string, string>();
const events = new Map<string, (e: object) => void>();
const nav = { onLine: true };
const asked: string[] = [];
Object.defineProperties(globalThis, {
  document: { value: {}, configurable: true },
  window: { value: { addEventListener: (type: string, fn: (e: object) => void) => events.set(type, fn) }, configurable: true },
  location: { value: new URL("https://arcanus.test/"), configurable: true },
  navigator: { value: nav, configurable: true },
  localStorage: { value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }, configurable: true },
  fetch: {
    // An address with "slow" answers only when it is stopped.
    value: async (url: string, init?: RequestInit) => {
      asked.push(url);
      if (url.includes("slow")) return new Promise((_, no) => init!.signal!.addEventListener("abort", () => no(init!.signal!.reason)));
      return new Response("fresh");
    },
    configurable: true,
  },
  caches: { value: { match: async (url: string) => (url.endsWith("/kept.png") ? new Response("kept") : undefined) }, configurable: true },
});
const { tellWorker, fetchOut, isLocal, mapTile, offlineMode, online, onReconnect, setOfflineMode, whyOffline } = await import("./net.ts");

for (const url of ["/models/x", "https://arcanus.test/api/web", "http://localhost:11434/v1", "http://127.0.0.1:3000", "http://192.168.1.5:8080/x", "http://10.0.0.2", "http://172.16.0.9", "http://[::1]:3000", "disk:C:/a.html", "data:text/html,hi"])
  assert.equal(isLocal(url), true, url);
for (const url of ["https://huggingface.co/x", "https://localhost.evil.com", "http://10.evil.com", "http://172.32.0.1", "https://arcanus.test.evil.com/", "https://1.1.1.1", "http://192.168.1.5.evil.com", "http://"])
  assert.equal(isLocal(url), false, url);

let back = 0;
onReconnect(() => back++);
assert.equal(online(), true);
await fetchOut("https://example.com/a");
assert.deepEqual(asked, ["https://example.com/a"]);

// Offline mode, with a network there: what was on its way out stops, a worker hears of it, the internet is refused and
// says why; this computer still answers.
const heard: object[] = [];
const untell = tellWorker({ postMessage: (m: object) => heard.push(m) } as unknown as Worker);
const own = new AbortController();
const [download, stopped] = [fetchOut("https://example.com/slow"), fetchOut("https://example.com/slow", { signal: own.signal })];
own.abort(new Error("mine"));
await assert.rejects(stopped, /mine/, "a caller's own signal still works");
asked.length = 1;
setOfflineMode(true);
await assert.rejects(download, /Offline mode is on/);
assert.deepEqual(heard, [{ type: "net", offline: false }, { type: "net", offline: true }]);
untell();
assert.equal(online(), false);
assert.equal(offlineMode(), true);
assert.match(whyOffline(), /Offline mode is on/);
await assert.rejects(fetchOut("https://example.com/b"), /Offline mode is on/);
await fetchOut("http://localhost:11434/v1");
await fetchOut("/models/x");
assert.deepEqual(asked.splice(0), ["https://example.com/a", "http://localhost:11434/v1", "/models/x"]);
// A map tile seen before still shows, and none is asked for.
assert.equal(await (await mapTile("https://tiles.test/kept.png")).text(), "kept");
await assert.rejects(mapTile("https://tiles.test/new.png"), /Offline mode is on/);
assert.deepEqual(asked, []);

// The network going and coming back changes nothing while the mode is on; turning it off does, once.
nav.onLine = false;
events.get("offline")!({});
nav.onLine = true;
events.get("online")!({});
assert.equal(back, 0);
setOfflineMode(false);
assert.equal(back, 1);
assert.equal(online(), true);
assert.equal(store.size, 0);
assert.equal(await (await fetchOut("https://example.com/c")).text(), "fresh", "off again, it reaches out again");
assert.equal(heard.length, 2);

// No network: the reason is the connection, not the mode.
nav.onLine = false;
events.get("offline")!({});
assert.equal(online(), false);
assert.match(whyOffline(), /No connection/);
nav.onLine = true;
events.get("online")!({});
assert.equal(back, 2);

// Switched on in another tab.
store.set("arcanus_offline_mode_v1", "on");
events.get("storage")!({ key: "arcanus_offline_mode_v1" });
assert.equal(online(), false);

console.log("net.check: ok");
