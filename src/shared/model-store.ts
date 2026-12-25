// Model weights, downloaded once per device. Left to itself Transformers.js reads a whole file into memory and then
// saves it: a download cut short (Qwen3 is 570 MB) started again from zero, and a failed save was only logged, so the
// model downloaded again on every visit. Here a file is saved in parts as it arrives, into the cache Transformers.js
// already uses, so what it kept before is still found, and a cut download continues from its last part.
import { fetchOut, online } from "./net.ts";
import { MODELS_PATH } from "./served.ts";

const CACHE = "transformers-cache";
const PART = 8 * 1024 * 1024;
const STALL = 30_000; // ms with no bytes: the connection is dropped and asked again

// Hugging Face's files at one commit each: a download continued days later must be of the very same file.
const REVISIONS: Record<string, string> = {
  "HuggingFaceTB/SmolLM2-135M-Instruct": "12fd25f77366fa6b3b4b768ec3050bf629380bac",
  "HuggingFaceTB/SmolLM2-360M-Instruct": "a10cc1512eabd3dde888204e902eca88bddb4951",
  "onnx-community/Qwen3-0.6B-ONNX": "79346d370dfae34801d26993fda9ae2372900fd0",
  "onnx-community/moonshine-tiny-ONNX": "a6da1241cd305dcd64eab1edbd615f2bb9aabb95",
  "HuggingFaceTB/SmolVLM2-256M-Video-Instruct": "9cda5c165b28c68a52e9bb542d2b89f0f6963709",
  "Younicorn/rf-detr-seg-nano-ONNX": "ca884e906b9efdcad02547547202cdad3dd50af7",
};

const partKey = (url: string, n: number) => `${url}?part=${n}`;

/** The parts of `url` kept so far, in order. */
async function kept(cache: Cache, url: string) {
  const parts: Blob[] = [];
  let have = 0, total = 0;
  for (let hit; (hit = await cache.match(partKey(url, parts.length))); ) {
    total = Number(hit.headers.get("x-total"));
    const blob = await hit.blob();
    parts.push(blob);
    have += blob.size;
  }
  return { parts, have, total, whole: total > 0 && have === total };
}

/** For Transformers.js (`env.customCache`): a file it kept itself, or one kept here in parts. */
export const modelCache = {
  async match(url: string): Promise<Response | undefined> {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(url);
    if (hit) return hit;
    const { parts, total, whole } = await kept(cache, url);
    return whole ? new Response(new Blob(parts), { headers: { "content-length": String(total) } }) : undefined;
  },
  async put(url: string, response: Response) {
    await (await caches.open(CACHE)).put(url, response);
  },
};

/** The first address that has the file, asked from byte `from` on; null when none has it. */
async function ask(urls: string[], from: number, signal: AbortSignal) {
  let failure: unknown;
  for (const url of urls) {
    try {
      const res = await fetchOut(url, { signal, headers: from ? { Range: `bytes=${from}-` } : {} });
      if (res.ok || res.status === 416) return res;
      void res.body?.cancel();
      if (res.status !== 404) failure = new Error(`HTTP ${res.status} downloading the model`);
    } catch (err) {
      failure = err;
    }
  }
  if (failure) throw failure;
  return null;
}

/**
 * Make one file whole on this device, kept under its first address, downloading only what is missing. False: none of
 * the addresses has it. A download that fails continues where it stopped, at once and on later visits.
 */
export async function keep(urls: string[], onBytes: (loaded: number, total: number) => void = () => {}): Promise<boolean> {
  const url = urls[0];
  // One tab downloads a file at a time: a second waits, then finds it here.
  return await navigator.locks.request(url, async () => {
    const cache = await caches.open(CACHE);
    for (let failed = 0, best = 0; ; ) {
      const { parts, have, total, whole } = await kept(cache, url);
      if (whole) return true;
      const abort = new AbortController();
      let stall: ReturnType<typeof setTimeout> | undefined;
      const alive = () => {
        clearTimeout(stall);
        stall = setTimeout(() => abort.abort(new Error("The download stalled")), STALL);
      };
      try {
        alive();
        const res = await ask(urls, have, abort.signal);
        if (!res) return false;
        const length = Number(res.headers.get("content-length"));
        const resumed = res.status === 206 && have + length === total;
        const size = resumed ? total : length;
        let n = parts.length;
        // The whole file again, or not the file these parts came from: they go, last first, so a tab closed halfway
        // leaves parts that still follow on from each other.
        if (!resumed) {
          while (n) await cache.delete(partKey(url, --n));
          if (res.status !== 200 || !length) throw new Error("The model file on the server changed");
        }
        let loaded = resumed ? have : 0;
        let buffer: BlobPart[] = [], buffered = 0;
        const save = async () => {
          if (!buffered) return;
          await cache.put(partKey(url, n++), new Response(new Blob(buffer), { headers: { "x-total": String(size) } }));
          buffer = [];
          buffered = 0;
          // Only new ground clears the count of failures, so starting over can't loop.
          if (loaded > best) {
            best = loaded;
            failed = 0;
          }
        };
        const reader = res.body!.getReader();
        try {
          for (let chunk; !(chunk = await reader.read()).done; ) {
            alive();
            buffer.push(chunk.value as BlobPart);
            buffered += chunk.value.length;
            loaded += chunk.value.length;
            onBytes(loaded, size);
            if (buffered >= PART) await save();
          }
        } finally {
          await save(); // what arrived before a failure is kept too
        }
        if (loaded !== size) throw new Error("The download stopped early");
        return true;
      } catch (err) {
        if ((err as Error).name === "QuotaExceededError") throw new Error("There isn't room on this device for this model");
        if (++failed > 8 || !online()) throw err;
        await new Promise((resolve) => setTimeout(resolve, Math.min(failed, 5) * 2000));
      } finally {
        clearTimeout(stall);
      }
    }
  });
}

const local = (repo: string, file: string) => `${MODELS_PATH}${repo}/${file}`;
const remote = (repo: string, file: string, revision = REVISIONS[repo] ?? "main") => `https://huggingface.co/${repo}/resolve/${revision}/${file}`;

/** Either address Transformers.js may have kept a file under. */
const here = async (repo: string, file: string) => Boolean((await modelCache.match(local(repo, file))) ?? (await modelCache.match(remote(repo, file, "main"))));
const keeps = () => typeof caches !== "undefined" && Boolean(navigator.locks);
/** Whether all of these are on this device, asked without downloading anything. */
export const isKept = async (repo: string, files: string[]) => keeps() && (await Promise.all(files.map((file) => here(repo, file)))).every(Boolean);
const nowhere = (repo: string) => new Error(`Neither this server nor Hugging Face has ${repo}`);

/** Keep a model's small files (its settings, its words) on this device. In one go each: a server may send text compressed,
 *  and then its length isn't the file's, which `keep` goes by. */
export async function keepSmall(repo: string, files: string[]) {
  if (!keeps()) return;
  await Promise.all(
    files.map(async (file) => {
      if (await here(repo, file)) return;
      const res = await ask([local(repo, file), remote(repo, file)], 0, AbortSignal.timeout(STALL));
      if (!res) throw nowhere(repo);
      await modelCache.put(local(repo, file), new Response(await res.blob()));
    }),
  );
}

/** One file of a model as bytes, for a runtime that takes them, kept on this device first where the browser can. */
export async function modelFile(repo: string, file: string, onBytes: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const addresses = [local(repo, file), remote(repo, file)];
  if (keeps()) await keep(addresses, onBytes); // at once when it is here
  const found = keeps() ? await modelCache.match(addresses[0]) : await ask(addresses, 0, new AbortController().signal);
  if (!found) throw nowhere(repo);
  return new Uint8Array(await found.arrayBuffer());
}

/**
 * Keep one of a model's sets of weight files on this device: the first already here, else the first a server has, so a
 * copy kept before is never downloaded again for a better one. Sets Transformers.js (`env`) to read from here. Null
 * where the browser can't keep them (not a secure context): it loads as it always did.
 */
export async function keepWeights(
  env: { useCustomCache: boolean; customCache: unknown },
  repo: string,
  variants: string[][],
  onBytes: (loaded: number, total: number) => void,
): Promise<string[] | null> {
  if (!keeps()) return null;
  env.useCustomCache = true;
  env.customCache = modelCache;
  for (const files of variants) {
    if ((await Promise.all(files.map((file) => here(repo, file)))).every(Boolean)) return files;
  }
  for (const files of variants) {
    const missing: string[] = [];
    for (const file of files) if (!(await here(repo, file))) missing.push(file);
    // Together, and nothing is said until each has told its size: the percentage is of the whole download.
    const sizes = new Map<string, [number, number]>();
    const got = await Promise.all(
      missing.map((file) =>
        keep([local(repo, file), remote(repo, file)], (loaded, total) => {
          sizes.set(file, [loaded, total]);
          if (sizes.size < missing.length) return;
          const all = [...sizes.values()];
          onBytes(all.reduce((sum, [l]) => sum + l, 0), all.reduce((sum, [, t]) => sum + t, 0));
        }),
      ),
    );
    if (got.every(Boolean)) return files;
  }
  throw nowhere(repo);
}
