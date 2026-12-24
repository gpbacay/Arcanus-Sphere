// Run: node src/modules/workspace/command.check.ts   (Node 22.18+ strips the types)
// The guard on Arcanus's source (paths, git arguments) and the messages that ask for the source.
import assert from "node:assert/strict";
import { artifactsTouched, awaitReply, claimsFileWork, codeBlock, codeName, diskParts, gitArgs, hidden, madeMovedOn, madeSentTooSoon, makeCommand, noteMade, redirect, resolve, sourceCommand, sourceParts, words, lastShown, noteShown, ranReply } from "./command.ts";

// The Artifacts pane reads its pages again only when a change could touch them; an artifact's own data never does.
const A = ".arcanus/artifacts";
for (const paths of [undefined, [`${A}/clock.html`], [`${A}/clock.html.off`], [A], [".arcanus"], [""], [".arcanus/memory/a.md", `${A}/x.html`]]) {
  assert.equal(artifactsTouched(paths, A), true, JSON.stringify(paths));
}
for (const paths of [[], [`${A}/data/clock.json`], [`${A}/data`], [".arcanus/memory/a.md"], [".arcanus/artifacts-old/x.html"], [".arcanus/routing.json"], [".arcanus/source/src/a.ts"]]) {
  assert.equal(artifactsTouched(paths, A), false, JSON.stringify(paths));
}

// Paths stay inside the project and out of what is hidden.
assert.deepEqual(sourceParts("src//app/page.tsx"), ["src", "app", "page.tsx"]);
assert.deepEqual(sourceParts("src\\app\\page.tsx"), ["src", "app", "page.tsx"]);
assert.deepEqual(sourceParts(""), []);
assert.deepEqual(sourceParts(".env.example"), [".env.example"]);
for (const bad of ["../secrets", "src/../../x", ".git/config", ".GIT/config", ".git./config", ".git /config", "GIT~1/config", "node_modules/x", ".next/x", ".env", ".env.local", "C:/Windows", "a.txt:stream", "src/..."]) {
  assert.throws(() => sourceParts(bad), bad);
}
assert.ok(hidden(".env.production") && hidden("node_modules") && !hidden(".gitignore") && !hidden("src"));

// Git: a known subcommand first, nothing that runs a program or writes outside.
assert.deepEqual(gitArgs(["commit", "-m", "fix the orb"]), ["commit", "-m", "fix the orb"]);
for (const bad of [[], ["-c", "core.pager=x", "status"], ["config", "user.name"], ["clone", "x"], ["diff", "--output=/tmp/x"], ["fetch", "ext::sh -c x"], ["log", "--exec=x"], "status", [1]]) {
  assert.throws(() => gitArgs(bad), JSON.stringify(bad));
}
assert.deepEqual(words(`commit -m "fix the orb" 'a b' c`), ["commit", "-m", "fix the orb", "a b", "c"]);

// Messages that ask for the source.
assert.deepEqual(sourceCommand("Open your source code."), { kind: "open" });
assert.deepEqual(sourceCommand("show me your own code"), { kind: "open" });
assert.deepEqual(sourceCommand("open page.tsx"), { kind: "open", path: "page.tsx" });
assert.deepEqual(sourceCommand("please read your file src/modules/voice/client.ts"), { kind: "open", path: "src/modules/voice/client.ts" });
assert.equal(sourceCommand("open github.com/vercel/next.js"), null); // a web page, not a file
assert.deepEqual(sourceCommand("git status"), { kind: "status" });
assert.deepEqual(sourceCommand("what branch are you on?"), { kind: "status" });
assert.deepEqual(sourceCommand("what changed in your code"), { kind: "status" });
assert.deepEqual(sourceCommand("what was your last commit"), { kind: "log" });
assert.deepEqual(sourceCommand("find takeSentences in your source code"), { kind: "find", query: "takeSentences" });
assert.deepEqual(sourceCommand("where is the greeting in your code"), { kind: "find", query: "the greeting" });
assert.deepEqual(sourceCommand("commit your changes saying fix the orb"), { kind: "commit", message: "fix the orb" });
assert.deepEqual(sourceCommand("commit your changes"), { kind: "commit", message: "" });
// Questions about Arcanus, the web and plain chat are left alone.
for (const text of ["where is your source code", "who wrote your code", "can you edit your own files", "open notepad", "open github", "open https://example.com/readme.md", "how do I center a div in css", "commit to your goals", "what did you say", "read the Notepad window"]) {
  assert.equal(sourceCommand(text), null, text);
}
console.log("source command ok");

// The terminal's paths and redirection, as cmd reads them.
assert.equal(resolve(".arcanus/source", "src\\app"), ".arcanus/source/src/app");
assert.equal(resolve(".arcanus/source", ".."), ".arcanus");
assert.equal(resolve("a", "..\\..\\.."), ""); // never climbs out
assert.equal(resolve("a/b", "\\x"), "x");
assert.equal(resolve("a/b", "arcanus:\\.arcanus"), ".arcanus");
assert.equal(resolve("a", "arcanus:"), "");
assert.equal(resolve("a", ""), "a");
// A drive letter is that disk of This PC; ".." stops at the drive.
assert.equal(resolve("a", "c:\\Users\\me"), "This PC/C:/Users/me");
assert.equal(resolve("a", "D:\\.."), "This PC/D:");
assert.equal(resolve("This PC/C:/Users", ".."), "This PC/C:");
assert.deepEqual(diskParts("C:/Users/me"), ["C:\\", "Users", "me"]);
assert.deepEqual(diskParts("root/home"), ["/", "home"]);
for (const bad of ["", "Users", "C:/../x", "CC:/x"]) assert.throws(() => diskParts(bad), bad);
assert.deepEqual(redirect("echo hi > a.txt"), { command: "echo hi", to: "a.txt", append: false });
assert.deepEqual(redirect('echo "a > b" >> "my file.txt"'), { command: 'echo "a > b"', to: "my file.txt", append: true });
assert.deepEqual(redirect('echo "a > b"'), { command: 'echo "a > b"' });

// ------------------------------------------------------------------ making files and folders
const folder = (name: string, place = "") => ({ kind: "folder", name, place });
const file = (name: string, place = "", content = "") => ({ kind: "file", name, place, content });
for (const [said, want] of [
  ["create a folder named Hello World", folder("Hello World")],
  ["Can you create a folder called Hello World?", folder("Hello World")],
  ["new folder Hello World", folder("Hello World")],
  ["make a folder", folder("New folder")],
  ["create a folder on my desktop named Hello World", folder("Hello World", "my desktop")],
  ["create a folder named Letters to Mom in the projects folder", folder("Letters to Mom", "the projects folder")],
  ["make a file named notes", file("notes.txt")],
  ["create a python file called main", file("main.py")],
  ["make a file todo.txt on my desktop saying buy milk", file("todo.txt", "my desktop", "buy milk")],
  ["create a file called todo.txt containing milk and eggs on my desktop", file("todo.txt", "my desktop", "milk and eggs")],
  ["create a folder named web in C:\\Projects", folder("web", "C:\\Projects")],
  ["make a file hi.txt saying hello in C:\\Some Where\\x", file("hi.txt", "C:\\Some Where\\x", "hello")],
  ["make a file plan.txt saying ship it in the Drafts folder", file("plan.txt", "the Drafts folder", "ship it")],
  ["make a file plan.txt saying ship it into my Big Ideas folder", file("plan.txt", "my Big Ideas folder", "ship it")],
  ["make a file note.txt saying meet me in the car", file("note.txt", "", "meet me in the car")],
] as const) assert.deepEqual(makeCommand(said), want, said);

for (const [said, name, place] of [
  ["write a python script that prints hello world", "", ""],
  ["code me a calculator in html", "", ""],
  ["make a python file called main.py that prints hi", "main.py", ""],
  ["write a script that lists my photos and save it to my desktop", "", "my desktop"],
  ["write a python script in my documents folder that sorts numbers", "", "my documents folder"],
  ["write a script that cleans up files in my downloads", "", ""],
] as const) assert.deepEqual(makeCommand(said), { kind: "code", name, place }, said);

for (const said of [
  "how do I create a folder in Windows", "create a folder in windows", "make a new artifact called timer", "make a timer artifact",
  "can you write me a haiku about rain", "write a code of conduct", "run the backup script", "where is your source code",
  "where is the eiffel tower", "create a file system in rust", "yes", "desktop", "where is it", "open it",
]) assert.equal(makeCommand(said), null, said);

// "It" is what was just made, until the talk moves on. Asked for by name, where it is is always answered.
noteMade("Hello World");
assert.deepEqual(makeCommand("where is it located?"), { kind: "where", open: false });
assert.deepEqual(makeCommand("open it"), { kind: "where", open: true });
madeMovedOn();
assert.equal(makeCommand("where is it located?"), null);
assert.deepEqual(makeCommand("where did you save it?"), { kind: "where", open: false });
assert.deepEqual(makeCommand("where is the folder you created"), { kind: "where", open: false });
awaitReply("yes");
assert.deepEqual(makeCommand("Yes, please."), { kind: "answer", yes: true });
assert.deepEqual(makeCommand("no"), { kind: "answer", yes: false });
assert.equal(makeCommand("desktop"), null);
awaitReply("place");
assert.deepEqual(makeCommand("on my desktop"), { kind: "place", place: "my desktop" });
assert.deepEqual(makeCommand("C:\\Projects"), { kind: "place", place: "C:\\Projects" });
assert.equal(makeCommand("what is the weather"), null);
madeMovedOn();
assert.equal(makeCommand("desktop"), null);

// Deleting and renaming: "it" is what was just made; a name needs "folder", "file" or an extension.
const del = (name: string, what = "", place = "") => ({ kind: "delete", name, what, place });
const ren = (name: string, to: string, what = "", place = "") => ({ kind: "rename", name, what, place, to });
noteMade(".arcanus/Hello World");
for (const [said, want] of [
  ["delete it", del("")],
  ["delete the folder", del("", "folder")],
  ["Can you delete the folder you made?", del("", "folder")],
  ["remove that folder", del("", "folder")],
  ["delete the folder Hello World", del("Hello World", "folder")],
  ["delete the Hello World folder", del("Hello World", "folder")],
  ["delete the folder named Letters to Mom", del("Letters to Mom", "folder")],
  ["delete Hello World", del("Hello World")],
  ["delete todo.txt", del("todo.txt", "file")],
  ["delete the notes folder on my desktop", del("notes", "folder", "my desktop")],
  ["delete the notes folder from my desktop", del("notes", "folder", "my desktop")],
  ["rename it to Projects", ren("", "Projects")],
  ["rename the folder to Projects", ren("", "Projects", "folder")],
  ["rename Hello World to Projects", ren("Hello World", "Projects")],
  ["rename the letters to mom folder to archive", ren("letters to mom", "archive", "folder")],
  ["rename the folder Hello World to \"Go to Market\"", ren("Hello World", "Go to Market", "folder")],
  ["edit the folder name to Projects", ren("", "Projects", "folder")],
  ["change its name to Projects", ren("", "Projects")],
  ["change the name of the Hello World folder to Projects", ren("Hello World", "Projects", "folder")],
  ["change the Hello World folder's name to Projects", ren("Hello World", "Projects", "folder")],
  ["edit the folder name", ren("", "", "folder")],
  ["rename it", ren("", "")],
] as const) assert.deepEqual(makeCommand(said), want, said);
for (const said of [
  "how do I delete a folder", "delete a file", "delete all files", "delete the last line in notepad", "delete this file in notepad",
  "delete the clock artifact", "delete clock.html", "delete my account", "remove the background", "change your name to Bob",
  "change my name to Gianne", "rename yourself to Bob", "delete the memory of yesterday",
]) assert.equal(makeCommand(said), null, said);
madeMovedOn();
assert.equal(makeCommand("delete it"), null); // the talk moved on: "it" is no longer what I made

// Opening what is there: a folder or file by name, with its place, or the place itself.
const opens = (name: string, what = "", place = "") => ({ kind: "open", name, what, place });
for (const [said, want] of [
  ["open my downloads folder", opens("", "", "my downloads folder")],
  ["Can you open the downloads folder please?", opens("", "", "the downloads folder")],
  ["open downloads", opens("", "", "downloads")],
  ["show me the files in my documents", opens("", "", "my documents")],
  ["go to my desktop", opens("", "", "my desktop")],
  ["open my computer", opens("", "", "computer")],
  ["open the D drive", opens("", "", "D:")],
  ["open your files", opens("", "", "my files")],
  ["open the file system", opens("", "", "my files")],
  ["open C:\\Projects\\web", opens("", "", "C:\\Projects\\web")],
  ["open C:\\Users\\me\\notes.txt", opens("", "", "C:\\Users\\me\\notes.txt")],
  ["open the memory folder", opens("memory", "folder")],
  ["open the folder called Letters to Mom", opens("Letters to Mom", "folder")],
  ["open folder Projects", opens("Projects", "folder")],
  ["show me the Lendbook folder on my desktop", opens("Lendbook", "folder", "my desktop")],
  ["open the Lendbook folder on my computer", opens("Lendbook", "folder")],
  ["open the notes file", opens("notes", "file")],
  ["open resume.pdf", opens("resume.pdf", "file")],
  ["open my cover letter.docx in my documents", opens("cover letter.docx", "file", "my documents")],
  ["open page.tsx in the app folder", opens("page.tsx", "file", "the app folder")],
  ["open budget in the finance folder", opens("budget", "", "the finance folder")],
  ["open a folder", opens("", "folder")],
] as const) assert.deepEqual(makeCommand(said), want, said);
for (const said of [
  "open notepad", "open youtube", "open example.com", "open github.com/vercel/next.js", "open file explorer", "open files", "open the world map",
  "open page.tsx", "open your source code", "open spotify on my computer", "open photoshop on my desktop", "open music", "show me pictures of cats",
  "show me how to open a file", "show me the folder structure", "open the file and type hello", "open the photos app", "go to youtube and search asmr",
  "open bun.sh", "go home", "open the terms and conditions page", "open the search engine", "show me Lagos on the map", "open source",
]) assert.equal(makeCommand(said), null, said);

// Running a file in the terminal: by its name, its place or its path, "it", or the one open in the editor.
const runs = (name: string, place = "", which?: "it" | "open") => ({ kind: "run", name, place, ...(which ? { which } : {}) });
for (const [said, want] of [
  ["run hello.py", runs("hello.py")],
  ["Can you run the file hello.py in your terminal please?", runs("hello.py")],
  ["run python hello.py", runs("hello.py")],
  ["run hello.py and tell me what it says", runs("hello.py")],
  ["execute test.js on my desktop", runs("test.js", "my desktop")],
  ["run test.js from my downloads folder", runs("test.js", "my downloads folder")],
  ["run C:\\work\\my app.js", runs("C:\\work\\my app.js")],
  ["start server.js", runs("server.js")],
  ["open hello.py and run it", runs("hello.py")],
  ["run the hello file", runs("hello")],
  ["run it", runs("", "", "it")],
  ["run it again in the terminal", runs("", "", "it")],
  ["run the script", runs("", "", "it")],
  ["run this file", runs("", "", "open")],
  ["run the code in the editor", runs("", "", "open")],
  ["run a file", runs("")],
] as const) assert.deepEqual(makeCommand(said), want, said);
for (const said of [
  "run the backup script", "run script recent-notes", "run notepad", "start it", "start the program", "run tests", "run hello.py every day at 8", "run for president",
  "run npm install", "run it by me", "run the file manager", "how do I run a file", "launch spotify",
]) assert.equal(makeCommand(said), null, said);
// "… and run it": saved first, and never part of the file's name or its text, unless it isn't one I can run.
assert.deepEqual(makeCommand("write a python script that prints hello and run it in the terminal"), { kind: "code", name: "", place: "", run: true });
assert.equal(codeName("write a python script that prints hello and run it in the terminal", "python"), "prints-hello.py");
assert.deepEqual(makeCommand("make a file hello.py saying print('hi') and run it"), { kind: "file", name: "hello.py", place: "", content: "print('hi')", run: true });
assert.deepEqual(makeCommand("make a file todo.txt saying wash the car and run it"), { kind: "file", name: "todo.txt", place: "", content: "wash the car and run it" });
// "It" is the file last made, opened or run, until the talk moves on or it is deleted.
noteShown("a/hello.py");
assert.equal(lastShown(), "a/hello.py");
madeMovedOn();
assert.equal(lastShown(), "");
// What is said of a run is what it printed, or why it stopped.
assert.equal(ranReply("a.py", { out: "hi\n", code: 0 }), "I ran a.py in my terminal. It printed:\n\n```text\nhi\n```");
assert.equal(ranReply("a.py", { out: "", code: 0 }), "I ran a.py in my terminal. It finished without printing anything.");
assert.match(ranReply("a.py", { out: "boom", code: 1 }), /stopped with an error, code 1\. It printed:\n\n```text\nboom/);
assert.match(ranReply("a.py", { out: "not found", code: 9009 }), /python isn't installed/);
assert.match(ranReply("s.js", { out: "listening", code: 0, going: true }), /is running in my terminal\. Ctrl\+C there stops it\. So far/);
const long = ranReply("a.py", { out: Array.from({ length: 40 }, (_, i) => `row ${i}`).join("\n"), code: 0 });
assert.ok(long.includes("The end of what it printed") && long.includes("row 39") && !long.includes("row 20\n"));

assert.deepEqual(codeBlock("Here:\n```python\nprint('hi')\n```\nDone."), { lang: "python", code: "print('hi')\n", cut: false });
assert.deepEqual(codeBlock("```js\nlet a = 1"), { lang: "js", code: "let a = 1\n", cut: true });
assert.equal(codeBlock("No code here."), null);
assert.equal(codeName("write a python script that prints hello world", "python"), "prints-hello-world.py");
assert.equal(codeName("code me a calculator in html", ""), "calculator.html");
assert.equal(codeName("write it", "js", "add"), "add.js");

for (const said of [`I created a folder named "Hello World", Sir.`, "I've just saved the file for you.", "I made you a new folder.", "The file has been created on your desktop."]) assert.equal(claimsFileWork(said), true, said);
for (const said of ["To create a folder, right-click and choose New.", "I can create folders.", "I made a mistake in my last answer.", "You saved the file yesterday."]) assert.equal(claimsFileWork(said), false, said);
// A "yes" sent before "Shall I create …?" was asked is not its answer.
assert.equal(madeSentTooSoon(Date.now() - 5000), false); // nothing asked
awaitReply("yes");
assert.equal(madeSentTooSoon(Date.now() - 5000), true);
assert.equal(madeSentTooSoon(Date.now() + 5), false);
awaitReply(null);
console.log("files ok");
