// Run: node src/shared/pane.check.ts
import assert from "node:assert/strict";
import { AR_ENGINE, CHAT, chatClosed, chatInGraph, chatOpened, chatShown, closed, editorInArtifacts, GRAPH, onlyChat, filesDrawEditor, picked, placed, runningArtifact, SETTINGS, settingsClosed, shifted, shownAt, toggled, type View } from "./sections.ts";

const blank = (): View => ({ narrow: false, left: null, center: "artifacts", right: "files", chat: true, thoughts: true, thoughtsMin: false, expanded: null, artifact: "", artifactBack: "", front: "chat", settings: null });

// The chat floats over the AR Engine and the map while it is open, and is closed there without leaving them.
let s = blank();
assert.equal(chatShown(s), true);
s = chatClosed(s, false);
assert.deepEqual([chatShown(s), s.chat, s.artifact, s.center], [false, false, "", "artifacts"]);
s = chatOpened({ ...s, artifact: "world-map.html" }, false);
assert.deepEqual([chatShown(s), s.artifact], [true, "world-map.html"]);

// Closed over the map or the AR Engine, then opened by its tab: back there, the two are together again. Closed from its
// tab, it stays closed.
for (const under of ["world-map.html", AR_ENGINE]) {
  s = chatClosed({ ...blank(), ...picked(blank(), under) }, false);
  assert.equal(chatShown(s), false);
  s = { ...s, ...picked(s, CHAT) };
  assert.deepEqual([chatShown(s), s.artifact], [true, CHAT]);
  s = { ...s, ...picked(s, under) };
  assert.deepEqual([chatShown(s), s.artifact], [true, under]);
  s = chatClosed({ ...s, ...picked(s, CHAT) }, false);
  assert.deepEqual([chatShown(s), s.artifact], [false, under]);
}

// In the Graph Engine the open chat is under the thoughts: opened, closed, and come back to from its own tab, without
// leaving the graph, and drawn in one of the two places at a time. On a phone it is a page of its own.
s = chatOpened({ ...blank(), chat: false, artifact: GRAPH }, false);
assert.deepEqual([s.artifact, chatShown(s), chatInGraph(s, false), chatInGraph(s, true)], [GRAPH, true, true, false]);
assert.deepEqual([chatClosed(s, false).artifact, chatInGraph(chatClosed(s, false), false)], [GRAPH, false]);
s = { ...s, ...picked(s, CHAT) };
assert.deepEqual([chatShown(s), chatInGraph(s, false)], [true, false]);
assert.equal(chatInGraph({ ...s, ...picked(s, GRAPH) }, false), true);
assert.equal(chatInGraph(closed({ ...blank(), artifact: GRAPH }, "artifacts"), false), false);

// The thoughts minimized: the chat under them is put away too, still open and in its place, and asking for it brings both
// back. Over another artifact, or with the thoughts hidden, it isn't theirs to put away.
s = { ...blank(), artifact: GRAPH, thoughtsMin: true };
assert.deepEqual([chatShown(s), chatInGraph(s, false)], [false, true]);
for (const back of [chatOpened(s, false), toggled(s, CHAT, false)]) assert.deepEqual([chatShown(back), back.thoughtsMin, back.artifact], [true, false, GRAPH]);
assert.equal(chatShown({ ...s, thoughts: false }), true);
s = chatOpened({ ...s, artifact: "world-map.html" }, false);
assert.deepEqual([chatShown(s), s.thoughtsMin], [true, true]);

// Over any other artifact it isn't drawn: opening it chooses its own tab, and closing that goes back to the artifact.
s = { ...blank(), ...picked(blank(), "search-engine.html") };
assert.equal(chatShown(s), false);
s = chatOpened(s, false);
assert.deepEqual([chatShown(s), s.artifact, s.artifactBack], [true, CHAT, "search-engine.html"]);
assert.equal(runningArtifact(s), "search-engine.html"); // a question there is still about the page you came from
assert.equal(chatClosed(s, false).artifact, "search-engine.html");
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
assert.equal(editorInArtifacts({ ...open, right: null, artifact: "search-engine.html" }), false);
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
const phone: View = { ...blank(), right: null, artifact: AR_ENGINE, front: CHAT };
s = placed({ ...phone, ...picked(phone, SETTINGS) }, "artifacts");
assert.equal(s.front, "artifacts");
assert.deepEqual([settingsClosed(s, true).front, settingsClosed(s, true).artifact], [CHAT, AR_ENGINE]);
assert.equal(settingsClosed({ ...s, chat: false }, true).front, "artifacts");

console.log("pane ok");
