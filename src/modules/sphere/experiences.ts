// View in AR and the AR page talk to the projects saved for phones.
// On this computer the server keeps them, so a phone that opens the page can load the same ones.
// On a host with no disk (Vercel), they go in Arcanus's own files: .arcanus/ar in this browser.
import { readBytes, readFile, removeFile, writeBytes, writeFile } from "@/modules/workspace";
import { experienceName, imageMime, isGlb, MAX_EXPERIENCES, MAX_IMAGE_BYTES, MAX_MODEL_BYTES, WORLD_ID, type Experience, type ExperienceType, validExperienceId } from "./experience";

const HEADERS = { "x-arcanus": "ar" };
const LOCAL = "arcanus-ar-browser";
const DIR = ".arcanus/ar";
const INDEX = `${DIR}/index.json`;

export type ExperienceDetail = Experience & { image: string | null };
/** A project for phones. No image: the one it was saved with before stays. */
export type Published = { name: string; type: ExperienceType; orb: boolean; image?: Blob; model?: Blob };

type Row = Experience & { mime?: string; file?: string };

function diskless(status: number, message: string) {
  return status === 501 || /store files|ENOENT|no such file or directory/i.test(message);
}

/** Saved ones stay in this browser: no phone can load them. */
export function onThisDevice() {
  try {
    if (localStorage.getItem(LOCAL) === "1") return true;
  } catch {
    // private mode: still check the host below
  }
  return typeof location !== "undefined" && location.hostname.endsWith(".vercel.app");
}

function keepInBrowser() {
  try {
    localStorage.setItem(LOCAL, "1");
  } catch {
    // this page still writes the file before it returns
  }
}

async function readResponse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) {
    const message = typeof data?.error === "string" ? data.error : "Could not reach AR experiences on this computer.";
    if (diskless(res.status, message)) throw Object.assign(new Error(message), { disk: true });
    throw new Error(message);
  }
  return data as T;
}

function isDisk(err: unknown) {
  return !!err && typeof err === "object" && "disk" in err;
}

async function loadIndex(): Promise<Row[]> {
  const text = await readFile(INDEX);
  if (!text) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is Row => !!item && validExperienceId(item.id) && experienceName(item.name) === item.name && (item.type === "world" || item.type === "image"));
  } catch {
    return [];
  }
}

function saveIndex(items: Row[]) {
  return writeFile(INDEX, JSON.stringify(items));
}

async function imageOf(blob: Blob): Promise<{ bytes: Uint8Array; mime: string }> {
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("That image is over 6 MB.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = imageMime(bytes);
  if (!mime) throw new Error("Use a JPEG, PNG, or WebP image.");
  return { bytes, mime };
}

function asDataUrl(bytes: Uint8Array, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(new Blob([new Uint8Array(bytes)], { type: mime }));
  });
}

const modelPath = (id: string) => `${DIR}/${id}.glb`;

async function publishInFiles(id: string, { name: said, type, orb, image, model }: Published): Promise<Experience> {
  const name = experienceName(said);
  if (!name) throw new Error("Give it a name, up to 60 characters.");
  const items = await loadIndex();
  const was = items.find((item) => item.id === id);
  if (!was && items.length >= MAX_EXPERIENCES) throw new Error(`${MAX_EXPERIENCES} experiences is the limit. Take one off first.`);
  const row: Row = { id, name, type, orb, ...(model ? { model: true } : {}), ...(was?.mime ? { mime: was.mime, file: was.file } : {}) };
  if (image) {
    const { bytes, mime } = await imageOf(image);
    Object.assign(row, { mime, file: `${id}.img` });
    await writeBytes(`${DIR}/${id}.img`, bytes);
  } else if (type === "image" && !row.file) throw new Error("Image tracking needs a target image.");
  if (model) {
    const bytes = new Uint8Array(await model.arrayBuffer());
    if (bytes.length > MAX_MODEL_BYTES || !isGlb(bytes)) throw new Error("That project is too large for a phone.");
    await writeBytes(modelPath(id), bytes);
  } else if (was?.model) await removeFile(modelPath(id)).catch(() => undefined);
  await saveIndex(was ? items.map((item) => (item.id === id ? row : item)) : [...items, row]);
  return { id, name, type, orb, model: !!model };
}

async function readFromFiles(id: string): Promise<ExperienceDetail | null> {
  const row = (await loadIndex()).find((item) => item.id === id);
  if (!row) return null;
  const { mime, file, ...rest } = row;
  const bytes = row.type === "image" && file ? await readBytes(`${DIR}/${file}`) : null;
  return { ...rest, image: bytes ? await asDataUrl(bytes, mime ?? "image/jpeg") : null };
}

async function deleteInFiles(id: string) {
  const items = await loadIndex();
  const current = items.find((item) => item.id === id);
  if (!current) return;
  if (current.file) await removeFile(`${DIR}/${current.file}`).catch(() => undefined);
  if (current.model) await removeFile(modelPath(id)).catch(() => undefined);
  await saveIndex(items.filter((item) => item.id !== id));
}

async function fromServer<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { ...HEADERS, ...init.headers } });
  return readResponse<T>(res);
}

async function orFiles<T>(server: () => Promise<T>, local: () => Promise<T>): Promise<T> {
  if (onThisDevice()) return local();
  try {
    return await server();
  } catch (err) {
    if (!isDisk(err)) throw err;
    keepInBrowser();
    return local();
  }
}

export function listSavedExperiences(): Promise<Experience[]> {
  return orFiles(
    () =>
      fromServer<{ experiences: Experience[] }>("/api/ar", { cache: "no-store" }).then((data) =>
        Array.isArray(data.experiences) ? data.experiences.filter((item) => item.id !== WORLD_ID && validExperienceId(item.id)) : [],
      ),
    loadIndex,
  );
}

export async function readExperience(id: string): Promise<ExperienceDetail | null> {
  if (onThisDevice()) return readFromFiles(id);
  const res = await fetch(`/api/ar/${encodeURIComponent(id)}`, { headers: HEADERS, cache: "no-store" });
  if (res.status === 404) return readFromFiles(id);
  try {
    return await readResponse<ExperienceDetail>(res);
  } catch (err) {
    if (!isDisk(err)) throw err;
    keepInBrowser();
    return readFromFiles(id);
  }
}

/** The things of a saved project, as one .glb. */
export async function readExperienceModel(id: string): Promise<ArrayBuffer> {
  if (!onThisDevice()) {
    const res = await fetch(`/api/ar/${encodeURIComponent(id)}/model`, { headers: HEADERS, cache: "no-store" });
    if (res.ok) return res.arrayBuffer();
    if (res.status !== 404 && res.status !== 501) throw new Error("Could not load what is in this project.");
  }
  const bytes = await readBytes(modelPath(id));
  if (!bytes) throw new Error("What is in this project is gone. Put it on your phone again from the AR Engine.");
  return bytes.slice().buffer;
}

/** Save a project for phones, or what changed in it. Its link stays the same. */
export function publishExperience(id: string, what: Published): Promise<Experience> {
  const body = new FormData();
  body.set("name", what.name);
  body.set("type", what.type);
  body.set("orb", what.orb ? "1" : "0");
  if (what.image) body.set("image", what.image);
  if (what.model) body.set("model", what.model);
  return orFiles(
    () => fromServer<Experience>(`/api/ar/${encodeURIComponent(id)}`, { method: "PUT", body }),
    () => publishInFiles(id, what),
  );
}

export async function deleteSavedExperience(id: string) {
  await orFiles(
    async () => void (await fromServer(`/api/ar/${encodeURIComponent(id)}`, { method: "DELETE" })),
    () => deleteInFiles(id),
  );
}
