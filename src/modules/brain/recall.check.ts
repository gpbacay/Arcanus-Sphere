// Run: node src/modules/brain/recall.check.ts   (Node 22.18+ strips the types)
// What Arcanus can bring back of what was said before, from planted facts. No model runs.
import assert from "node:assert/strict";
import { newTopic, pastAsked, recallOlder, recallPast } from "./context.ts";
import { decide, routerMemory } from "./routes.ts";
// eslint-disable-next-line no-restricted-imports -- Node runs this file and can't resolve "@/"; the harness is pure
import { assemble } from "../harness/index.ts";

const now = new Date(2026, 11, 22, 12).getTime(); // a Tuesday noon
const ago = (days: number) => new Date(2026, 11, 22 - days, 12).getTime();
const chat = (id: string, at: number, q: string, a: string) => ({ id, title: id, turns: [{ role: "user", content: q, at }, { role: "assistant", content: a, at }] });
const filler = "Pack light, check the forecast and keep a copy of your tickets. ".repeat(12); // ~770 characters
const chats = [
  chat("trip", ago(1), "help me plan a trip", `${filler}The guesthouse I suggest is Marigold Lodge.`),
  chat("cooking", ago(7), "how do I cook adobo", "Simmer chicken in soy sauce and vinegar."),
  chat("space", ago(30), "tell me about black holes", "Gravity lets nothing out."),
  chat("here", now, "what is a good name for a cat", "Miso."),
];
const past = (question: string, chars = 533) => recallPast(question, chats, "here", now)(chars);

// A fact far into a long reply is found, and is in what the model reads: from another conversation, or an older turn.
for (const q of ["what was the name of the Marigold guesthouse?", "which guesthouse did you suggest?"]) {
  assert.match(past(q), /Marigold Lodge/, q);
  assert.match(recallOlder(q, chats[0].turns)(533), /Marigold Lodge/, q);
}

// Live voice reads 480 characters, notes among them: the answer is still there, and no size is overrun.
const cut = recallPast("which guesthouse did you suggest?", chats, "here", now);
const fitted = assemble([{ label: "Past", text: cut(533), cut, priority: 3 }, { label: "Notes", text: "n".repeat(250), priority: 1 }], 480);
assert.match(fitted.sections[0].text, /Marigold Lodge/, "live voice keeps the answer");
assert.ok(fitted.used <= 480);
for (const size of [80, 120, 230, 533]) assert.ok(cut(size).length <= size, `${size}: ${cut(size).length}`);

// Asked about a time, what was said then: found by when it was said, not by its words.
const yesterday = past("what did we talk about yesterday?");
assert.match(yesterday, /plan a trip/);
assert.doesNotMatch(yesterday, /adobo|black holes|name for a cat/);
assert.match(past("what did we discuss last week"), /adobo/);
assert.match(past("remind me what we talked about last month"), /black holes/);
assert.match(past("what did we chat about today"), /name for a cat/); // the conversation open now counts too
assert.match(past("what did I ask you 3 days ago"), /nothing was said 3 days ago/i);
assert.match(past("what did you say about the guesthouse yesterday?"), /Marigold Lodge/); // the answer, not only the question

// Only a question about our own talk is asked of a time.
for (const q of ["what's the weather like today", "what time is it", "what happened in the news last week", "I told my boss yesterday", "what did Rizal say yesterday"])
  assert.equal(pastAsked(q, now), null, q);

// Such a question reaches memory: not the clock, the web or the notes about me, and not a new conversation.
for (const q of ["what did I ask you 3 days ago", "what did we chat about today", "what did you say about the weather forecast yesterday?"]) {
  const d = await decide(routerMemory(), q);
  assert.deepEqual([d.route, d.aboutSelf], ["chat", false], q);
}
assert.equal((await decide(routerMemory(), "what time is it today")).route, "time");
assert.equal(newTopic("what have we discussed today", [{ role: "user", content: "what are black holes?" }]), false);

// Another conversation is read only when the message needs it: not to write something new, and never a question still
// waiting for its answer, as one being written in the conversation beside this one is.
const beside = [chat("sea", now, "Write me a poem about the sea", "Blue and wide."), { id: "open", title: "open", turns: [{ role: "user", content: "what should I cook for the dragon party", at: now }] }];
const elsewhere = (question: string) => recallPast(question, beside, "here", now)(533);
for (const q of ["Write me a poem about the moon", "tell me a story about the sea", "can you write a poem that rhymes about the sea", "what food suits a dragon party"]) assert.equal(elsewhere(q), "", q);
for (const q of ["make that poem about the sea rhyme", "write the sea poem again", "what was in your poem about the sea?"]) assert.match(elsewhere(q), /Blue and wide/, q);

console.log("recall ok");
