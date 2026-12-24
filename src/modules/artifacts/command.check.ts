// Run: node src/modules/artifacts/command.check.ts   (Node 22.18+ strips the types)
// The messages that ask Arcanus to manage its artifacts, and which artifact a name means.
import assert from "node:assert/strict";
import { artifactCommand, builtInPage, matchArtifact } from "./command.ts";

const cases: [string, unknown][] = [
  ["list your artifacts", { kind: "list" }],
  ["What artifacts do you have?", { kind: "list" }],
  ["open the artifacts pane", { kind: "list" }],
  ["open the world map", { kind: "open", name: "world map" }],
  ["show me the map", { kind: "open", name: "map" }],
  ["please open the timer artifact", { kind: "open", name: "timer" }],
  ["launch artifact called Pomodoro", { kind: "open", name: "Pomodoro" }],
  ["make a new artifact called Pomodoro timer", { kind: "new", name: "Pomodoro timer" }],
  ["create an artifact named \"todo list\"", { kind: "new", name: "todo list" }],
  ["new artifact clock", { kind: "new", name: "clock" }],
  ["make a timer artifact", { kind: "new", name: "timer" }],
  ["build me a todo list artifact", { kind: "new", name: "todo list" }],
  ["create a new notes artifact", { kind: "new", name: "notes" }],
  ["edit the search engine", { kind: "edit", name: "search engine" }],
  ["edit the code of the clock artifact", { kind: "edit", name: "clock" }],
  ["hide the graph of thought", { kind: "disable", name: "graph of thought" }],
  ["turn on the clock artifact", { kind: "enable", name: "clock" }],
  ["delete the clock artifact", { kind: "delete", name: "clock" }],
  ["remove clock.html", { kind: "delete", name: "clock.html" }],
  ["restore the world map", { kind: "restore", name: "world map" }],
  ["hide the planner", { kind: "disable", name: "planner" }],
  ["open the knowledge graph", { kind: "open", name: "knowledge graph" }],
  ["open the graph engine", { kind: "open", name: "graph engine" }],
  ["open the code editor", { kind: "open", name: "code editor" }],
  ["rename the clock artifact to Big Clock", { kind: "rename", name: "clock", to: "Big Clock" }],
  ["edit the sphere", { kind: "edit", name: "sphere" }],
  ["open the 3D viewer", { kind: "open", name: "3D viewer" }],
  ["open the AR engine", { kind: "open", name: "AR engine" }],
];
for (const [text, want] of cases) assert.deepEqual(artifactCommand(text), want, text);

// Not about artifacts: the web, apps, chat, the source, and words that only mention one.
for (const text of ["open github", "open notepad", "go to youtube", "show me the map of japan", "remove the stain from my shirt", "remove the artifact from the museum", "run the echo tool", "open page.tsx", "what is an artifact", "tell me about ancient artifacts", "start a timer", "delete artifact", "hello"]) {
  assert.equal(artifactCommand(text), null, text);
}

const items = [
  { name: "graph-of-thought.html", title: "Graph of Thought" },
  { name: "world-map.html", title: "World map" },
  { name: "pomodoro-timer.html", title: "Pomodoro" },
];
assert.equal(matchArtifact("map", items)?.name, "world-map.html");
assert.equal(matchArtifact("graph of thoughts", items)?.name, "graph-of-thought.html");
assert.equal(matchArtifact("pomodoro timer", items)?.name, "pomodoro-timer.html");
assert.equal(matchArtifact("Pomodoro", items)?.name, "pomodoro-timer.html");
assert.equal(matchArtifact("pomodoro-timer.html", items)?.name, "pomodoro-timer.html");
assert.equal(matchArtifact("clock", items), undefined);
assert.equal(matchArtifact("orb", [...items, { name: "sphere.html", title: "Sphere" }])?.name, "sphere.html");
assert.deepEqual(["Graph Engine", "code editor", "world map", "constructor"].map((name) => builtInPage(name)?.id), ["knowledge-graph", "editor", undefined, undefined]);
console.log("artifact command ok");
