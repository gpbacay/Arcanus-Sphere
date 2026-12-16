// Run: node src/modules/voice/text.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { forSpeech, isEcho, isStop, spokenLine, takeSentences, wholeSentences } from "./text.ts";

assert.equal(spokenLine("First sentence. The rest is left for later."), "First sentence.");
assert.equal(spokenLine("x".repeat(300)), `${"x".repeat(217)}…`);
assert.equal(wholeSentences("No full stop yet"), "No full stop yet");

assert.equal(forSpeech("**Hi** see [docs](http://x)."), "Hi see docs.");
assert.equal(forSpeech("12 * 4 = 48"), "12 times 4 equals 48");
assert.equal(forSpeech("(2 + 3) / 4 - 1 = 0.25"), "(2 plus 3) divided by 4 minus 1 equals 0.25");
assert.equal(forSpeech("From 2024 - 2025, *really*."), "From 2024 - 2025, really.");
// Links are never spelled out: one that only shows where something is goes unsaid, one in a sentence is named.
assert.equal(forSpeech("Opened it in your browser: https://www.youtube.com/results?search_query=asmr"), "Opened it in your browser.");
assert.equal(forSpeech("https://www.youtube.com/results?search_query=asmr"), "");
assert.equal(forSpeech("Read more at https://en.wikipedia.org/wiki/Some_page."), "Read more at wikipedia.");
assert.equal(forSpeech("Try www.github.com/gpbacay or ask me."), "Try github or ask me.");
assert.deepEqual(takeSentences("One. Two! Thr"), { sentences: ["One.", "Two!"], rest: "Thr" });
assert.deepEqual(takeSentences("A long clause, then more", 10), { sentences: ["A long clause,"], rest: "then more" });
assert.deepEqual(takeSentences("Short, still", 80), { sentences: [], rest: "Short, still" });
assert.equal(isEcho("the time is three", "Hello. The time is three fifteen."), true);
assert.equal(isEcho("what is the weather like", "The time is three fifteen."), false);
assert.equal(isEcho("", "Anything."), false);
// Asked to stop, and only that, is obeyed. A request that starts with the same word is still a request.
for (const text of ["Stop.", "stop", "Stop, stop.", "Okay, stop.", "Please stop talking.", "Arcanus, stop!", "Never mind.", "Nevermind", "Cancel that.", "That’s enough.", "Be quiet, please."]) assert.equal(isStop(text), true, text);
for (const text of ["Stop the timer.", "Cancel my order.", "Don't stop.", "What is a stop word?", "Enough about me, tell me a joke.", "Okay.", "No.", ""]) assert.equal(isStop(text), false, text);
console.log("speech text ok");
