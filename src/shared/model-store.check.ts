// Model weights are downloaded once: a cut download continues from where it stopped, and a file already on the device
// asks no server. With a cache, a server and a lock made up. Run: node src/shared/model-store.check.ts
import assert from "node:assert/strict";
import { keep, keepSmall, keepWeights, modelCache, modelFile } from "./model-store.ts";

const entries = new Map<string, Response>();
let full = false;
const cache = {
  match: async (url: string) => entries.get(url)?.clone(),
  put: async (url: string, response: Response) => {
    if (full) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    entries.set(url, response);
  },
  delete: async (url: string) => entries.delete(url),
};

const BYTES = Uint8Array.from({ length: 100 }, (_, i) => i);
let asked: string[] = [];
let cut = Infinity; // bytes sent before the connection drops
let ranges = true; // the server honours Range
const server = async (url: string, init: { headers: { Range?: string } }) => {
  const range = init.headers.Range;
  asked.push(range ?? "all");
  if (url.includes("missing")) return new Response(null, { status: 404 });
  const from = range && ranges ? Number(range.slice(6, -1)) : 0;
  const body = BYTES.slice(from);
  const limit = cut;
  let sent = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent) return limit < body.length ? controller.error(new TypeError("network")) : controller.close();
      sent = true;
      controller.enqueue(body.slice(0, limit));
    },
  });
  return new Response(stream, { status: from ? 206 : 200, headers: { "content-length": String(body.length) } });
};

const online = { onLine: true, locks: { request: (_name: string, task: () => unknown) => task() } };
Object.defineProperties(globalThis, {
  caches: { value: { open: async () => cache }, configurable: true },
  fetch: { value: server, configurable: true },
  navigator: { value: online, configurable: true },
  setTimeout: { value: (task: () => void, ms: number) => (ms < 30_000 ? queueMicrotask(task) : 0), configurable: true }, // no waiting between tries
});
const read = async (url: string) => new Uint8Array(await (await modelCache.match(url))!.arrayBuffer());
const reset = () => (entries.clear(), (asked = []), (cut = Infinity), (ranges = true), (online.onLine = true), (full = false));

// Whole after one download, and no server is asked again.
assert.equal(await keep(["/m"]), true);
assert.deepEqual(await read("/m"), BYTES);
assert.equal(await keep(["/m"]), true);
assert.deepEqual(asked, ["all"]);

// Cut off with the device offline: what arrived is kept, and the next visit asks only for the rest.
reset();
cut = 40;
online.onLine = false;
await assert.rejects(keep(["/m"]), /network/);
assert.equal(await modelCache.match("/m"), undefined, "a part is never taken for the file");
online.onLine = true;
cut = Infinity;
await keep(["/m"]);
assert.deepEqual(asked, ["all", "bytes=40-"]);
assert.deepEqual(await read("/m"), BYTES);

// A connection that keeps dropping is continued until the file is whole.
reset();
cut = 30;
await keep(["/m"]);
assert.deepEqual(asked, ["all", "bytes=30-", "bytes=60-", "bytes=90-"]);
assert.deepEqual(await read("/m"), BYTES);

// A server that ignores Range sends the whole file: it replaces the parts.
reset();
cut = 40;
online.onLine = false;
await assert.rejects(keep(["/m"]));
online.onLine = true;
cut = Infinity;
ranges = false;
await keep(["/m"]);
assert.deepEqual(await read("/m"), BYTES);

// A full device is said.
reset();
full = true;
online.onLine = false;
await assert.rejects(keep(["/m"]), /room on this device/);

// The first set of files a server has; then, the one already here without asking.
reset();
const env = { useCustomCache: false, customCache: null as unknown };
const variants = [["missing"], ["weights"]];
assert.deepEqual(await keepWeights(env, "a/b", variants, () => {}), ["weights"]);
asked = [];
assert.deepEqual(await keepWeights(env, "a/b", variants, () => {}), ["weights"]);
assert.deepEqual(asked, []);
assert.equal(env.useCustomCache, true);

// Two files of one model: the total is both of them from the first word, so a percentage never runs back.
reset();
const totals: number[] = [];
await keepWeights(env, "a/b", [["graph", "data"]], (_, total) => totals.push(total));
assert.deepEqual([...new Set(totals)], [200]);

// What Transformers.js kept itself under Hugging Face's address is used as it is.
reset();
entries.set("https://huggingface.co/a/b/resolve/main/weights", new Response(BYTES));
assert.deepEqual(await keepWeights(env, "a/b", [["weights"]], () => {}), ["weights"]);
assert.deepEqual(asked, []);

// A small file whose length the server doesn't say (it sends it compressed) is kept too, and asked for once.
reset();
const lengths = globalThis.fetch;
Object.defineProperty(globalThis, "fetch", { value: async () => (asked.push("all"), new Response(BYTES)), configurable: true });
await keepSmall("a/b", ["config.json"]);
await keepSmall("a/b", ["config.json"]);
assert.deepEqual(asked, ["all"]);
assert.deepEqual(await read([...entries.keys()][0]), BYTES);
Object.defineProperty(globalThis, "fetch", { value: lengths, configurable: true });

// One file as bytes: downloaded once, then read from here, with no network too.
reset();
assert.deepEqual(await modelFile("a/b", "weights", () => {}), BYTES);
online.onLine = false;
assert.deepEqual(await modelFile("a/b", "weights", () => {}), BYTES);
assert.deepEqual(asked, ["all"]);
online.onLine = true;
await assert.rejects(modelFile("a/b", "missing", () => {}), /Neither this server nor Hugging Face/);

console.log("model store ok");
