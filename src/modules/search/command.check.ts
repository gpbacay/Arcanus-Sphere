// Run: node src/modules/search/command.check.ts
import assert from "node:assert/strict";
import { foundCommand, isFileName, noteSought, pcSearch, soughtMovedOn, type PcAsk } from "./command.ts";

const DOCS = "*.pdf, *.docx, *.doc, *.odt, *.rtf, *.txt, *.md";
const IMAGES = "*.jpg, *.jpeg, *.png, *.gif, *.webp, *.heic, *.bmp, *.svg";
const asks: [string, PcAsk][] = [
  // By name.
  ["find my resume", { query: "resume", place: "", by: "name" }],
  ["can you find resume.pdf for me?", { query: "resume.pdf", what: "file", place: "", by: "name" }],
  ["find *.docx in D:\\work", { query: "*.docx", what: "file", place: "D:\\work", by: "name" }],
  ["find all PDFs in my downloads", { query: "*.pdf", what: "file", place: "my downloads", by: "name" }],
  ["list all pdf files in my downloads", { query: "*.pdf", what: "file", place: "my downloads", by: "name" }],
  ["find my latest pdf", { query: "*.pdf", what: "file", newest: true, place: "", by: "name" }],
  ["find my tax documents", { query: "tax", what: "file", types: DOCS, place: "", by: "name" }],
  ["where did I save the budget spreadsheet", { query: "budget", what: "file", types: "*.xlsx, *.xls, *.csv, *.ods", place: "", by: "name" }],
  ["find the photos of the beach on my computer", { query: "beach", what: "file", types: IMAGES, place: "", by: "name" }],
  ["find my screenshots", { query: "screenshot", what: "file", types: IMAGES, place: "", by: "name" }],
  ["find the Projects folder", { query: "Projects", what: "folder", place: "", by: "name" }],
  ["find a file called todo on my desktop", { query: "todo", what: "file", place: "my desktop", by: "name" }],
  ["is there a file named invoice-12 on this computer", { query: "invoice-12", what: "file", place: "", by: "name" }],
  // Apps.
  ["find brave browser on my computer", { query: "brave browser", what: "app", place: "", by: "name" }],
  ["find the brave app", { query: "brave", what: "app", place: "", by: "name" }],
  ["where is blender installed?", { query: "blender", what: "app", place: "", by: "name" }],
  // Words in files, or both.
  ["search my computer for budget", { query: "budget", place: "", by: "both" }],
  ["search my documents for the quarterly budget", { query: "quarterly budget", place: "my documents", by: "both" }],
  ["find invoice in the Clients folder", { query: "invoice", place: "the Clients folder", by: "both" }],
  ["which files mention quarterly report", { query: "quarterly report", what: "file", place: "", by: "lines" }],
  ["find files containing \"api key\" in C:\\Projects", { query: "api key", what: "file", place: "C:\\Projects", by: "lines" }],
  ["grep TODO in my D drive", { query: "TODO", place: "D:", by: "lines" }],
];
for (const [text, want] of asks) assert.deepEqual(pcSearch(text), want, text);

// Not this computer's: the web, talk, and Arcanus's own files.
for (const text of [
  "find me a good pizza place", "find a hotel in tokyo", "search the web for electric cars", "find cheap laptops online", "find my phone", "find my way home", "find out who won",
  "find pictures of cats", "find a photo editing app", "search for the best laptops 2026", "look up the latest news", "where is paris", "where is my location", "where am I", "find it", "find this on the internet",
  "find my notes", "where are my notes kept", "find greeting in my notes", "search your files for lore", "show me the way", "show me a picture of a dog", "how do I find files on my computer", "tell me a joke", "find the greeting in your code",
  "where is your source code", "is there life on mars", "do I have to go", "play a song", "open resume.pdf", "list the planets", "find a youtube video about cats",
]) assert.equal(pcSearch(text), null, text);

// Typed in the box: a file's name is looked for, an address is opened.
for (const text of ["resume.pdf", "Budget 2026.xlsx", "README.md", "disk.check.ts", "photo.jpeg", "index.html"]) assert.ok(isFileName(text, true), text);
for (const text of ["example.com", "docs.python.org", "www.example.md", "localhost:3001", "example.com/resume.pdf", "https://a.com/b.pdf", "github.io", "resume"]) assert.ok(!isFileName(text), text);
for (const text of ["docs.rs", "claude.ai", "bun.sh"]) assert.ok(isFileName(text) && !isFileName(text, true), text);

// The screenshot that started this: "open my computer's brave browser", then "find it".
noteSought({ query: "brave browser", what: "app" });
for (const text of ["find it", "Find it.", "look for it", "can you find it for me?", "where is it", "search for the app"]) assert.deepEqual(pcSearch(text), { query: "brave browser", what: "app", place: "", by: "name" }, text);
assert.equal(pcSearch("find it in my downloads")?.place, "my downloads");
assert.equal(foundCommand("open it"), null); // nothing was found yet
noteSought({ query: "resume" }, 3);
assert.deepEqual(foundCommand("open it"), { kind: "open", nth: 1 });
assert.deepEqual(foundCommand("Open the second one please."), { kind: "open", nth: 2 });
assert.deepEqual(foundCommand("open number 3"), { kind: "open", nth: 3 });
assert.deepEqual(foundCommand("show me the last file"), { kind: "open", nth: -1 });
assert.deepEqual(foundCommand("where is the first one"), { kind: "where", nth: 1 });
assert.deepEqual(foundCommand("open its folder"), { kind: "where", nth: 1 });
for (const text of ["open youtube", "open the world map", "read it to me", "show me how"]) assert.equal(foundCommand(text), null, text);
soughtMovedOn();
assert.equal(foundCommand("open it"), null);
assert.equal(pcSearch("find it"), null);
console.log("search ok");
