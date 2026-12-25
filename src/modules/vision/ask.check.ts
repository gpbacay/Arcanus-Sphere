// What a message wants from a picture, on wordings of its own, and how the answers it needs no language model for are said.
// Run: node src/modules/vision/ask.check.ts
import assert from "node:assert/strict";
// eslint-disable-next-line no-restricted-imports -- Node runs this file and can't resolve "@/"
import { mediaKind } from "../../shared/media-kind.ts";
import { aboutShown, clock, lookFor, maybeShown, sayCount, sayFound, sayMoments, sayThere, sayUnknown, wordless } from "./ask.ts";
import type { Thing } from "./objects.ts";
import { savedShown } from "./shown.ts";

const kinds = (cases: Record<string, string>) => {
  for (const [text, want] of Object.entries(cases)) {
    const look = lookFor(text);
    const got = [look.kind, ..."names" in look && look.names.length ? [look.names.join("+")] : [], ..."whole" in look && look.whole ? ["whole"] : [], ..."what" in look ? [look.what] : []].join(" ");
    assert.equal(got, want, `"${text}"`);
  }
};

kinds({
  // about all of it
  "what is this": "tell whole",
  "What's in this picture?": "tell whole",
  "describe the image": "tell whole",
  "what happens in this video?": "tell whole",
  "what do you see": "tell whole",
  "summarize this clip": "tell whole",
  // one question about it
  "what color is the car?": "tell",
  "is the man happy?": "tell",
  "who painted this": "tell",
  "is it raining there": "tell",
  "identify the painter": "tell",
  // the words in it
  "read the text": "read whole",
  "what does the sign say?": "read",
  "extract all the text from this": "read whole",
  "what's written on the board": "read",
  "transcribe it": "read whole",
  "read me the total": "read",
  "what is the total?": "read",
  "how much does the coffee cost?": "read",
  "what number is on his shirt?": "read",
  "what's the total number of people?": "count person",
  // counting
  "how many cats are there?": "count cat",
  "count the people": "count person",
  "how many people and dogs are in this photo": "count person+dog",
  "how many windows does the house have?": "unknown windows",
  "how many objects are there": "count",
  "how many are there?": "count",
  "how many can you see?": "count",
  // is there one
  "is there a dog?": "there dog",
  "are there any cars in the picture": "there car",
  "do you see a bicycle": "there bicycle",
  "is there a dog on the couch?": "tell", // how they stand to each other: to be looked at, not only found
  // finding and outlining
  "segment this image": "find",
  "segment the dog": "find dog",
  "outline every person": "find person",
  "detect objects": "find",
  "detect all the objects in this photo": "find",
  "where is the cat?": "find cat",
  "find the red bus": "find bus",
  "highlight the bottles and cups": "find bottle+cup",
  "object detection please": "find",
  "when do you see a bear?": "find bear",
  "when does the dog appear?": "find dog",
  "when was this taken?": "tell",
  "find my keys": "unknown keys",
  "segment the mountain": "unknown mountain",
  "find out why he is sad": "tell",
});

// ---- a message with nothing attached, right after a picture I said this of
const SAID = "Two tabby cats are sleeping on a pink blanket, Sir. One cat has its head up. I can make out two cats and two remotes.";
for (const text of ["what color is it?", "how many are there?", "how many cats are there?", "is there a dog?", "are there any people?", "outline the people", "outline the remotes", "outline everything", "describe the photo again", "what color is the couch?", "what's the man wearing?", "is the blanket soft?", "what is the cat on the left doing?", "who is on the right?", "where is the cat?", "what breed is the cat?", "is the man happy?", "find the red bus", "what is in the background?", "what is the total?", "how much does it cost?", "when do you see a dog?"])
  assert.ok(aboutShown(text, SAID), `"${text}" is about the picture just shown`);
for (const text of ["thanks", "that's great", "tell me a joke", "write a poem about it", "why is that?", "is that true?", "am I right?", "what do you mean by that?", "explain that to me", "what is the capital of France?", "how many people live in Japan?", "what's the weather?", "what time is it?", "when is my next meeting?", "what's the date?", "what is the price of gold?", "who is the president?", "what is a dog?", "do you have a dog?", "who are you?", "find the book about dragons", "where is Paris?", "where is the nearest bus stop?", "what's the best car?", "mark the task as done", "add a task to feed the cat", "make a chair", "what's on my calendar?"])
  assert.ok(!aboutShown(text, SAID), `"${text}" is not, or not surely`);
for (const text of ["what is it?", "who is he?", "is this a good one?", "find my keys"]) assert.ok(maybeShown(text), `"${text}" is, if nothing else answers it`);
for (const text of ["thanks", "that's great", "tell me a joke", "write a poem about it", "why is that?", "is that true?", "what do you mean by that?"]) assert.ok(!maybeShown(text), `"${text}" never is`);
assert.ok(aboutShown("what was in that photo?", null), "a picture named is meant however long ago it was shown");
for (const text of ["what is it?", "what color is the couch?"]) assert.ok(!aboutShown(text, null), "one only pointed at is not");
assert.ok(!aboutShown("search the web for pictures of cats", SAID), "nor pictures to be found");
assert.ok(!aboutShown("make a video about it", SAID) && !maybeShown("make a video about it"));

assert.equal(mediaKind(".arcanus/media/Cat.JPG"), "picture");
assert.equal(mediaKind("clip.final.mp4"), "video");
assert.equal(mediaKind("notes.md"), null);
assert.equal(mediaKind("jpg"), null);
assert.equal(wordless(["video"]), "What happens in this video?");
assert.equal(wordless(["picture", "picture"]), "What do these show?");

const things = (names: string) => names.split(" ").filter(Boolean).map((name): Thing => ({ name, score: 1, box: [0, 0, 1, 1], outline: [] }));
assert.equal(sayCount(["cat"], things("cat cat dog"), "picture"), "I count two cats.");
assert.equal(sayCount(["horse"], things("cat"), "picture"), "I don't see any horses in this picture.");
assert.equal(sayThere(["dog"], things("dog"), "picture"), "Yes, I see one dog.");
assert.equal(sayThere(["elephant"], things("dog"), "picture"), "No, I don't see an elephant in this picture.");
assert.equal(sayThere(["dog", "cat"], [], "video"), "No, I don't see a dog or a cat in this video.");
assert.equal(sayFound([], things("cat cat couch"), "picture"), "I found and outlined two cats and one couch.");
assert.match(sayUnknown("keys"), /can't find keys by outline/);

const moments = [0, 5, 10, 15].map((at) => ({ at, things: things(at === 5 ? "person person car" : at === 15 ? "person dog" : "person car") }));
assert.equal(sayMoments([], moments), "I see two people throughout, one car from 0:00 to 0:10 and one dog at 0:15.");
assert.equal(sayMoments(["bus"], moments), "");
assert.equal(clock(75.9), "1:15");

// ---- kept with the message
const cat: Thing = { name: "cat", score: 0.9, box: [0, 0.1, 0.5, 0.5], outline: [[0, 0.1, 0.5, 0.1, 0.5, 0.6]] };
const kept = [{ path: ".arcanus/media/a.jpg", kind: "picture" as const, width: 640, height: 480, moments: [{ at: 0, things: [cat] }] }];
assert.deepEqual(savedShown(JSON.parse(JSON.stringify(kept))), kept, "what was seen comes back as it was");
assert.equal(savedShown(undefined), undefined);
assert.equal(savedShown([{ path: "notes.md", width: 1, height: 1, moments: [] }]), undefined, "only a picture or a video");
assert.deepEqual(savedShown([{ ...kept[0], moments: [{ at: 0, things: [{ ...cat, box: [0, 0, 9, 1] }, { ...cat, outline: [[1, 2], "x"] }] }] }])![0].moments[0].things, [{ ...cat, outline: [] }], "what isn't well formed is left out");

console.log("Questions about pictures: read as meant, and answered in plain words.");
