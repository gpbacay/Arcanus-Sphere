// Run: node src/modules/artifacts/modules.check.ts   (needs npm install: it reads public/three, from scripts/copy-three.mjs)
// Links three.js and the addons the sphere artifact uses, the way an artifact gets them, then imports the result as
// the page does (data: URLs here, blob: there), so a library that doesn't link fails here, not in a sealed page.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { linkModules } from "./modules.ts";

const read = (url: string) => readFile(new URL(`../../../public${url}`, import.meta.url), "utf8");

const SPHERE = [
  "build/three.module.min.js",
  "examples/jsm/controls/OrbitControls.js",
  "examples/jsm/controls/TransformControls.js",
  "examples/jsm/loaders/GLTFLoader.js",
  "examples/jsm/postprocessing/EffectComposer.js",
  "examples/jsm/postprocessing/RenderPass.js",
  "examples/jsm/postprocessing/UnrealBloomPass.js",
  "examples/jsm/postprocessing/OutputPass.js",
];
const { modules, entries } = await linkModules("three", SPHERE, read);
assert.equal(entries.length, SPHERE.length);
// Dependencies first: every "@lib:n" names a module before the one that imports it.
modules.forEach((text, i) => {
  for (const [, n] of text.matchAll(/@lib:(\d+)/g)) assert.ok(Number(n) < i, `module ${i} imports ${n}, which comes after it`);
  assert.doesNotMatch(text, /(?:from|import)\s*["']\.{1,2}\//, `module ${i} still has a relative import`);
});
// One three.js for all: the addons share the main module, so their classes are the same THREE's.
const urls: string[] = [];
for (const text of modules) urls.push(`data:text/javascript;base64,${Buffer.from(text.replace(/@lib:(\d+)/g, (_m, n) => urls[Number(n)])).toString("base64")}`);
const [THREE, { OrbitControls }, , { GLTFLoader }, { EffectComposer }] = await Promise.all(entries.map((i) => import(urls[i])));
assert.equal(typeof THREE.WebGLRenderer, "function");
assert.equal(typeof OrbitControls, "function");
assert.equal(typeof GLTFLoader, "function");
assert.equal(typeof EffectComposer, "function");

// Nothing outside the package, and no way out of it.
await assert.rejects(linkModules("three", ["../secret.js"], read), /isn't a file/);
await assert.rejects(linkModules("react", [], read), /no library called react/);

console.log(`modules ok (${modules.length} modules)`);
