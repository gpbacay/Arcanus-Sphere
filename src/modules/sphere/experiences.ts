// The pane and the AR page talk to this computer's saved experiences. The header is what /api/ar requires.
// A host with no disk (Vercel: mkdir of /home/sbx_user… fails) keeps them in this browser instead.
// ponytail: that copy is this browser only. A second phone scanning the QR won't have it until the pictures live in a database.
import { kept } from "@/shared/idb";
import { experienceName, imageMime, MAX_EXPERIENCES, MAX_IMAGE_BYTES, WORLD_ID, type Experience, type ExperienceType, validExperienceId } from "./experience";

const HEADERS = { "x-arcanus": "ar" };
const LOCAL = "arcanus-ar-browser";

export type ExperienceDetail = Experience & { image: string | null };

type Row = Experience & { image: string | null };

async function read<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "Could not reach AR experiences on this computer.");
  return data as T;
}

function diskless(err: unknown) {
  const message = err instanceof Error ? err.message : "";
  return message.includes("can't store files") || message.includes("ENOENT") || message.includes("EROFS") || message.includes("EACCES");
}

function browserStore() {
  try {
    return localStorage.getItem(LOCAL) === "1";
  } catch {
    return false;
  }
}

function keepInBrowser() {
  try {
    localStorage.setItem(LOCAL, "1");
  } catch {
    // the rows are still in IndexedDB for this tab
  }
}

async function rows(): Promise<Row[]> {
  const value = await kept<Row[] | undefined>("readonly", (store) => store.get("ar-experiences"));
  return Array.isArray(value) ? value.filter((item) => item && validExperienceId(item.id) && (item.type === "world" || item.type === "image")) : [];
}

function saveRows(items: Row[]) {
  return kept("readwrite", (store) => store.put(items, "ar-experiences"));
}

function listed(items: Row[]): Experience[] {
  return items.map(({ id, name, type }) => ({ id, name, type }));
}

async function picture(blob: Blob): Promise<string> {
  if (blob.size === 0) throw new Error("Image tracking needs a target image.");
  if (blob.size > MAX_IMAGE_BYTES) throw new Error("That image is over 6 MB.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = imageMime(bytes);
  if (!mime) throw new Error("Use a JPEG, PNG, or WebP image.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(new Blob([bytes], { type: mime }));
  });
}

function newId() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createLocal(fields: { name: string; type: ExperienceType; image?: Blob }): Promise<Experience> {
  const name = experienceName(fields.name);
  if (!name) throw new Error("Give it a name, up to 60 characters.");
  if (fields.type !== "world" && fields.type !== "image") throw new Error("Choose world tracking or image tracking.");
  const items = await rows();
  if (items.length >= MAX_EXPERIENCES) throw new Error("24 experiences is the limit. Delete one first.");
  if (fields.type === "image" && !fields.image) throw new Error("Image tracking needs a target image.");
  const image = fields.type === "image" && fields.image ? await picture(fields.image) : null;
  const row: Row = { id: newId(), name, type: fields.type, image };
  await saveRows([...items, row]);
  return { id: row.id, name: row.name, type: row.type };
}

async function updateLocal(id: string, fields: { name?: string; image?: Blob }): Promise<Experience> {
  const items = await rows();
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
    next.image = await picture(fields.image);
  }
  items[index] = next;
  await saveRows(items);
  return { id: next.id, name: next.name, type: next.type };
}

async function deleteLocal(id: string) {
  const items = await rows();
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) throw new Error("That experience is not on this computer.");
  await saveRows(next);
}

async function readLocal(id: string): Promise<ExperienceDetail | null> {
  const row = (await rows()).find((item) => item.id === id);
  return row ? { id: row.id, name: row.name, type: row.type, image: row.image } : null;
}

async function orBrowser<T>(server: () => Promise<T>, local: () => Promise<T>): Promise<T> {
  if (browserStore()) return local();
  try {
    return await server();
  } catch (err) {
    if (!diskless(err)) throw err;
    keepInBrowser();
    return local();
  }
}

export function listSavedExperiences(): Promise<Experience[]> {
  return orBrowser(
    () =>
      fetch("/api/ar", { headers: HEADERS, cache: "no-store" })
        .then((res) => read<{ experiences: Experience[] }>(res))
        .then((data) => (Array.isArray(data.experiences) ? data.experiences.filter((item) => item.id !== WORLD_ID && validExperienceId(item.id)) : [])),
    () => rows().then(listed),
  );
}

export async function readExperience(id: string): Promise<ExperienceDetail | null> {
  if (browserStore()) return readLocal(id);
  const res = await fetch(`/api/ar/${encodeURIComponent(id)}`, { headers: HEADERS, cache: "no-store" });
  if (res.status === 404) return readLocal(id);
  try {
    return await read<ExperienceDetail>(res);
  } catch (err) {
    if (!diskless(err)) throw err;
    keepInBrowser();
    return readLocal(id);
  }
}

function form(fields: { name?: string; type?: string; image?: Blob }) {
  const body = new FormData();
  if (fields.name !== undefined) body.set("name", fields.name);
  if (fields.type !== undefined) body.set("type", fields.type);
  if (fields.image) body.set("image", fields.image);
  return body;
}

export function createSavedExperience(fields: { name: string; type: "world" | "image"; image?: Blob }): Promise<Experience> {
  return orBrowser(() => fetch("/api/ar", { method: "POST", headers: HEADERS, body: form(fields) }).then((res) => read<Experience>(res)), () => createLocal(fields));
}

export function updateSavedExperience(id: string, fields: { name?: string; image?: Blob }): Promise<Experience> {
  return orBrowser(
    () => fetch(`/api/ar/${encodeURIComponent(id)}`, { method: "PATCH", headers: HEADERS, body: form(fields) }).then((res) => read<Experience>(res)),
    () => updateLocal(id, fields),
  );
}

export async function deleteSavedExperience(id: string) {
  await orBrowser(async () => {
    const res = await fetch(`/api/ar/${encodeURIComponent(id)}`, { method: "DELETE", headers: HEADERS });
    await read(res);
  }, () => deleteLocal(id));
}
