// Run: node src/modules/harness/harness.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { unlooped } from "./index.ts";
// ---- a reply that goes round is cut back to its first round; rows of code, tables and short words are left alone
{
  const go = "I am here to help you with that. ";
  assert.equal(unlooped(`The Moon pulls the sea. ${go.repeat(4)}I am here`), "The Moon pulls the sea. I am here to help you with that.");
  assert.equal(unlooped(`- one\n${"- three things here\n".repeat(3)}`), "- one\n- three things here");
  for (const fine of [`\`\`\`html\n${'<div class="cell"></div>\n'.repeat(9)}`, "| a | b |\n| --- | --- |\n", "no, no, no, no!", `${go}${go}`, "Once. Twice."]) assert.equal(unlooped(fine), fine);
}
import { aboutOpen, pageWords, pointsAtHand, addressed, CHAT_SYSTEM, natureReply, notByMyName, smallTalk, asYou, presence, toYours, unnarrated, needsReasoning, answersCall, argsFor, asSelf, earlier, EARLIER, missedName, toolPhrasings, assemble, BUILT_IN_GUARDRAILS, callTool, deskSections, stripComments, courteous, featuresReply, greeting, titleFor, identityBrief, introduction, keepPronouns, keepYears, liveTurns, LIVE_SYSTEM, matchTool, ONLY_ASKED, movedAgent, parseAgents, withAgent, withoutAgent, parseMcpBody, parseScript, parseSkill, PERSONALITY_REPLIES, personalityReply, registerPlugin, slug } from "./index.ts";

assert.equal(slug("  Explain Like I'm 5! "), "explain-like-i-m-5");
assert.deepEqual(parseSkill("---\nname: ELI5\ndescription: \"Explain simply\"\n---\n<!-- for you -->\nUse small words.\n", "x"), {
  name: "eli5",
  description: "Explain simply",
  body: "Use small words.",
});
assert.deepEqual(parseSkill("Answer as a pirate.\nAlways.", "Pirate Talk"), { name: "pirate-talk", description: "Answer as a pirate.", body: "Answer as a pirate.\nAlways." });

const fit = assemble(
  [
    { label: "rules", text: "be brief", priority: 1 },
    { label: "page", text: `${"a".repeat(60)}\n${"b".repeat(200)}`, priority: 2 },
    { label: "empty", text: "  ", priority: 0 },
    { label: "skill", text: "s".repeat(40), priority: 0 },
    { label: "memory", text: "m".repeat(50), priority: 3 },
  ],
  150
);
assert.deepEqual(fit.sections.map((s) => s.label), ["rules", "page", "skill"]); // order kept, memory dropped
assert.equal(fit.sections[1].text, `${"a".repeat(60)}…`); // cut at the line break
assert.deepEqual(fit.report.find((r) => r.label === "memory"), { label: "memory", chars: 0, of: 50 });
assert.ok(fit.used <= 150);

for (const line of PERSONALITY_REPLIES) assert.match(line, /curious/i);
assert.ok(PERSONALITY_REPLIES.includes(personalityReply()));
assert.match(identityBrief, /Gianne Bacay/);
assert.match(identityBrief, /He is a man/);
// Said as a fact, not as an order: a small model read the order out, and its "she" switched the pronoun guard off.
assert.equal(keepPronouns("She made me in 2025.", [identityBrief]), "He made me in 2025.");
assert.match(identityBrief, /not a member of any team/);
assert.match(introduction, /^I'm Arcanus, .*Gianne Bacay/);
// Arcanus knows itself in its own voice, and speaks as itself.
assert.match(identityBrief, /^I am Arcanus/);
assert.doesNotMatch(identityBrief, /\bArcanus is\b|\bIt (is|lives)\b/);
assert.match(featuresReply, /^I can tell the time, .*, and talk by voice\./);
assert.equal(
  asSelf("Arcanus is a local AI assistant. Arcanus doesn't have a body, but Arcanus runs on your device. Arcanus's voice is British."),
  "I am a local AI assistant. I don't have a body, but I run on your device. My voice is British.",
);
assert.equal(asSelf("I'm Arcanus, and the Arcanus Sphere is my body. Arcanus always listens."), "I'm Arcanus, and the Arcanus Sphere is my body. Arcanus always listens.");
assert.equal(asSelf("Arcanus can search the web."), "I can search the web.");
// The greeting: by the time of day, to whoever is signed in, by first name. Never "Good night", which is a goodbye.
// Words vary by boot (pick is fixed here); a week-old or absent topic means a plain introduction.
assert.equal(greeting({ when: "Friday evening", name: "Gianne Bacay" }, () => 0), "Good evening, Gianne. I'm Arcanus. What shall we think about?");
assert.equal(greeting({ when: "Friday night" }, () => 0), "Hello. I'm Arcanus. What shall we think about?");
assert.equal(greeting({ when: "Friday morning" }, () => 0.99), "Hello, and good morning. I'm Arcanus. What shall we explore?");
assert.equal(new Set(Array.from({ length: 50 }, () => greeting({ when: "Friday evening" }))).size > 1, true);
assert.equal(greeting({ when: "Friday evening", name: "Gianne Bacay", title: "Sir" }, () => 0), "Good evening, Sir. I'm Arcanus. What shall we think about?");
const day = 24 * 3600_000;

// Manners: Sir or Ma'am once, where a person would put it, and never in a list, twice, or mid-number.
assert.deepEqual([titleFor("male"), titleFor("female"), titleFor(""), titleFor()], ["Sir", "Ma'am", "", ""]);
assert.equal(courteous("It's 3:42 PM. Anything else?", "Sir"), "It's 3:42 PM, Sir. Anything else?");
assert.equal(courteous("Shall I click Delete?", "Ma'am"), "Shall I click Delete, Ma'am?");
assert.equal(courteous("Pi is 3.14 or so.", "Sir"), "Pi is 3.14 or so, Sir.");
assert.equal(courteous("Dr. Smith wrote it.", "Sir"), "Dr. Smith wrote it, Sir.");
assert.equal(courteous("Yes, Sir. It's done.", "Sir"), "Yes, Sir. It's done.");
assert.equal(courteous("Of course, ma’am. Here it is.", "Ma'am"), "Of course, ma’am. Here it is.");
assert.equal(courteous("- **Memory:** 16 GB", "Sir"), "- **Memory:** 16 GB");
assert.equal(courteous("I am online,", "Sir"), "I am online,"); // not a whole sentence yet
assert.equal(courteous("Hello.", ""), "Hello.");
assert.equal(greeting({ when: "Monday morning", name: "Gianne", last: { title: "Black holes.", at: 0 }, now: day }, () => 0), 'Good morning, Gianne. Last time it was "Black holes". Shall we go on, or start something new?');
assert.match(greeting({ when: "Monday morning", last: { title: "Black holes", at: 0 }, now: 8 * day }, () => 0), /I'm Arcanus/);

// A year miscopied from the facts is put back; a year the facts don't come near is left alone.
const made = ["Gianne Bacay created me in the year 2025."];
assert.equal(keepYears("I was created in 2015 by Gianne Bacay.", made), "I was created in 2025 by Gianne Bacay.");
assert.equal(keepYears("I was made in 2025.", made), "I was made in 2025.");
assert.equal(keepYears("The war ended in 1945.", made), "The war ended in 1945.");
assert.equal(keepYears("Made in 2015.", []), "Made in 2015.");

// The facts' "he" is kept when the model writes "she"; facts that say she, or no pronoun at all, change nothing.
const his = ["Gianne Bacay created me. He first built ARCANE."];
assert.equal(keepPronouns("She first built ARCANE, and her library works like a brain.", his), "He first built ARCANE, and his library works like a brain.");
assert.equal(keepPronouns("I thank her for it. She made me herself.", his), "I thank him for it. He made me himself.");
assert.equal(keepPronouns("She was kind.", ["Ada wrote it. She was first."]), "She was kind.");
assert.equal(keepPronouns("She left.", ["The time is 3:42 PM."]), "She left.");

// Called by name: a call alone, a call with a request (the name comes off), and talk about Arcanus (not a call).
for (const call of ["hey arcanus", "Hey Arcanus!", "Arcanus?", "Okay Arcanus.", "arkanus", "excuse me, Arcanus"]) assert.deepEqual(addressed(call), { called: true, rest: "" }, call);
assert.deepEqual(addressed("Hey Arcanus, what time is it?"), { called: true, rest: "what time is it?" });
assert.deepEqual(addressed("what time is it, Arcanus?"), { called: true, rest: "what time is it" });
assert.deepEqual(addressed("thanks arcanus"), { called: true, rest: "thanks" });
for (const about of ["what is Arcanus", "who made arcanus", "Arcanus is cool", "tell me about the Arcanus Sphere"]) assert.equal(addressed(about).called, false, about);
// What SmolLM2 wrote for a call (sampled, llm reply.eval-style run): kept when it says it is here, else written again.
assert.equal(answersCall("Yes, I am listening. How can I help you today?"), "Yes, I am listening.");
assert.equal(answersCall("I'm here."), "I'm here.");
for (const drift of ["I'm listening to a podcast.", "No, I'm not here.", "I'm sorry for the misunderstanding.", "I'm glad you're not. I just wanted to say", "Yes, no"]) assert.equal(answersCall(drift), "", drift);

// Live voice: each prompt is the last one plus the new turn, so SmolLM2's cache covers all but the new words.
const talked = (n: number) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: `turn ${i}` }));
const before = liveTurns(talked(4), "and then?").turns;
const after = liveTurns(talked(6), "and now?").turns;
assert.deepEqual(after.slice(0, before.length - 1), before.slice(0, -1));
// It reads between 2 and 8 earlier turns, and the window's start moves only every sixth turn.
let jumps = 0;
for (let n = 1; n <= 40; n++) {
  const read = liveTurns(talked(n), "x").turns.slice(1, -1);
  assert.ok(read.length <= 8 && read.length >= Math.min(n, 2), `${n} turns: read ${read.length}`);
  if (read[0].content !== liveTurns(talked(n - 1), "x").turns[1]?.content && n > 1) jumps++;
}
assert.equal(jumps, 6);
// Notes ride with the message, never in the system prompt, and a long turn is cut.
const noted = liveTurns([{ role: "user", content: "a".repeat(400) }], "what is my name", [{ label: "Notes you remembered", text: "- My name is Sam.", priority: 1 }]);
assert.match(ONLY_ASKED, /only what was asked/i);
assert.equal(noted.turns[0].content, LIVE_SYSTEM);
assert.equal(noted.turns[1].content.length, 161);
assert.equal(noted.turns[2].content, "Notes you remembered:\n- My name is Sam.\n\nwhat is my name");

// Questions that fell out of the window ride with the message, and change only when the window jumps.
assert.equal(liveTurns(talked(8), "x").turns.at(-1)!.content, "x");
const far = liveTurns(talked(9), "x").turns;
assert.equal(far.at(-1)!.content, `${EARLIER}:\n- turn 0\n- turn 2\n- turn 4\n\nx`);
assert.equal(liveTurns(talked(10), "x").turns.at(-1)!.content, far.at(-1)!.content);
assert.equal(earlier([{ role: "user", content: "q".repeat(150) }, { role: "assistant", content: "a" }]), `- ${"q".repeat(100)}…`);
assert.equal(earlier([]), "");

// A reply that misses the person asked for is put right from the facts; one that names them, or isn't asked for one, is left.
const ORIGIN_FACT = "Gianne Bacay created me in the year 2025. He first built ARCANE, his neuromimetic AI library.";
assert.equal(missedName("what is the name of your creator?", "Arcanus", [ORIGIN_FACT]), "Gianne Bacay created me in the year 2025.");
assert.equal(missedName("what's your creator's name", "I am Arcanus.", [ORIGIN_FACT]), "Gianne Bacay created me in the year 2025.");
assert.equal(missedName("who made you", "Gianne made me in 2025.", [ORIGIN_FACT]), null);
assert.equal(missedName("when were you made", "In 2025.", [ORIGIN_FACT]), null);
assert.equal(missedName("who made you", "Nobody.", ["I was made in 2025."]), null);
assert.equal(missedName("who are you", "I'm Arcanus.", [identityBrief]), null);

assert.deepEqual(toolPhrasings({ name: "get_forecast", description: "Get the weather forecast. Returns JSON." }), ["get forecast", "Get the weather forecast."]);
assert.deepEqual(toolPhrasings({ name: "createIssue", description: "" }), ["create issue"]);

assert.deepEqual(argsFor({ properties: { city: {}, units: {} } }, "Manila"), { city: "Manila" });
assert.deepEqual(argsFor(undefined, "2+2"), { input: "2+2" });

const sse = 'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"tools":[{"name":"weather"}]}}\n';
assert.equal((parseMcpBody(sse) as { result: { tools: { name: string }[] } }).result.tools[0].name, "weather");
assert.equal((parseMcpBody('{"ok":true}') as { ok: boolean }).ok, true);

registerPlugin({ name: "demo", tools: [{ name: "echo", description: "Repeats", run: (input) => input.toUpperCase() }] });
assert.equal(matchTool("please echo this")?.name, "echo");
assert.equal(matchTool("what time is it"), undefined);
assert.equal(await callTool("echo", "hello"), "HELLO");
assert.match(await callTool("missing", "x"), /No tool/);
// guardrails/built-in.md says what the code enforces: the identity and answer rules themselves, and its comment never reaches the model.
assert.ok(BUILT_IN_GUARDRAILS.includes(identityBrief) && BUILT_IN_GUARDRAILS.includes(ONLY_ASKED));
assert.ok(stripComments(BUILT_IN_GUARDRAILS).startsWith("# My guardrails"));
// AGENTS.md: roles in file order; a "## " inside a comment is not a role, and a heading with no instructions is skipped.
assert.deepEqual(parseAgents("# Agents\n<!-- ## fake\nnot a role -->\n## Planner\nPlans it.\nFive steps.\n\n## empty\n\n## Code Reviewer\nChecks it.\n"), [
  { name: "planner", description: "Plans it.", body: "Plans it.\nFive steps." },
  { name: "code-reviewer", description: "Checks it.", body: "Checks it." },
]);
// What a role works with, and beside whom: two lines for Arcanus, which the model never reads.
assert.deepEqual(parseAgents("## Researcher\nLooks it up.\nUses: the web, planner\nWorks beside the one before it.\nBe brief.\n## plain\nWrites.\nUses: short words\n"), [
  { name: "researcher", description: "Looks it up.", body: "Looks it up.\nBe brief.", beside: true, uses: ["web", "planner"] },
  { name: "plain", description: "Writes.", body: "Writes.\nUses: short words" },
]);
// Roles added, changed, moved and taken off: every comment and every other role is left as it was written.
{
  const file = "# Agents\n\n<!-- how to\n## not a role\n-->\n\n## planner\nPlans it.\nFive steps.\n<!-- mine -->\n\n## coder\nWrites it.\n";
  const names = (text: string) => parseAgents(text).map((a) => a.name);
  const more = withAgent(file, null, { name: "Fact Checker", description: "Checks  facts.", instructions: "One.\n## Two\n<!--three", beside: true, uses: ["web"] });
  assert.deepEqual(names(more), ["planner", "coder", "fact-checker"]);
  assert.deepEqual(parseAgents(more)[2], { name: "fact-checker", description: "Checks facts.", body: "Checks facts.\nOne.\n### Two\nthree", beside: true, uses: ["web"] });
  assert.ok(more.startsWith("# Agents\n\n<!-- how to\n## not a role\n-->\n\n## planner\nPlans it.\nFive steps.\n<!-- mine -->\n\n## coder"));
  const changed = withAgent(more, "planner", { name: "lead", description: "Leads.", instructions: "" });
  assert.deepEqual(names(changed), ["lead", "coder", "fact-checker"]);
  assert.match(changed, /## lead\nLeads\.\n<!-- mine -->\n\n## coder/);
  assert.deepEqual(names(movedAgent(more, "fact-checker", -1)), ["planner", "fact-checker", "coder"]);
  assert.deepEqual(names(movedAgent(more, "planner", -1)), ["planner", "coder", "fact-checker"]);
  assert.equal(withoutAgent(more, "fact-checker"), file);
  assert.equal(withoutAgent(file.replace(/\n/g, "\r\n"), "coder").includes("coder"), false);
  assert.throws(() => withAgent(file, null, { name: "coder", description: "x", instructions: "" }), /already/);
  assert.throws(() => withAgent(file, "planner", { name: "coder", description: "x", instructions: "" }), /already/);
  assert.throws(() => withAgent(file, null, { name: "!!", description: "x", instructions: "" }), /name/);
  assert.throws(() => withAgent(file, null, { name: "Arcanus", description: "x", instructions: "" }), /another/);
  assert.throws(() => withoutAgent(file, "nobody"), /no nobody/);
}
// A section that cuts itself is left out, not sent empty, when it can't say anything in the room there is.
assert.deepEqual(assemble([{ label: "page", text: "p".repeat(500), priority: 1, cut: () => "" }], 100).sections, []);
// Open editor files and the running artifact are context. A question about them is not a web search.
const open = [
  { path: ".arcanus/source/src/modules/artifacts/bridge.ts", text: "export function connect() {\n  return 1;\n}", active: true },
  { path: ".arcanus/notes/weather.html", text: "x".repeat(2000), active: false },
];
const art = { name: "graph-of-thought.html", text: "<title>Graph of Thought</title>\n<body>hi</body>" };
const desk = deskSections(open, art);
assert.equal(desk.length, 1);
assert.match(desk[0].text, /bridge\.ts/);
assert.match(desk[0].text, /\* \.arcanus\/source\/src\/modules\/artifacts\/bridge\.ts/);
assert.match(desk[0].text, /export function connect/);
assert.match(desk[0].text, /Graph of Thought/);
assert.equal(desk[0].text.includes("x".repeat(100)), false);
assert.equal(deskSections([], null).length, 0);
assert.match(deskSections(open, null, (_, chars, path) => `${path} in ${chars}`)[0].text, /bridge\.ts in 1200/); // cut by whoever knows what was asked
const same = deskSections([{ path: ".arcanus/artifacts/graph-of-thought.html", text: "<title>Graph</title>", active: true }], art);
assert.equal(same[0].text.match(/<title>/g)?.length, 1); // the open tab and the running artifact are one file
assert.equal(aboutOpen("what does this file do", [open[0].path], ""), true);
assert.equal(aboutOpen("explain graph of thought", [], "graph-of-thought.html"), true);
assert.equal(aboutOpen("what is weather.html", [open[1].path], ""), true);
assert.equal(aboutOpen("what's the weather", [open[1].path], ""), false);
assert.equal(aboutOpen("what are your files", [], ""), true);
assert.equal(aboutOpen("search the web for cats", [], "graph-of-thought.html"), false);
assert.equal(aboutOpen("how does the bridge file work", [open[0].path], ""), true);
assert.equal(pageWords("<title>Map</title><style>p { color: blue }</style><p class=sea>Pin a <b>place</b></p><script>const sky = 1</script>"), "Map Pin a place");
for (const text of ["explain it", "fix the bug", "what does this do", "summarize that", "add a comment to line 3"]) assert.equal(pointsAtHand(text), true, text);
for (const text of ["tell me a joke", "what time is it", "is it raining in Davao", "why is the sky blue", "write a poem about rain"]) assert.equal(pointsAtHand(text), false, text);

// A script says what it does in its first comment line, and how it is asked for in "ask:" lines; code ends the header.
assert.deepEqual(parseScript("// Count my notes.\n// ask: how many notes do I have | count my notes\n//\n// More about it.\nconst x = 1;\n// not header: ask: ignored"), {
  description: "Count my notes.",
  asks: ["how many notes do I have", "count my notes"],
});
assert.deepEqual(parseScript("  //ASK: list my notes\n// Lists notes.\nreturn 1"), { description: "Lists notes.", asks: ["list my notes"] });
assert.deepEqual(parseScript("return 1"), { description: "", asks: [] });
assert.ok(featuresReply.includes("run my scripts") && BUILT_IN_GUARDRAILS.includes("A script (.arcanus/scripts)"));
// It never solves or gets around a CAPTCHA, and the guardrails file says so.
assert.match(BUILT_IN_GUARDRAILS, /never solve or get around a CAPTCHA/);

// Riddles, puzzles and word problems get Qwen3's reasoning; ordinary questions are answered at once.
for (const q of ["Solve this riddle: what has keys but no locks?", "explain it step by step", "If a train leaves at 3 and travels 60 miles in 2 hours, how fast is it going?", "Tom has 5 apples and eats 2, how many are left?", "if all cats are animals and all animals breathe, then do cats breathe?", "which is bigger, 9.9 or 9.11?", "Ann is taller than Bo and Bo is taller than Cy. Who is shortest?"]) assert.ok(needsReasoning(q), q);
for (const q of ["hello!", "what is the capital of france", "how many legs does a spider have", "tell me a joke", "write a poem about the sea", "how do plants grow"]) assert.ok(!needsReasoning(q), q);

console.log("harness ok");

// Point of view: "Arcanus" in a question is me, so it is read as "you".
for (const [said, read] of [
  ["who is Arcanus?", "who are you?"],
  ["Is Arcanus online?", "Are you online?"],
  ["where is Arcanus", "where are you"],
  ["what can Arcanus do", "what can you do"],
  ["what does Arcanus think about love", "what do you think about love"],
  ["tell me about Arcanus", "tell me about yourself"],
  ["who is Arcanus's creator", "who is your creator"],
  ["do you think Arcanus is alive?", "do you think you are alive?"],
  ["am I talking to Arcanus", "am I talking to you"],
]) assert.equal(asYou(said), read, said);
// The name itself, names that only hold it, and words to be typed or searched as they are, are left alone.
for (const said of ["what does Arcanus mean?", "why are you named Arcanus", "what is the Arcanus Sphere", "what is in .arcanus/lore.md", "type Arcanus is great into notepad", "search the web for Arcanus", "what is ARCANE"]) assert.equal(asYou(said), said, said);

assert.match(presence("can you hear me?", true)!, /hear you/i);
assert.match(presence("so am I talking to you right now?", false)!, /typing/i);
assert.equal(presence("are you there yet with the report", false), null);

// Reasoning never reaches the reply.
assert.equal(unnarrated("The user asked about me. I should answer in first person. I am Arcanus."), "I am Arcanus.");
assert.equal(unnarrated("Okay, the user is asking who I am.\n\nI am Arcanus."), "I am Arcanus.");
assert.equal(unnarrated("<think>\nhmm\n</think>\n\nYes."), "Yes.");
assert.equal(unnarrated("The user interface is what you see."), "The user interface is what you see.");
assert.equal(unnarrated("The user wants a refund.", "what does the user want in this email"), "The user wants a refund.");
assert.equal(unnarrated("So, yes."), "So, yes.");
// As it streams, nothing is shown that would later be taken back, and what is shown only grows.
const full = "The user wants a joke. I should keep it short. Why did the orb spin? To get around to you.";
let so = "";
for (let i = 1; i <= full.length; i++) {
  const now = unnarrated(full.slice(0, i), "", false);
  assert.ok(now.startsWith(so), `took back "${so}" at ${i}`);
  so = now;
}
assert.equal(unnarrated(full), "Why did the orb spin? To get around to you.");
// Asked about something of yours, "My …" in the reply is yours.
assert.equal(toYours("My name is Sam.", "what is my name?"), "Your name is Sam.");
assert.equal(toYours("I think my dog's name is Rex.", "what's my dog's name"), "I think your dog's name is Rex.");
assert.equal(toYours("My name is Arcanus.", "who made you?"), "My name is Arcanus.");
assert.equal(toYours("My nameplate is gold.", "what is my name?"), "My nameplate is gold.");
assert.equal(toYours("My favorite is blue.", "my favorite is red, what is your favorite?"), "My favorite is blue.");
// The person is never called by my name; my name said as my own stays.
for (const [wrote, reads] of [
  ["Hello, Arcanus. I am a helpful assistant.", "Hello. I am a helpful assistant."],
  ["Hello, Arcanus, Sir. I am here.", "Hello, Sir. I am here."], // kept in an older conversation
  ["Goodbye Arcanus!", "Goodbye!"],
  ["Thank you, Arcanus.", "Thank you."],
  ["How are you, Arcanus?", "How are you?"],
  ["Good morning, Arcanus", "Good morning"],
]) assert.equal(notByMyName(wrote), reads, wrote);
for (const mine of ["Hello, I'm Arcanus.", "Hello! I am Arcanus, your assistant.", "I am your assistant, Arcanus.", "Nice to meet you. Arcanus is my name.", "Welcome to the Arcanus Sphere."]) assert.equal(notByMyName(mine), mine);
// The prompt says whose name it is. "You are Arcanus, a helpful assistant talking with me" was read as the other's name.
for (const system of [CHAT_SYSTEM, LIVE_SYSTEM]) assert.match(system, /Your name is Arcanus\./);
// Small talk is composed: nothing in it to look up, and a small model asked for it makes a life up. Whole messages only.
for (const [said, reply] of [["hi", /^Hello\. .+\?$/], ["Hey there!", /^Hello\. /], ["good morning", /^Good morning\. .+\?$/], ["how are you?", /How are you\?$/], ["what's up", /How are you\?$/], ["Thanks a lot!", /welcome/i], ["nice to meet you", /pleasure/i], ["bye", /^Goodbye/], ["good night", /^Good night/], ["can you help me with something?", /^Of course\./]] as const) assert.match(smallTalk(said, () => 0) ?? "", reply, said);
for (const said of ["hi, what is the capital of France?", "thanks, now delete it", "how are you made", "can you help me write a letter", "good morning in Spanish", "ok", "yes"]) assert.equal(smallTalk(said), null, said);
// What it is, asked outright, is answered in fixed words: handed the note that says "not a human", SmolLM2-135M wrote "I am
// indeed human" and "I am 20 years old". A question that only holds such a word is not about me.
for (const [asked, reply] of [["are you alive?", /^Not the way you are/], ["Are you a human or a robot?", /^Neither/], ["are you real", /^Real/], ["are you an AI?", /^Yes/], ["do you have feelings?", /can't settle/], ["are you conscious?", /can't settle/], ["so how old are you?", /2025/], ["when were you born", /2025/], ["do you ever sleep?", /^No/], ["do you have a family?", /^No/]] as const) assert.match(natureReply(asked) ?? "", reply, asked);
// The same questions put another way.
for (const [asked, reply] of [["Would you say you are alive?", /^Not the way you are/], ["You're human, right?", /^Neither/], ["are you sure you are not human", /^Neither/], ["do you consider yourself conscious", /can't settle/]] as const) assert.match(natureReply(asked) ?? "", reply, asked);
for (const asked of ["you are right", "are you sure you are right", "do you think humans are alive"]) assert.equal(natureReply(asked), null, asked);
for (const asked of ["do you have tips to sleep better?", "are humans alive", "are you alive to the risk of rain", "how old is the universe", "do you know how old Rome is", "are you there?", "are you sure?", "do you feel like writing a poem"]) assert.equal(natureReply(asked), null, asked);
console.log("point of view ok");
