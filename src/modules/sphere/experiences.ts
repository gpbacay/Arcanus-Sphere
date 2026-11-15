// The pane and the AR page talk to saved experiences.
// On this computer the server keeps them, so a phone that opens the page can load the same ones.
// On a host with no disk (Vercel), they go in Arcanus's own files: .arcanus/ar in this browser.
import { readBytes, readFile, removeFile, writeBytes, writeFile } from "@/modules/workspace";
import { experienceName, imageMime, MAX_EXPERIENCES, MAX_IMAGE_BYTES, WORLD_ID, type Experience, type ExperienceType, validExperienceId } from "./experience";

const HEADERS = { "x-arcanus": "ar" };
const LOCAL = "arcanus-ar-browser";
const DIR = ".arcanus/ar";
const INDEX = `${DIR}/index.json`;

export type ExperienceDetail = Experience & { image: string | null };

type Row = Experience & { mime?: string; file?: string };

function diskless(status: number, message: string) {
  return status === 501 || /store files|ENOENT|no such file or directory/i.test(message);
}

function onThisDevice() {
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

function ext(mime: string) {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

function fileName(name: string, id: string, mime: string) {
  const safe = name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${safe || "image"}-${id}.${ext(mime)}`;
}

async function bytesOf(blob: Blob): Promise<{ bytes: Uint8Array; mime: string }> {
  if (blob.size === 0) throw new Error("Image tracking needs a target image.");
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

function newId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function putImage(row: Row, bytes: Uint8Array) {
  const items = (await loadIndex()).filter((item) => item.id !== row.id);
  if (items.length >= MAX_EXPERIENCES) throw new Error("24 experiences is the limit. Delete one first.");
  const file = fileName(row.name, row.id, row.mime ?? "image/jpeg");
  await writeBytes(`${DIR}/${file}`, bytes);
  await saveIndex([...items, { ...row, file }]);
  return file;
}

async function createInFiles(fields: { name: string; type: ExperienceType; image?: Blob }): Promise<Experience> {
  const name = experienceName(fields.name);
  if (!name) throw new Error("Give it a name, up to 60 characters.");
  if (fields.type !== "world" && fields.type !== "image") throw new Error("Choose world tracking or image tracking.");
  const items = await loadIndex();
  if (items.length >= MAX_EXPERIENCES) throw new Error("24 experiences is the limit. Delete one first.");
  const id = newId();
  if (fields.type === "image") {
    if (!fields.image) throw new Error("Image tracking needs a target image.");
    const { bytes, mime } = await bytesOf(fields.image);
    await putImage({ id, name, type: "image", mime }, bytes);
  } else {
    await saveIndex([...items, { id, name, type: "world" }]);
  }
  return { id, name, type: fields.type };
}

async function listedFromFiles(): Promise<Experience[]> {
  return (await loadIndex()).map(({ id, name, type }) => ({ id, name, type }));
}

async function readFromFiles(id: string): Promise<ExperienceDetail | null> {
  const row = (await loadIndex()).find((item) => item.id === id);
  if (!row) return null;
  if (row.type !== "image" || !row.file) return { id: row.id, name: row.name, type: row.type, image: null };
  const bytes = await readBytes(`${DIR}/${row.file}`);
  if (!bytes) return { id: row.id, name: row.name, type: row.type, image: null };
  return { id: row.id, name: row.name, type: row.type, image: await asDataUrl(bytes, row.mime ?? "image/jpeg") };
}

async function updateInFiles(id: string, fields: { name?: string; image?: Blob }): Promise<Experience> {
  const items = await loadIndex();
  const index = items.findIndex((item) => item.id === id);
  const current = items[index];
  if (!current) throw new Error("That experience is not on this computer.");
  const next: Row = { ...current };
  if (fields.name !== undefined) {
    const name = experienceName(fields.name);
    if (!name) throw new Error("Give it a name, up to 60 characters.");
    next.name = name;
  }
  if (fields.image) {
    if (current.type !== "image") throw new Error("World tracking has no target image.");
    const { bytes, mime } = await bytesOf(fields.image);
    if (current.file) await removeFile(`${DIR}/${current.file}`).catch(() => undefined);
    next.mime = mime;
    next.file = fileName(next.name, next.id, mime);
    await writeBytes(`${DIR}/${next.file}`, bytes);
  }
  items[index] = next;
  await saveIndex(items);
  return { id: next.id, name: next.name, type: next.type };
}

async function deleteInFiles(id: string) {
  const items = await loadIndex();
  const current = items.find((item) => item.id === id);
  if (!current) throw new Error("That experience is not on this computer.");
  if (current.file) await removeFile(`${DIR}/${current.file}`).catch(() => undefined);
  await saveIndex(items.filter((item) => item.id !== id));
}

function form(fields: { name?: string; type?: string; image?: Blob }) {
  const body = new FormData();
  if (fields.name !== undefined) body.set("name", fields.name);
  if (fields.type !== undefined) body.set("type", fields.type);
  if (fields.image) body.set("image", fields.image);
  return body;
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
    listedFromFiles,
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

async function mirror(made: Experience, fields: { type: ExperienceType; image?: Blob }) {
  if (fields.type === "image" && fields.image) {
    const { bytes, mime } = await bytesOf(fields.image);
    await putImage({ ...made, mime }, bytes);
    return;
  }
  const items = (await loadIndex()).filter((item) => item.id !== made.id);
  await saveIndex([...items, made]);
}

export function createSavedExperience(fields: { name: string; type: "world" | "image"; image?: Blob }): Promise<Experience> {
  return orFiles(() => fromServer<Experience>("/api/ar", { method: "POST", body: form(fields) }).then(async (made) => {
    await mirror(made, fields).catch(() => undefined);
    return made;
  }), () => createInFiles(fields));
}

export function updateSavedExperience(id: string, fields: { name?: string; image?: Blob }): Promise<Experience> {
  return orFiles(
    () => fromServer<Experience>(`/api/ar/${encodeURIComponent(id)}`, { method: "PATCH", body: form(fields) }),
    () => updateInFiles(id, fields),
  );
}

export async function deleteSavedExperience(id: string) {
  await orFiles(async () => {
    await fromServer(`/api/ar/${encodeURIComponent(id)}`, { method: "DELETE" });
  }, () => deleteInFiles(id));
}
