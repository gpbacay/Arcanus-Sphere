// Run: node src/modules/chat/asks.check.ts
import assert from "node:assert/strict";
import type { BarHit } from "@/shared/bar";
import { asks, lettered, rowsFor, followed, unread } from "./asks.ts";

// Said to Arcanus: questions, requests, greetings, commands, and the short answers it waits for.
for (const text of [
  "what is the capital of the Philippines", "who's the president", "how far is Cebu from Davao", "is it raining in Tokyo", "Mount Fuji?",
  "show me Mount Fuji on the map", "tell me a story", "explain recursion", "take me to the airport", "open the second one", "open the graph of thought",
  "directions to Cebu City", "go to Tokyo", "i have a meeting later 10pm mark my calendar", "mark my calendar", "find my resume", "turn off the lights please, all of them",
  "yes", "No.", "stop", "go ahead", "hello", "Thanks!", "/help", "/browse example.com", "what’s the time",
]) assert.equal(asks(text), true, text);

// Looked for: names, places, files, addresses, and titles that begin like a request.
for (const text of [
  "", "Mount Fuji", "tokyo", "san francisco ca", "will smith", "open source licences", "play store", "planner-engine.html", "example.com", "http://localhost:3001",
  "*.pdf", "who", "no man's sky", "python list comprehension", "find", "stop sign", "world map", "add-on", "read replica", "you",
]) assert.equal(asks(text), false, text);

// What Enter does comes first, and the other is always offered.
const hit = (label: string): BarHit => ({ id: label, label, icon: "place" });
const kinds = (text: string, hits: BarHit[], opts: { own: boolean; said?: boolean }) => rowsFor(text, hits, opts).map((r) => r.kind).join(" ");
assert.equal(kinds("  ", [], { own: true }), "");
assert.equal(kinds("tok", [hit("Tokyo"), hit("Tokmak")], { own: true }), "find hit hit ask");
assert.equal(kinds("how do I get to Tokyo", [], { own: true }), "ask find");
// The Graph Engine goes to a hit only: with none, the words are for Arcanus.
assert.equal(kinds("plan", [hit("planner")], { own: false }), "hit ask");
assert.equal(kinds("zebra", [], { own: false }), "ask");
// A name that reads like a question is still that name; words sent with a file or a reply are always a message.
assert.equal(kinds("what to pack", [hit("What to pack")], { own: false }), "hit ask");
assert.equal(kinds("Tokyo", [hit("Tokyo")], { own: true, said: true }), "ask find hit");

// The letters typed stand out, accents and case aside.
const shown = (name: string, typed: string) => lettered(name, typed).map((p) => (p.on ? `[${p.text}]` : p.text)).join("");
assert.equal(shown("Mount Fuji", "mou fu"), "[Mou]nt [Fu]ji");
assert.equal(shown("São Paulo", "sao"), "[São] Paulo");
assert.equal(shown("Cebu City", "xyz"), "Cebu City");

// Under the bar: the last thing said since the conversation was read, with its answer, and nothing once that is put away.
const line = (id: string, role: string, kind?: string) => ({ id, role, kind });
const talk = [line("hi", "assistant", "boot"), line("q1", "user"), line("a1", "assistant"), line("q2", "user"), line("a2", "assistant")];
const ids = (seen: string, all = talk) => unread(all, seen).map((m) => m.id).join(" ");
assert.equal(ids("a1"), "q2 a2");
assert.equal(ids("hi"), "q2 a2"); // the last exchange, not all of them
assert.equal(ids("a2"), "");
assert.equal(ids("", talk.slice(0, 1)), ""); // its introduction asks nothing of you
assert.equal(ids("a1", talk.slice(0, 4)), "q2"); // still being written
assert.equal(ids("q2"), ""); // put away before the answer was done: it doesn't come back with it
assert.equal(ids("q2", [...talk, line("n", "assistant", "notice")]), "n"); // a reminder does
assert.equal(ids("a2", [...talk, line("n", "assistant", "notice")]), "n");

// On the search engine's page it is all of it from the question it began with, for as long as that is in the conversation.
const on = (first: string, seen = "a2", all = talk) => followed(all, seen, first).map((m) => m.id).join(" ");
assert.equal(on("q1"), "q1 a1 q2 a2");
assert.equal(on("q2"), "q2 a2");
assert.equal(on("hi"), "q1 a1 q2 a2"); // never its introduction
assert.equal(on("", "a1"), "q2 a2"); // nothing gone on from: as under any bar
assert.equal(on("gone", "a2"), ""); // another conversation

console.log("asks ok");

// A field that gives work (the Planner's agents): a request is its own, a question is still Arcanus's.
const firstFor = (text: string) => rowsFor(text, [], { own: true, first: true })[0].kind;
assert.deepEqual(["compare Notion and Obsidian for me", "write the release notes", "what are the agents doing?", "/agents"].map(firstFor), ["find", "find", "ask", "ask"]);
