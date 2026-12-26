// Finding files on this computer's own drives: glob on names, grep in contents. Node only: /api/source runs it, and
// disk.check.ts tests it. Nothing is indexed or kept: the folders are read when you ask (a whole C: drive, without
// what is skipped below, takes about a second), so what is found is what is there now.
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileKind, isOffice } from "../../shared/file-kind.ts"; // eslint-disable-line no-restricted-imports -- Node runs this file and can't resolve "@/"
import { officeText } from "../../shared/office.ts"; // eslint-disable-line no-restricted-imports -- as above
import { pdfText } from "../../shared/pdf-text.ts"; // eslint-disable-line no-restricted-imports -- as above
import { admits, lineHits, matcher, nameScore, type FindOptions, type PcHit } from "./find.ts"; // with its extension, so Node runs disk.check.ts

/** Where to look, one after another: yours first, programs last. `contents`: whether files there are read as well. */
export type Root = { dir: string; contents?: boolean };
export type DiskAsk = {
  query: string;
  options?: FindOptions;
  roots: Root[];
  kind?: PcHit["kind"];
  /** What is matched: names, the lines in files, or both. */
  by?: "name" | "lines" | "both";
  /** Stop after this long, or this many hits. */
  ms?: number;
  limit?: number;
};
/** How a search ended: how many files and folders it looked at, and what cut it short, if anything did. */
export type DiskEnd = { looked: number; ms: number; cut?: "time" | "limit" };

// Never walked into: packages, caches and hidden folders. A folder you name is searched whatever it is called.
const SKIP = /^(?:node_modules|__pycache__|site-packages|venv|\$.*|\..*)$/i;
/** The system's own, near the top of a drive only: a folder of yours may be called Windows too. */
const SYSTEM = /^(?:windows|windows\.old|winsxs|system volume information|recovery|perflogs|programdata|appdata|library|proc|sys|dev|run|snap)$/i;
const NEAR_TOP = 4; // "C:\Users\me\AppData"

const TEXT = /\.(?:md|markdown|txt|text|json|jsonl|csv|tsv|ya?ml|toml|ini|cfg|conf|log|html?|css|scss|svg|xml|[cm]?[jt]sx?|vue|svelte|py|ipynb|sh|bat|cmd|ps1|sql|java|kt|cs?|cpp|cc|hpp?|go|rs|rb|php|swift|lua|r|tex|bib|srt|vtt|eml|ics|vcf|rtf)$/i;
// Keys and passwords can be found by name, but their lines are never read out.
const SECRET = /^\.|\.(?:pem|key|pfx|p12|ppk|kdbx|asc)$|^id_(?:rsa|dsa|ecdsa|ed25519)|credential|secret|password/i;
const MAX_READ = 2_000_000;
const MAX_DOCUMENT = 8_000_000; // a PDF or an Office file: mostly pictures when larger
const isDocument = (name: string) => fileKind(name) === "pdf" || isOffice(fileKind(name));

/** A file's words, or "" when it has none that can be read. */
async function wordsIn(full: string, bytes: Buffer) {
  const kind = fileKind(full);
  try {
    if (kind === "pdf") return await pdfText(await import("pdfjs-dist/legacy/build/pdf.mjs"), bytes);
    if (isOffice(kind)) return officeText(bytes, kind);
  } catch {
    return ""; // damaged, or locked with a password
  }
  return bytes.includes(0) ? "" : bytes.toString("utf8");
}
const AT_ONCE = 32;

/** A path on this computer as Arcanus's files name it: "C:/Users/me", and "root/home/me" for a disk with no letter. */
export const pcPath = (full: string) => (full.startsWith("/") ? `root${full}` : full.replace(/\\/g, "/"));

/**
 * Look through `roots` in turn, and hand each file or folder that fits to `onHit` as it is found. Never throws for a
 * folder or file it may not open: it goes on without it.
 */
export async function findOnDisk(ask: DiskAsk, onHit: (hit: PcHit) => void, signal?: AbortSignal): Promise<DiskEnd> {
  const { query, options: o = {}, roots, kind, by = "both", ms = 12_000, limit = 400 } = ask;
  const started = Date.now();
  const score = by === "lines" ? () => 0 : nameScore(query, o);
  const re = by === "name" || kind === "folder" ? "" : matcher(query, o);
  const starts = new Set(roots.map((r) => path.resolve(r.dir).toLowerCase()));
  let looked = 0;
  let found = 0;
  let cut: DiskEnd["cut"];
  const over = () => {
    if (signal?.aborted) return true;
    if (!cut && Date.now() - started > ms) cut = "time";
    if (!cut && found >= limit) cut = "limit";
    return !!cut;
  };
  const hit = (h: PcHit) => {
    if (found++ < limit) onHit(h);
  };

  type Look = { full: string; named: number; read: boolean };
  /** What a file is looked at for, or null: decided at once, so the many that don't fit cost no waiting of their own. */
  const worth = (full: string, name: string, rel: () => string, contents: boolean): Look | null => {
    const named = kind === "folder" ? 0 : score(name);
    const read = contents && re instanceof RegExp && (TEXT.test(name) || isDocument(name)) && !SECRET.test(name);
    return (named || read) && admits(rel(), o) ? { full, named, read } : null;
  };
  async function file({ full, named, read }: Look) {
    const stat = await fs.stat(full).catch(() => null);
    if (!stat) return;
    // No blocks for that size: a file kept in the cloud (OneDrive). Reading it would download it.
    const here = stat.blocks > 0 || stat.size <= 4096;
    let lines: PcHit["lines"] = [];
    if (read && re instanceof RegExp && here && stat.size && stat.size <= (isDocument(full) ? MAX_DOCUMENT : MAX_READ)) {
      const bytes = await fs.readFile(full).catch(() => null);
      // A pattern of its own: two files are read at once, and a pattern remembers where it was.
      if (bytes) lines = lineHits(await wordsIn(full, bytes), new RegExp(re.source, re.flags)).slice(0, 20);
    }
    if (named || lines.length) hit({ path: pcPath(full), kind: "file", named, lines, size: stat.size, at: stat.mtimeMs });
  }

  for (const root of roots) {
    const top = path.resolve(root.dir);
    const dirs = [top];
    const files: Look[] = [];
    const rel = (full: string) => path.relative(top, full).replace(/\\/g, "/");

    async function folder(dir: string) {
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      looked += entries.length;
      for (const e of entries) {
        const full = path.join(dir, e.name);
        const look = e.isFile() && worth(full, e.name, () => rel(full), !!root.contents);
        if (look) files.push(look);
        if (!e.isDirectory()) continue; // a link isn't followed: Windows' own go round in circles
        if (SKIP.test(e.name) || (SYSTEM.test(e.name) && full.split(path.sep).filter(Boolean).length <= NEAR_TOP)) continue;
        const named = kind === "file" ? 0 : score(e.name);
        if (named && admits(rel(full), o)) {
          const stat = await fs.stat(full).catch(() => null);
          hit({ path: pcPath(full), kind: "folder", named, lines: [], size: 0, at: stat?.mtimeMs ?? 0 });
        }
        if (!starts.has(full.toLowerCase())) dirs.push(full); // a root of its own is walked in its own turn
      }
    }

    await new Promise<void>((done) => {
      let active = 0;
      const next = () => {
        while (active < AT_ONCE && !over()) {
          const dir = dirs.shift();
          const f = dir === undefined ? files.pop() : undefined; // names first: they are what is asked for most
          if (dir === undefined && !f) break;
          active++;
          void (dir !== undefined ? folder(dir) : file(f!)).finally(() => {
            active--;
            next();
          });
        }
        if (!active && (over() || (!dirs.length && !files.length))) done();
      };
      next();
    });
    if (over()) break;
  }
  return { looked, ms: Date.now() - started, ...(cut ? { cut } : {}) };
}
