// Run: node src/modules/device/command.check.ts
import assert from "node:assert/strict";
import { allowApp, appAllowed, appLines, deviceCommand, deviceSteps, deviceUsed, expectAnswer, focusTarget, keyName, looks, matchApp, movedOn, parseTree, pickElement, pickWindow, plainText, risky, riskyKey, scrollTarget, sentTooSoon, specLines, typedKeys, type Specs } from "./command.ts";

assert.deepEqual(deviceCommand("launch spotify"), { kind: "open", app: "spotify", explicit: true });
assert.deepEqual(deviceCommand("please open the calculator app"), { kind: "open", app: "calculator", explicit: true });
assert.deepEqual(deviceCommand("open notepad"), { kind: "open", app: "notepad", explicit: false });
assert.equal(deviceCommand("go to youtube and search ASMR"), null);
assert.equal(deviceCommand("open youtube and search ASMR"), null);
assert.equal(deviceCommand("start a story about dragons"), null);
assert.equal(deviceCommand("run the echo tool"), null);
assert.deepEqual(deviceCommand("click the Save button in Notepad"), { kind: "click", target: "Save", role: "button", app: "Notepad" });
assert.deepEqual(deviceCommand("click sign in"), { kind: "click", target: "sign in", app: undefined });
assert.deepEqual(deviceCommand("click sign in in chrome"), { kind: "click", target: "sign in", app: "chrome" });
assert.deepEqual(deviceCommand("press enter in notepad"), { kind: "key", key: "Return", app: "notepad" });
assert.deepEqual(deviceCommand("press ctrl+s"), { kind: "key", key: "ctrl+s", app: undefined });
assert.equal(deviceCommand("hit me with a joke"), null);
assert.deepEqual(deviceCommand('type "meet in the park" into notepad'), { kind: "type", text: "meet in the park", app: "notepad" });
assert.deepEqual(deviceCommand("type hello world into notepad"), { kind: "type", text: "hello world", app: "notepad" });
assert.equal(deviceCommand("type of cars that are fast"), null);
assert.deepEqual(deviceCommand("scroll down in chrome"), { kind: "scroll", direction: "down", app: "chrome" });
assert.deepEqual(deviceCommand("what apps are running?"), { kind: "apps" });
assert.deepEqual(deviceCommand("list open windows"), { kind: "apps" });
assert.deepEqual(deviceCommand("how much RAM do I have"), { kind: "specs" });
assert.deepEqual(deviceCommand("what are my computer specs"), { kind: "specs" });
assert.equal(deviceCommand("what is a cpu"), null);
assert.equal(deviceCommand("how much memory do you use"), null);
assert.deepEqual(deviceCommand("read the notepad window"), { kind: "read", app: "notepad" });
assert.deepEqual(deviceCommand("what's on my screen"), { kind: "read" });
assert.deepEqual(deviceCommand("read this page"), { kind: "read" });
assert.deepEqual(deviceCommand("type cats into search"), { kind: "type", text: "cats", app: "search" });
assert.equal(deviceCommand("tell me a joke"), null);
// Scrolling by an amount, shortcuts by name, and double and right clicks.
assert.deepEqual(deviceCommand("Scroll down three times."), { kind: "scroll", direction: "down", pages: 3, app: undefined });
assert.deepEqual(deviceCommand("scroll up half a page in chrome"), { kind: "scroll", direction: "up", pages: 0.5, app: "chrome" });
assert.deepEqual(deviceCommand("scroll down a bit"), { kind: "scroll", direction: "down", pages: 0.3, app: undefined });
assert.deepEqual(deviceCommand("page down"), { kind: "scroll", direction: "down", app: undefined });
assert.equal(deviceCommand("scroll down 99 pages"), null);
// On their own, "undo" and "again" are commands only right after another one.
assert.equal(deviceCommand("undo that"), null);
assert.equal(deviceCommand("again"), null);
deviceUsed();
assert.equal(deviceCommand("again"), null);
deviceUsed(true);
assert.deepEqual(deviceCommand("again"), { kind: "again", scale: 1 });
assert.deepEqual(deviceCommand("next tab"), { kind: "shortcut", name: "next tab", app: undefined });
assert.deepEqual(deviceCommand("Go back in Chrome."), { kind: "shortcut", name: "back", app: "Chrome" });
assert.deepEqual(deviceCommand("undo that"), { kind: "shortcut", name: "undo", app: undefined });
assert.equal(deviceCommand("go back to the story about the dragon"), null);
assert.equal(deviceCommand("can you undo a divorce"), null);
assert.deepEqual(deviceCommand("a little more"), { kind: "again", scale: 0.5 });
assert.equal(deviceCommand("tell me more"), null);
movedOn();
assert.equal(deviceCommand("a little more"), null);
assert.deepEqual(deviceCommand("double click report in file explorer"), { kind: "click", target: "report", how: "double", app: "file explorer" });
assert.deepEqual(deviceCommand("click the search field"), { kind: "click", target: "search", role: "field", app: undefined });
// Yes and no are device commands only while Arcanus waits for one.
assert.equal(deviceCommand("yes"), null);
expectAnswer(true);
assert.deepEqual(deviceCommand("Yes, please."), { kind: "answer", yes: true });
assert.deepEqual(deviceCommand("No, don't."), { kind: "answer", yes: false });
assert.equal(deviceCommand("no one knows"), null);
expectAnswer(false);
assert.equal(deviceCommand("no"), null);

assert.equal(keyName("page down"), "Page_Down");
assert.equal(keyName("Control+Shift+Esc"), "ctrl+shift+Escape");
assert.equal(keyName("f5"), "F5");
assert.deepEqual(typedKeys("Hi 2"), ["shift+h", "i", "space", "2"]);
assert.equal(typedKeys("hello, world"), null);

const apps = [
  { name: "Notepad", id: "notepad" },
  { name: "YouTube Music", id: "yt" },
  { name: "File Explorer", id: "fe" },
  { name: "Google Chrome", id: "chrome" },
];
assert.equal(matchApp(apps, "notepad")?.id, "notepad");
assert.equal(matchApp(apps, "youtube", true), null); // "open youtube" is the site
assert.equal(matchApp(apps, "youtube")?.id, "yt");
assert.equal(matchApp(apps, "explorer")?.id, "fe");
assert.equal(matchApp(apps, "chrome")?.id, "chrome");
assert.equal(matchApp(apps, "photoshop"), null);
// The screenshot that started this: Brave is listed as "Brave", so "brave browser" found nothing.
const browsers = [{ name: "Brave", id: "brave" }, { name: "Google Chrome", id: "chrome" }, { name: "Visual Studio Code", id: "code" }, { name: "Spotify", id: "spotify" }];
for (const [said, id] of [["brave browser", "brave"], ["Brave web browser", "brave"], ["chrome browser", "chrome"], ["vs code", "code"], ["code editor", "code"], ["spotify music player", undefined], ["spotify player", "spotify"], ["browser", undefined], ["web browser", undefined]] as const) assert.equal(matchApp(browsers, said)?.id, id, said);
assert.equal(matchApp(browsers, "brave browser", true)?.id, "brave");
assert.equal(matchApp(browsers, "chrome browser", true), null);
assert.deepEqual(deviceCommand("open my computer's brave browser"), { kind: "open", app: "brave browser", explicit: true, here: true });
assert.deepEqual(deviceCommand("open brave browser"), { kind: "open", app: "brave browser", explicit: true });
for (const text of ["open youtube in browser", "open youtube to your browser", "open the web browser", "open a browser", "open youtube in the browser"]) assert.equal((deviceCommand(text) as { explicit?: boolean } | null)?.explicit ?? false, false, text);

const tree = parseTree(
  [
    "App=notepad (pid 1)",
    'Window: "Untitled - Notepad", App: Notepad.',
    "\t0 window Untitled - Notepad Frame: {x: 0, y: 0, width: 800, height: 600}",
    "\t\t1 menu item File Secondary Actions: Expand Frame: {x: 0, y: 30, width: 40, height: 20}",
    "\t\t2 document Text editor Frame: {x: 0, y: 60, width: 800, height: 500}",
    "\t\t3 button Save as Frame: {x: 0, y: 0, width: 10, height: 10}",
    "\t\t4 button Save Secondary Actions: Invoke Frame: {x: 0, y: 0, width: 10, height: 10}",
  ].join("\n"),
);
assert.equal(tree.length, 5);
assert.deepEqual(tree[1], { index: "1", depth: 2, role: "menu item", title: "File", actions: ["Expand"], area: 800 });
assert.equal(pickElement(tree, "save")?.index, "4");
assert.equal(pickElement(tree, "file")?.index, "1");
assert.equal(pickElement(tree, "print"), null);
const found = parseTree("\t1 edit Search\n\t2 text Results\n\t3 list item Alpha report\n\t4 list item Beta\n\t5 list item Gamma report\n\t6 button Search\n\t7 button Last");
assert.equal(pickElement(found, "search", "field")?.index, "1");
assert.equal(pickElement(found, "search", "button")?.index, "6");
assert.equal(pickElement(found, "second", "result")?.title, "Beta");
assert.equal(pickElement(found, "second report", "item")?.title, "Gamma report");
assert.equal(pickElement(found, "last", "result")?.title, "Gamma report");
assert.equal(pickElement(found, "ninth", "result"), null);
// A dead button takes the focus and nothing else: that is no change. A field taking it is.
const window1 = "\t1 button Dead\n\nScreenshot omitted by include_screenshot=false\n\nThe focused UI element is window X.", window2 = "\t1 button Dead\n\nThe focused UI element is button Dead.";

assert.equal(looks(window1, "button"), looks(window2, "button"));
assert.notEqual(looks(window1, "edit"), looks(window2, "edit"));
// What can't be taken back is asked about; places and everyday buttons are not.
for (const name of ["Send", "Delete", "Don’t save", "Pay now", "Sign in", "send_button", "Place your order"]) assert.ok(risky(name), name);
for (const name of ["Save", "Sent Items", "Deleted Items", "Postcard", "Cancel", "Open", "Information"]) assert.ok(!risky(name), name);
assert.ok(!risky("Send me the report", "list item"));
assert.ok(riskyKey(keyName("shift+delete")) && riskyKey(keyName("alt+f4")) && riskyKey(keyName("ctrl+enter")));
assert.ok(!riskyKey(keyName("ctrl+s")) && !riskyKey("Return"));
assert.equal(scrollTarget(tree), "2");
assert.equal(focusTarget(tree), "2");
assert.equal(focusTarget(parseTree("\t0 window Calc\n\t\t4 button Minimize Calculator\n\t\t46 button Seven")), "46");
assert.deepEqual(appLines("notepad -- notepad [running, pid=1234, window=Untitled - Notepad]\n"), ["notepad: Untitled - Notepad"]);

const specs: Specs = {
  host: "DESK",
  user: "gianne",
  os: { name: "Windows 11 Home", release: "10.0.26200", arch: "x64" },
  cpu: { model: "Intel i5", cores: 8 },
  memory: { total: 16 * 1024 ** 3, free: 4 * 1024 ** 3 },
  disks: [{ path: "C:", total: 512 * 1024 ** 3, free: 100 * 1024 ** 3 }],
  uptime: 3 * 3600 + 120,
};
assert.deepEqual(specLines(specs, "how much ram do I have"), ["**Memory:** 16.0 GB, 4.0 GB free"]);
assert.equal(specLines(specs, "what are my specs").length, 6); // no gpu, battery or screen known
assert.ok(specLines(specs, "how long has my pc been up")[0].includes("3 h 2 min"));

console.log("device ok");

// Steps you list yourself are done in order; anything else is one command, or none.
movedOn();
assert.deepEqual(deviceSteps("open notepad and type hello"), [{ kind: "open", app: "notepad", explicit: false }, { kind: "type", text: "hello", app: undefined }]);
assert.deepEqual(deviceSteps("Open Notepad, type hello, and press enter.")?.map((s) => s.kind), ["open", "type", "key"]);
assert.deepEqual(deviceSteps('type "click here and open" into notepad then press ctrl+s')?.[0], { kind: "type", text: "click here and open", app: "notepad" });
assert.deepEqual(deviceSteps("scroll down and then go back")?.map((s) => s.kind), ["scroll", "shortcut"]);
for (const said of ["type salt and pepper into notepad", "type hello, press any key to start", "open youtube and search asmr", "open facebook and youtube", "read the notepad window and click save", "launch spotify"]) {
  assert.equal(deviceSteps(said), null, said);
}
console.log("steps ok");

// Which window an app name means: its process, or a title that is the app's own, never one that only mentions it.
const listed = [
  "chrome -- chrome [running, pid=11, window=How to use Notepad - Google Chrome]",
  "Code -- Code [running, pid=12, window=notepad.ts - Arcanus - Visual Studio Code]",
  "Notepad -- Notepad [running, pid=13, window=Untitled - Notepad]",
  "ApplicationFrameHost -- ApplicationFrameHost [running, pid=14, window=Calculator]",
  "WINWORD -- WINWORD [running, pid=15, window=Document1 - Word]",
  "msedge -- msedge [running, pid=16, window=New tab - Personal - Microsoft\u200b Edge]",
  "explorer -- explorer [running, pid=17, window=Downloads - File Explorer]",
  "Acrobat -- Acrobat [running, pid=18, window=bill.pdf - Adobe Acrobat Reader (64-bit)]",
  "cmd -- cmd [running, pid=19, window=Alternatives to Notepad]",
].join("\r\n");
for (const [app, pid] of [["Notepad", "13"], ["notepad.exe", "13"], ["calculator", "14"], ["calc", "14"], ["Word", "15"], ["Microsoft Edge", "16"], ["File Explorer", "17"], ["explorer", "17"], ["chrome", "11"], ["Google Chrome", "11"], ["Adobe Acrobat", "18"], ["13", "13"]]) {
  assert.equal(pickWindow(listed, app), pid, app);
}
assert.equal(pickWindow(listed.replace(/.*pid=13.*\r\n/, ""), "Notepad"), null); // closed: not a window that only mentions it
assert.equal(pickWindow(listed, "search"), null);
console.log("windows ok");

// Writing into Notepad: the model writes (or you quote) the text, Arcanus puts it on a blank page.
movedOn();
for (const [said, what] of [
  ["write a shopping list in notepad", "a shopping list"],
  ["Please write a poem about rain into Notepad.", "a poem about rain"],
  ["write me an email to Bob in a new notepad, please", "an email to Bob"],
  ["open notepad and write a shopping list for pancakes", "a shopping list for pancakes"],
  ["jot down buy milk on notepad", "buy milk"],
  ["write a python script in notepad", "a python script"],
]) {
  assert.deepEqual(deviceCommand(said), { kind: "write", what, app: "notepad" }, said);
}
assert.deepEqual(deviceCommand('write "Buy milk, 2 eggs" in notepad'), { kind: "write", what: "Buy milk, 2 eggs", app: "notepad", exact: true });
for (const said of ["write a shopping list", "write a story about a notepad", "how do I write in notepad", "write in notepad", "write a python script"]) {
  assert.equal(deviceCommand(said), null, said);
}
assert.equal(deviceCommand("type hello into notepad")?.kind, "type"); // typed as it is, as before
assert.equal(plainText("Sure! Here's your list:\n\n**Shopping**\n- eggs\n- milk\n\nLet me know if you want more."), "Shopping\n- eggs\n- milk");
assert.equal(plainText("```text\n# Rain\nIt falls.\n```"), "Rain\nIt falls.");
assert.equal(plainText("Here is the plan."), "Here is the plan."); // all there is: kept
console.log("write ok");

// "My computer's calculator" is Calculator: whose computer it is on is not part of its name. It was searched for on the web.
movedOn();
for (const said of ["can you open my computer's calculator?", "open my computers calculator", "open the calculator on my computer", "could you open calculator on this pc please", "use my computer to open the calculator", "I want you to open my laptop's calculator"]) {
  assert.deepEqual(deviceCommand(said), { kind: "open", app: "calculator", explicit: true, here: true }, said);
}
assert.deepEqual(deviceCommand("can you open calculator for me"), { kind: "open", app: "calculator", explicit: false });
assert.deepEqual(deviceCommand("open computer management"), { kind: "open", app: "computer management", explicit: false }); // an app's own name
assert.deepEqual(deviceSteps("open my computer's calculator and press 5"), [{ kind: "open", app: "calculator", explicit: true, here: true }, { kind: "key", key: "5", app: undefined }]);

// Permission is by app: a yes to one is not a yes to another, and a shorter name is the same app.
assert.equal(appAllowed("Calculator"), false);
allowApp("Calculator");
for (const said of ["Calculator", "calculator", "calc"]) assert.equal(appAllowed(said), true, said);
assert.equal(appAllowed("Notepad"), false);
allowApp("Google Chrome");
assert.equal(appAllowed("chrome"), true);
allowApp("Notepad++");
assert.equal(appAllowed("notepad"), false);
assert.equal(appAllowed(""), false);

// Asked "Shall I open Calculator?", a yes may name it again; a yes to something else is not the answer.
expectAnswer(true, ["Calculator"]);
for (const said of ["yes", "Yes, please.", "allow", "yes you can", "yes, open it", "Yes, open the calculator.", "sure, go ahead and open my computer's calculator"]) {
  assert.deepEqual(deviceCommand(said), { kind: "answer", yes: true }, said);
}
assert.deepEqual(deviceCommand("no thanks"), { kind: "answer", yes: false });
for (const said of ["yes, open notepad", "yes, open the door"]) assert.notEqual(deviceCommand(said)?.kind, "answer", said);
expectAnswer(true); // "Shall I click Delete?": only a plain yes
assert.notEqual(deviceCommand("yes, open it")?.kind, "answer");
movedOn();
console.log("permission ok");

// A "yes" sent before the question was asked (it waited in line) is not its answer.
movedOn();
assert.equal(sentTooSoon(Date.now() - 5000), false); // nothing asked
expectAnswer(true);
assert.equal(sentTooSoon(Date.now() - 5000), true);
assert.equal(sentTooSoon(Date.now() + 5), false);
movedOn();
