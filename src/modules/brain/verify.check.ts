// Run: node src/modules/brain/verify.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { siteOf, sourcesOf, verify } from "./verify.ts";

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

console.log("verify ok");
