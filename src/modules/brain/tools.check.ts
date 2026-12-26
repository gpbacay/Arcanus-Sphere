// Run: node src/modules/brain/tools.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { calculate, clockLine, findExpression, numerals, recounted, spelledOut, spoken, tellTime, textAnswer, zoneFor } from "./tools.ts";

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
// The same question inside what is said around it, or in another order. Each of these went to the model, which guessed.
for (const q of [
  "answer this question: how many r in the word strawberry?",
  "answer this question there: how many r in the word strawberry?",
  "Hello! How many r's are in strawberry?",
  "hey arcanus, quick question: how many r in strawberry",
  "quick question, how many r's in strawberry",
  "I have a question. How many r's are in strawberry?",
  "No, that's wrong. How many r's are in strawberry?",
  "I wonder how many r's are in strawberry",
  "do you know how many r in strawberry?",
  "I want to know how many r's are in strawberry please",
  "how many r in strawberry exactly?",
  "how many of the letter r are in strawberry",
  "how many letter r in strawberry",
  "how much r in strawberry",
  "number of r in strawberry",
  "what is the number of r's in the word strawberry?",
  "count how many r are in strawberry",
  "count the number of r's in strawberry",
  "how many r strawberry has",
  "how many r's the word strawberry contains",
  "how many r's does the word strawberry have in it",
  "in the word strawberry, how many r's are there?",
  "strawberry has how many r?",
]) {
  assert.equal(textAnswer(q)?.reply, `There are 3 r's in "strawberry": s-t-R-a-w-b-e-R-R-y.`, q);
}
// In no order it knows, but there is only one letter and one word it can be about.
for (const q of ["if I spell strawberry, how many r's will I write", "the word strawberry, how many times is r in there?", "how often is the letter r used when you spell strawberry"]) assert.equal(textAnswer(q)?.result, "r × 3", q);
for (const q of ["how many a's did I get in school", "how many letters did I send to Maria", "how many c words start with cat", "write a program: how many r's in the word strawberry", "how many people use the word literally", "how many times did I spell it wrong"]) assert.equal(textAnswer(q), null, q);
// Several words, each with its own count. A named phrase is one text, "and" and all.
assert.equal(textAnswer("how many r are there in strawberry and in blueberry")?.result, "r × 3, r × 2");
assert.equal(textAnswer("how many r in the words cherry, berry and pear")?.result, "r × 2, r × 2, r × 1");
assert.equal(textAnswer("how many letters in cat and horse")?.reply, `"cat" has 3 letters. "horse" has 5 letters.`);
assert.equal(textAnswer("how many a in the phrase salt and pepper")?.result, "a × 2");
// A text to work on, not a question for me; and words that only look like a letter.
for (const q of [
  "translate this: how many r in strawberry",
  "write a python function: count r in strawberry",
  "how many a person has",
  "how many i have",
  "how many letters in english",
  "how many vowels in the alphabet",
  "how many r&b songs are in the chart",
  "how much sugar in coffee",
  "number of people in japan",
  "count to ten",
  "how many cats and dogs are in japan",
  "how many r's are in it",
  "how many x chromosomes do women have",
]) {
  assert.equal(textAnswer(q), null, q);
}
// Not these: the world's questions, or a command about something else.
for (const q of ["how many letters are in the alphabet", "how many words are in the bible", "how many people live in japan", "how many cars does he have", "reverse the order of my list", "reverse that", "how many times does a day fit in the week", "what is the capital of france", "spell check my essay"]) {
  assert.equal(textAnswer(q), null, q);
}
// What the model says of letters is counted before it is said. The first two are what it really wrote.
const three = `There are 3 r's in "strawberry": s-t-R-a-w-b-e-R-R-y.`;
for (const said of [
  `The word "strawberry" contains 5 R's, Sir.`,
  `The word "strawberry" contains **6** R's, Sir.`,
  "There are two r's in strawberry.",
  `There are 2 "r" in the word 'strawberry'.`,
  "The letter r appears twice in strawberry.",
  "Strawberry has 4 letter r's.",
]) assert.equal(recounted(said).toLowerCase(), three.toLowerCase(), said);
assert.equal(recounted("Good question. Strawberry has 2 r's. It is a berry, by name at least."), `Good question. ${three.replace('"s', '"S')} It is a berry, by name at least.`, "only the wrong sentence is changed");
for (const said of [
  `The word "strawberry" contains 3 R's, Sir.`,
  "There are three r's in strawberry.",
  "The letter a appears once in cat.",
  "Japan has 4 main islands.",
  "She has 2 a day.",
  "There are 5 people in Tokyo.",
  "Python has one I like most.",
  "Vitamin has 3 b vitamins in it.",
  "The word cat has 3 letters as well.",
  "There are 7 days in a week, and 24 hours in a day.",
]) assert.equal(recounted(said), said, said);
// A question about letters the counter can't read by itself goes to the model with the word spelled out.
for (const q of ["is there more than one r's in the word strawberry, and how many letters", "is there a double letter in the word 'strawberry'", "what is the last letter of strawberry"]) {
  assert.equal(spelledOut(q), `"strawberry" is spelled s-t-r-a-w-b-e-r-r-y: 10 letters (s 1, t 1, r 3, a 1, w 1, b 1, e 1, y 1).`, q);
}
for (const q of ["write a letter to my landlord", "how many people live in japan", "tell me a joke", "what does a cover letter need"]) assert.equal(spelledOut(q), "", q);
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
