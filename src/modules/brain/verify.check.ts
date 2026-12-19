// Run: node src/modules/brain/verify.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { siteOf, sourcesOf, unbacked, verify } from "./verify.ts";

const r = (url: string, snippet: string, title = "") => ({ url, title, snippet });

// Independent sites agree: the answer is said, backed by the others.
const capital = verify(
  "What is the capital of France?",
  sourcesOf([
    r("https://en.wikipedia.org/wiki/Paris", "Paris is the capital and most populous city of France, with 2,102,650 residents in 2023."),
    r("https://www.britannica.com/place/Paris", "Paris, city and capital of France, situated in the north-central part of the country."),
    r("https://travel.example.com/france", "The capital of France is Paris, home of the Eiffel Tower."),
  ]),
);
assert.ok(capital.answer, capital.why);
assert.equal(capital.answer.anchor, "paris");
assert.equal(capital.answer.backers.length, 2);

// One site alone is not enough, however sure it sounds.
const alone = verify("When was the Zorblat bridge built?", sourcesOf([r("https://blog.example.com/a", "The Zorblat bridge was built in 1911 by local masons.")]));
assert.equal(alone.answer, null);
assert.match(alone.why, /only blog\.example\.com said/);

// Sites that give different years disagree: Arcanus doesn't pick one.
const split = verify(
  "When was the Kelvar tower built?",
  sourcesOf([
    r("https://a.example.org/x", "The Kelvar tower was built in 1902 by the city."),
    r("https://b.example.net/y", "The Kelvar tower was built in 1925 after the fire."),
  ]),
);
assert.equal(split.answer, null);
assert.match(split.why, /disagree/);

// Two against one: the two win, and the odd one out is recorded against nothing it backs.
const vote = verify(
  "When was the Kelvar tower built?",
  sourcesOf([
    r("https://a.example.org/x", "The Kelvar tower was built in 1902 by the city."),
    r("https://c.example.com/z", "Records show the Kelvar tower was built in 1902."),
    r("https://b.example.net/y", "The Kelvar tower was built in 1925 after the fire."),
  ]),
);
assert.equal(vote.answer?.anchor, "1902");
assert.deepEqual(vote.answer?.against.map((a) => a.site), ["b.example.net"]);

// Results that don't answer the question confirm nothing.
const off = verify("Who invented the telephone?", sourcesOf([r("https://a.example.org", "Buy cheap phones online today."), r("https://b.example.org", "Phone cases on sale.")]));
assert.equal(off.answer, null);
assert.equal(off.why, "none of the results answered it");
assert.equal(verify("Who invented the telephone?", new Map()).why, "the search found nothing");

// A research brief: its text belongs to the link above it.
const brief = sourcesOf([], "## Sources\n[Alpha](https://alpha.example.com/a)\nAlpha text here.\n[Beta](https://www.beta.example.com/b)\nBeta text.");
assert.deepEqual([...brief.keys()], ["alpha.example.com", "beta.example.com"]);
assert.match(brief.get("beta.example.com")!, /Beta text/);
assert.equal(siteOf("not a url"), "not a url");

// Real results (DuckDuckGo, 2026-12-19): the sentence said is the one that states it, not a news headline, and an
// initial ("R.", "b.") doesn't end it.
const president = verify(
  "who is the president of the philippines",
  sourcesOf([
    r("https://pco.gov.ph/", "President Marcos champions Philippine Air Force (PAF) accomplishments President Ferdinand R. Marcos Jr. on Friday highlighted how the Philippine Air Force (PAF) has strengthened the country's security."),
    r("https://pbbm.com.ph/home/", "Rebuilding the Nation. Bongbong Marcos is the 17th President of the Republic of the Philippines ."),
    r("https://www.britannica.com/biography/Ferdinand-Marcos-Jr", "Ferdinand Marcos, Jr. (b. 1957) is a Filipino politician who has been president of the Philippines since 2022."),
  ]),
);
assert.match(president.answer?.text ?? "", /^(?:Bongbong|Ferdinand) Marcos.* is /);

// What a model wrote from the results: its names and numbers must be on two sites.
const said = sourcesOf([
  r("https://en.wikipedia.org/wiki/World_War_II", "World War II (1 September 1939 - 2 September 1945) was a global conflict."),
  r("https://www.thoughtco.com/x", "Japan formally surrendered on September 2, 1945, ending the war."),
]);
assert.deepEqual(unbacked("when did world war 2 end", "World War II ended on 2 September 1945, Sir.", said), []);
assert.deepEqual(unbacked("when did world war 2 end", "It ended in 1946 in Berlin.", said), ["1946", "berlin"]);
// Each part of a wrong date is on two sites; the date itself is on none.
assert.ok(unbacked("when did world war 2 end", "World War II ended on September 1, 1945.", said).includes("september 1 1945"));
assert.deepEqual(unbacked("when did world war 2 end", "World War II ended on 2 September 1945.", said), []);
// A figure rounded as people say it is backed; a year is never "near" another.
const moon = sourcesOf([r("https://a.example.org", "The Moon is 384,400 km away on average."), r("https://b.example.org", "About 384,400 kilometres separate Earth and Moon.")]);
assert.deepEqual(unbacked("how far is the moon", "The Moon is about 384,000 km away.", moon), []);
assert.deepEqual(unbacked("how far is the moon", "The Moon is about 300,000 km away.", moon), ["300000"]);
assert.deepEqual(unbacked("when did world war 2 end", "It ended in 1944.", said), ["1944"]);

console.log("verify ok");
