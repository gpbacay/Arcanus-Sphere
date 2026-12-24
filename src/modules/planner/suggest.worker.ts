// The suggestions (suggest.ts) in their own thread, with an ARC 1 of their own, so learning from what you do never holds
// up the sphere, the voice or a reply being written: each of those has its own thread too. ARC 1 reads each title once
// (14 to 40 ms), and the newest question wins: one that comes while it reads is answered instead of the one before.
import * as ort from "onnxruntime-web";
import { ARC1 } from "@/shared/served";
import { load, type Arc1Agent } from "gpbacay-arcane/web";
import { byWords, nearer, suggest, titlesIn, type Ideas, type Known } from "./suggest";

ort.env.wasm.numThreads = 1; // leave the other cores to the models you are waiting for

let agent: Promise<Arc1Agent> | null = null;
let latest: Known | null = null;
let working = false;
const read = new Map<string, number[]>(); // ponytail: grows by a title at a time while Arcanus is open, 1 KB each

/** What ARC 1 makes of every title in `known`. False when a newer question came in between. */
async function readTitles(known: Known) {
  agent ??= load(ARC1);
  const arc1 = await agent;
  for (const title of titlesIn(known)) {
    if (read.has(title)) continue;
    read.set(title, await arc1.embed(title));
    await new Promise((resolve) => setTimeout(resolve)); // let a newer question in
    if (latest) return false;
  }
  return true;
}

async function work() {
  working = true;
  while (latest) {
    const known: Known = latest;
    latest = null;
    let by: "ARC 1" | "words" = "ARC 1";
    try {
      if (!(await readTitles(known))) continue;
    } catch (err) {
      // Not loaded: by the words two titles share, which is less but still yours. Tried again at the next question.
      console.warn("ARC 1 can't rank the planner's suggestions, so the words alone do:", err);
      agent = null;
      by = "words";
    }
    const answer: { ideas: Ideas; by: typeof by } = { ideas: suggest(known, by === "words" ? byWords : nearer(read)), by };
    postMessage(answer);
  }
  working = false;
}

self.onmessage = ({ data }: MessageEvent<Known>) => {
  latest = data;
  if (!working) void work();
};
