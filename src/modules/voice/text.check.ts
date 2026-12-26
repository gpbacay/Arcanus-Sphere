// Run: node src/modules/voice/text.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { forSpeech, isEcho, isStop, spokenLine, takeSentences, wholeSentences } from "./text.ts";

assert.equal(spokenLine("First sentence. The rest is left for later."), "First sentence.");
assert.equal(spokenLine("x".repeat(300)), `${"x".repeat(217)}…`);
assert.equal(wholeSentences("No full stop yet"), "No full stop yet");

assert.equal(forSpeech("**Hi** see [docs](http://x)."), "Hi see docs.");
assert.equal(forSpeech("Notion is $10 a month [notion.so](https://www.notion.so/pricing) [obsidian.md](https://obsidian.md/sync). See [their page](https://notion.so/a)."), "Notion is $10 a month. See their page.", "the site a line is from isn't read out");
assert.equal(forSpeech("12 * 4 = 48"), "12 times 4 equals 48");
assert.equal(forSpeech("(2 + 3) / 4 - 1 = 0.25"), "(2 plus 3) divided by 4 minus 1 equals 0.25");
assert.equal(forSpeech("From 2024 - 2025, *really*."), "From 2024 - 2025, really.");
// Links are never spelled out: one that only shows where something is goes unsaid, one in a sentence is named.
assert.equal(forSpeech("Opened it in your browser: https://www.youtube.com/results?search_query=asmr"), "Opened it in your browser.");
assert.equal(forSpeech("https://www.youtube.com/results?search_query=asmr"), "");
assert.equal(forSpeech("Read more at https://en.wikipedia.org/wiki/Some_page."), "Read more at wikipedia.");
assert.equal(forSpeech("Try www.github.com/gpbacay or ask me."), "Try github or ask me.");
// A file or folder is said by its name, never by the folders it is in (the search engine's replies carry full paths).
assert.equal(forSpeech("1. 20261113020000_lendy_notes, in C:\\Users\\Administrator\\Desktop\\Next\\Lenbook\\apps\\api\\prisma\\migrations"), "1. 20261113020000 lendy notes, in migrations");
assert.equal(forSpeech("notebook, in C:\\Users\\Administrator\\AppData\\Local\\Programs\\Microsoft VS Code\\5333c1dd67\\resources\\app\\extensions\\markdown-math"), "notebook, in markdown math");
assert.equal(forSpeech("Found it: C:\\Users\\me\\Documents\\Budget 2026.xlsx. Say open it and I will."), "Found it: Budget 2026. Say open it and I will.");
assert.equal(forSpeech("See C:\\Users\\me\\notes\\todo.md, then (line 4) it."), "See todo, then (line 4) it.");
assert.equal(forSpeech("Read https://en.wikipedia.org/wiki/Some_page and C:\\x\\y."), "Read wikipedia and y.");
// Times are said as a person says them. "10:00" was read "ten, zero zero": the voice stops at a colon.
for (const [text, said] of [
  ["“Meeting” is on your calendar, today from 10:00 PM to 11:00 PM, Sir.", "“Meeting” is on your calendar, today from 10 to 11 PM, Sir."],
  ["It's 10:00\u202fPM.", "It's 10 PM."], // the space a browser's own clock puts there
  ["Dentist at 3:00 PM, Standup at 9:15 AM and Rent, all day.", "Dentist at 3 PM, Standup at 9 15 AM and Rent, all day."],
  ["at 10:05 AM", "at 10 oh 5 AM"],
  ["from 2:00 AM to 3:15 AM", "from 2 to 3 15 AM"],
  ["from 2:00 PM to 3:12 PM", "from 2 to 3 12 PM"],
  ["10:00 AM - 1:00 PM", "10 AM to 1 PM"],
  ["10:00 – 11:30 PM", "10 to 11 30 PM"],
  ["9-11 AM", "9 to 11 AM"],
  ["from 12:00 PM to 1:00 PM", "from noon to 1 PM"],
  ["11:00 PM to 12:00 AM", "11 PM to midnight"],
  ["December 12 - 10:00 PM", "December 12 - 10 PM"],
  ["At 3 p.m. today, or 4 p.m.", "At 3 PM today, or 4 PM."],
  ["15:00 to 15:30", "3 PM to 15 30"],
  ["It's 9:00.", "It's 9 o'clock."],
  ["John 3:16, at 16:9, in 1:23:45", "John 3 16, at 16:9, in 1:23:45"],
  ["I am 10 and pay $10 a month since 2026-12-25.", "I am 10 and pay $10 a month since 2026-12-25."],
]) assert.equal(forSpeech(text), said);
assert.deepEqual(takeSentences("Open at 3 p.m. today. Shut at 4 p.m. Then rest"), { sentences: ["Open at 3 p.m. today.", "Shut at 4 p.m."], rest: "Then rest" });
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
