// The swarm's harness: what a task needs, what is wrong with an agent's work, what is handed on, and where something
// went missing. Good work must pass: a wrong alarm costs a reply's time. Run: node src/modules/chat/contract.check.ts
import assert from "node:assert/strict";
import { approved, bind, claims, clip, conflicts, contractOf, coverPlan, dutyOf, jobOf, met, missingFrom, broken, numbered, pointed, pointsFrom, readout, review, sayNeeds, sourced, speaksOf, trace, unreviewed, type Job, type Trail } from "./contract.ts";

const needs = (task: string) => contractOf(task).map((n) => `${n.kind} ${n.what}`);
// ---- what is asked for outright
assert.deepEqual(needs("Compare Notion, Obsidian and Anytype for note taking, then write a report under 300 words with sources"), ["cover Notion", "cover Obsidian", "cover Anytype", "sources its sources", "length at most 300 words"]);
assert.deepEqual(needs("compare React with Vue"), ["cover React", "cover Vue"]);
assert.deepEqual(needs("How did Micron do against its Q3 FY2024 guidance?"), ["period Q3 FY2024"]);
assert.deepEqual(needs("Write a report on Tesla, Ford and BYD including sales, margins and outlook in 2025"), ["cover Tesla", "cover Ford", "cover BYD", "cover sales", "cover margins", "cover outlook in 2025", "period 2025"]);
assert.deepEqual(needs("build a snake game in html"), ["code working code"]);
assert.deepEqual(needs("give me a table of the planets"), ["table a table"]);
// ---- and nothing that isn't
for (const task of ["Research the best state management libraries for React, compare them, and write a report", "write a business plan for a coffee shop", "Plan a trip to Cebu and tell me what to pack", "compare the best three phones", "write a story about Ana and Ben", "research solar panels and write a guide"]) assert.deepEqual(needs(task), [], task);
assert.equal(sayNeeds(contractOf("compare React with Vue in a table")), "The finished work must cover React; Vue, have a table.");
assert.equal(sayNeeds([]), "");

// ---- speaking of a thing, in other words
assert.ok(speaksOf("The library is small", "libraries") && speaksOf("**Anytype**: free", "Anytype") && speaksOf("It has shopping carts.", "a shopping cart"));
assert.ok(!speaksOf("Reactive programs", "Vue") && !speaksOf("nothing here", "sales margins"));
const need = (task: string) => contractOf(task)[0];
assert.ok(met(need("in Q3 FY2024"), "For Q3 2024 the margin was 26.9%") && !met(need("in Q3 FY2024"), "For Q2 2024"));
assert.ok(met(need("build a web page"), "Here:\n```html\n<p>hi</p>\n```") && !met(need("build a web page"), "```html\n<p>hi"));
assert.ok(met(need("give me a table"), "| a | b |\n|---|---|\n| 1 | 2 |") && !met(need("give me a table"), "a | b"));

// ---- who does what
const who = (name: string, description: string, uses?: string[]) => jobOf({ name, description, uses });
assert.deepEqual([who("planner", "Breaks the task into steps."), who("researcher", "Looks things up."), who("coder", "Writes the code."), who("writer", "Writes the text."), who("reviewer", "Checks the work."), who("tester", "Writes unit tests."), who("translator", "Translates to Tagalog."), who("scout", "Finds it.", ["web"]), who("reporter", "Writes the news.", ["web"])], ["plan", "look", "make", "make", "check", "make", "make", "look", "make"]);

// ---- a plan that leaves something out
const jobs = (role: string) => ({ planner: "plan", researcher: "look", writer: "make" })[role] as Job;
const plan = [{ role: "planner", what: "Plan it", stage: 1 }, { role: "researcher", what: "Look up Notion", stage: 1 }, { role: "writer", what: "Write it up", stage: 2 }];
const covered = coverPlan(plan, contractOf("compare Notion and Obsidian"), jobs);
assert.deepEqual(covered.added, ["Obsidian"]);
assert.deepEqual(covered.parts.map((p) => /Obsidian/.test(p.what)), [false, true, true]);
assert.deepEqual(coverPlan(plan, [], jobs).parts, plan);

// ---- what each part is held to: no more than is its own
const staff = [{ name: "researcher", description: "Looks things up.", uses: ["web"] }, { name: "coder", description: "Writes the code." }, { name: "writer", description: "Writes the text." }, { name: "reviewer", description: "Checks the work." }];
const duties = (task: string, names: string[], whats: string[] = []) => {
  const parts = names.map((role, i) => ({ role, what: whats[i] ?? task, stage: i + 1 }));
  return parts.map((p) => dutyOf(p, parts, contractOf(task), (r) => staff.find((a) => a.name === r)).map((n) => n.what).join("+"));
};
assert.deepEqual(duties("compare Notion and Obsidian in a table", ["researcher", "writer", "reviewer"]), ["Notion+Obsidian", "Notion+Obsidian+a table", ""]);
assert.deepEqual(duties("build a snake game and write a guide under 90 words", ["coder", "writer"]), ["working code", "at most 90 words"], "the guide needs no code, the code no length");
assert.deepEqual(duties("build a snake game", ["writer"]), ["working code"], "with no coder, whoever makes it");
assert.deepEqual(duties("compare Notion and Obsidian", ["writer", "writer"], ["Write about Notion", "Write about Obsidian"]), ["Notion", "Obsidian"], "shared out, each its own");
assert.deepEqual(duties("compare Notion and Obsidian", ["researcher", "writer"], ["Find out about the tools", "Write the report"]), ["Notion+Obsidian", "Notion+Obsidian"], "alone at it, all of it");

// ---- one agent's work
const kinds = (job: Job, text: string, task = "", given = "Task: x", steps = false) => review(job, text, { needs: contractOf(task), given, steps }).map((f) => f.kind);
assert.deepEqual(kinds("make", "Notion has pages. Obsidian has files.", "compare Notion and Obsidian"), [], "good work passes");
assert.deepEqual(kinds("make", "Notion is a fine place for notes.", "compare Notion and Obsidian"), ["uncovered"]);
assert.deepEqual(kinds("make", "Here is how you would do it, in words.", "build a snake game"), ["no-code"]);
assert.deepEqual(kinds("make", "```js\nlet a = 1;", "build a snake game"), ["cut"], "code cut off is one flaw, not two");
assert.deepEqual(kinds("make", "I'm sorry, I can't browse the web."), ["refused"]);
assert.deepEqual(kinds("make", " "), ["empty"]);
assert.deepEqual(kinds("plan", "First do this, and then do that.", "", "", true), ["no-steps"]);
assert.equal(numbered("The plan:\n- Do this\n- Do that"), "1. Do this\n2. Do that");
assert.equal(numbered("1. Do this"), "1. Do this");
assert.equal(numbered("Only one thing."), "Only one thing.");
assert.deepEqual(kinds("plan", "1. Do this\n2. Do that", "compare Notion and Obsidian", "", true), [], "a plan isn't held to what the finished work needs");
assert.deepEqual(kinds("check", "Approved", "build a snake game"), [], "nor is a check");
const page = (script: string) => `Here:\n\`\`\`html\n<p>hi</p>\n<script>${script}</script>\n\`\`\``;
assert.deepEqual(kinds("make", page("let a = 1; }"), "build a web page"), ["broken"]);
assert.match(broken(page("const a = ;"))!, /Unexpected token/);
for (const fine of [page("const a = 1;"), "```js\nimport a from 'a';\nconst x = ;\n```", "```js\nexport const A = () => <p>hi</p>;\n```", "```python\ndef f(:\n```", "no code"]) assert.equal(broken(fine), null, fine);
const brief = "Task: explain tides\n\nFrom the planner:\n1. Say what the Moon does to the sea twice a day.\n2. Say why the Sun matters less than the Moon does.";
assert.deepEqual(kinds("make", brief.slice(21), "", brief), ["echo"]);
const shop = page("const price = 10; const total = price * 2; show(total);");
assert.deepEqual(kinds("make", shop, "build a web page", `Notes from the coder:\n${shop}`), [], "code put right is most of the same code");
assert.deepEqual(kinds("check", brief.slice(43), "", brief), ["echo"], "saying the work over is no check of it");
assert.deepEqual(kinds("look", brief.slice(43), "", brief), [], "what was found is meant to be handed on");
assert.deepEqual(kinds("make", `${"word ".repeat(80)}`, "explain tides in under 50 words"), ["too-long"]);

// ---- handed on: each figure with its site, and none that no site has
assert.deepEqual(claims("1. In 2024 it cost $8, up 12.5% for 3 reasons and 1,200 people"), ["2024", "$8", "12.5%", "1,200"]);
const said = new Map([["notion.so", "The Plus plan is $10 a month in 2026."], ["obsidian.md", "Sync costs $4 a month."], ["x.com", "Nice apps"]]);
const bound = bind("- Notion Plus is $10 a month\n- Obsidian Sync is $4 (obsidian.md)\n- Anytype has 81% of the market\n- Both are liked\n- $10 against $4", said);
assert.equal(bound.text, "- Notion Plus is $10 a month [notion.so]\n- Obsidian Sync is $4 (obsidian.md)\n- Both are liked\n- $10 against $4 [notion.so, obsidian.md]");
assert.deepEqual(bound.dropped, ["Anytype has 81% of the market"]);
assert.deepEqual(bind("It is 81%", new Map()), { text: "It is 81%", dropped: [] }, "with nothing looked up there is nothing to hold it to");

// ---- cut to fit, what the task names and its figures stay, in their order
const long = ["# Findings", ...Array.from({ length: 30 }, (_, i) => `Some filler sentence number ${"x".repeat(i % 5)} that says very little.`), "- Obsidian Sync is $4 a month", "The end of it."].join("\n");
const cut = clip(long, 200, contractOf("compare Notion and Obsidian"));
assert.ok(cut.length <= 200 && cut.startsWith("# Findings") && cut.includes("Obsidian Sync is $4"), cut);
assert.equal(clip("short", 200), "short");
assert.ok(clip(`Here:\n\`\`\`js\n${"a();\n".repeat(200)}\`\`\``, 120).startsWith("Here:\n```js\na();"), "code is cut from its end");

// ---- what sites say, in their words: whole sentences about what is named, no titles, no questions, none twice
const pages = new Map([
  ["a.com", "\u2063Notion vs Obsidian: Which One?\nNotion vs Obsidian? r/productivity - Reddit ... Notion is easier to use than Obsidian, but keeps your notes on its servers. Which is best for you and your team?"],
  ["b.org", "Obsidian stores your notes as Markdown files on your own disk. Sign up for our newsletter to read more of this."],
  ["c.net", "Obsidian stores your notes as Markdown files on your own disk."],
]);
assert.equal(pointsFrom(pages, contractOf("compare Notion and Obsidian"), "Notion Obsidian"), "- Notion is easier to use than Obsidian, but keeps your notes on its servers. [a.com]\n- Obsidian stores your notes as Markdown files on your own disk. [b.org]");
assert.equal(pointsFrom(pages, [], "where Obsidian stores notes"), "- Obsidian stores your notes as Markdown files on your own disk. [b.org]\n- Notion is easier to use than Obsidian, but keeps your notes on its servers. [a.com]");
assert.equal(pointsFrom(new Map(), [], "x"), "");
// A result that starts in the middle of a sentence was said of something else: "Craft is like a more design-focused version …".
const torn = new Map([
  ["zapier.com", "... is like a more design-focused version of Notion or Obsidian."],
  ["fabric.so", "Choose Notion if you work with other people and it has the wikis they need."],
  ["reddit.com", "However for short-term tasks and study notes it is Obsidian that I just use."],
  ["obsidian.md", "Obsidian is an app for notes that works on your own files."],
]);
assert.equal(pointsFrom(torn, contractOf("compare Notion and Obsidian"), "Notion Obsidian"), "- Choose Notion if you work with other people and it has the wikis they need. [fabric.so]\n- Obsidian is an app for notes that works on your own files. [obsidian.md]");
assert.equal(pointsFrom(new Map([["npmjs.com", "npm is the package manager that comes with Node.js itself."]]), [{ kind: "cover", what: "npm" }], "npm"), "- npm is the package manager that comes with Node.js itself. [npmjs.com]", "a thing whose name is in small letters is no torn sentence");

// ---- a review points at the work, or it is no review (the first two lines are Qwen3-0.6B's)
const report = "Notion is $10 a month. Obsidian stores files on the server.";
assert.equal(pointed("- The comparison between Notion and Obsidian was not fully addressed in the report.\n- The review was incomplete.\n- Obsidian stores its files on your disk, not on a server.\n- Notion Plus is $12, not $10 a month.", report, "compare Notion and Obsidian, write a report"), "- Obsidian stores its files on your disk, not on a server.\n- Notion Plus is $12, not $10 a month.");
// Praise, and the work said over again, aren't a review either (Qwen3-0.6B's lines, on a report it was to check).
const wiki = "Choose Notion if you want databases and wikis. Obsidian is where notes and study notes are stored, without external tools.";
assert.equal(pointed("- **Notion**: The report includes a comparison, highlighting databases and wikis.\n  - *Short answer*: Choose Notion if you want databases and wikis.\n- **Obsidian**: The report correctly identifies that study notes are stored in it.\n- This system allows note-writing without external tools.", wiki, "compare Notion and Obsidian"), "");
assert.equal(pointed("- It should say what the databases and wikis cost.", wiki, "compare Notion and Obsidian"), "- It should say what the databases and wikis cost.");
assert.equal(pointed("**Mistake 1:** It is fine.\n**Mistake 2:** The databases should have a price.", wiki, "compare Notion and Obsidian, with wikis"), "", "one word of the work isn't enough");
assert.equal(pointed("**Mistake 1:** The report is clear.\n**Mistake 2:** The databases and study notes should have a price.", wiki, "compare Notion and Obsidian"), "- The databases and study notes should have a price.");

// ---- the team
assert.deepEqual(missingFrom(contractOf("compare Notion and Obsidian"), ["Notion is good"]).map((n) => n.what), ["Obsidian"]);
assert.deepEqual(conflicts([{ role: "a", text: "- Gross margin guidance: 81%" }, { role: "b", text: "**Gross margin guidance**: 25.5%" }]), ["Gross margin guidance: 81 (a) or 25.5 (b)"]);
assert.deepEqual(conflicts([{ role: "a", text: "Price: $8\nMonthly price of Notion: $8" }, { role: "b", text: "Price: $9\nMonthly price of Obsidian: $4\nMonthly price of Notion: $8.00" }]), [], "different things, and one word is too little to go by");
for (const yes of ["Approved", "**Approved.** Nothing to add.", "Everything looks good.", "No mistakes.", "- It is short.\n\nApproved."]) assert.ok(approved(yes), yes);
for (const no of ["1. The loop never ends.", "It is right, but the total is off.", "Not approved: the price is missing", ""]) assert.ok(!approved(no), no);

// ---- where it first went missing
const task = "compare Notion and Obsidian";
const it = contractOf(task)[1];
const part = (role: string, job: Job, stage: number, more: Partial<Trail>): Trail => ({ role, job, what: task, stage, given: `Task: ${task}`, text: "", handedOn: "", found: "", ...more });
const at = (...trail: Trail[]) => { const g = trace(it, trail); return `${g.level} ${g.role} ${g.kind}`; };
const write = part("writer", "make", 2, { given: `Task: ${task}\n\nFrom the researcher:\nNotion is $10`, text: "Notion is $10" });
assert.equal(at(part("researcher", "look", 1, { found: "notion", text: "Notion is $10" }), write), "node researcher not-found");
assert.equal(at(part("researcher", "look", 1, { found: "notion and obsidian", text: "Notion is $10" }), write), "node researcher dropped");
assert.equal(at(part("researcher", "look", 1, { found: "obsidian", text: "Obsidian is $4", handedOn: "Notion is $10" }), write), "edge researcher lost");
assert.equal(at(part("researcher", "look", 1, { found: "obsidian", text: "Obsidian is $4", handedOn: "Obsidian is $4" }), { ...write, given: `Task: ${task}\n\nFrom the researcher:\nObsidian is $4` }), "node writer uncovered");
assert.equal(at(part("researcher", "look", 1, { what: "Look up Notion", given: "Your part: Look up Notion" }), { ...write, what: "Write it", given: "Your part: Write it" }), "graph  unasked");

assert.equal(trace(contractOf("build a snake game")[0], [part("coder", "make", 1, { text: "words" })]).kind, "no-code");

// ---- what is read first
const works = [["planner", "plan", 1, "1. a"], ["coder", "make", 2, "```js\na()\n```"], ["writer", "make", 3, "The guide"], ["reviewer", "check", 4, "Approved"]].map(([role, job, stage, text]) => ({ role: role as string, job: job as Job, stage: stage as number, text: text as string }));
assert.deepEqual(readout(works).made.map((w) => w.role), ["coder", "writer"], "the plan is left to the Chain of Thought, the code isn't");
assert.deepEqual(readout(works.slice(0, 1)).made.map((w) => w.role), ["planner"], "unless there is nothing else");

// ---- the reply: the review stays with who leads the agents
const lesson = "# Kites\n\nBuy the Delta.\n\n## Care\n\nKeep it dry.";
const asksReport = "write a report on kites, and review it for mistakes";
for (const head of ["## Reviewer", "## Reviewer's notes", "### Review for mistakes", "## Final review notes", "**Review of the report:**", "## 3. Notes from the reviewer"]) assert.equal(unreviewed(`${lesson}\n\n${head}\n\n1. The price is missing.`, asksReport), lesson, head);
assert.equal(unreviewed(`${lesson}\n\n## Review\n\nThe report is clear and has no mistakes.`, asksReport), lesson, "a bare \"Review\" that speaks of the work");
assert.equal(unreviewed("## Review\n\nNo issues found.\n\n### Detail\n\nFine.\n\n## Kites\n\nBuy the Delta.", asksReport), "## Kites\n\nBuy the Delta.", "with what is under it, and no more");
assert.equal(unreviewed(`${lesson}\n\n---\n\nApproved.`, asksReport), lesson);
for (const same of [`${lesson}\n\n## Review\n\nWhat pulls a kite up? Say it in your own words.`, `${lesson}\n\n## User reviews\n\nMost liked it.`, "```md\n## Reviewer\nx\n```", "## Reviewer\n\nThe price is missing."]) assert.equal(unreviewed(same, asksReport), same);
assert.ok(unreviewed("# Pixel 9\n\n## Review summary\n\nA good phone.", "write a review of the Pixel 9").includes("A good phone"), "unless a review is what was asked for");

// ---- the reply: each line with the site that says it, or with none
const web = new Map([["notion.so", "Notion Plus is $10 a month for each person.\nNotion works in any browser and as a desktop app."], ["obsidian.md", "Obsidian Sync is $4 a month for one person. Your notes stay on your own device as plain text files."]]);
assert.equal(sourced("Notion Plus costs $10 a month for each person.", web), "Notion Plus costs $10 a month for each person. [notion.so]");
assert.equal(sourced("- Obsidian keeps your notes on your device as plain text files", web), "- Obsidian keeps your notes on your device as plain text files [obsidian.md]");
assert.equal(sourced("Notion Plus is $10 a month for each person. Obsidian Sync is $4 a month.", web), "Notion Plus is $10 a month for each person. Obsidian Sync is $4 a month. [notion.so, obsidian.md]");
for (const same of ["Notion Plus is $12 a month for each person.", "Obsidian is the better choice for most people.", "## Notion Plus is $10 a month for each person", "| Notion Plus | $10 a month for each person |", "Notion Plus is $10 a month for each person (notion.so).", "```\nNotion Plus is $10 a month for each person.\n```", ""]) assert.equal(sourced(same, web), same, same);
console.log("contract ok");
