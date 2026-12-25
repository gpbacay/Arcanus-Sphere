// When each file and folder in the browser was made. A browser's file system says when a file was last changed and nothing
// of when it was made (a folder has no dates at all), so Arcanus notes it: as it makes one, now; for one that was already
// there, the latest it can have been. A note here never stops a file from being written: what fails is left unsaid.
import { scopedKey } from "@/modules/account";
import { kept } from "@/shared/idb";

/** `sure`: then. Otherwise then or before. */
export type When = { at: number; sure: boolean };
/** `touched`: when something was last taken out of a folder, which nothing left in it shows. */
type Note = When & { touched?: number };

let place = ""; // whose files: this account's home, or the folder opened (two of the same name share their notes)
const seen = new Set<string>(); // noted already, so a file saved often is not looked up each time
export function bornIn(root: string) {
  place = `${scopedKey(`born ${root}`)}/`;
  seen.clear();
}

const note = (path: string) => kept<Note | undefined>("readonly", (s) => s.get(place + path)).catch(() => undefined);
const put = (path: string, now: Note) => kept("readwrite", (s) => s.put(now, place + path)).then(() => void seen.add(path), () => undefined);

/** It was made now. */
export const made = (path: string) => put(path, { at: Date.now(), sure: true });

/** It was there by `at`: kept if nothing better is known. Returns what is known. */
export async function thereBy(path: string, at: number): Promise<Note> {
  const known = await note(path);
  if (known && (known.sure || known.at <= at)) return (seen.add(path), known);
  const now = { ...known, at, sure: false };
  await put(path, now);
  return now;
}
/** The same, asked at every write: `at` is found out only the first time. */
export const there = async (path: string, at: () => number | Promise<number>) => void (seen.has(path) || (await thereBy(path, await at())));

/** Something in this folder was taken out. */
export const touch = async (path: string) => put(path, { ...(await thereBy(path, Date.now())), touched: Date.now() });

/** It moved, and is as old as it was. */
export async function carry(from: string, to: string) {
  const known = await note(from);
  if (known) await put(to, known);
}

/** It is gone, with everything in it. */
export async function gone(path: string) {
  for (const at of seen) if (at === path || at.startsWith(`${path}/`)) seen.delete(at);
  await kept("readwrite", (s) => (s.delete(place + path), s.delete(IDBKeyRange.bound(`${place}${path}/`, `${place}${path}0`, false, true)))).catch(() => undefined); // "0" is the character after "/"
}
