// Run: node src/modules/brain/context.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { archive, asksAgain, coreOf, exchanges, factsIn, followUp, keepTurns, meantOf, nextNote, withSubject } from "./context.ts";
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
  "- The user lives in Davao City.\n- The user wants to be called Gi.",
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
    { id: "0", text: "The user said: My car is a red Vios\nYou replied: Nice." },
    { id: "2", text: "The user said: hi" },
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
assert.equal(past[1].text, "The user said: My car is a red Vios\nYou replied: Nice.");
assert.deepEqual(archive([{ id: "a", title: "T", turns: [1, 2, 3].map((n) => ({ role: "user", content: `q${n}`, at: n }))}], 2).map((e) => e.id), ["a:1", "a:2"]);
console.log("context ok");
