// Run: node src/modules/brain/context.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { archive, asksAgain, asksName, clipFile, compact, nameIn, coreOf, exchanges, factsIn, followUp, keepTurns, meantOf, newTopic, nextNote, readTurns, recallNotes, touches, unknownOfYours, withSubject } from "./context.ts";
import { asksForExact, halfAsked } from "./shelf.ts";
import { almanac } from "./almanac.ts";

// A follow-up that names only a new subject is read as the question it shortens.
const ph = "who is the president of the philippines?";
assert.equal(followUp("how about america?", ph), "who is the president of america?");
assert.equal(followUp("And Japan", "what is the capital of France"), "what is the capital of Japan");
assert.equal(followUp("what about in Davao?", "what's the weather in Manila today"), "what's the weather in Davao");
assert.equal(followUp("how about Newton?", "how tall was Einstein?"), "how tall was Newton?");
for (const not of ["how about you?", "and why is that?", "what about it", "and another one", "thanks"]) assert.equal(followUp(not, ph), null, not);
assert.equal(followUp("how about america?", ""), null); // nothing before it
assert.equal(followUp("how about cats?", "tell me a joke"), null); // no slot for the new subject
assert.equal(meantOf([ph, "how about america?", "and japan?"]), "who is the president of japan?");
assert.equal(almanac(followUp("how about america?", ph)!, undefined, "2026-12-19")?.country, "United States");

// Stale turns are forgotten; the last exchange and the ones on topic stay.
const talk = [
  { role: "user", content: "who is the president of the philippines?" },
  { role: "assistant", content: "Bongbong Marcos is the President of the Philippines." },
  { role: "user", content: "write a haiku about rain" },
  { role: "assistant", content: "Soft rain on the roof" },
  { role: "user", content: "tell me a joke" },
  { role: "assistant", content: "Why did the chicken cross the road?" },
];
assert.deepEqual(keepTurns(talk, "who is the president of america?"), [...talk.slice(0, 2), ...talk.slice(4)]);
assert.deepEqual(keepTurns(talk, "why?"), talk); // nothing to judge by: all kept
assert.deepEqual(keepTurns(talk.slice(1), "unrelated words entirely"), talk.slice(4)); // a window starting mid-exchange

// A follow-up gets the last subject back in.
assert.equal(withSubject("how far is it", "Kyoto"), "how far is Kyoto");
assert.equal(withSubject("how do I get there by bus", "Toril"), "how do I get to Toril by bus");
assert.equal(withSubject("what's the weather there", "Toril"), "what's the weather in Toril");
assert.equal(withSubject("who founded it?", "mem0"), "who founded mem0?");
assert.equal(withSubject("how old is he", "Linus Torvalds"), "how old is Linus Torvalds");
assert.equal(withSubject("what is her net worth", "Taylor Swift"), "what is Taylor Swift's net worth");
assert.equal(withSubject("what is its population", "Davao"), "what is Davao's population");
assert.equal(withSubject("who founded it", null), null); // nothing to point at
assert.equal(withSubject("who founded Google", "mem0"), null); // nothing pointing back
assert.equal(withSubject("tell me everything you know about how it works and why people use it so much", "mem0"), null); // too long
assert.equal(withSubject("price of $5 it", "a$b"), "price of $5 a$b"); // a "$" in the subject stays itself
assert.ok(asksAgain("who founded it?") && asksAgain("when was it made") && asksAgain("its price?"));
assert.ok(!asksAgain("thanks, that's great") && !asksAgain("what do you think about it"));

// Facts the user states about themself, with a key each, so a newer one replaces the older.
assert.deepEqual(factsIn("I live in Digos."), [{ key: "home", note: "The user lives in Digos." }]);
assert.deepEqual(factsIn("btw I just moved to Davao City now"), [{ key: "home", note: "The user lives in Davao City." }]);
assert.deepEqual(factsIn("My name is Gi. I work as a software developer! How far is Toril?"), [
  { key: "name", note: "The user wants to be called Gi." },
  { key: "work", note: "The user works as a software developer." },
]);
assert.deepEqual(factsIn("I prefer walking"), [{ key: "taste walking", note: "The user prefers walking." }]);
assert.deepEqual(factsIn("I don't like walking"), [{ key: "taste walking", note: "The user doesn't like walking." }]);
assert.deepEqual(factsIn("my favorite color is blue"), [{ key: "favorite color", note: "The user's favorite color is blue." }]);
assert.deepEqual(factsIn("my dog's name is Rex"), [{ key: "dog name", note: "The user's dog is named Rex." }]);
assert.deepEqual(factsIn("I'm from Cebu"), [{ key: "from", note: "The user is from Cebu." }]);
for (const none of ["do I live in Digos?", "call me later", "I like it", "I like you", "I like to think that it works", "what time is it", "I love how this looks", "where do I live"]) assert.deepEqual(factsIn(none), [], none);

// A changed fact ends the old one, dated, instead of erasing it; the same fact again changes nothing.
const digos = { key: "home", note: "The user lives in Digos." };
const davao = { key: "home", note: "The user lives in Davao City." };
const first = nextNote(null, digos, "2026-01-02")!;
assert.equal(first, "The user lives in Digos. (since 2026-01-02)\n");
assert.equal(nextNote(first, digos, "2026-03-04"), null);
const moved = nextNote(first, davao, "2026-12-05")!;
assert.equal(moved, "The user lives in Davao City. (since 2026-12-05)\n\nNo longer true since 2026-12-05: The user lives in Digos. (true from 2026-01-02)\n");
assert.equal(nextNote("The user lives in Digos.\n", davao, "2026-12-05"), "The user lives in Davao City. (since 2026-12-05)\n\nNo longer true since 2026-12-05: The user lives in Digos.\n"); // an undated note from before
let note = moved;
for (const [i, place] of ["Cebu", "Manila", "Iloilo", "Baguio"].entries()) note = nextNote(note, { key: "home", note: `The user lives in ${place}.` }, `2027-0${i + 1}-01`)!;
assert.equal(note.split("\n").filter((l) => l.startsWith("No longer")).length, 3); // only the last few past facts kept
assert.ok(note.startsWith("The user lives in Baguio. (since 2027-04-01)") && note.includes("lives in Iloilo"));
// Core memory: the user's facts as they stand now, undated, for every reply; other notes and past facts stay out.
assert.equal(
  coreOf([
    { id: "about-you-home.md", text: "The user lives in Davao City. (since 2026-12-05)\n\nNo longer true since 2026-12-05: The user lives in Digos." },
    { id: "2026-01-01-groceries.md", text: "Buy milk." },
    { id: "about-you-name.md", text: "The user wants to be called Gi. (since 2026-01-02)" },
  ]),
  "- Lives in Davao City.\n- Wants to be called Gi.",
);
assert.equal(coreOf([{ id: "about-you-a.md", text: "x".repeat(500) }]), ""); // never past its size
// Recall memory: older turns as exchanges, a question with the reply to it.
assert.deepEqual(
  exchanges([
    { role: "user", content: "My car is a red Vios" },
    { role: "assistant", content: "Nice." },
    { role: "user", content: "hi" },
  ]),
  [
    { id: "0", text: "Q: My car is a red Vios\nA: Nice." },
    { id: "2", text: "Q: hi" },
  ],
);
// The source record: other conversations' exchanges, oldest first, each saying where and when, capped to the newest.
const day = (d: string) => new Date(`${d}T12:00:00`).getTime();
const past = archive(
  [
    { id: "b", title: "Cars", turns: [{ role: "user", content: "My car is a red Vios", at: day("2026-12-10") }, { role: "assistant", content: "Nice.", at: day("2026-12-10") }] },
    { id: "a", title: "Trip", turns: [{ role: "user", content: "I flew to Cebu", at: day("2026-12-01") }] },
  ],
  2,
);
assert.deepEqual(past.map((e) => [e.id, e.where]), [["a:0", '"Trip", 2026-12-01'], ["b:0", '"Cars", 2026-12-10']]);
assert.equal(past[1].text, "Q: My car is a red Vios\nA: Nice.");
assert.deepEqual(archive([{ id: "a", title: "T", turns: [1, 2, 3].map((n) => ({ role: "user", content: `q${n}`, at: n }))}], 2).map((e) => e.id), ["a:1", "a:2"]);
// A new topic starts its own conversation; anything that leans on this one stays in it.
const holes = [
  { role: "user", content: "what are black holes?" },
  { role: "assistant", content: "A black hole is a region of space where gravity is so strong that not even light escapes." },
];
for (const fresh of [
  "how do I cook adobo?",
  "Tell me a story about a dragon and a knight.",
  "what is photosynthesis",
  "can you recommend a laptop for students",
  "new topic: volcanoes",
  "btw, I want to plan a trip to Japan",
  "is there life on Mars?",
  "who is the president of the Philippines?",
])
  assert.equal(newTopic(fresh, holes), true, fresh);
for (const same of [
  "how do they form?",
  "why?",
  "and neutron stars?",
  "what about white dwarfs",
  "can light escape?",
  "what is the strongest gravity in space",
  "give me an example",
  "explain it like I'm five",
  "in simpler terms please",
  "tell me more",
  "what's another one",
  "do you remember what I said",
  "thanks!",
  "yes",
  "volcanoes",
  "spanish please",
])
  assert.equal(newTopic(same, holes), false, same);
assert.equal(newTopic("what is photosynthesis", []), false); // nothing to leave
assert.equal(newTopic("what is photosynthesis", [{ role: "user", content: "hello" }, { role: "assistant", content: "Hello! How can I help?" }]), false);

// Recall only hands over what shares a telling word with the question: nearest is not the same as about it.
const adobo = "Q: how do I cook adobo\nA: Marinate the chicken. You can make it with pork too.";
assert.ok(touches("what did I cook", adobo));
for (const other of ["how do I make friends", "what is a good book to read", "is the user interface broken", "why?"]) assert.ok(!touches(other, adobo), other);

// Something of yours that was never said: no model is asked, so none is made up.
const told = ["about-you-home.md The user lives in Davao City.", "about-you-favorite-color.md The user's favorite color is blue.", "my car is a red Vios"];
assert.equal(unknownOfYours("what is my name?", told), "your name");
assert.equal(unknownOfYours("when is my birthday", told), "your birthday");
assert.equal(unknownOfYours("what's my favorite food?", told), "your favorite food");
assert.equal(unknownOfYours("where do I work?", told), "where you work");
assert.equal(unknownOfYours("where do I live?", told), null);
for (const known of ["what is my favorite color?", "what's my car?", "what is my best option for learning python", "what should I eat", "what time is it", "what is my IP"])
  assert.equal(unknownOfYours(known, told), null, known);

// Cut to fit, a text keeps what was asked of it, in its own words and order, and says what the cut lost.
const plain = "The weather was mild and the streets were quiet that week. ".repeat(12);
const stay = `${plain}\nThe guesthouse is Marigold Lodge. It costs 90 euros a night.\n${plain}`;
const kept = compact(stay, "how much was the guesthouse?", 200);
assert.match(kept.text, /Marigold Lodge\. It costs 90 euros/);
assert.deepEqual(kept.lost, []);
assert.ok(kept.text.startsWith("…") && kept.text.length <= 200);
for (const piece of kept.text.split("…").map((p) => p.trim()).filter(Boolean)) assert.ok(stay.includes(piece), piece); // nothing reworded
assert.deepEqual(compact("short", "anything", 200), { text: "short", lost: [] });
assert.equal(compact(stay, "why?", 100).text.slice(0, 40), stay.slice(0, 40)); // nothing to go by: its start
assert.ok(compact(`Lodge one. ${plain}\nThe harbour is north. ${plain}`, "is the lodge by the harbour", 24).lost.length > 0); // no room for both, and it says so
assert.match(compact(Array.from({ length: 60 }, (_, i) => `${i + 1}. Job number ${"abcdefgh"[i % 8]} for people who like quiet work.`).join("\n"), "what was the 47th job on the list", 160).text, /47\. Job/);
for (const size of [1, 20, 60, 150, 400]) assert.ok(compact(stay, "how much was the guesthouse?", size).text.length <= size, String(size));

// An earlier turn keeps its start, the same for every question, until that start loses what is asked.
const long = [{ role: "assistant", content: stay }];
assert.equal(readTurns(long, "was the weather mild?", 200).turns[0].content, `${stay.slice(0, 200)}…`);
const asked = readTurns(long, "how much was the guesthouse?", 200);
assert.match(asked.turns[0].content, /90 euros/);
assert.deepEqual([asked.cuts.length, asked.cuts[0].from, asked.cuts[0].lost], [1, stay.length, []]);
assert.deepEqual(readTurns([{ role: "user", content: "hi" }], "hi", 200), { turns: [{ role: "user", content: "hi" }], cuts: [] });

// A file too long to read whole: the part asked about, and its start when the question is about all of it.
const code = `// Draws the harbour.\n${"const filler = 1;\n".repeat(80)}export function moor(boat) {\n  return boat.tie();\n}\n${"const rest = 2;\n".repeat(80)}`;
assert.match(clipFile(code, "what does moor return in this file?", 300, "src/harbour.ts"), /function moor\(boat\) \{\n  return boat\.tie\(\);/);
for (const whole of ["what does this file do?", "explain harbour.ts", "why?", "is the payroll finished on Fridays"]) assert.ok(clipFile(code, whole, 300, "src/harbour.ts").startsWith("// Draws the harbour."), whole);
assert.equal(clipFile("  whole \n", "x", 300), "whole");

// The index is kept between messages: what changed is read again, what is gone is not recalled, and of two notes with
// the same words, forgetting one leaves the other.
const notesNow = (...all: [string, string][]) => recallNotes("where is the boat", all.map(([id, text]) => ({ id, text })), 2, "kept").map((n) => n.id);
assert.deepEqual(notesNow(["a", "the boat is in Cebu"], ["b", "buy milk"]), ["a"]);
assert.deepEqual(notesNow(["a", "buy eggs"], ["b", "the boat is in Davao"]), ["b"]);
assert.deepEqual(notesNow(["b", "the boat is in Davao"], ["c", "The boat is in  Davao"]), ["c"]);
assert.deepEqual(notesNow(["b", "the boat is in Davao"]), ["b"]);
assert.deepEqual(notesNow(), []);

// A question with one exact answer: with nothing to read it from, a small model makes one up.
for (const exact of ["who wrote Hamlet?", "when did the Berlin Wall fall", "how many moons does Mars have", "where is Timbuktu", "can you tell me what year the Titanic sank", "what is the population of Davao"])
  assert.ok(asksForExact(exact), exact);
for (const open of ["why is the sky blue", "what is a black hole", "what is the meaning of life", "how do plants grow", "how are you", "tell me a joke"]) assert.ok(!asksForExact(open), open);
// A question cut off before it said what about (a mis-heard sentence): asked again, not searched or guessed at.
for (const cut of ["What is?", "who is", "where are", "what's"]) assert.ok(halfAsked(cut), cut);
for (const whole of ["why?", "what?", "what is AI?", "who is it", "how are you"]) assert.ok(!halfAsked(whole), whole);
console.log("context ok");

// "What is my name?" is answered from what was said: a remembered note first, then ARCANUS.md.
assert.ok(asksName("what is my name?") && asksName("who am I") && !asksName("what is my dog's name?"));
assert.equal(nameIn(["The user wants to be called Gi. (since 2026-01-02)"], ""), "Gi");
assert.equal(nameIn([], "- My name is Sam.\n- Answer in British English."), "Sam");
assert.equal(nameIn([], "Answer in British English."), null);
console.log("name ok");
