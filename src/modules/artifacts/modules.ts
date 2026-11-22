// Libraries a sealed artifact imports as ES modules (the sphere's three.js). A sealed page has no network, and a blob:
// module can't import a relative path, so Arcanus reads the library's files from its own server and rewrites every
// import to "@lib:<n>", the module at index n, dependencies first. The page (seal.ts: arcanus.modules) makes each a
// blob: URL in that order, putting the URLs in. Pure, with the reading handed in, so modules.check.ts runs it in Node.

/** The libraries, served by Arcanus: three.js is copied there by scripts/copy-three.mjs. Keep the version in step with
 *  three in package.json. `main` is what the bare name imports; "<name>/addons/…" is examples/jsm. */
export const MODULES: Record<string, { base: string; main: string }> = {
  three: { base: "/three/0.180.0/", main: "build/three.module.min.js" },
};

// An import or export statement's specifier, at the start of the file or of a statement, so a comment that shows an
// import (" * import { X } from 'three'") is left alone.
const IMPORT = /(^|[;}\n/])(\s*(?:import\s*|(?:import|export)\b[^;'"]*?\bfrom\s*))(["'])([^"']+)\3/g;

/** `paths`: files in the package to import, its main module when none are named. `read(url)`: a file's text. */
export async function linkModules(name: string, paths: unknown, read: (url: string) => Promise<string>) {
  const lib = Object.hasOwn(MODULES, name) ? MODULES[name] : null;
  if (!lib) throw new Error(`There is no library called ${name}. There is ${Object.keys(MODULES).join(", ")}.`);
  const wanted = Array.isArray(paths) && paths.length ? paths.map(String) : [lib.main];
  for (const path of wanted) if (!/^[\w-]+(?:\/[\w.-]+)*\.js$/.test(path) || path.includes("..")) throw new Error(`${path} isn't a file in ${name}.`);
  const texts: string[] = [];
  const index = new Map<string, number>();
  const visiting = new Set<string>();
  const resolve = (from: string, spec: string) =>
    spec === name
      ? lib.main
      : spec.startsWith(`${name}/addons/`)
        ? `examples/jsm/${spec.slice(name.length + 8)}`
        : /^\.\.?\//.test(spec)
          ? new URL(spec, `https://lib/${from}`).pathname.slice(1)
          : null;
  async function visit(path: string): Promise<number> {
    const known = index.get(path);
    if (known !== undefined) return known;
    if (visiting.has(path)) throw new Error(`${path} imports itself in a circle.`);
    visiting.add(path);
    const text = await read(lib!.base + path);
    const deps = new Map<string, number>();
    for (const [, , , , spec] of text.matchAll(IMPORT)) {
      const to = resolve(path, spec);
      if (!to) throw new Error(`${path} imports ${spec}, which isn't part of ${name}.`);
      if (!deps.has(spec)) deps.set(spec, await visit(to));
    }
    texts.push(text.replace(IMPORT, (_all, start: string, head: string, quote: string, spec: string) => `${start}${head}${quote}@lib:${deps.get(spec)}${quote}`));
    index.set(path, texts.length - 1);
    return texts.length - 1;
  }
  const entries: number[] = [];
  for (const path of wanted) entries.push(await visit(path));
  return { modules: texts, entries };
}
