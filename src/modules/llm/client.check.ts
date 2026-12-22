// The handover to Qwen3, on the real client.ts with fake workers: it takes over once loaded, and a load that failed
// is said why and tried again when Qwen3 is picked again. Run: node src/modules/llm/client.check.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

// client.ts imports through "@/", which Node can't resolve: it and what it needs are built side by side in a temp folder.
const out = mkdtempSync(join(tmpdir(), "arcanus-llm-"));
for (const [from, to] of [["./client.ts", "client"], ["../../shared/store.ts", "store"], ["../../shared/boot.ts", "boot"], ["../../shared/lru.ts", "lru"]]) {
  const js = ts.transpileModule(readFileSync(new URL(from, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  writeFileSync(join(out, `${to}.mjs`), js.replace(/(["'])(?:@\/shared\/|\.\/)(store|boot|lru|cloud)\1/g, '"./$2.mjs"'));
}
writeFileSync(join(out, "cloud.mjs"), "export const cloudOn = () => false, cloudSettings = () => ({}), cloudWrite = null;");

let qwenFails = true;
let qwenLoads = 0;
const made: FakeWorker[] = [];
class FakeWorker {
  onmessage: (event: { data: object }) => void = () => {};
  name: string;
  terminated = false;
  constructor(_url: URL, options: { name: string }) {
    this.name = options.name;
    if (this.name.includes("Qwen3")) qwenLoads++;
    made.push(this);
  }
  terminate() {
    this.terminated = true;
  }
  postMessage(m: { type: string; id?: number }) {
    const failed = qwenFails && this.name.includes("Qwen3");
    const slow = m.type === "load" && /Qwen3|360M/.test(this.name) ? 20 : 0;
    setTimeout(() => {
      if (this.terminated) return;
      if (m.type === "load") this.onmessage({ data: failed ? { type: "error", message: "out of memory" } : { type: "ready" } });
      if (m.type === "generate") this.onmessage({ data: { type: "done", id: m.id, text: "hi" } });
    }, slow);
  }
}
const saved = new Map<string, string>();
Object.defineProperties(globalThis, {
  Worker: { value: FakeWorker, configurable: true },
  navigator: { value: { gpu: {} }, configurable: true },
  localStorage: { value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) }, configurable: true },
});
console.warn = () => {};

const { llm } = await import(pathToFileURL(join(out, "client.mjs")).href);
const wait = () => new Promise((resolve) => setTimeout(resolve, 50));
const ask = () => llm.generate([{ role: "user", content: String(Math.random()) }], () => {});

assert.equal(llm.standIn(), "", "nothing stands in before anything starts");
await llm.start();
await wait();
const stoodIn = await ask();
assert.equal(stoodIn.local, "small");
assert.match(stoodIn.standIn, /didn't load \(out of memory\)/);

qwenFails = false;
llm.use("qwen"); // the same choice again: a retry
await wait();
const taken = await ask();
assert.equal(taken.local, "qwen");
assert.equal(taken.standIn, "");

// Picking another model and back while Qwen3 is on its way doesn't start it again.
llm.use("small");
await wait();
const before = qwenLoads;
llm.use("qwen");
await new Promise((resolve) => setTimeout(resolve, 5));
llm.use("small");
llm.use("qwen");
await wait();
assert.equal(qwenLoads - before, 1);
assert.equal((await ask()).local, "qwen");

// A load let go is ended at once, and a reply that was waiting for it is written by the model picked instead.
llm.use("large");
await new Promise((resolve) => setTimeout(resolve, 5));
const waiting = ask();
llm.use("small");
assert.equal((await waiting).local, "small");
assert.equal(made.find((w) => w.name.includes("360M"))?.terminated, true);
assert.equal(llm.state.state.status, "ready");

rmSync(out, { recursive: true, force: true });
console.log("llm handover ok");
