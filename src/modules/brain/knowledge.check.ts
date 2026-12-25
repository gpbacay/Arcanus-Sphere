// Run: node src/modules/brain/knowledge.check.ts
// What Arcanus reads about itself for a question about itself: the note that answers it, and no note that only shares a
// common word. With no note, or the wrong one, a small model makes a life up. No model runs.
import assert from "node:assert/strict";
import { selfNotes } from "./knowledge.ts";
import { decide, routerMemory } from "./routes.ts";

const ids = (text: string) => selfNotes(text).map((n) => n.id);
const memory = routerMemory();
for (const text of ["are you alive?", "are you human?", "are you a robot", "do you have feelings?", "how old are you?", "do you sleep", "are you conscious", "do you have a family?", "are you real?"]) {
  assert.equal(ids(text)[0], "nature", `${text} -> ${ids(text)}`);
  const d = await decide(memory, text);
  assert.ok(d.aboutSelf || d.route === "about" || d.route === "personality", `${text} is taken as a question about me`);
}
// Who I am is the biography, first, and not whatever else holds "tell me".
for (const text of ["tell me about yourself", "who are you", "what is your name"]) assert.equal(ids(text)[0], "identity", `${text} -> ${ids(text)}`);
assert.ok(!ids("tell me about yourself").includes("planner"));
// The note that answers is one of the two the model reads.
for (const [text, id] of Object.entries({
  "how does your voice work": "voice", "what voice do you use": "voice", "are my messages sent to a server": "local", "is my data private": "local", "what is the sphere": "sphere",
  "which language model are you": "smollm2", "what is hippocampus": "memory", "how do you remember things": "memory", "what is arc 1": "arc1", "where is your source code": "source",
  "what tech stack are you built with": "stack", "can you use my computer": "device", "what is your planner": "planner", "can you edit your own files": "files", "how do you search": "browser",
  "where does your name come from": "origin", "how do you decide what to do": "thoughts",
  "can you see images": "vision", "can you look at a photo": "vision", "can you watch a video": "vision", "are my pictures uploaded": "vision",
})) assert.ok(ids(text).includes(id), `${text} -> ${ids(text)}`);
// Nothing of mine is about these.
for (const text of ["I love you", "you are wrong"]) assert.deepEqual(ids(text), [], text);
console.log("knowledge ok");
