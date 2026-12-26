// Run: node src/shared/pane.check.ts
import assert from "node:assert/strict";
import { AR_ENGINE, barFor, CHAT, chatBuiltIn, chatClosed, chatDocks, chatInTabs, chatMoved, chatOpened, chatShown, chatTabbed, closed, editorInArtifacts, GRAPH, hasBar, hasChat, onlyChat, EDITOR, filesDrawEditor, picked, placed, runningArtifact, SETTINGS, settingsClosed, shifted, shownAt, toggled, type View } from "./sections.ts";

const blank = (): View => ({ narrow: false, left: null, center: "artifacts", right: "files", chat: true, chatTab: false, chatFront: true, thoughts: true, thoughtsMin: false, expanded: null, artifact: "", artifactBack: "", front: "chat", settings: null });

// The chat is a column of the code editor while it is open, and is closed there without leaving it. Opened by its tab, the two
// are together again; closed from its tab, it stays closed.
let s: View = { ...blank(), artifact: EDITOR };
assert.equal(chatShown(s), true);
s = chatClosed(s, false);
assert.deepEqual([chatShown(s), s.chat, s.artifact, s.center], [false, false, EDITOR, "artifacts"]);
s = { ...s, ...picked(s, CHAT) };
assert.deepEqual([chatShown(s), s.artifact], [true, CHAT]);
s = { ...s, ...picked(s, EDITOR) };
assert.deepEqual([chatShown(s), s.artifact], [true, EDITOR]);
assert.equal(chatShown({ ...chatClosed(s, false), artifact: EDITOR }), false);

// Moved in among the files, it is one of the editor's tabs: hidden behind the file that is shown, and in front again by its own
// tab, the sidebar's button or being moved back to the right. Closed, it opens where it was.
s = chatMoved({ ...blank(), ...picked(blank(), EDITOR) }, true);
assert.deepEqual([chatInTabs(s), chatShown(s), s.front], [true, true, CHAT]);
const behind: View = { ...s, chatFront: false };
assert.deepEqual([chatInTabs(behind), chatShown(behind)], [true, false]);
for (const to of [chatOpened(behind, false), chatTabbed(behind), toggled(behind, CHAT, false)]) assert.deepEqual([chatInTabs(to), chatShown(to), to.artifact], [true, true, EDITOR]);
assert.equal(chatTabbed(s).artifact, CHAT); // in front already: its whole tab
assert.deepEqual([chatInTabs(chatMoved(behind, false)), chatShown(chatMoved(behind, false))], [false, true]);
assert.deepEqual([chatInTabs(chatClosed(s, false)), chatShown(chatOpened(chatClosed(s, false), false)), chatOpened(chatClosed(s, false), false).chatTab], [false, true, true]);
// From the chat's own tab it goes beside the code; a file in front hides it from no other artifact, or on a phone.
s = chatMoved({ ...blank(), ...picked(blank(), CHAT) }, false);
assert.deepEqual([s.artifact, chatShown(s), chatInTabs(s)], [EDITOR, true, false]);
assert.deepEqual([chatShown({ ...behind, artifact: AR_ENGINE }), chatInTabs({ ...behind, narrow: true })], [false, false]);

// On a phone it is over the AR Engine, whatever was closed elsewhere, as long as that pane is open. In a wide window nothing
// is: the AR Engine has its message box as its search field, and the sidebar's button opens the chat's own tab and comes back.
for (const under of ["", AR_ENGINE]) {
  s = { ...blank(), artifact: under, chat: false, narrow: true };
  assert.deepEqual([chatBuiltIn(under, true), chatShown(s), shownAt(s, "chat"), barFor(s)], [true, true, "center", ""]);
  assert.equal(chatShown(closed(s, "artifacts")), false);
  s = { ...s, narrow: false };
  assert.deepEqual([chatBuiltIn(under, false), chatShown(s), barFor(s)], [false, false, AR_ENGINE]);
  s = toggled(s, CHAT, false);
  assert.deepEqual([s.artifact, chatShown(s), barFor(s)], [CHAT, true, ""]);
  s = toggled(s, CHAT, false);
  assert.deepEqual([s.artifact, chatShown(s)], [under, false]);
}
assert.deepEqual([EDITOR, CHAT, GRAPH, "world-map.html"].map((a) => chatBuiltIn(a, true)), [false, false, false, false]);

// Its tab pressed in the code editor, where it is docked at the right: closed there, it comes back there. Open there already,
// or from the AR Engine, its own tab opens.
assert.deepEqual([EDITOR, AR_ENGINE, CHAT, GRAPH].map(chatDocks), [true, false, false, false]);
s = chatTabbed(chatClosed({ ...blank(), artifact: EDITOR }, false));
assert.deepEqual([chatShown(s), s.artifact, s.front], [true, EDITOR, CHAT]);
assert.equal(chatTabbed(s).artifact, CHAT);
s = chatClosed({ ...blank(), ...picked(blank(), AR_ENGINE) }, false);
assert.deepEqual([chatTabbed(s).artifact, chatTabbed(s).chat], [CHAT, true]);

// A phone has no room beside a page: there it is drawn over the AR Engine only.
assert.deepEqual(["", AR_ENGINE, "world-map.html", GRAPH, "search-engine.html", EDITOR].map((a) => hasChat(a, true)), [true, true, false, false, false, false]);

// The AR Engine, the map, the search engine, the Graph Engine and the Planner have only its message box, as their field, whether the chat is open
// or closed elsewhere: its column isn't there, so asking for the chat opens its tab, and closing that goes back.
for (const under of [AR_ENGINE, "world-map.html", "search-engine.html", GRAPH, "planner-engine.html"]) {
  s = { ...blank(), ...picked(blank(), under), thoughtsMin: true };
  assert.deepEqual([hasBar(under), barFor(s), barFor({ ...s, chat: false }), chatShown(s), hasChat(under)], [true, under, under, false, false]);
  for (const to of [chatOpened(s, false), chatTabbed(s), chatTabbed({ ...s, chat: false }), toggled(s, CHAT, false)]) {
    assert.deepEqual([chatShown(to), to.artifact, barFor(to), to.thoughtsMin], [true, CHAT, "", true]);
    assert.equal(barFor(chatClosed(to, false)), under);
  }
  assert.equal(barFor(closed(s, "artifacts")), "");
  // On a phone the bar is on the Artifacts' page, and the chat is a page of its own.
  assert.deepEqual(([CHAT, "artifacts"] as const).map((front) => barFor({ ...s, narrow: true, front })), ["", under]);
}
assert.deepEqual([EDITOR, CHAT, "game.html"].map((a) => barFor({ ...blank(), artifact: a })), ["", "", ""]);

// Over any other artifact it isn't drawn: opening it chooses its own tab, and closing that goes back to the artifact.
s = { ...blank(), ...picked(blank(), "planner-engine.html") };
assert.equal(chatShown(s), false);
s = chatOpened(s, false);
assert.deepEqual([chatShown(s), s.artifact, s.artifactBack], [true, CHAT, "planner-engine.html"]);
assert.equal(runningArtifact(s), "planner-engine.html"); // a question there is still about the page you came from
assert.equal(chatClosed(s, false).artifact, "planner-engine.html");
assert.equal(chatShown(closed(s, "artifacts")), false);

// It goes with the Artifacts' section; with that pane closed, asking for the chat opens it.
assert.equal(shownAt(shifted(placed(shifted(blank(), "files", "center"), "files"), "artifacts", "left"), "chat"), "left");
s = chatOpened(closed(blank(), "artifacts"), false);
assert.deepEqual([s.center, s.artifact, chatShown(s)], ["artifacts", CHAT, true]);

// A phone has it as a page of its own, in front of whatever is open.
s = chatOpened({ ...blank(), chat: false, front: "artifacts", artifact: "search-engine.html" }, true);
assert.deepEqual([s.front, s.artifact, shownAt(s, "chat")], [CHAT, "search-engine.html", "center"]);
assert.equal(chatClosed(s, true).front, "artifacts");
assert.equal(closed({ ...blank(), front: "artifacts" }, "artifacts").front, CHAT);

// Opening a page into a taken section replaces what was there. The Artifacts' home is the center.
s = placed({ ...blank(), center: "files", right: null }, "artifacts");
assert.deepEqual([s.left, s.center, s.right], [null, "artifacts", null]);

// Opening a file switches to the editor and remembers the artifact. Closing the File System keeps the editor tab.
s = { ...blank(), ...picked(blank(), "search-engine.html") };
s = { ...s, ...picked(s, "editor") };
assert.equal(s.artifact, "editor");
assert.equal(s.artifactBack, "search-engine.html");
s = closed(s, "files");
assert.equal(s.artifact, "editor");
assert.equal(s.right, null);
assert.equal(editorInArtifacts(s), true);

const open = blank();
assert.equal(filesDrawEditor(open), false);
assert.equal(editorInArtifacts(open), true);
assert.equal(editorInArtifacts({ ...open, right: null, artifact: "search-engine.html" }), true); // its tab is there with no file open, and with the File System closed
assert.equal(filesDrawEditor({ ...open, expanded: "right" }), true);
assert.equal(editorInArtifacts({ ...open, left: "artifacts", center: "files", right: null }), false);
assert.deepEqual([onlyChat(open).center, onlyChat(open).right, onlyChat(open).front], [null, null, CHAT]);

// The center is never left empty: the page still open fills it, and goes back to its own side when the center has one.
s = closed(blank(), "artifacts");
assert.deepEqual([s.right, shownAt(s, "files"), filesDrawEditor(s), editorInArtifacts(s)], ["files", "center", true, false]);
s = placed(s, "artifacts");
assert.deepEqual([shownAt(s, "artifacts"), shownAt(s, "files"), filesDrawEditor(s)], ["center", "right", false]);
s = closed(shifted(blank(), "artifacts", "right"), "files"); // the same for the Artifacts, from either side
assert.deepEqual([s.right, shownAt(s, "artifacts"), shownAt(s, "files")], ["artifacts", "center", null]);
// One page on each side: the Artifacts take the center, unless the other is expanded over it.
s = shifted(blank(), "artifacts", "left");
assert.deepEqual([shownAt(s, "artifacts"), shownAt(s, "files")], ["center", "right"]);
s = { ...s, expanded: "right" };
assert.deepEqual([shownAt(s, "artifacts"), shownAt(s, "files")], ["left", "right"]);
// Closed while a side was expanded, the center's page finds it expanded when it comes back.
s = closed({ ...blank(), expanded: "right" }, "artifacts");
assert.deepEqual([shownAt(s, "files"), placed(s, "artifacts").expanded], ["center", "right"]);
assert.equal(shownAt(closed(s, "files"), "files"), null);
// A phone has one page at a time and no center to fill: a file still opens as a page of its own.
s = closed({ ...blank(), narrow: true }, "artifacts");
assert.deepEqual([shownAt(s, "files"), filesDrawEditor(s)], ["right", false]);

// The AR Engine is on screen by default, so it is not read with a message. Another artifact on screen is.
assert.equal(runningArtifact({ ...blank(), artifact: "sphere.html" }), "");
assert.equal(runningArtifact({ ...blank(), artifact: "game.html" }), "game.html");
assert.equal(runningArtifact({ ...blank(), artifact: "knowledge-graph" }), "");
assert.equal(runningArtifact({ ...closed(blank(), "artifacts"), artifact: "game.html" }), "");

// Settings is a tab while it is open. Closing it goes back to the tab it was opened over, the chat's and the editor's
// too, and leaves you where you are if that is another tab by then. It is never the artifact read with a message.
for (const from of ["world-map.html", CHAT, "editor", ""]) {
  s = { ...blank(), ...picked(blank(), "search-engine.html") };
  s = { ...s, ...picked(s, from) };
  s = { ...s, ...picked(s, SETTINGS) };
  assert.deepEqual([s.artifact, !!s.settings, runningArtifact(s)], [SETTINGS, true, ""]);
  s = { ...s, ...picked(s, SETTINGS) }; // asked for again while it is in front
  assert.notEqual(s.artifactBack, SETTINGS);
  s = settingsClosed(s, false);
  assert.deepEqual([s.artifact, s.settings], [from, null]);
}
s = { ...blank(), ...picked(blank(), SETTINGS) };
s = settingsClosed({ ...s, ...picked(s, "world-map.html") }, false);
assert.deepEqual([s.artifact, s.settings], ["world-map.html", null]);
// On a phone the page it was opened from comes back to the front, unless that was closed meanwhile.
const phone: View = { ...blank(), narrow: true, right: null, artifact: AR_ENGINE, front: CHAT };
s = placed({ ...phone, ...picked(phone, SETTINGS) }, "artifacts");
assert.equal(s.front, "artifacts");
assert.deepEqual([settingsClosed(s, true).front, settingsClosed(s, true).artifact], [CHAT, AR_ENGINE]);
assert.equal(settingsClosed({ ...s, chat: false }, true).front, CHAT); // the AR Engine's own is never closed
s = { ...phone, artifact: "planner-engine.html" };
s = placed({ ...s, ...picked(s, SETTINGS) }, "artifacts");
assert.deepEqual([settingsClosed(s, true).front, settingsClosed({ ...s, chat: false }, true).front], [CHAT, "artifacts"]);

console.log("pane ok");
