// Run: node src/modules/brain/tasks.check.ts   (Node 22.18+ strips the types)
// Which messages ask for several things, and what each of them is. As much of it is about those that ask for one.
import assert from "node:assert/strict";
import { tasksIn, type Task } from "./tasks.ts";

/** "a | b", "→ b" for one that goes on from the last, "[Name] b" for one in a new conversation. "" is one request. */
const read = (tasks: Task[] | null) => (tasks ?? []).map((t) => `${t.after ? "→ " : ""}${t.apart ? `[${t.apart.name}]${t.text && " "}` : ""}${t.text}`).join(" | ");

const SEVERAL: [string, string][] = [
  // A new conversation, and what is to be said in it.
  ["create new conversation and answer this question there: how many r in the word strawberry?", "[] how many r in the word strawberry?"],
  ["create new conversation and answer this question there how many r in the word strawberry", "[] how many r in the word strawberry"], // spoken: no colon
  ["Create a new conversation and answer there how many r in the word strawberry", "[] how many r in the word strawberry"],
  ["create a new conversation, then ask how many r in strawberry", "[] how many r in strawberry"],
  ['create a new conversation and ask "how many r in strawberry"', "[] how many r in strawberry"],
  ["new chat: how many r in strawberry?", "[] how many r in strawberry?"],
  ["please create a new conversation", "[]"],
  ["start a new chat", "[]"],
  ["new conversation called Recipes", "[Recipes]"],
  ["start a new chat about cooking and give me a recipe for adobo", "[Cooking] About cooking: give me a recipe for adobo"],
  ["create a new conversation named Trip and plan a trip to Japan there", "[Trip] plan a trip to Japan"],
  ["create a new conversation and tell me how many people are there in Japan", "[] tell me how many people are there in Japan"],
  ["in a new conversation, tell me what 12*7 is", "[] tell me what 12*7 is"],
  ["answer this in a new conversation: why is the sky blue?", "[] why is the sky blue?"],
  ["how many r in strawberry? answer it in a new conversation", "[] how many r in strawberry?"],
  ["tell me a joke in a new conversation", "[] tell me a joke"],
  // All of what follows is said there, whole: it is read again there.
  ["Start another conversation. What time is it? How many r in strawberry?", "[] What time is it? How many r in strawberry?"],
  ["what time is it, then create a new conversation and write a poem there", "what time is it | [] write a poem"],
  ["create a new conversation and tell me a joke, then create another conversation and ask what is 12*7", "[] tell me a joke | [] what is 12*7"],
  ["write a haiku about rain. Then create a new conversation and tell me a joke", "write a haiku about rain. | [] tell me a joke"],
  ["I'm bored of this topic, create a new conversation and tell me a joke", "[] I'm bored of this topic. tell me a joke"],
  // Tools of mine side by side, or one beside something to write.
  ["what time is it and tell me a joke", "what time is it | tell me a joke"],
  ["tell me a joke and what time it is", "tell me a joke | tell me what time it is"],
  ["hi arcanus, what time is it and open the planner", "what time is it | open the planner"],
  ["open the world map and tell me what time it is", "open the world map | tell me what time it is"],
  ["open calculator and tell me a joke", "open calculator | tell me a joke"],
  ["open calculator then tell me a joke and then open the world map", "open calculator | → tell me a joke | → open the world map"],
  ["remind me to call Ana at 5 and open the world map", "remind me to call Ana at 5 | open the world map"],
  ["add a task to buy milk and what time is it?", "add a task to buy milk | what time is it?"],
  ["schedule a meeting with Ana tomorrow at 3 and remind me to buy milk at 5", "schedule a meeting with Ana tomorrow at 3 | remind me to buy milk at 5"],
  ["what is 12*7 and what is the capital of France?", "what is 12*7 | what is the capital of France?"],
  ["what time is it, how many r in strawberry, and what is 5+5", "what time is it | how many r in strawberry | what is 5+5"],
  ["What is the capital of France? What is the capital of Japan?", "What is the capital of France? | What is the capital of Japan?"],
  ["make a table 120 cm wide and tell me a joke", "make a table 120 cm wide | tell me a joke"],
  ["write a python script that prints hello and open the world map", "write a python script that prints hello | open the world map"],
  ["search the web for electric cars and tell me what time it is", "search the web for electric cars | tell me what time it is"],
  ["open youtube and open facebook", "open youtube | open facebook"],
  ["delete notes.txt, then create a file named todo.txt", "delete notes.txt | → create a file named todo.txt"],
  // The verb said once for both.
  ["create a folder named Notes and a file named todo.txt", "create a folder named Notes | create a file named todo.txt"],
  ["add a task to buy milk and a reminder to call Ana at 5", "add a task to buy milk | add a reminder to call Ana at 5"],
  // Lists, "then", and what is told before any of it.
  ["1. write a haiku about rain\n2. tell me a joke\n3. what is 5*5", "write a haiku about rain | tell me a joke | what is 5*5"],
  ["do these: 1. what time is it 2. tell me a joke", "what time is it | tell me a joke"],
  ["Please do the following tasks:\n- open the planner\n- tell me a joke", "open the planner | tell me a joke"],
  ["write a haiku about rain, then tell me a joke", "write a haiku about rain | → tell me a joke"],
  ["I live in Digos. What time is it? Tell me a joke.", "I live in Digos. What time is it? | Tell me a joke."],
];
for (const [said, tasks] of SEVERAL) assert.equal(read(tasksIn(said)), tasks, said);

const ONE = [
  "tell me a joke",
  "hey arcanus",
  "salt and pepper",
  "what is the difference between cats and dogs",
  // I do these in one go already.
  "go to youtube and search asmr",
  "open youtube and facebook",
  "open notepad and type hello and press enter",
  "open Notepad and write a shopping list",
  "write a python script that prints hello and run it",
  "I have a meeting at 10pm, mark my calendar and remind me an hour before",
  "I have a meeting at 10pm. Remind me at 9.",
  "make a chair and make it taller",
  // What follows "and" is part of it.
  "remind me to buy milk and call Ana at 5",
  "every day at 8 search for AI news and tell me the top one",
  "write a story where they open the door and run away",
  "tell me about cats and what they eat",
  "search for bread and butter pudding",
  "remember that I like tea and coffee",
  "type hello and what time is it",
  'say "open the map and tell me a joke"',
  "translate this: open the door. What time is it?",
  "how do I open a file and write to it in python?",
  "Tom has 5 apples and eats 2, how many are left?",
  // What follows leans on it, or only says how it is to be.
  "What is photosynthesis? How does it work?",
  "what is the capital of France and what is its population?",
  "Write an email to my boss. Tell him I'm sick. Make it short.",
  "Explain gravity. Give me three examples.",
  "Here is my essay. I think cats are better than dogs. What do you think?",
  // One reply holds what is only written, and my agents what is heavy.
  "write a poem about the sea and a haiku about rain",
  "plan a kite course, research the best kites for beginners, and write a report that says which one to buy",
  "compare Notion and Obsidian for note taking, then write a report on them, and review it for mistakes",
  // No conversation of mine.
  "how do I create a new conversation in arcanus?",
  "how do I open WhatsApp and start a new chat?",
  "open whatsapp and start a new chat",
  "open a new chat with John on whatsapp",
  "write instructions to open the app and create a new conversation",
  "make a new chat app in python",
  "create a chat application",
  "create a new conversation starter list",
  "make conversation with me",
];
for (const said of ONE) assert.equal(read(tasksIn(said)), "", said);

// Pasted text is never taken apart.
assert.equal(tasksIn(`what time is it. ${"Words that go on. ".repeat(60)} open the planner`), null);
console.log("tasks ok");
