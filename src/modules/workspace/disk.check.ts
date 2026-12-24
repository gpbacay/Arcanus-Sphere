// Run: node src/modules/workspace/disk.check.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { findOnDisk, pcPath, type DiskAsk } from "./disk.ts";
import { rankedPc, type PcHit } from "./find.ts";

const top = mkdtempSync(path.join(os.tmpdir(), "arcanus-disk-"));
const put = (rel: string, text = "x") => {
  mkdirSync(path.dirname(path.join(top, rel)), { recursive: true });
  writeFileSync(path.join(top, rel), text);
};
put("Documents/Resume 2026.pdf");
put("Documents/work/2025_Tax-Return.docx");
put("Documents/work/notes.txt", "first line\nthe quarterly budget is due\n");
put("Documents/keys/server.pem", "budget");
put("Documents/.env", "budget=1");
put("Documents/data.bin", "budget\0");
put("Documents/node_modules/pkg/resume.js", "budget");
put("Programs/Brave/brave.exe");
put("Budget/readme.md", "nothing");

const run = async (ask: Omit<DiskAsk, "roots"> & Partial<DiskAsk>) => {
  const hits: PcHit[] = [];
  const end = await findOnDisk({ roots: [{ dir: path.join(top, "Documents"), contents: true }, { dir: top, contents: true }], ...ask }, (h) => hits.push(h));
  return { end, hits, names: rankedPc(hits).map((h) => h.path.slice(pcPath(top).length + 1)) };
};

try {
  // Glob and words on names; packages are never walked into, and a folder searched on its own isn't searched twice.
  assert.deepEqual((await run({ query: "resume", by: "name" })).names, ["Documents/Resume 2026.pdf"]);
  assert.deepEqual((await run({ query: "*.pdf", by: "name" })).names, ["Documents/Resume 2026.pdf"]);
  assert.deepEqual((await run({ query: "tax return 2025", by: "name" })).names, ["Documents/work/2025_Tax-Return.docx"]);
  assert.deepEqual((await run({ query: "brave", by: "name", kind: "file" })).names, ["Programs/Brave/brave.exe"]);
  assert.deepEqual((await run({ query: "brave", by: "name", kind: "folder" })).names, ["Programs/Brave"]);

  // Grep in contents: text only, never a key, a hidden file or a binary one.
  const lines = await run({ query: "budget", by: "lines" });
  assert.deepEqual(lines.names, ["Documents/work/notes.txt"]);
  assert.deepEqual(lines.hits[0].lines, [{ line: 2, text: "the quarterly budget is due", from: 14, to: 20 }]);
  assert.deepEqual((await run({ query: "budget" })).names, ["Budget", "Documents/work/notes.txt"]); // both: names first
  assert.deepEqual((await run({ query: "b.dget", options: { regex: true }, by: "lines" })).names, ["Documents/work/notes.txt"]);
  assert.deepEqual((await run({ query: "budget", options: { include: "*.md" } })).names, []);
  assert.deepEqual((await run({ query: "budget", by: "lines", roots: [{ dir: top }] })).names, []); // not read unless asked

  // It says when it stopped early, and stops when told to.
  assert.equal((await run({ query: "*", by: "name", limit: 2 })).end.cut, "limit");
  assert.equal((await run({ query: "*", by: "name", limit: 2 })).hits.length, 2);
  assert.equal((await run({ query: "resume" })).end.cut, undefined);
  const stop = new AbortController();
  stop.abort();
  assert.equal((await findOnDisk({ query: "resume", roots: [{ dir: top }] }, () => assert.fail("found after a stop"), stop.signal)).looked, 0);
  assert.equal((await run({ query: "x", roots: [{ dir: path.join(top, "not-there") }] })).hits.length, 0);
} finally {
  rmSync(top, { recursive: true, force: true });
}
console.log("disk ok");
