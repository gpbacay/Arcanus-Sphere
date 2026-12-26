// Run: node src/modules/brain/recall.check.ts   (Node 22.18+ strips the types)
// What Arcanus can bring back of what was said before, from planted facts. No model runs.
import assert from "node:assert/strict";
import { newTopic, pastAsked, recallOlder, recallPast } from "./context.ts";
import { decide, routerMemory } from "./routes.ts";
// eslint-disable-next-line no-restricted-imports -- Node runs this file and can't resolve "@/"; the harness is pure
import { assemble, LIVE_TURN, liveFrom, liveTurns } from "../harness/index.ts";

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

// An answer that rests on two conversations gets both, dated, the newest last; one far less near is left out.
const weddings = [
  chat("june", ago(200), "I went to my cousin's wedding in Bohol", "How lovely."),
  chat("may", ago(20), "my friend Ana's wedding was at the lake", "It sounds beautiful."),
  chat("other", ago(5), "what is a good song for the lake drive", filler),
];
const both = recallPast("how many weddings have I been to?", weddings, "here", now)(533);
assert.match(both, /Bohol[\s\S]*the lake/);
assert.match(both, /In "june", 2026-06-05:/);
assert.doesNotMatch(both, /song/);
// Said in one line of yours, under a long reply that uses the same words: still found first.
const buried = [chat("said", ago(3), "my violin teacher is Mr. Ocampo", filler), chat("talk", ago(2), "how do I hold a bow", `A violin teacher will show you. ${filler}${filler}`)];
assert.match(recallPast("who is my violin teacher?", buried, "here", now)(240), /Ocampo/);

// Something of yours you have since told otherwise is not read beside what holds now, unless you ask how it was.
const homes = [chat("then", ago(90), "I live in Digos. What can I cook?", "Try adobo."), chat("since", ago(10), "I moved to Davao City", "Enjoy it.")];
assert.doesNotMatch(recallPast("which city do I live in?", homes, "here", now)(533), /Digos/);
assert.match(recallPast("where did I live before Davao?", homes, "here", now)(533), /Digos/);

// Spoken or typed, at any length: every earlier turn is read whole or can be recalled. Talking aloud, up to four of the
// latest were once neither.
for (let n = 2; n <= 40; n += 2) {
  const said = Array.from({ length: n }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: i % 2 ? `Noted. ${"and so on ".repeat(20)}The code is zebra${"abcdefghijklmnopqrtu"[i >> 1]}.` : `Remember item${"abcdefghijklmnopqrtu"[i >> 1]} for me` }));
  for (let i = 0; i < n; i += 2) {
    const item = `what was the code of item${"abcdefghijklmnopqrtu"[i >> 1]}?`;
    const cut = recallOlder(item, said, { from: liveFrom(n), chars: LIVE_TURN });
    const heard = liveTurns(said, item, [{ label: "Earlier", text: cut(533), cut, priority: 2 }]).turns.map((t) => t.content).join("\n");
    assert.ok(heard.includes(`zebra${"abcdefghijklmnopqrtu"[i >> 1]}`), `${n} turns: ${item}`);
  }
}
// What the window reads whole is not read twice.
assert.equal(recallOlder("what is the code", [{ role: "user", content: "the code is 5" }, { role: "assistant", content: "Noted." }], { from: 0, chars: LIVE_TURN })(533), "");

console.log("recall ok");
