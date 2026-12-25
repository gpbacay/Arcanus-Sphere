// Lists every file the built app is made of in public/offline.json, so the service worker (public/sw.js) can keep all of
// them on the first visit. Without the list it only kept what a page happened to load: whoever hadn't opened the code
// editor or the Graph Engine before the network went found them broken. Runs after `next build` (npm run build).
//
//   { "files": { "<path>": "<print>" }, "later": ["<path>"] }
//
// files: kept at once, smallest first. The print is "" where the path itself names the version (a hashed chunk,
//        /ort/<version>/), else a hash of the file, so one redrawn under the same name is fetched again.
// later: kept only once something asks for it: the AR engine (30 MB, a phone's camera page), and build copies of files
//        that are read from elsewhere.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const built = join(root, ".next", "static");
if (!existsSync(join(root, ".next", "BUILD_ID"))) throw new Error("[offline-files] There is no build here: run npm run build.");

/** Every file under `dir`, as { path: its address under `base`, file: where it is }. */
const under = (dir, base) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => ({ file, path: encodeURI(`${base}/${relative(dir, file).replaceAll("\\", "/")}`) }));

const NAMED_BY_VERSION = /^\/(?:_next\/static|ort|maplibre|three|manifold)\//;
// The models keep themselves (shared/model-store.ts); the logo's original is only what its sizes are made from (logo.mjs).
const SKIPPED = /^\/(?:sw\.js|offline\.json|arcanus-white-logo\.png|models\/)|\.pdf$/;
// The runtime is read from /ort/ and ARC 1 from /arcane/ (shared/served.ts); the bundler copies both beside the chunks.
const LATER = /^\/external\/|^\/_next\/static\/media\/.*\.(?:wasm|onnx)$/;

const print = (file) => createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 12);
const all = [...under(built, "/_next/static"), ...under(join(root, "public"), "")]
  .filter(({ path }) => !SKIPPED.test(path))
  .map((entry) => ({ ...entry, size: statSync(entry.file).size }))
  .sort((a, b) => a.size - b.size);

const keep = all.filter(({ path }) => !LATER.test(path));
const files = Object.fromEntries(keep.map(({ path, file }) => [path, NAMED_BY_VERSION.test(path) ? "" : print(file)]));
// Served by the app itself, from src/app and not from public/.
for (const [path, file] of [["/manifest.webmanifest", "manifest.ts"], ["/favicon.ico", "favicon.ico"], ["/icon.png", "icon.png"]]) files[path] = print(join(root, "src", "app", file));

writeFileSync(join(root, "public", "offline.json"), JSON.stringify({ files, later: all.filter(({ path }) => LATER.test(path)).map(({ path }) => path) }));
console.log(`[offline-files] ${Object.keys(files).length} files, ${(keep.reduce((sum, { size }) => sum + size, 0) / 1e6).toFixed(0)} MB, are kept for offline use`);
