// Copies Manifold's WebAssembly (the AR Engine's solid modeller, Apache-2.0) into public/manifold/<version>/, so it comes
// from Arcanus's own server and is kept for offline use with the rest. Runs after npm install; the copy is git-ignored.
// modules/studio/kernel.worker.ts loads it.
import { cpSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "node_modules", "manifold-3d");
const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
const dest = join(root, "public", "manifold", version);
rmSync(join(root, "public", "manifold"), { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
for (const file of ["manifold.wasm", "LICENSE"]) cpSync(join(pkg, file), join(dest, file));
console.log(`[copy-manifold] Copied Manifold to public/manifold/${version}`);
