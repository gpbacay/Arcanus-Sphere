// Run: node src/modules/device/command.check.ts
import assert from "node:assert/strict";
import { appLines, deviceCommand, deviceUsed, expectAnswer, focusTarget, keyName, looks, matchApp, movedOn, parseTree, pickElement, risky, riskyKey, scrollTarget, specLines, typedKeys, type Specs } from "./command.ts";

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
