// Swarm mode's rules: which messages are for the team, who works on them, and what each agent is handed.
// Run: node src/modules/chat/swarm.check.ts
import assert from "node:assert/strict";
import { contractOf } from "./contract.ts";
import { addTurns, andList, asksForCheck, asksToLook, buildsOn, callsIn, cites, deliverable, handed, joinTurns, linesOn, linked, lookFor, lookForOne, mayCall, MOST, needsFacts, onceMore, ownWork, pointsBack, readSplit, saysAgain, splitTurns, stagesOf, stepsOf, swarmAsked, teamFor, unlinked, type Agent } from "./swarm.ts";

// ---- asked for, in words
for (const [said, task] of [
  ["use your agents to build a landing page for a bakery", "build a landing page for a bakery"],
  ["Please use multiple agents to research solar panels.", "research solar panels"],
  ["have three agents compare Notion and Obsidian", null], // "have three agents compare": no "to", and one kind of work
  ["put your team on the quarterly report", "the quarterly report"],
  ["put your agents to work on a pricing page", "a pricing page"],
  ["swarm: plan a trip to Cebu", "plan a trip to Cebu"],
  ["swarm mode, write a business proposal", "write a business proposal"],
  ["write a market report using multiple AI agents", "write a market report"],
  ["build a todo app in swarm mode", "build a todo app"],
  ["write the launch post with your team", "write the launch post"],
] as const) {
  const got = swarmAsked(said);
  assert.equal(got?.task ?? null, task, said);
  if (task) assert.equal(got!.asked, true, said);
}

// ---- heavy: several kinds of work, or one large thing
for (const said of [
  "Research the best state management libraries for React, compare them, and write a report with your recommendation",
  "Can you research the electric scooter market in Manila, analyze the three biggest competitors and then draft a launch plan?",
  "Plan a personal finance course, write the first lesson, and review it for mistakes before you show it to me",
  "Build a complete e-commerce website for my bakery with a cart and checkout",
  "write a comprehensive business plan for a coffee shop in Davao",
  "create an inventory system for a small pharmacy from scratch",
  "I need this done today:\n1. Research three CRMs\n2. Compare their prices\n3. Write a one-page summary",
]) {
  const got = swarmAsked(said);
  assert.ok(got && !got.asked && got.why, said);
}

// ---- one reply's worth: everything else
for (const said of [
  "hi",
  "what time is it",
  "write a story about a man who plans, builds and tests a boat",
  "write a poem",
  "compare react and vue",
  "what is swarm intelligence",
  "how do AI agents work in cursor?",
  "how do I use agents to build an app",
  "real estate agents near me",
  "email my team about the launch",
  "ask my team to approve the budget",
  "how do we work better as a team",
  "add an agent called tester that writes unit tests",
  "remove the reviewer agent",
  "build a landing page",
  "make a snake game in html",
  "review the full report I sent you yesterday",
  "create a folder named Notes and write a file in it",
  "I finished the full marketing plan today and I feel great about it",
  "summarize this and translate it to Tagalog",
  "fix the bug in my code and explain it",
  "tell me about the complete history of the Roman empire",
  "search for flights to Cebu and tell me the cheapest one",
]) assert.equal(swarmAsked(said), null, said);

// ---- who works on it
const agents: Agent[] = [
  { name: "planner", description: "Breaks the task into steps.", body: "", uses: ["planner"] },
  { name: "researcher", description: "Looks things up.", body: "", uses: ["web"], beside: true },
  { name: "coder", description: "Writes the code.", body: "", uses: ["files"] },
  { name: "writer", description: "Writes the text.", body: "" },
  { name: "reviewer", description: "Checks the work.", body: "" },
];
const who = (task: string) => teamFor(task, agents).map((p) => `${p.stage} ${p.role}`);
assert.deepEqual(who("build a snake game in html"), ["1 planner", "2 coder", "3 reviewer"], "code needs no writer and nothing looked up");
assert.deepEqual(who("write a market report on scooters"), ["1 researcher", "2 writer", "3 reviewer"], "which needs no plan: its steps are the agents themselves");
assert.deepEqual(who("plan a scooter tour and write a guide to it"), ["1 planner", "1 researcher", "2 writer", "3 reviewer"], "the researcher works beside the planner");
assert.deepEqual(who("research the best charting library, then build a dashboard and write its documentation"), ["1 planner", "1 researcher", "2 coder", "3 writer", "4 reviewer"]);
assert.deepEqual(teamFor("sing", [agents[2]]).map((p) => p.role), ["coder"], "a team of one works whatever the task");
assert.deepEqual(who("a b").length <= MOST, true);
const first = teamFor("write it", [{ ...agents[1] }, agents[3]]);
assert.deepEqual(first.map((p) => p.stage), [1, 2], "the first has no one to work beside");

// ---- a model's split
assert.match(splitTurns("t", agents)[0].content, /researcher: Looks things up\. It can search the web\./);
assert.deepEqual(
  readSplit("Here is the split:\n2 researcher: Look up prices.\n2. **Researcher**: Look up reviews.\n- 3 coder - Build it.\nStep 9 reviewer: Check **it**.\n4 nobody: x\n", agents),
  [
    { role: "researcher", what: "Look up prices.", stage: 1 },
    { role: "researcher", what: "Look up reviews.", stage: 1 },
    { role: "coder", what: "Build it.", stage: 2 },
    { role: "reviewer", what: "Check it.", stage: 3 },
  ],
);
assert.equal(readSplit("I would start with a plan.", agents), null);
assert.equal(readSplit("1 planner: Plan it.", agents), null, "one part is no team");
assert.equal(readSplit(Array.from({ length: 9 }, (_, i) => `${i + 1} coder: part ${i}`).join("\n"), agents)!.length, MOST);
assert.deepEqual(stagesOf(readSplit("1 planner: a\n1 coder: b\n2 reviewer: c", agents)!).map((s) => s.length), [2, 1]);

// ---- handed on
const by = { role: "writer", job: "make" as const };
const END = "Write only the finished work, whole and ready to use. Say nothing of the task, the notes or how it was made.";
assert.equal(handed({ ...by, task: "build it", does: "Writes the text.", what: "build it", before: [], room: 2000 }), `Task: build it\n\nYou are the writer. Your part: Writes the text.\n${END}`, "what to do is said last");
assert.equal(handed({ ...by, task: "build it", what: "", before: [], room: 2000, said: "I said: a kite" }), `Task: build it\n\nSaid before it:\nI said: a kite\n\nYou are the writer.\n${END}`);
const two = contractOf("compare Notion and Obsidian");
assert.equal(handed({ ...by, task: "compare Notion and Obsidian", what: "", before: [], room: 2000, needs: two, notes: ["Nobody found Obsidian."] }), `Task: compare Notion and Obsidian\n\nYou are the writer.\nThe finished work must cover Notion; Obsidian.\nNobody found Obsidian.\n${END.replace("Say nothing", "Open with the answer in one or two sentences, then the details. Say nothing")}`, "what is asked to be known is answered first");
const long = (c: string) => c.repeat(5000);
const text = handed({ ...by, task: "build it", what: "the page", before: [{ role: "planner", what: "", text: long("p") }, { role: "coder", what: "", text: long("c") }], found: "- a.com: yes", room: 2000 });
assert.ok(text.length <= 2000, String(text.length));
assert.ok(text.startsWith("Task: build it\n\nFound on the web:\n- a.com: yes\n\nNotes from the planner:\np") && text.includes("Your part: the page\nWrite only the finished work"));
assert.ok(text.split("c").length > text.split("p").length, "the newest work has the most room");
assert.ok(handed({ ...by, task: long("t"), what: "", before: [{ role: "a", what: "", text: long("a") }], room: 2000 }).includes("Notes from the a:"), "a long task leaves room for the work");

assert.deepEqual(stepsOf("Plan:\n1. **Buy** flour\n2) Bake `it`\n\nDone."), ["Buy flour", "Bake it"]);
assert.deepEqual(stepsOf("1. only one"), []);

assert.equal(lookFor("Research the best charting libraries for React, compare them and write a report"), "the best charting libraries for React");
assert.equal(lookFor("Find information about solar panels in the Philippines. Keep it short."), "solar panels in the Philippines");
assert.equal(lookFor("write a business plan for a coffee shop"), "business plan for a coffee shop");
// How it is to be written isn't looked up: "Notion and Obsidian in a short report" found report templates.
assert.equal(lookFor("compare Notion and Obsidian in a short report"), "Notion Obsidian");
assert.equal(lookFor("write a short report comparing Notion and Obsidian"), "Notion Obsidian");
assert.equal(lookFor("write a summary of the French Revolution"), "the French Revolution");
assert.equal(lookFor("compare Notion and Obsidian for note-taking as a comparison table"), "Notion Obsidian for note-taking");
assert.equal(lookFor("research how to store dates in a table"), "how to store dates in a table");
assert.equal(lookForOne("Obsidian", "compare Notion and Obsidian in a short report", ["Notion", "Obsidian"]), "Obsidian vs Notion", "the name alone finds the rock");
assert.equal(lookForOne("Rome", "research Paris and Rome", ["Paris", "Rome"]), "Rome", "but only what is compared is looked up against the other");

// ---- the review is for Arcanus: only a task that asks for one shows it
for (const yes of ["review this contract", "Please check my essay for mistakes", "proofread the letter", "can you review my pull request?"]) assert.ok(asksForCheck(yes), yes);
for (const no of ["Compare Notion and Obsidian, then write a report on them, and review it for mistakes", "review the market and write a report on it", "check my code and fix it", "build a snake game and test it"]) assert.ok(!asksForCheck(no), no);
const asksJoin = (task: string) => joinTurns(task, [{ role: "reviewer", what: "w", text: "x" }])[0].content;
assert.ok(asksJoin("write a report on kites, and review it").includes("Never mention a review") && asksJoin("write a report on kites").includes("Open with the answer itself"));
assert.ok(!asksJoin("review this contract").includes("Never mention a review") && !asksJoin("build a todo app").includes("Open with the answer"));
assert.ok(cites("write a report on kites") && !cites("write an email about the new prices") && !asksJoin("write an email about the new prices").includes("[site.com]"));
// ---- a site beside what it says is a link to its page, and only its name when a model reads it again
const pages = new Map([["notion.so", "https://www.notion.so/pricing_(new)"], ["obsidian.md", "https://obsidian.md/sync"]]);
const marked = "Notion is $10 [notion.so, obsidian.md]. [who.int]\n```js\na[obsidian.md]\n```\n[obsidian.md](https://x.com)";
const shown = "Notion is $10 [notion.so](https://www.notion.so/pricing_%28new%29) [obsidian.md](https://obsidian.md/sync). [who.int]\n```js\na[obsidian.md]\n```\n[obsidian.md](https://x.com)";
assert.equal(linked(marked, pages), shown);
assert.equal(unlinked("It is $10 [notion.so](https://www.notion.so/a) [obsidian.md](https://obsidian.md/sync). [their page](https://notion.so/a) [a.com](https://a.com.evil.net/x)"), "It is $10 [notion.so] [obsidian.md]. [their page](https://notion.so/a) [a.com](https://a.com.evil.net/x)");
assert.ok(joinTurns("t", [{ role: "coder", what: "w", text: long("x") }], { room: 100 })[1].content.length < 200);
assert.ok(joinTurns("t", [{ role: "coder", what: "w", text: "x" }], { needs: two, notes: ["They differ."] })[1].content.includes("must cover Notion; Obsidian.\nThey differ."));
assert.ok(addTurns("a reply", ["Obsidian"], ["obsidian.md: free"])[1].content.includes("It leaves out: Obsidian."));

// ---- a task that points back at what was said, and one whose "it" is its own (each as said in the chat)
for (const back of ["build it", "research this and write a report", "write a report on that", "turn the above into a guide"]) assert.ok(pointsBack(back), back);
for (const own of ["Compare Notion and Obsidian for note taking, then write a short report on them, and review it for mistakes", "write a report that says which kite to buy", "build a snake game and test it"]) assert.ok(!pointsBack(own), own);

// ---- what is asked for, by name, and what each part builds on
assert.equal(deliverable("Compare Notion and Obsidian, then write a short report on them, and review it"), "a short report on them");
assert.equal(deliverable("build a snake game"), "");
const done = [{ role: "planner", job: "plan" as const }, { role: "researcher", job: "look" as const }];
assert.deepEqual(buildsOn({ job: "make", codes: false }, done, "write a report on kites").map((w) => w.role), ["researcher"], "a plan handed to a writer came back as the report");
assert.equal(buildsOn({ job: "make", codes: true }, done, "build a kite shop").length, 2);
assert.equal(buildsOn({ job: "make", codes: false }, done, "plan a kite course and write its first lesson").length, 2);
assert.equal(buildsOn({ job: "make", codes: false }, done.slice(0, 1), "write a report on kites").length, 1, "never nothing");

// ---- the brief's own words taken out of the work, as Qwen3-0.6B wrote it, and the work left as it is
const brief = handed({ ...by, task: "compare Notion and Obsidian for note taking", does: "Writes the text.", what: "", before: [{ role: "planner", what: "", text: "1. Look at both" }], room: 2000, needs: two });
assert.equal(ownWork("Task: compare Notion and Obsidian for note taking\n\n**From the planner:**\n- Notion is a tool for teams\n\nWhat the web says:\n- Obsidian keeps files\nThe finished work must cover Notion; Obsidian.", brief), "- Notion is a tool for teams\n\n- Obsidian keeps files");
assert.equal(ownWork("# Notion or Obsidian\n\nNotion is for teams.\n\n```\nTask:\n```", brief), "# Notion or Obsidian\n\nNotion is for teams.\n\n```\nTask:\n```");

// ---- what the task names is not lost on the way, however long the work it is in
const findings = [...Array.from({ length: 40 }, (_, i) => `Some more words about nothing in particular, number ${"i".repeat(i % 7)}.`), "- Obsidian Sync costs $4 a month [obsidian.md]"].join("\n");
assert.ok(handed({ ...by, task: "compare Notion and Obsidian", what: "", before: [{ role: "researcher", what: "", text: findings }], room: 900, needs: two }).includes("$4 a month [obsidian.md]"));
// ---- one thing looked up by itself, for what it is looked up for
const ask = "Compare Notion, Obsidian and Anytype for note taking, then write a report";
assert.equal(lookForOne("Obsidian", ask, ["Notion", "Obsidian", "Anytype"]), "Obsidian for note taking");
assert.deepEqual(linesOn((l) => /obsidian/i.test(l), ["Obsidian is free to use at home\nNotion is an app for teams", "Obsidian is free to use at home"]), ["Obsidian is free to use at home"]);
assert.equal(andList(["a", "b", "c"]), "a, b and c");

// ---- those you choose all work, needed or not; and one agent calls on others only by saying nothing else
const crew: Agent[] = [{ name: "planner", description: "Breaks a task into steps.", body: "" }, { name: "researcher", description: "Looks things up.", body: "", uses: ["web"] }, { name: "writer", description: "Writes the text.", body: "" }];
assert.deepEqual(teamFor("write a poem", crew, true).map((p) => `${p.stage} ${p.role}`), ["1 planner", "2 researcher", "3 writer"]);
assert.match(splitTurns("x", crew, true)[0].content, /give each of them at least one part/);
assert.deepEqual(callsIn("@researcher: what Notion costs\n- **@planner**: the steps", crew), [{ role: "researcher", what: "what Notion costs" }, { role: "planner", what: "the steps" }]);
assert.deepEqual(callsIn("1. @researcher: a\n2. @researcher: b\n3. @researcher: c\n4. @researcher: d", crew).length, 3);
for (const text of ["Notion costs $10.\n@researcher: check this", "@coder: write it", "Ask @researcher: what it costs", ""]) assert.deepEqual(callsIn(text, crew), [], text);
assert.ok(mayCall("writer", crew).includes("planner (Breaks a task into steps); researcher (Looks things up).") && !mayCall("writer", crew).includes("writer ("));
for (const [task, facts] of [["write a report on electric bikes", true], ["Compare Notion and Obsidian", true], ["write a poem comparing love to rain", false], ["write a function that summarizes a list", false], ["say hello in French", false]] as const) assert.equal(needsFacts(task), facts, task);
for (const [said, look] of [["what does Notion cost?", true], ["look up Obsidian Sync", true], ["research the market", true], ["thanks", false], ["make it shorter", false]] as const) assert.equal(asksToLook(said), look, said);
// Asked for once more: the task without that word, or the whole message.
for (const [said, task] of [["compare Notion and Obsidian again", "compare Notion and Obsidian"], ["Compare Notion and Obsidian, once more please.", "Compare Notion and Obsidian"], ["redo: compare Notion and Obsidian", "compare Notion and Obsidian"], ["/agents compare Notion and Obsidian all over again", "/agents compare Notion and Obsidian"], ["compare Notion and Obsidian", null], ["again", null], ["write about the time he left again and again and why", null]] as const) assert.equal(onceMore(said), task, said);
for (const said of ["do it again", "Again!", "run that again please", "please redo it", "rerun", "ok, do it once more", "start over", "give me a fresh one", "Can you do that again?".replace("?", "")]) assert.ok(saysAgain(said), said);
for (const said of ["do it", "say hello again", "compare them again", "that again is wrong", "it", ""]) assert.ok(!saysAgain(said), said);
console.log("swarm ok");
