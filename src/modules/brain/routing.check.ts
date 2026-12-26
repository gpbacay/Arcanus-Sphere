// Run: node src/modules/brain/routing.check.ts   (Node 22.18+ strips the types)
// Measures routing on held-out messages (none of them is a seed) and fails if it gets worse. Re-run it after changing
// seeds, SURE or SELF_SHARE, or before putting a model back into the vote.
import assert from "node:assert/strict";
import { decide, fileSearch, loreSection, routerMemory, scriptAsk, toMe } from "./routes.ts";
// eslint-disable-next-line no-restricted-imports -- Node runs this file and can't resolve "@/"; the harness is pure
import { parseScript, toolPhrasings } from "../harness/index.ts";
// eslint-disable-next-line no-restricted-imports -- as above: search/command.ts is pure
import { noteSought, soughtMovedOn } from "../search/command.ts";
// eslint-disable-next-line no-restricted-imports -- as above: studio/command.ts is pure
import { claimsStudioWork, noteStudio } from "../studio/command.ts";

// Set 1 was written to judge routing; sets 2 and 3 separately, to check a change isn't just fitted to set 1.
// "tool" messages need a registered tool to be claimed (skills.ts), so they aren't measured here.
const SETS: Record<string, Record<string, string[]>> = {
  "set 1": {
    chat: ["hello!", "how's it going", "can you write me a haiku about rain", "what should I cook tonight", "why is the sky blue", "give me tips to sleep better", "translate thank you into spanish", "what's a good name for a cat", "help me write an email to my boss", "tell me something interesting", "recommend a book", "how do plants grow", "hey arcanus", "i'm feeling sad today", "explain gravity like i'm five"],
    personality: ["what kind of personality do you have", "are you friendly", "how would you describe yourself", "what's your vibe", "do you have feelings or a temper", "what is your tone like"],
    about: ["who built you", "what are you exactly", "who's your developer", "what can you help me with", "which language model do you use", "do you send my data anywhere", "how do you speak", "what is arcanus", "are you running locally", "whats ARC 1", "how does your memorry work", "tell me about the glowing orb"],
    time: ["what's the time", "what time is it now", "which day of the week is it", "what is the date today", "tell me the current time", "time in Europe/London please", "do you know what day it is", "waht time is it"],
    math: ["what's 15 + 27", "how much is 9 times 8", "calculate 100 / 4", "what is 2 to the power of 8", "solve 45 - 17", "multiply 6 by 7", "what's 3.5 * 2", "add 120 and 80"],
    web: ["search for the best laptops 2026", "look up flights to tokyo", "find news about nasa online", "check the internet for pizza places near me", "can you google who won the world cup", "read https://news.ycombinator.com", "what does wikipedia say about volcanoes, look it up", "search online for cheap headphones"],
  },
  "set 2": {
    chat: ["good evening", "write a limerick about a dog", "what is the difference between a virus and bacteria", "any advice for a job interview", "summarize the plot of hamlet", "i cannot decide what to wear", "teach me a word in french", "which is healthier, rice or bread", "thanks, that helped", "make up a bedtime story"],
    personality: ["are you always this calm", "do you have a sense of humor", "how do you usually talk to people", "would you call yourself serious"],
    about: ["are you an ai", "who owns you", "does anything leave my computer", "what makes you different from chatgpt", "where do you run", "what voice do you have", "can you see images", "how big is your brain", "what are your abilities", "do you keep my chats"],
    time: ["what is the date", "is it monday today", "what year is it", "current time please"],
    math: ["what is 81 / 9", "(5 + 5) * 3", "compute 7 * 13", "what is 1000 - 1"],
    web: ["look up the population of japan", "search for vegan recipes", "open https://github.com", "find reviews of the iphone online"],
  },
  // Written before any setting was tried on it. It showed that two changes that looked good on sets 1 and 2 were
  // fitted to them: Occipital tuned (minCoverage .15, weight .7) and ARC 1 embeddings in the vote (see routes.ts).
  "set 3": {
    chat: ["what's the tallest mountain in the world", "write a thank-you note to my teacher", "how can I stop procrastinating", "give me a fun fact about octopuses", "what rhymes with orange", "suggest a name for my bakery", "how do I make pancakes fluffy", "is it bad to drink coffee at night", "tell me a riddle", "what's a good workout for beginners", "explain how vaccines work", "help me plan a birthday party"],
    personality: ["are you shy", "what's your temperament", "do you ever get grumpy", "how would your friends describe you", "are you more playful or formal"],
    about: ["who designed you", "what's your name", "what do you run on", "is this conversation private", "how do you talk out loud", "what are you made of", "who wrote your code", "do you need the internet to work", "what tools do you have", "what is hippocampus"],
    time: ["got the time?", "what's the date tomorrow", "which month is it", "what time is it in paris", "tell me today's day"],
    math: ["what is 7 plus 8", "how much is 50 divided by 5", "12 squared", "what's 99 minus 33", "calculate 15% of 200"],
    web: ["look up the weather in cebu", "search the internet for used cars", "find recipes for adobo online", "google the meaning of serendipity", "open https://www.bbc.com"],
  },
  // Written before the time and math claims of routes.ts were widened (year, month, "how much is 9 times 8"), to
  // check those rules on phrasings they were not written from. Sets 1 to 3 had shown the misses, so they no longer
  // judge that change.
  "set 4": {
    chat: ["what's the best way to learn guitar", "write a two-line poem about coffee", "why do cats purr", "any ideas for a birthday gift", "how do I boil an egg", "tell me about the roman empire", "i had a rough day", "what's the opposite of generous", "what year did the war end", "the score was 3 - 1"],
    personality: ["are you a cheerful sort", "what's your sense of humor like", "do you get bored", "are you patient"],
    about: ["who is behind you", "what's your purpose", "can you hear me", "where are my notes kept", "which model writes your answers", "do you learn from me", "can you work without wifi", "what's inside the sphere"],
    time: ["what month are we in", "what year are we in", "is it the weekend", "what's the time right now", "what's today"],
    math: ["how much is 14 times 3", "what's 250 divided by 5", "what is 9 squared", "how much is 18 plus 24", "what do you get from 7 * 6"],
    web: ["search for cheap flights to cebu", "look up who invented the telephone", "open https://example.org", "google best ramen in manila"],
  },
};

// The floor each set must stay at or above. Measured when this check was written; raise it when routing improves.
const FLOOR = { "set 1": 0.8, "set 2": 0.65, "set 3": 0.7, "set 4": 0.65 };
// Questions about Arcanus (about and personality) answered from its own notes or the harness (routed there, or chat
// marked aboutSelf), and chat messages wrongly grounded in them.
const GROUNDED_FLOOR = 0.9;
const FALSE_GROUNDING_CEILING = 0.1;

const memory = routerMemory();
let aboutGrounded = 0, aboutAll = 0, chatGrounded = 0, chatAll = 0;
for (const [name, set] of Object.entries(SETS)) {
  let right = 0, all = 0;
  const per: string[] = [];
  const misses: string[] = [];
  for (const [route, texts] of Object.entries(set)) {
    let r = 0;
    for (const text of texts) {
      const d = await decide(memory, text);
      all++;
      if (d.route === route) {
        r++;
        right++;
      } else misses.push(`${text} → ${d.route}`);
      const grounded = Number(d.route === "about" || d.route === "personality" || d.aboutSelf);
      if (route === "about" || route === "personality") {
        aboutAll++;
        aboutGrounded += grounded;
      }
      if (route === "chat") {
        chatAll++;
        chatGrounded += grounded;
      }
    }
    per.push(`${route} ${r}/${texts.length}`);
  }
  console.log(`${name}: ${right}/${all} = ${Math.round((100 * right) / all)}%  (${per.join(", ")})`);
  if (process.argv.includes("-v")) console.log(`  misses: ${misses.join(" | ")}`);
  assert.ok(right / all >= FLOOR[name as keyof typeof FLOOR], `${name} routing fell below ${FLOOR[name as keyof typeof FLOOR] * 100}%`);
}
console.log(`questions about Arcanus grounded in its notes: ${aboutGrounded}/${aboutAll} · chat wrongly grounded: ${chatGrounded}/${chatAll}`);
assert.ok(aboutGrounded / aboutAll >= GROUNDED_FLOOR, "too few questions about Arcanus are grounded");
assert.ok(chatGrounded / chatAll <= FALSE_GROUNDING_CEILING, "too many chat messages are grounded in Arcanus's notes");
// A number shared with a math seed ("what is 12 * 7") is not arithmetic.
assert.equal((await decide(routerMemory(), "I have 12 apples")).route, "chat");
// The weather is looked up, never answered with the clock of the city it names, nor made up.
for (const text of ["will it rain in Tokyo tomorrow", "I want to know if it will rain in Tokyo tomorrow.", "what's the weather in Davao", "is it going to be sunny today"]) {
  assert.equal((await decide(routerMemory(), text)).route, "web", text);
}
for (const text of ["what time is it in Tokyo", "what's the date tomorrow", "got the time?"]) assert.equal((await decide(routerMemory(), text)).route, "time", text);
assert.notEqual((await decide(routerMemory(), "write a haiku about rain")).route, "web");
assert.equal((await decide(routerMemory(), "go to youtube and search ASMR")).route, "web");
assert.equal((await decide(routerMemory(), "go to youtube and search ASMR")).claimed, "asked to open a site");
assert.equal((await decide(routerMemory(), "goto facebook")).route, "web");
// Device commands are claimed; a plain "open X" stays with web, which opens an app of that exact name first.
for (const text of ["launch spotify", "open the calculator app", "click Save in Notepad", "how much ram do I have", "what apps are running"]) {
  assert.equal((await decide(routerMemory(), text)).route, "device", text);
}
assert.equal((await decide(routerMemory(), "open notepad")).route, "web");
// An app of this computer is never a web search; a site asked for on it is still the site.
for (const text of ["can you open my computer's calculator?", "open the calculator on my computer", "use my computer to open the calculator", "can you open my computer's calculator and press 5"]) {
  assert.equal((await decide(routerMemory(), text)).route, "device", text);
}
assert.equal((await decide(routerMemory(), "open youtube on my computer")).route, "web");
// Requests for its own source are claimed; questions about its code stay questions about Arcanus.
for (const text of ["open your source code", "open page.tsx", "what branch are you on", "find the greeting in your code", "commit your changes saying fix the orb"]) {
  assert.equal((await decide(routerMemory(), text)).route, "source", text);
}
assert.notEqual((await decide(routerMemory(), "who wrote your code")).route, "source");
// Managing its artifacts is claimed before the web, the source and apps; other "open" requests are not.
for (const text of ["open the world map", "list your artifacts", "make a new artifact called clock", "edit the search engine", "hide the graph of thought", "delete the clock artifact"]) {
  assert.equal((await decide(routerMemory(), text)).route, "artifact", text);
}
for (const text of ["open github", "open page.tsx", "launch spotify", "what is an artifact"]) {
  assert.notEqual((await decide(routerMemory(), text)).route, "artifact", text);
}
// Where you and Arcanus are is claimed; "where are you from" and other "where" questions are not.
for (const text of ["where am I", "where are you right now", "what's my current location", "what are your coordinates", "what city am I in", "where in the world are we"]) {
  assert.equal((await decide(routerMemory(), text)).route, "location", text);
}
for (const text of ["where are you from", "where are my notes kept", "where is your source code", "how far is the moon", "take me to wikipedia"]) {
  assert.notEqual((await decide(routerMemory(), text)).route, "location", text);
}
for (const text of ["how far from me is Toril", "how far is Toril from me", "how long will it take to get to Toril", "directions from Digos to Toril", "how do I get to the park", "where is paris", "where is Kyoto located", "show me Lagos on the map", "what country is Timbuktu in", "distance between Paris and Berlin", "how long to walk to Toril"]) {
  assert.equal((await decide(routerMemory(), text)).route, "location", text);
}
assert.equal((await decide(routerMemory(), "take me to wikipedia")).route, "web");
assert.equal((await decide(routerMemory(), "what time is it in paris")).route, "time");
// Counting letters is claimed, so a model never guesses it; the world's questions with the same words are not.
for (const text of ["how many r in strawberry", "how many r's are in the word strawberry?", "reverse hello", "is level a palindrome"]) {
  assert.equal((await decide(routerMemory(), text)).route, "text", text);
}
for (const text of ["how many letters are in the alphabet", "how many people live in japan", "what is 12 * 7"]) {
  assert.notEqual((await decide(routerMemory(), text)).route, "text", text);
}
// Its origin and name are claimed by about, however they are asked.
for (const text of ["why you are named arcanus?", "why are you called arcanus", "where do you come from", "what does your name mean", "who created you", "what is arcane"]) {
  assert.equal((await decide(routerMemory(), text)).route, "about", text);
}
// Whether we are online is claimed; what Arcanus can do offline stays a question about it.
for (const text of ["are you online?", "are we offline", "do I have internet", "is the wifi down", "what's the connection status", "do you access to the internet?", "do you have access to the internet?", "can you access the internet", "can you browse the web?", "do you have internet access", "can you go online right now"]) {
  assert.equal((await decide(routerMemory(), text)).route, "connection", text);
}
// Asking to search is not asking whether it can.
for (const text of ["can you search the web for cheap headphones", "search the web for electric cars"]) {
  assert.notEqual((await decide(routerMemory(), text)).route, "connection", text);
}
// Said to me, not a search: think() keeps these off the web unless the web is asked for outright.
for (const text of ["do you have access to the internet?", "what can you search", "is your web search real", "what does arcanus know"]) assert.ok(toMe(text), text);
for (const text of ["who is the president of the philippines in 2018?", "can you google who won the world cup", "can you look up flights to tokyo", "do you know who won the game", "check the internet for pizza places near me"]) assert.ok(!toMe(text), text);
assert.equal((await decide(routerMemory(), "do you work offline")).route, "about");
// Its lore: "# My name" for its own name, "# My origin" for who made it, even when the question says "name".
for (const text of ["what is the name of your creator?", "what's your creator's name", "who made you", "where do you come from", "who is your maker"]) {
  assert.equal(loreSection(text), "my origin", text);
}
for (const text of ["why are you called arcanus", "what does your name mean", "why were you named that", "what is arcane", "where does your name come from"]) {
  assert.equal(loreSection(text), "my name", text);
}
// Searching its own files is claimed, with the words to find; its code stays the source route.
for (const [text, query] of [["search your files for lore", "lore"], ["find greeting in my notes", "greeting"], ["where is the eli5 skill in your files?", "the eli5 skill"], ["find the file named self.md", "self.md"], ["please look through your workspace for ARCANE", "ARCANE"]]) {
  assert.equal((await decide(routerMemory(), text)).route, "files", text);
  assert.equal(fileSearch(text), query, text);
}
assert.equal((await decide(routerMemory(), "find the greeting in your code")).route, "source");
assert.equal(fileSearch("find me a good pizza place"), null);
// So is searching this computer, and what follows it: "find it" after an app that wasn't there is never a web search.
for (const text of ["find my resume", "find all PDFs in my downloads", "where is blender installed", "where is the Projects folder", "which files mention the budget", "find brave browser on my computer", "search my computer for budget"]) {
  assert.equal((await decide(routerMemory(), text)).route, "files", text);
}
noteSought({ query: "brave browser", what: "app" });
assert.equal((await decide(routerMemory(), "find it")).route, "files");
noteSought({ query: "resume" }, 3);
for (const text of ["open the second one", "open it", "where is the first one"]) assert.equal((await decide(routerMemory(), text)).route, "files", text);
assert.notEqual((await decide(routerMemory(), "open youtube")).route, "files");
soughtMovedOn();
for (const text of ["find it", "open the second one", "find me a good pizza place", "find a hotel in tokyo", "where is paris"]) assert.notEqual((await decide(routerMemory(), text)).route, "files", text);
for (const text of Object.values(SETS).flatMap((set) => Object.values(set).flat())) assert.notEqual((await decide(routerMemory(), text)).route, "files", text);
assert.equal((await decide(routerMemory(), "open my computer's brave browser")).route, "device");
// A connected MCP tool is found by what it does, not only by its name (brain.ts teachTools). Measured: 4 of 6 plain
// requests reached the tool, against 1 of 6 by the seeds alone; "will it rain" and "github issue" still went to web.
const tooled = routerMemory();
for (const t of [
  { name: "get_forecast", description: "Get the weather forecast for a city. Returns temperature and rain." },
  { name: "create_issue", description: "Create a new issue in a GitHub repository." },
  { name: "query_database", description: "Run a SQL query against the sales database." },
]) for (const p of toolPhrasings(t)) tooled.remember(p, "tool");
for (const text of ["what's the weather forecast for Davao", "create an issue in my repo about the login bug", "run a query on the sales database", "how many sales last month in the database"]) {
  assert.equal((await decide(tooled, text)).route, "tool", text);
}
for (const text of ["what time is it", "what's 15 + 27", "search for the best laptops 2026", "hello!", "who built you", "write me a haiku about rain"]) {
  assert.equal((await decide(tooled, text)).route, (await decide(routerMemory(), text)).route, text);
}
// A script asked for by name is claimed, before apps and the web.
for (const [text, name] of [["run the workspace summary script", "workspace summary"], ["please run script recent-notes", "recent-notes"], ["Run the script called backup.", "backup"], ["execute my cleanup script", "cleanup"]]) {
  assert.equal((await decide(routerMemory(), text)).route, "script", text);
  assert.equal(scriptAsk(text), name, text);
}
for (const text of ["run spotify", "run a marathon", "what is a script", "write a script for a short film"]) {
  assert.equal(scriptAsk(text), null, text);
  assert.notEqual((await decide(routerMemory(), text)).route, "script", text);
}
// A script is also found by what it does: the phrasings of the scripts a new home starts with (workspace/fs.ts),
// taught as brain.ts teaches them. Questions they answer reach them; everything else routes as before.
const scripted = routerMemory();
for (const header of [
  "// Count my notes, skills, books, artifacts and scripts.\n// ask: how many notes do I have | how many skills do you have | how many files are in your workspace | count your artifacts",
  "// List the notes I remembered most recently.\n// ask: what did I ask you to remember | show my latest notes | what are my recent notes | list my notes",
]) {
  const { description, asks } = parseScript(header);
  for (const p of [description, ...asks]) scripted.remember(p, "script");
}
for (const text of ["how many notes do you have", "how many skills do I have", "show me my recent notes", "what did I tell you to remember", "how many artifacts do you have"]) {
  assert.equal((await decide(scripted, text)).route, "script", text);
}
// They share "how many" and "list" with the scripts' phrasings, not a subject, so they are not the scripts' to answer.
for (const text of ["how many legs does a spider have", "count to ten", "list the planets", "recommend a book", "list some good movies", "how many days in a year", "where are my notes kept"]) {
  assert.notEqual((await decide(scripted, text)).route, "script", text);
}
let unchanged = 0, measured = 0;
for (const set of Object.values(SETS)) {
  for (const texts of Object.values(set)) {
    for (const text of texts) {
      measured++;
      if ((await decide(scripted, text)).route === (await decide(routerMemory(), text)).route) unchanged++;
    }
  }
}
console.log(`with the example scripts taught: ${unchanged}/${measured} held-out messages route as before`);
assert.equal(unchanged, measured, "the example scripts' phrasings pulled a held-out message off its route");

// Making files and listing steps are claimed, whatever the vote says: "named arcanus" is not a question about my name,
// and a request to make something is never answered by the model saying it did.
for (const [text, route] of [
  ["create a folder named Hello World", "make"], ["create a folder on my desktop named arcanus", "make"], ["write a python script that prints hello world", "make"],
  ["where did you save it", "make"], ["delete the Hello World folder", "make"], ["rename the folder to Projects", "make"], ["change the name of the Hello World folder to Projects", "make"], ["open notepad and type hello", "device"],
  ["open my downloads folder", "make"], ["open the memory folder", "make"], ["show me the files in my documents", "make"], ["open resume.pdf", "make"], ["open C:\\Projects", "make"], ["run hello.py", "make"], ["run it in your terminal", "make"], ["run the recent notes script", "script"], ["run hello.py every day at 8", "planner"],
  ["open file explorer", "web"], ["open example.com", "web"], ["open the world map", "artifact"],
  ["write a python script in notepad", "make"], ["open notepad and write a shopping list", "make"], ["write a note about who created you in notepad", "make"], ["open youtube and search asmr", "web"], ["why are you named arcanus", "about"],
] as const) assert.equal((await decide(routerMemory(), text)).route, route, text);
// "Create" shares its letters with "who created you": something to be made isn't a question about me, whoever is asked.
for (const text of ["create a poem", "create a short poem about the sea", "please create a workout routine", "can you create a story about a dragon"]) {
  const d = await decide(routerMemory(), text);
  assert.deepEqual([d.route, d.aboutSelf], ["chat", false], text);
}
for (const text of ["who created you", "who is your creator", "can you tell me who created you"]) assert.equal((await decide(routerMemory(), text)).route, "about", text);
// The planner's claim comes before the rest, and takes none of the held-out messages.
for (const text of ["remind me to search for flights at 5pm", "every weekday at 8 search the web for AI news", "add a task to write the report", "what's on my calendar today", "make a plan for the product launch", "take a note: Ana prefers mornings", "open my kanban board",
  "I have a meeting later in 10pm mark my claendar and remin me later", "i have a meeting at 10pm"]) {
  assert.equal((await decide(routerMemory(), text)).route, "planner", text);
}
for (const text of Object.values(SETS).flatMap((set) => Object.values(set).flat())) assert.notEqual((await decide(routerMemory(), text)).route, "planner", text);
// The AR Engine's claim: what Arcanus can build, change and draw is built by its modeller, never described by a model. It
// takes no held-out message either, nor a file, a page, a reminder or a place that only sounds like it.
for (const text of ["make a table 120 cm wide with 6 legs", "create a 3D model of a rocket", "design a gear with 24 teeth", "draw a floor plan for a 2 bedroom house", "make me a round table with 4 chairs", "generate a 3D dragon", "make a gear with 24 teeth and spin it", "make a rocket 30 cm tall that takes off", "create a new AR project called Kitchen", "list my AR projects", "what can you make in 3D"]) {
  assert.equal((await decide(routerMemory(), text)).route, "studio", text);
}
for (const text of [...Object.values(SETS).flatMap((set) => Object.values(set).flat()), "remind me to buy a table tomorrow", "create a file named table.md", "make a plan for the product launch", "make a mind map about chairs", "search for a dining table", "open the world map", "undo", "make it shorter", "write a poem about a castle"]) {
  assert.notEqual((await decide(routerMemory(), text)).route, "studio", text);
}
// "Make it taller" and "undo" are about the AR Engine only while it is what we talk about.
noteStudio({ talk: true, project: "Table", projects: ["Arcanus", "Table"], things: [{ name: "Table", recipe: "table" }] });
for (const text of ["make it taller", "undo", "paint it red", "show the blueprint", "export it as STL", "make it spin", "spin it twice as fast", "stop the animation"]) assert.equal((await decide(routerMemory(), text)).route, "studio", text);
for (const text of ["what time is it", "thanks", "how do vaccines work"]) assert.notEqual((await decide(routerMemory(), text)).route, "studio", text);
noteStudio({ talk: false, project: "", projects: [], things: [] });
for (const text of ["I've created a 3D model of a dragon for you.", "I have just added a new AR project named Kitchen."]) assert.ok(claimsStudioWork(text), text);
for (const text of ["I have a 3D printer at home.", "A 3D model is made of triangles.", "I made a list of ideas."]) assert.ok(!claimsStudioWork(text), text);
console.log("routing ok");
