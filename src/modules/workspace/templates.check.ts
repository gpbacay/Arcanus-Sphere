// Run: node src/modules/workspace/templates.check.ts   (Node 22.18+ strips the types)
// The working artifacts Arcanus makes by name: which name gets which, and that each one's script is JavaScript that
// parses. Running them needs a browser: scripts/e2e.mjs makes one and checks it keeps what it is given.
import assert from "node:assert/strict";
import { TEMPLATE_KINDS, templateFor } from "./templates.ts";

for (const [name, kind] of [
  ["clock", "clock"],
  ["World Time", "clock"],
  ["pomodoro timer", "timer"],
  ["countdown", "timer"],
  ["timer clock", "timer"],
  ["todo list", "checklist"],
  ["to-do", "checklist"],
  ["shopping checklist", "checklist"],
  ["my tasks", "checklist"],
  ["notes", "notes"],
  ["scratch pad", "notes"],
  ["journal", "notes"],
  ["push-up counter", "counter"],
  ["tally", "counter"],
]) {
  assert.equal(templateFor(name)?.kind, kind, name);
}
for (const name of ["weather", "e2e probe", "timeline", "notation", "countless"]) assert.equal(templateFor(name), null, name);
assert.deepEqual(TEMPLATE_KINDS, ["timer", "clock", "checklist", "notes", "counter"]);

for (const kind of TEMPLATE_KINDS) {
  const name = { timer: "pomodoro timer", clock: "clock", checklist: "todo", notes: "notes", counter: "counter" }[kind]!;
  const template = templateFor(name)!;
  const page = template.html("My Thing");
  assert.match(page, /<title>My Thing<\/title>/, kind);
  assert.match(template.about, /\.$/, kind);
  // Its script parses (it runs only in a sealed frame, with `arcanus` handed in, so it is parsed here, not run).
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, kind);
  assert.doesNotThrow(() => new Function("arcanus", scripts[0]), kind);
  // What a checklist, a note, a counter and a timer keep goes through the store, never the network.
  if (kind !== "clock") assert.match(scripts[0], /arcanus\.call\("store\.set"/, kind);
  assert.doesNotMatch(page, /https?:\/\/|fetch\(|localStorage/, kind);
}
console.log("templates ok");
