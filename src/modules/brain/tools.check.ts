// Run: node src/modules/brain/tools.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { calculate, clockLine, findExpression, numerals, spoken, tellTime, textAnswer, zoneFor } from "./tools.ts";

assert.equal(findExpression("what's (3 + 4) * 2?"), "(3 + 4) * 2");
assert.equal(findExpression("compute 2^10 please"), "2^10");
assert.equal(findExpression("I have 3 cats"), null);
assert.equal(calculate("(3 + 4) * 2"), "14");
assert.equal(calculate("2^10"), "1024");
assert.equal(calculate("0.1+0.2"), "0.3");
assert.match(calculate("1/0"), /^Error/);
assert.match(calculate("alert(1)"), /^Error/);
// Arithmetic in words.
assert.equal(findExpression("multiply 6 by 7"), "6 * 7");
assert.equal(findExpression("how much is 9 times 8"), "9 * 8");
assert.equal(findExpression("add 120 and 80"), "120 + 80");
assert.equal(findExpression("subtract 17 from 45"), "45 - 17");
assert.equal(findExpression("divide 81 by 9"), "81 / 9");
assert.equal(calculate(findExpression("what is 2 to the power of 8")!), "256");
assert.equal(calculate(findExpression("what is 15% of 200")!), "30");
assert.equal(findExpression("I'll be there in 5 minutes"), null);
assert.equal(spoken("the x factor"), "the x factor");
// Arithmetic said aloud: a speech model writes the numbers as words.
assert.equal(numerals("three hundred and five, twenty-one and nineteen"), "305, 21 and 19");
assert.equal(numerals("two thousand twenty six"), "2026");
assert.equal(calculate(findExpression("Stop, tell me what is twelve times seven.")!), "84");
assert.equal(findExpression("what is nine plus ten"), "9 + 10");
assert.equal(findExpression("tell me one thing about the sea"), null);

// Letters and words, counted exactly (a model reads tokens, not letters).
for (const q of ["how many r in strawberry", "How many r's are in the word strawberry?", "how many times does the letter r appear in strawberry", "can you tell me how many Rs are in 'strawberry'", "how many r's does strawberry have", "count the r's in strawberry"]) {
  assert.equal(textAnswer(q)?.reply, `There are 3 r's in "strawberry": s-t-R-a-w-b-e-R-R-y.`, q);
}
assert.equal(textAnswer("how many e's are there in elephant")?.reply, `There are 2 e's in "elephant": E-l-E-p-h-a-n-t.`);
assert.equal(textAnswer("how many z in banana")?.reply, `There are no z's in "banana": b-a-n-a-n-a.`);
assert.equal(textAnswer("how many l in the word 'hello world'")?.result, "l × 3");
assert.equal(textAnswer("how many letters are in the word strawberry")?.reply, `"strawberry" has 10 letters.`);
assert.equal(textAnswer("how many words are in 'the quick brown fox'")?.reply, `"the quick brown fox" has 4 words.`);
assert.equal(textAnswer("how many vowels in the word education")?.reply, `"education" has 5 vowels.`);
assert.equal(textAnswer("reverse hello")?.reply, `"hello" backwards is "olleh".`);
assert.equal(textAnswer("what is arcanus backwards")?.reply, `"arcanus" backwards is "sunacra".`);
assert.equal(textAnswer("spell cat")?.reply, `"cat" is spelled c-a-t.`);
assert.equal(textAnswer("is level a palindrome?")?.reply, `Yes, "level" reads the same backwards.`);
assert.equal(textAnswer("is 'A man, a plan, a canal: Panama' a palindrome")?.result, "palindrome");
assert.match(textAnswer("is hello a palindrome")!.reply, /^No/);
// Not these: the world's questions, or a command about something else.
for (const q of ["how many letters are in the alphabet", "how many words are in the bible", "how many people live in japan", "how many cars does he have", "reverse the order of my list", "reverse that", "how many times does a day fit in the week", "what is the capital of france", "spell check my essay"]) {
  assert.equal(textAnswer(q), null, q);
}
assert.equal(tellTime("time in Asia/Tokyo").zone, "Asia/Tokyo");
assert.equal(zoneFor("new york"), "America/New_York");
assert.equal(zoneFor("Tokyo"), "Asia/Tokyo");
assert.equal(zoneFor("narnia"), null);
assert.equal(tellTime("what time is it", new Date(), "Europe/London").zone, "Europe/London");
assert.notEqual(tellTime("time in Mars/Olympus").zone, "Mars/Olympus");
// Clock facts stay separate so the language model can answer only what was asked (see ONLY_ASKED).
const noon = new Date("2026-11-12T12:00:00Z");
const told = { time: "3:42 PM", date: "Friday, November 13, 2026" };
assert.equal(clockLine("What time is it in Tokyo?", told, "Tokyo"), "It's 3:42 PM in Tokyo.");
assert.equal(clockLine("what time is it today", told), "It's 3:42 PM.");
assert.equal(clockLine("what day is it today", told), "It's Friday, November 13, 2026.");
assert.equal(clockLine("is it Friday?", told), "It's Friday, November 13, 2026.");
assert.equal(clockLine("what's the date and time", told), "It's 3:42 PM, Friday, November 13, 2026.");
assert.equal(clockLine("will it rain in Tokyo tomorrow", told, "Tokyo"), null);
const clock = tellTime("what time is it", noon, "UTC");
assert.equal(clock.zone, "UTC");
assert.match(clock.time, /\d/);
assert.match(clock.date, /November|2026/i);
assert.match(clock.text, /November|2026/i);
console.log("tools ok");
