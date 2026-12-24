// Run: node src/modules/web/navigate.check.ts
import assert from "node:assert/strict";
import { playAsk } from "./navigate.ts";
import { browserUrl, commandTool, mergeCall } from "./navigate.ts";

assert.equal(browserUrl("youtube", "ASMR"), "https://www.youtube.com/results?search_query=ASMR");
assert.equal(browserUrl("YouTube"), "https://www.youtube.com/");
assert.equal(browserUrl("https://github.com/gpbacay", "arcane"), "https://github.com/search?q=arcane&type=repositories");
assert.equal(browserUrl("example.com/docs"), "https://example.com/docs");
assert.equal(browserUrl("github.com/gpbacay/arcane"), "https://github.com/gpbacay/arcane"); // a page of a site it knows
assert.equal(browserUrl("https://github.com/gpbacay/arcane"), "https://github.com/gpbacay/arcane");
assert.equal(browserUrl("github.com"), "https://github.com/");
assert.equal(browserUrl("nytimes"), "https://www.nytimes.com/");
// Words that name no site are a web search, made by the relay. Never Google's results page: it answers an automated
// browser with a CAPTCHA (the screenshot that started this).
assert.equal(browserUrl("the sky at night"), "search:the sky at night");
assert.equal(browserUrl("google", "the sky"), "search:the sky");
assert.equal(browserUrl("google"), "https://www.google.com/");
assert.equal(browserUrl("https://unknown-site.example/x", "prices"), "search:unknown-site.example prices");
for (const [site, query] of [["the sky at night", ""], ["google", "cats"], ["https://nowhere.example", "x"], ["youtube to your", "browser"]]) {
  assert.doesNotMatch(browserUrl(site, query), /google\.com\/search/, `${site} ${query}`);
}
// "open youtube to your browser" is youtube, not a site called "youtube to your browser".
for (const [text, site] of [
  ["open youtube to your browser", "youtube"],
  ["can you open youtube on my computer?", "youtube"],
  ["could you please open github", "github"],
  ["Open YouTube in the browser please", "youtube"],
  ["go to github for me", "github"],
  ["take me to wikipedia in my own browser.", "wikipedia"],
  ["open reddit on your web browser right now", "reddit"],
]) {
  const call = commandTool(text);
  assert.equal(call?.arguments.site.toLowerCase(), site, text);
  assert.equal(browserUrl(call!.arguments.site), browserUrl(site), text);
}
assert.equal(browserUrl(commandTool("open youtube to your browser")!.arguments.site), "https://www.youtube.com/");
assert.equal(commandTool("go to youtube and search asmr in your browser")?.arguments.query, "asmr");
assert.equal(commandTool("open example.com/docs")?.arguments.site, "example.com/docs");

// Several sites in one message open each in a tab of its own: "open youtube and facebook" opened only YouTube.
for (const [text, sites] of [
  ["open youtube and facebook at the same time in the brwoser", ["youtube", "facebook"]],
  ["open youtube and facebook", ["youtube", "facebook"]],
  ["open youtube, facebook and github", ["youtube", "facebook", "github"]],
  ["go to wikipedia.org & github.com in separate tabs", ["wikipedia.org", "github.com"]],
  ["open both reddit and the youtube in new tabs please", ["reddit", "youtube"]],
  ["open spotify and discord", ["spotify", "discord"]], // apps, or sites: the web skill tries the app first, as for one
  ["open https://example.com/a and https://example.org/b", ["https://example.com/a", "https://example.org/b"]],
  ["open youtube then github", ["youtube", "github"]],
] as const) {
  const call = commandTool(text);
  assert.equal(call?.name, "open_browser", text);
  assert.deepEqual(call?.sites, sites, text);
  assert.equal(call?.arguments.site, sites[0], text);
}
// One thing to open, or a site and what to search on it, is not a list.
for (const text of ["open youtube", "open youtube and search asmr", "open the terms and conditions page", "go to youtube and search ASMR"]) {
  assert.equal(commandTool(text)?.sites, undefined, text);
}
assert.deepEqual(mergeCall({ name: "open_browser", arguments: { site: "facebook" } }, commandTool("open youtube and facebook"))?.sites, ["youtube", "facebook"]);
assert.deepEqual(commandTool("open a, b, c, d, e, f, g, h")?.sites?.length, 6); // a message opens at most 6

const go = commandTool("go to youtube and search ASMR");
assert.equal(go?.name, "open_browser");
assert.equal(go?.arguments.site, "youtube");
assert.equal(go?.arguments.query, "ASMR");
assert.equal(browserUrl(go!.arguments.site, go!.arguments.query), "https://www.youtube.com/results?search_query=ASMR");
assert.equal(commandTool("open https://github.com")?.arguments.site, "https://github.com");
assert.equal(commandTool("goto facebook")?.name, "open_browser");
assert.equal(browserUrl(commandTool("goto facebook")!.arguments.site), "https://www.facebook.com/");
assert.equal(commandTool("read https://news.ycombinator.com")?.name, "read_page");
assert.equal(commandTool("search the web for electric cars")?.arguments.query, "electric cars");
assert.equal(commandTool("what time is it"), null);
// Naming a site after the search opens that site's own search, not a web search for part of its name.
for (const text of ["search asmr in youtube", "search asmr on YouTube.", "search youtube for asmr"]) {
  const call = commandTool(text);
  assert.equal(call?.name, "open_browser", text);
  assert.equal(browserUrl(call!.arguments.site, call!.arguments.query), "https://www.youtube.com/results?search_query=asmr", text);
}
assert.deepEqual(commandTool("search restaurants in manila"), { name: "search_web", arguments: { query: "restaurants in manila" } });
// The command's own query wins over ARC 1's span.
assert.equal(mergeCall({ name: "search_web", arguments: { query: "you" } }, commandTool("search the web for asmr"))?.arguments.query, "asmr");

const merged = mergeCall({ name: "open_browser", arguments: { site: "ASMR", query: "ASMR" } }, go);
assert.equal(merged?.arguments.site, "youtube");
assert.equal(merged?.arguments.query, "ASMR");
const held = mergeCall(null, go);
assert.equal(held?.name, "open_browser");
assert.equal(browserUrl(held!.arguments.site, held!.arguments.query).includes("search_query=ASMR"), true);

console.log("navigate ok");
// "Play X" is X on YouTube, whose first video then plays by itself (client.ts); a game with me is not.
for (const [text, what] of [["play vibrate by la mave", "vibrate by la mave"], ["Please play Halo by Beyoncé on YouTube!", "Halo by Beyoncé"], ["listen to asmr", "asmr"], ["watch the eclipse on youtube", "the eclipse"], ["play me some jazz", "some jazz"]])
  assert.equal(playAsk(text), what, text);
for (const text of ["play a game", "play chess with me", "play with me", "watch out for rain", "watch the kids", "how do I play the guitar", "let's play", "play devil's advocate"]) assert.equal(playAsk(text), "", text);
assert.equal(browserUrl("youtube", commandTool("play vibrate by la mave")!.arguments.query), "https://www.youtube.com/results?search_query=vibrate%20by%20la%20mave");
