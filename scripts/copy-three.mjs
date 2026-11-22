// Copies three.js (its build and its addons, without the large third-party libs/) into public/three/<version>/, so a
// sealed artifact (the sphere) is handed it from Arcanus's own server, and from the service worker's cache offline:
// a sealed artifact can't fetch it. Runs after npm install; the copy is git-ignored. modules/artifacts/bridge.ts reads it.
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules", "three");
const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
const dest = join(root, "public", "three", version);
rmSync(join(root, "public", "three"), { recursive: true, force: true });
mkdirSync(join(dest, "build"), { recursive: true });
for (const file of ["three.module.min.js", "three.core.min.js"]) cpSync(join(pkg, "build", file), join(dest, "build", file));
const libs = `${sep}jsm${sep}libs`;
cpSync(join(pkg, "examples", "jsm"), join(dest, "examples", "jsm"), { recursive: true, filter: (from) => !from.includes(libs) });
console.log(`[copy-three] Copied three.js to public/three/${version}`);
