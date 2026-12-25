"use client";

// Pictures and videos you hand to Arcanus: picked, pasted, or dropped on the page. Each is opened first, so one this
// browser can't show is said at once and not after you send it, and a copy is kept in .arcanus/media, on this device.
import { openMedia } from "@/modules/vision";
import { keepMedia } from "@/modules/workspace";
import { COMPOSER_ID } from "@/shared/bar";
import { mediaKind } from "@/shared/media-kind";
import { errorText, Store } from "@/shared/store";
import { attach } from "./conversation";

const MOST = 500e6; // bytes of one file: a copy of it is kept
/** What a file is called at its end, by the type the browser gives it: something pasted may have no name of its own. */
const ENDS: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/bmp": ".bmp", "image/avif": ".avif", "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov", "video/ogg": ".ogv", "video/x-matroska": ".mkv" };

/** Names being read now, and what went wrong with the last ones. */
export const attaching = new Store({ busy: [] as string[], problem: "" });

const named = (file: File) => (mediaKind(file.name) ? file.name : ENDS[file.type] ? `${file.name.replace(/\.[^.]*$/, "") || "picture"}${ENDS[file.type]}` : "");

async function take(file: File, pasted: boolean) {
  const name = named(file);
  if (!name) throw new Error(/^(?:image|video)\//.test(file.type) || /\.(?:hei[cf]|tiff?|avi|wmv)$/i.test(file.name) ? `I can't open ${file.name}: save it as JPEG or PNG, or a video as MP4.` : `${file.name} isn't a picture or a video. For any other file of yours, type @.`);
  if (file.size > MOST) throw new Error(`${file.name} is ${Math.round(file.size / 1e6)} MB. I keep a copy of what you attach, so I take files up to ${MOST / 1e6} MB.`);
  (await openMedia(file, name)).close();
  attach(await keepMedia(file, pasted && /^image\.\w+$/.test(name) ? name.replace("image", "pasted") : name)); // every pasted picture is "image.png"
}

/** Attach these to the message being written. What can't be is said over the message box. */
export async function attachMedia(files: Iterable<File>, pasted = false) {
  const all = [...files];
  attaching.set({ busy: [...attaching.state.busy, ...all.map((f) => f.name)], problem: "" });
  const problems: string[] = [];
  for (const file of all) {
    await take(file, pasted).catch((err: unknown) => problems.push(errorText(err)));
    const left = [...attaching.state.busy];
    left.splice(left.indexOf(file.name), 1);
    attaching.set({ busy: left });
  }
  if (problems.length) attaching.set({ problem: problems.join(" ") });
  // What you'd ask about it is typed next, or Enter sends it as it is. Not on a phone: its keyboard would cover it.
  if (problems.length < all.length && matchMedia("(pointer: fine)").matches) document.getElementById(COMPOSER_ID)?.focus();
}

/** Let you pick them. Call from a click. On a phone this offers the camera too. */
export function pickMedia() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,video/*,.mkv";
  input.multiple = true;
  input.onchange = () => void attachMedia(input.files ?? []);
  input.click();
}

/** The files something pasted or dropped brings. Words copied with a picture of them (from a document) are words. */
export const filesIn = (data: DataTransfer | null) => (data && !data.types.includes("text/plain") ? [...data.files] : []);
export const bringsFiles = (data: DataTransfer | null) => Boolean(data?.types.includes("Files"));
