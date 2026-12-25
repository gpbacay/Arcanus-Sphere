// AR experiences saved on this computer, so a phone that opens the page from this server can load the same ones.
// They are not per account: the phone is a different browser, and the QR code is how it gets here.
// ponytail: one JSON index plus one image and one model file each, rewritten whole, in the home directory (outside the project,
// so saving one does not restart the dev server). Move to a database if this has to sync across computers.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { experienceName, imageMime, isGlb, MAX_EXPERIENCES, MAX_IMAGE_BYTES, MAX_MODEL_BYTES, type Experience, type ExperienceType, validExperienceId } from "./experience";

export type StoredExperience = Experience & { mime?: string };

const DIR = path.join(os.homedir(), ".arcanus", "ar");
const INDEX = path.join(DIR, "index.json");

function reject(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

// Vercel has no home directory and no durable disk (the mkdir error is ENOENT on /home/sbx_user…). The browser keeps the picture.
function hosted() {
  if (process.env.VERCEL) reject(501, "This server can't store files.");
}

function isRow(value: unknown): value is StoredExperience {
  if (!value || typeof value !== "object") return false;
  const row = value as StoredExperience;
  return validExperienceId(row.id) && experienceName(row.name) === row.name && (row.type === "world" || row.type === "image");
}

async function readIndex(): Promise<StoredExperience[]> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(INDEX, "utf8"));
    return Array.isArray(parsed) ? parsed.filter(isRow) : [];
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    reject(500, "Could not read saved AR experiences.");
  }
}

/** Write via a temp file so a reader never sees a half-written index or image. Rename over the old file only if it is in the way. */
async function place(file: string, data: Buffer | string) {
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(tmp, data);
    try {
      await fs.rename(tmp, file);
    } catch {
      await fs.rm(file, { force: true });
      await fs.rename(tmp, file);
    }
  } catch (err) {
    if (err && typeof err === "object" && "status" in err) throw err;
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "EACCES" || code === "EROFS" || code === "EPERM") reject(501, "This server can't store files.");
    throw err;
  }
}

let tail: Promise<unknown> = Promise.resolve();
function lock<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job, job);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

const imageFile = (id: string) => path.join(DIR, `${id}.img`);
const modelFile = (id: string) => path.join(DIR, `${id}.glb`);

export function listExperiences(): Promise<StoredExperience[]> {
  return readIndex();
}

export function readExperience(id: string): Promise<StoredExperience & { image: string | null }> {
  if (!validExperienceId(id)) reject(404, "That experience is not on this computer.");
  return lock(async () => {
    const row = (await readIndex()).find((item) => item.id === id);
    if (!row) reject(404, "That experience is not on this computer.");
    if (row.type !== "image") return { ...row, image: null };
    try {
      const bytes = await fs.readFile(imageFile(id));
      const mime = imageMime(bytes) ?? row.mime ?? "image/jpeg";
      return { ...row, image: `data:${mime};base64,${bytes.toString("base64")}` };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { ...row, image: null };
      reject(500, "Could not read the target image.");
    }
  });
}

/** The project's things as one .glb, for the phone. */
export function readModel(id: string): Promise<Buffer> {
  if (!validExperienceId(id)) reject(404, "That experience is not on this computer.");
  return lock(async () => {
    try {
      return await fs.readFile(modelFile(id));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") reject(404, "That experience has no model.");
      reject(500, "Could not read the model.");
    }
  });
}

/** Save a project for phones, or what changed in it: the same id is the same link. No image: the one it had stays. */
export function saveExperience(id: string, input: { name: string; type: ExperienceType; orb: boolean; image?: Buffer; model?: Buffer }): Promise<StoredExperience> {
  return lock(async () => {
    hosted();
    if (!validExperienceId(id)) reject(400, "That isn't a project's id.");
    const name = experienceName(input.name);
    if (!name) reject(400, "Give it a name, up to 60 characters.");
    if (input.type !== "world" && input.type !== "image") reject(400, "Choose world tracking or image tracking.");
    const items = await readIndex();
    const was = items.find((item) => item.id === id);
    if (!was && items.length >= MAX_EXPERIENCES) reject(400, `${MAX_EXPERIENCES} experiences is the limit. Take one off first.`);
    let mime = was?.mime;
    if (input.image?.length) {
      if (input.image.length > MAX_IMAGE_BYTES) reject(413, "That image is over 6 MB.");
      mime = imageMime(input.image) ?? reject(400, "Use a JPEG, PNG, or WebP image.");
    } else if (input.type === "image" && !mime) reject(400, "Image tracking needs a target image.");
    if (input.model) {
      if (input.model.length > MAX_MODEL_BYTES) reject(413, "That project is over 24 MB, too much for a phone.");
      if (!isGlb(input.model)) reject(400, "That isn't a .glb model.");
    }
    if (input.image?.length) await place(imageFile(id), input.image);
    if (input.model) await place(modelFile(id), input.model);
    else await fs.rm(modelFile(id), { force: true });
    const row: StoredExperience = { id, name, type: input.type, orb: input.orb, ...(input.model ? { model: true } : {}), ...(mime ? { mime } : {}) };
    await place(INDEX, JSON.stringify(was ? items.map((item) => (item.id === id ? row : item)) : [...items, row]));
    return row;
  });
}

export function deleteExperience(id: string): Promise<void> {
  return lock(async () => {
    hosted();
    if (!validExperienceId(id)) reject(404, "That experience is not on this computer.");
    const items = await readIndex();
    const next = items.filter((item) => item.id !== id);
    if (next.length === items.length) reject(404, "That experience is not on this computer.");
    await place(INDEX, JSON.stringify(next));
    await fs.rm(imageFile(id), { force: true });
    await fs.rm(modelFile(id), { force: true });
  });
}
