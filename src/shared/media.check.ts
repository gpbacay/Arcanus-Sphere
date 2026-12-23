// Run: node src/shared/media.check.ts   (Node 22.18+ strips the types)
import assert from "node:assert/strict";
import { aboutIn, firstLines, readYouTube, songIn, videoId, wantsVideo, youtubeSearch, type Video } from "./media.ts";

// —— Addresses ——
for (const url of ["https://www.youtube.com/watch?v=ZLeAj_mS6TM&t=3s", "https://youtu.be/ZLeAj_mS6TM?si=x", "https://m.youtube.com/shorts/ZLeAj_mS6TM", "https://music.youtube.com/watch?v=ZLeAj_mS6TM"]) assert.equal(videoId(url), "ZLeAj_mS6TM", url);
for (const url of ["https://www.youtube.com/", "https://www.youtube.com/watch?v=short", "https://notyoutube.com/watch?v=ZLeAj_mS6TM", "https://example.com/watch?v=ZLeAj_mS6TM", "search:x", "youtube"]) assert.equal(videoId(url), "", url);
assert.equal(youtubeSearch("https://www.youtube.com/results?search_query=vibrate%20by%20la%20mave"), "vibrate by la mave");
assert.equal(youtubeSearch("https://www.google.com/results?search_query=x"), "");
assert.equal(youtubeSearch("search:x"), "");

// —— YouTube's page: its videos, in order, once each; not its ads or shorts ——
const entry = (videoId: string, title: string, more = {}) => ({ videoRenderer: { videoId, title: { runs: [{ text: title }] }, ownerText: { runs: [{ text: "La Mave" }] }, lengthText: { simpleText: "3:12" }, shortViewCountText: { simpleText: "38M views" }, publishedTimeText: { simpleText: "1y ago" }, thumbnail: { thumbnails: [{ url: "https://i.ytimg.com/s.jpg" }, { url: "https://i.ytimg.com/l.jpg" }] }, ...more } });
const html = (data: unknown) => `<html><script nonce="x">var ytInitialData = ${JSON.stringify(data)};</script><script>var other = {};</script>`;
const list = readYouTube(html({ contents: [{ adSlotRenderer: { id: "ad" } }, entry("ZLeAj_mS6TM", "La Mave - Vibrate (Official Music Video)"), { reelItemRenderer: { videoId: "aaaaaaaaaaa" } }, entry("ZLeAj_mS6TM", "again"), entry("bad", "bad id"), { shelf: { items: [entry("cu0QXEXybqo", "La Mave - Vibrate (Lyrics) }; tricky", { lengthText: undefined, thumbnail: { thumbnails: [{ url: "http://elsewhere/x.jpg" }] } })] } }] }));
assert.deepEqual(list.map((v) => v.id), ["ZLeAj_mS6TM", "cu0QXEXybqo"]);
assert.deepEqual(list[0], { id: "ZLeAj_mS6TM", title: "La Mave - Vibrate (Official Music Video)", channel: "La Mave", length: "3:12", views: "38M", age: "1y ago", image: "https://i.ytimg.com/l.jpg" });
assert.equal(list[1].length, "LIVE");
assert.equal(list[1].image, "https://i.ytimg.com/vi/cu0QXEXybqo/hqdefault.jpg"); // only YouTube's own pictures
for (const page of ["", "<html>Before you continue to YouTube</html>", "<script>var ytInitialData = {broken};</script>"]) assert.deepEqual(readYouTube(page), []);

// —— The song a search names ——
const video = (title: string, channel = ""): Video => ({ id: "ZLeAj_mS6TM", title, channel, length: "", views: "", age: "", image: "" });
const track = (trackName: string, artistName: string, collectionName = `${trackName} - Single`) => ({ trackName, artistName, collectionName, releaseDate: "2025-09-03T12:00:00Z", primaryGenreName: "R&B/Soul", artworkUrl100: "https://is1-ssl.mzstatic.com/a/100x100bb.jpg" });
const vibrate = { results: [track("Vibrate", "La Mave"), track("Wait a Minute!", "WILLOW")] };
const clips = [video("La Mave - Vibrate (Official Music Video)", "La Mave"), video("La Mave - Vibrate (Lyrics)", "Music Vibes Star")];
assert.deepEqual(songIn("vibrate by la mave", vibrate, []), { title: "Vibrate", artist: "La Mave", album: "Vibrate", year: "2025", genre: "R&B/Soul", cover: "https://is1-ssl.mzstatic.com/a/300x300bb.jpg" });
for (const q of ["La Mave Vibrate", "play vibrate by la mave", "vibrate la mave lyrics", "Vibrate - La Mave official music video", "vibrate"]) assert.equal(songIn(q, vibrate, clips)?.artist, "La Mave", q);
assert.equal(songIn("bohemian rhapsody", { results: [track("Bohemian Rhapsody - Remastered 2011", "Queen")] }, [video("Queen – Bohemian Rhapsody (Official Video Remastered)", "Queen Official"), video("Bohemian Rhapsody (Lyrics)")])?.title, "Bohemian Rhapsody");
assert.equal(songIn("halo beyoncé", { results: [track("Halo", "Beyoncé")] }, clips)?.artist, "Beyoncé"); // accents either way
assert.equal(songIn("halo beyonce", { results: [track("Halo", "Beyoncé")] }, clips)?.artist, "Beyoncé");
// Words that happen to be a song are not one: iTunes finds a song for nearly anything.
const everest = { results: [track("Mount Everest", "Dario Marcello & Mangusx")] };
assert.equal(songIn("mount everest", everest, [video("Climbing Mount Everest", "National Geographic"), video("How tall is Everest?")]), undefined);
assert.equal(songIn("mount everest height", everest, clips), undefined);
assert.equal(songIn("vibrate settings on iphone", vibrate, []), undefined);
assert.equal(songIn("music", { results: [track("Music", "Madonna")] }, clips), undefined);
assert.equal(songIn("vibrate by la mave", null, []), undefined);

const lyrics = [{ artistName: "Someone Else", plainLyrics: "no" }, { artistName: "La Mave", plainLyrics: "one\n\ntwo\nthree\nfour\nfive" }];
assert.deepEqual(firstLines(lyrics, "La Mave"), ["one", "two", "three", "four"]); // the start of it, never the whole
assert.equal(firstLines(lyrics, "Queen"), undefined);
assert.equal(firstLines({ error: "x" }, "Queen"), undefined);

// —— The encyclopedia's page about it ——
const wiki = (title: string, description = "") => ({ query: { pages: { 1: { title, description, extract: `${title} is a thing.`, fullurl: "https://en.wikipedia.org/wiki/X", thumbnail: { source: "https://upload.wikimedia.org/x.jpg" } } } } });
assert.equal(aboutIn("mount everest height", wiki("Mount Everest", "Highest mountain"))?.image, "https://upload.wikimedia.org/x.jpg");
assert.equal(aboutIn("who is jose rizal", wiki("José Rizal"))?.title, "José Rizal");
assert.equal(aboutIn("what is mercury (planet)", wiki("Mercury (planet)"))?.title, "Mercury (planet)");
assert.equal(aboutIn("best ramen in manila", wiki("Ajisen Ramen")), undefined);
assert.equal(aboutIn("best ramen in manila", wiki("Manila")), undefined);
assert.equal(aboutIn("adobo recipe", wiki("Adobo")), undefined);
assert.equal(aboutIn("mercury", wiki("Mercury", "Topics referred to by the same term")), undefined);
assert.equal(aboutIn("x", { batchcomplete: "" }), undefined);

for (const q of ["watch the eclipse", "dune part three trailer", "vibrate music video", "play halo", "cat video"]) assert.ok(wantsVideo(q), q);
for (const q of ["best video editing software", "how to play chess", "mount everest", "youtube premium price"]) assert.ok(!wantsVideo(q), q);
console.log("media ok");
