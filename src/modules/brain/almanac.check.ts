// Run: node src/modules/brain/almanac.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { almanac, fresh } from "./almanac.ts";
import { COUNTRIES, type Country } from "./almanac.data.ts";

const marcos = { name: "Bongbong Marcos", office: "President of the Philippines" };
const DATA: Country[] = [
  { name: "Philippines", aliases: ["Republic of the Philippines"], capitals: ["Manila"], headOfState: marcos, headOfGovernment: marcos, currencies: ["Philippine peso"], continents: ["Asia"], population: 112729484, areaKm2: 343448 },
  { name: "Germany", aliases: ["Federal Republic of Germany"], capitals: ["Berlin"], headOfState: { name: "Frank-Walter Steinmeier", office: "president of Germany" }, headOfGovernment: { name: "Friedrich Merz", office: "Federal Chancellor of Germany" }, currencies: ["euro"], continents: ["Europe"], population: 83467117, areaKm2: 357587.77 },
  { name: "Japan", aliases: ["State of Japan"], capitals: ["Tokyo"], headOfState: { name: "Naruhito", office: "Emperor of Japan" }, headOfGovernment: { name: "Sanae Takaichi", office: "Prime Minister of Japan" }, currencies: ["yen"], continents: ["Asia"], population: 123802000, areaKm2: 377973.68 },
  { name: "South Africa", aliases: [], capitals: ["Pretoria", "Cape Town", "Bloemfontein"], currencies: ["South African rand"], continents: ["Africa"] },
  { name: "United States", aliases: ["US", "USA", "United States of America"], capitals: ["Washington, D.C."], currencies: ["United States dollar"], continents: ["North America"] },
];
const say = (q: string) => almanac(q, DATA, "2026-12-19")?.line ?? null;

assert.equal(say("what is the capital of the Philippines?"), "Manila is the capital of the Philippines.");
assert.equal(say("capital of japan"), "Tokyo is the capital of Japan.");
assert.equal(say("Can you tell me what Japan's capital is?"), "Tokyo is the capital of Japan.");
assert.equal(say("what is the capital of South Africa"), "South Africa has 3 capitals: Pretoria, Cape Town and Bloemfontein.");
assert.equal(say("What is the capital of the U.S.?"), "Washington, D.C. is the capital of the United States.");
assert.equal(say("who is the president of the philippines?"), "Bongbong Marcos is the President of the Philippines, as of December 2026.");
assert.equal(say("who is the president of Germany"), "Frank-Walter Steinmeier is the president of Germany, as of December 2026.");
assert.equal(say("who is the chancellor of germany"), "Friedrich Merz is the Federal Chancellor of Germany, as of December 2026.");
assert.equal(say("who leads Japan?"), "Naruhito is the Emperor of Japan and Sanae Takaichi is the Prime Minister of Japan, as of December 2026.");
assert.equal(say("who is the leader of the Philippines"), "Bongbong Marcos is the President of the Philippines, as of December 2026.");
assert.equal(say("who is the head of state of Japan"), "Naruhito is the Emperor of Japan, as of December 2026.");
assert.equal(say("what is the population of the philippines"), "The Philippines has about 112.7 million people.");
assert.equal(say("what currency does japan use"), "Japan uses the yen.");
assert.equal(say("which continent is germany in"), "Germany is in Europe.");
assert.equal(say("how big is Japan"), "Japan covers about 377,974 km².");
// A follow-up arrives joined to the question before it: the later fact is the one asked.
assert.equal(say("what is the capital of the philippines who is its president"), "Bongbong Marcos is the President of the Philippines, as of December 2026.");
assert.equal(almanac("who is the president of the philippines", DATA, "2026-12-19")?.volatile, true);
assert.equal(almanac("capital of japan", DATA, "2026-12-19")?.volatile, false);

// Not the almanac's: nothing is said, and the question goes on to the books and the web.
for (const q of ["what is the capital of California", "who is the president", "why are capital letters used in Germany", "who is the president of Japan", "tell us the capital", "what is the population of South Africa", "how are you"]) assert.equal(say(q), null, q);

// A country and a fact it holds, but another question: today's line would be a wrong answer.
for (const q of [
  "who was the president of the Philippines in 1990",
  "who was the first president of the Philippines?",
  "why is Manila the capital of the Philippines",
  "how old is the president of the Philippines",
  "what is the population density of Japan",
  "when did Germany's chancellor take office",
  "write a poem about the emperor of Japan",
  "I think the president of the Philippines is doing well, what do you think?",
])
  assert.equal(say(q), null, q);

assert.equal(fresh("2026-12-19", Date.parse("2027-03-01")), true);
assert.equal(fresh("2026-12-19", Date.parse("2027-08-01")), false);

// The real data, on facts that don't change.
assert.ok(COUNTRIES.length >= 190);
assert.equal(almanac("what is the capital of the Philippines?")?.line, "Manila is the capital of the Philippines.");
assert.equal(almanac("what's the capital of Australia")?.line, "Canberra is the capital of Australia.");
console.log("almanac ok");
