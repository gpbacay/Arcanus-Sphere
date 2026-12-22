// Run: node src/shared/pane.check.ts
import assert from "node:assert/strict";
import { AR_ENGINE, CHAT, chatClosed, chatOpened, chatShown, closed, editorInArtifacts, onlyChat, osDrawsEditor, picked, placed, runningArtifact, shifted, shownAt, type View } from "./sections.ts";

const blank = (): View => ({ left: null, center: "artifacts", right: "os", chat: true, expanded: null, artifact: "", artifactBack: "", front: "chat" });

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

// Over any other artifact it isn't drawn: opening it chooses its own tab, and closing that goes back to the artifact.
s = { ...blank(), ...picked(blank(), "search-engine.html") };
assert.equal(chatShown(s), false);
s = chatOpened(s, false);
assert.deepEqual([chatShown(s), s.artifact, s.artifactBack], [true, CHAT, "search-engine.html"]);
assert.equal(runningArtifact(s), "search-engine.html"); // a question there is still about the page you came from
assert.equal(chatClosed(s, false).artifact, "search-engine.html");
assert.equal(chatShown(closed(s, "artifacts")), false);

// It goes with the Artifacts' section; with that pane closed, asking for the chat opens it.
assert.equal(shownAt(shifted(blank(), "artifacts", "left"), "chat"), "left");
s = chatOpened(closed(blank(), "artifacts"), false);
assert.deepEqual([s.center, s.artifact, chatShown(s)], ["artifacts", CHAT, true]);

// A phone has it as a page of its own, in front of whatever is open.
s = chatOpened({ ...blank(), chat: false, front: "artifacts", artifact: "search-engine.html" }, true);
assert.deepEqual([s.front, s.artifact, shownAt(s, "chat")], [CHAT, "search-engine.html", "center"]);
assert.equal(chatClosed(s, true).front, "artifacts");
assert.equal(closed({ ...blank(), front: "artifacts" }, "artifacts").front, CHAT);

// Opening a page into a taken section replaces what was there. The Artifacts' home is the center.
s = placed({ ...blank(), center: "os", right: null }, "artifacts");
assert.deepEqual([s.left, s.center, s.right], [null, "artifacts", null]);

// Opening a file switches to the editor and remembers the artifact. Closing the Operating System keeps the editor tab.
s = { ...blank(), ...picked(blank(), "search-engine.html") };
s = { ...s, ...picked(s, "editor") };
assert.equal(s.artifact, "editor");
assert.equal(s.artifactBack, "search-engine.html");
s = closed(s, "os");
assert.equal(s.artifact, "editor");
assert.equal(s.right, null);
assert.equal(editorInArtifacts(s), true);

const open = blank();
assert.equal(osDrawsEditor(open), false);
assert.equal(editorInArtifacts(open), true);
assert.equal(editorInArtifacts({ ...open, right: null, artifact: "search-engine.html" }), false);
assert.equal(osDrawsEditor({ ...open, expanded: "right" }), true);
assert.equal(editorInArtifacts({ ...open, left: "artifacts", center: "os", right: null }), false);
assert.deepEqual([onlyChat(open).center, onlyChat(open).right, onlyChat(open).front], [null, null, CHAT]);

// The AR Engine is on screen by default, so it is not read with a message. Another artifact on screen is.
assert.equal(runningArtifact({ ...blank(), artifact: "sphere.html" }), "");
assert.equal(runningArtifact({ ...blank(), artifact: "game.html" }), "game.html");
assert.equal(runningArtifact({ ...blank(), artifact: "knowledge-graph" }), "");
assert.equal(runningArtifact({ ...closed(blank(), "artifacts"), artifact: "game.html" }), "");

console.log("pane ok");
