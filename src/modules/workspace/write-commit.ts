"use client";

// The commit box's words, and Arcanus writing them: the model that answers in the chat (the cloud model chosen in
// Settings, or the one on this device) reads the changes and writes the message into the box as it goes. Kept outside
// the component, so a message, typed or half written, is still there after a look at your files.
import { cloudOn, llm } from "@/modules/llm";
import { Store } from "@/shared/store";
import { commitTurns, patches, telling, tidyMessage, type Changed, type Patch } from "./commit-message";
import { sourceFs, sourceGit } from "./source";

/** `writing`: the model is at it. */
export const draft = new Store({ message: "", writing: false });

let stopping = new AbortController();
let written = ""; // the last message a model wrote: pressed again on it, another is wanted, not one built on it

/** Stop the model. What stands in the box stays; with nothing written yet, your own words come back. */
export const stopWriting = () => stopping.abort();

const MOST_NEW = 12; // new files read, at most: a folder dropped in can hold thousands

/** The lines each file gained and lost. A new file isn't in git's diff, so it is read whole. */
async function changedLines(changes: Changed[]): Promise<Patch[]> {
  const fresh = changes.filter((c) => c.code === "?" && telling(c.path)).slice(0, MOST_NEW);
  const [diff, ...files] = await Promise.all([
    sourceGit(["diff", "HEAD", "-U0", "--no-color"]),
    ...fresh.map(({ path }) =>
      sourceFs.read(path).then(
        (text) => ({ path, text: (text ?? "").split("\n").flatMap((l) => (l.trim() ? [`+${l.trim()}`] : [])).join("\n") }),
        () => ({ path, text: "" }), // not text, or too large
      ),
    ),
  ]);
  // No commit to compare with yet, or more than the server hands over: the files' names have to do.
  return [...(diff.code ? [] : patches(diff.out)), ...files.filter((f) => f.text)];
}

/** The last two messages in full, for a cloud model to write like. */
const recentMessages = () => sourceGit(["log", "-2", "--no-merges", "--format=%B%x1f"]).then(({ out, code }) => (code ? [] : out.split("\x1f").map((m) => m.trim()).filter(Boolean)));

/** Write the message for `changes`. Resolves to what there is to say about it, or "". */
export async function writeMessage(changes: Changed[]): Promise<string> {
  if (draft.state.writing) return "";
  const before = draft.state.message;
  const own = before.trim() === written ? "" : before.trim();
  const { signal } = (stopping = new AbortController());
  draft.set({ writing: true });
  let reply = "";
  try {
    const cloud = cloudOn();
    // As much as the chat has either model read (conversation.ts sizeContext).
    const turns = commitTurns({ changes, patches: await changedLines(changes), room: cloud ? 16000 : 2400, own, body: cloud, recent: cloud ? await recentMessages() : [] });
    if (signal.aborted) return "";
    const done = await llm.generate(turns, (piece) => draft.set({ message: tidyMessage((reply += piece), cloud) || before }), { maxNewTokens: 60, signal, sample: Boolean(before) && !own });
    const message = tidyMessage(done.text, Boolean(done.cloud));
    if (signal.aborted) return "";
    draft.set({ message: message || before });
    if (!message) return "No message came of it. Press it again, or write your own.";
    written = message;
    return done.fellBack ? `${done.fellBack}. The model on this device wrote this one.` : "";
  } catch (err) {
    draft.set({ message: before });
    if (signal.aborted) return "";
    throw err;
  } finally {
    draft.set({ writing: false });
  }
}
