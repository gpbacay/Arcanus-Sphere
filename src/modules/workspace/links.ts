// Arcanus's knowledge graph, worked out from the files themselves with no model: every edge is read from what a file
// says, so the same files always give the same graph. Notes link as Obsidian has them ([[note]], [[folder/note]],
// [[note#heading]], [[note|shown as]]) and with markdown's [text](path); code imports other code; a note that names
// another without linking it is an inferred mention. Over those edges: clusters (communities), the hubs most edges run
// through, and the shortest path between two files. Pure data, no React, so links.check.ts runs it in Node. notes.ts
// reads the files; NoteGraph.tsx draws coreLayout (a sphere around the root) and the thoughts' web round it; a reply reads describe() for the file in front.

export type Note = { path: string; text: string };
/** A file or folder, or a link's target no file answers yet (`missing`: clicking it makes the file). `dir`: a folder. */
export type Node = { id: string; name: string; missing?: boolean; dir?: boolean };
/** folder: holds the file. link and import: written in the file. mention: inferred, a note names another. */
export type Kind = "folder" | "link" | "import" | "mention";
export type Edge = [from: string, to: string, kind: Kind];
export type Graph = { nodes: Node[]; edges: Edge[] };

const WIKI = /\[\[([^\]|#\n]*)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g;

/**
 * The targets a note links to, in order, once each. Links inside code are not links. Links inside an HTML comment
 * are: the model never reads comments, so a link there shapes the graph (and what a reply's context follows) without
 * costing the prompt a word.
 */
export function wikiLinks(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```|`[^`\n]*`/g, "");
  return [...new Set([...prose.matchAll(WIKI)].map((m) => m[1].trim()).filter(Boolean))];
}

/** A note as the model reads it: [[target|shown]] is "shown", [[target]] is "target". */
export const plainLinks = (text: string) => text.replace(/\[\[([^\]|\n]*?)(?:#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g, (_, target: string, shown?: string) => (shown ?? target.split("/").pop() ?? target).trim());

const key = (path: string) => path.toLowerCase().replace(/\.(md|markdown)$/, "");
export const noteName = (path: string) => (path.split("/").pop() ?? path).replace(/\.(md|markdown)$/i, "");
const shared = (a: string, b: string) => a.split("/").findIndex((part, i) => part !== b.split("/")[i]);

/** The file a link in `from` means, or null. As Obsidian: the path itself, else a file whose path ends with it,
 *  the one nearest `from` first (in the same folder, then the most folders in common), then the shortest. */
export function resolve(target: string, paths: string[], from = ""): string | null {
  const want = key(target.replace(/#.*$/, "").trim());
  if (!want) return null;
  const hits = paths.filter((p) => key(p) === want || key(p).endsWith(`/${want}`));
  const near = (p: string) => (shared(p, from) < 0 ? 99 : shared(p, from));
  return hits.sort((a, b) => near(b) - near(a) || a.length - b.length)[0] ?? null;
}

const MD = /\.(md|markdown)$/i;
const CODE_ONLY = /```[\s\S]*?```|`[^`\n]*`/g;
/** [text](target): a markdown link. Not a web address, a mail link or a jump within the note. */
const MD_LINK = /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const FAR = /^[a-z][\w+.-]*:|^#|^\/\//i;
/** Where code points at another file: import/export … from, import(), require(), CSS @import, an HTML src or href. */
const IMPORT = /(?:\bfrom|\bimport|\brequire\s*\(|@import(?:\s+url\()?|\b(?:src|href)\s*=)\s*\(?\s*["']([^"'\n]+)["']/g;
const TRIES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css", ".json", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"];

/** `rel` from the folder `dir`, with . and .. worked out. A rel starting with / is from the top. */
function join(dir: string, rel: string): string {
  const out = rel.startsWith("/") || !dir ? [] : dir.split("/");
  for (const part of rel.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}
const folderOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), 0));
const first = (base: string, tries: string[], files: Set<string>) => tries.map((t) => base + t).find((p) => files.has(p)) ?? null;

/** The files a markdown note's [text](links) point at, among `files`. */
export function mdLinks(path: string, text: string, files: Set<string>): string[] {
  const found = [...text.replace(CODE_ONLY, "").matchAll(MD_LINK)].map((m) => m[1]).filter((t) => !FAR.test(t));
  return found.map((t) => first(join(folderOf(path), t.split("#")[0].replace(/%20/g, " ")), ["", ".md"], files)).filter((p): p is string => !!p);
}

/**
 * The files a code file imports, among `files`: relative specifiers, and "@/" as a Next.js project's src/. A package
 * ("react") is not a file here. "./a.js" also finds a.ts, as TypeScript's own imports write it.
 * ponytail: the web stack's syntax only, by pattern, not a parser; add a language's import line when a vault holds it.
 */
export function imports(path: string, text: string, files: Set<string>): string[] {
  const out: string[] = [];
  for (const [, spec] of text.matchAll(IMPORT)) {
    const clean = spec.split(/[?#]/)[0];
    const base = clean.startsWith("@/") ? `src/${clean.slice(2)}` : clean.startsWith(".") ? join(folderOf(path), clean) : "";
    const hit = base && (first(base, TRIES, files) ?? first(base.replace(/\.js$/, ""), TRIES, files));
    if (hit && hit !== path) out.push(hit);
  }
  return [...new Set(out)];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Notes that name another note in their prose without linking it: links a reader would make, inferred, so they are
 * drawn fainter and a reply's context does not follow them. A name shorter than four letters is too common to count.
 */
function mentions(notes: Note[], add: (from: string, to: string, kind: Kind) => void) {
  const md = notes.filter((n) => MD.test(n.path));
  const names = [...new Set(md.map((n) => noteName(n.path).toLowerCase()).filter((n) => n.length >= 4))].sort((a, b) => b.length - a.length);
  if (!names.length) return;
  const word = new RegExp(`(?<![\\w-])(${names.map(escape).join("|")})(?![\\w-])`, "gi");
  const paths = md.map((n) => n.path);
  for (const n of md) {
    const prose = n.text.replace(CODE_ONLY, "").replace(/<!--[\s\S]*?-->/g, "").replace(WIKI, "").replace(/\[[^\]]*\]\([^)]*\)/g, "");
    for (const [, name] of prose.matchAll(word)) {
      const to = resolve(name, paths, n.path);
      if (to && to !== n.path) add(n.path, to, "mention");
    }
  }
}

/**
 * Every edge between these files: a note's [[links]] (a link no file answers is a missing note) and [text](links),
 * code's imports, then the notes one names without a link. `files` is every path a link may land on.
 */
export function linkGraph(notes: Note[], files: string[] = notes.map((n) => n.path)): Graph {
  const all = new Set(files);
  const notePaths = notes.filter((n) => MD.test(n.path)).map((n) => n.path);
  const nodes = new Map<string, Node>(notes.map((n) => [n.path, { id: n.path, name: noteName(n.path) }]));
  const edges: Edge[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, kind: Kind) => {
    // An inferred mention adds nothing where the two are already joined.
    if (from === to || seen.has(`${from}>${to}`) || (kind === "mention" && seen.has(`${to}>${from}`))) return;
    seen.add(`${from}>${to}`);
    edges.push([from, to, kind]);
  };
  for (const n of notes) {
    if (!MD.test(n.path)) {
      for (const to of imports(n.path, n.text, all)) add(n.path, to, "import");
      continue;
    }
    for (const target of wikiLinks(n.text)) {
      let to = resolve(target, notePaths, n.path);
      if (!to) {
        to = `?${key(target)}`;
        if (!nodes.has(to)) nodes.set(to, { id: to, name: noteName(target), missing: true });
      }
      add(n.path, to, "link");
    }
    for (const to of mdLinks(n.path, n.text, all)) add(n.path, to, "link");
  }
  mentions(notes, add);
  for (const [, to] of edges) if (!nodes.has(to)) nodes.set(to, { id: to, name: to.split("/").pop() ?? to });
  return { nodes: [...nodes.values()], edges };
}

/** The node a [[link]] in the note `from` leads to, by the same rule: the note it means, else the one not written yet. */
export const linked = (target: string, from: string, g: Graph) =>
  resolve(target, g.nodes.map((n) => n.id).filter((id) => MD.test(id)), from) ?? `?${key(target.replace(/#.*$/, "").trim())}`;

/**
 * Folders, the files inside them, and the edges between files (linkGraph). A folder's edge is to each file and folder
 * directly under it. `texts` are the files read: notes for their links, code for its imports.
 * ponytail: parents are the path up to the last slash, so an empty folder only appears when it is passed in `dirs`.
 */
export function fileGraph(dirs: string[], files: string[], texts: Note[] = []): Graph {
  const nodes = new Map<string, Node>();
  const edges: Edge[] = [];
  const put = (id: string, dir = false) => {
    const prev = nodes.get(id);
    if (!prev) nodes.set(id, { id, name: id.split("/").pop() || id, ...(dir ? { dir: true } : {}) });
    else if (dir) prev.dir = true;
  };
  const hang = (id: string) => {
    const i = id.lastIndexOf("/");
    if (i <= 0) return;
    const parent = id.slice(0, i);
    put(parent, true);
    if (!edges.some(([a, b]) => a === parent && b === id)) edges.push([parent, id, "folder"]);
  };
  for (const dir of dirs) {
    put(dir, true);
    hang(dir);
  }
  for (const file of files) {
    put(file);
    hang(file);
  }
  // A [[link]] resolves against every markdown file in the tree, not only the notes whose text we were given.
  const text = new Map(texts.map((n) => [n.path, n.text]));
  for (const path of files) if (MD.test(path)) text.set(path, text.get(path) ?? "");
  const linked = linkGraph([...text].map(([path, body]) => ({ path, text: body })), [...new Set([...files, ...text.keys()])]);
  for (const node of linked.nodes) if (!nodes.has(node.id)) nodes.set(node.id, node);
  return { nodes: [...nodes.values()], edges: [...edges, ...linked.edges] };
}

/** What a node points at, then what points at it: the nodes beside it in the graph, along `kinds` (every kind when unset). */
export function neighbors(id: string, g: Graph, kinds?: Kind[]): string[] {
  const along = kinds ? g.edges.filter(([, , k]) => kinds.includes(k)) : g.edges;
  const out = along.filter(([a]) => a === id).map(([, b]) => b);
  const back = along.filter(([, b]) => b === id).map(([a]) => a);
  return [...new Set([...out, ...back])].filter((n) => !n.startsWith("?"));
}

/** How much each kind of edge binds two nodes into one cluster: what is written more than what is inferred or filed. */
const WEIGHT: Record<Kind, number> = { link: 1, import: 1, mention: 0.5, folder: 0.5 };

/**
 * The clusters: groups of nodes joined more among themselves than to the rest (modularity, as Louvain's first phase
 * finds it: each node moves to the neighbors' group it gains most from, until none moves). Each node maps to its
 * cluster's hub, the member with the most edges, so a cluster is named after what it turns around. Same graph, same clusters.
 * ponytail: one level, no aggregation, so a big vault splits into more, smaller clusters than full Louvain or Leiden would give.
 */
export function communities(g: Graph): Map<string, string> {
  const ids = g.nodes.map((n) => n.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const adj: [number, number][][] = ids.map(() => []);
  for (const [a, b, kind] of g.edges) {
    const [i, j] = [index.get(a), index.get(b)];
    if (i === undefined || j === undefined || i === j) continue;
    adj[i].push([j, WEIGHT[kind]]);
    adj[j].push([i, WEIGHT[kind]]);
  }
  const k = adj.map((list) => list.reduce((s, [, w]) => s + w, 0));
  const m2 = k.reduce((s, x) => s + x, 0) || 1;
  const group = ids.map((_, i) => i);
  const tot = [...k];
  for (let round = 0, moved = true; moved && round < 30; round++) {
    moved = false;
    for (let i = 0; i < ids.length; i++) {
      if (!k[i]) continue;
      const from = group[i];
      const toGroup = new Map<number, number>();
      for (const [j, w] of adj[i]) toGroup.set(group[j], (toGroup.get(group[j]) ?? 0) + w);
      tot[from] -= k[i];
      let best = from;
      let gain = (toGroup.get(from) ?? 0) - (tot[from] * k[i]) / m2;
      for (const [c, w] of toGroup) {
        const g2 = w - (tot[c] * k[i]) / m2;
        if (g2 > gain + 1e-9) [best, gain] = [c, g2];
      }
      tot[best] += k[i];
      group[i] = best;
      if (best !== from) moved = true;
    }
  }
  const hub = new Map<number, number>();
  for (let i = 0; i < ids.length; i++) {
    const h = hub.get(group[i]);
    if (h === undefined || k[i] > k[h]) hub.set(group[i], i);
  }
  return new Map(ids.map((id, i) => [id, ids[hub.get(group[i])!]]));
}

/** The `n` nodes the most links, imports and mentions run through: what the rest of the files turn around. Folders don't count. */
export function hubs(g: Graph, n = 3): string[] {
  const d = new Map<string, number>();
  for (const [a, b, kind] of g.edges) if (kind !== "folder") for (const id of [a, b]) d.set(id, (d.get(id) ?? 0) + 1);
  return [...d].filter(([id]) => !id.startsWith("?")).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, n).map(([id]) => id);
}

/** The shortest way from one node to another, both ends included, either way along an edge: through links, imports and mentions when they reach, else through folders too. [] when nothing joins them. */
export function path(g: Graph, from: string, to: string): string[] {
  const walk = (edges: Edge[]) => {
    const next = new Map<string, string[]>();
    for (const [a, b] of edges) {
      next.set(a, [...(next.get(a) ?? []), b]);
      next.set(b, [...(next.get(b) ?? []), a]);
    }
    const prev = new Map<string, string>([[from, from]]);
    for (const queue = [from]; queue.length; ) {
      const at = queue.shift()!;
      if (at === to) break;
      for (const n of next.get(at) ?? []) {
        if (prev.has(n)) continue;
        prev.set(n, at);
        queue.push(n);
      }
    }
    if (!prev.has(to)) return [];
    const out = [to];
    while (out[0] !== from) out.unshift(prev.get(out[0])!);
    return out;
  };
  if (from === to) return [from];
  const content = walk(g.edges.filter(([, , k]) => k !== "folder"));
  return content.length ? content : walk(g.edges);
}

const SAID: Record<Exclude<Kind, "folder">, [out: string, back: string]> = {
  import: ["Imports", "Imported by"],
  link: ["Links to", "Linked from"],
  mention: ["Names", "Named in"],
};

/** What a file joins and how, each way a group of its own. Not the folder it is in, nor what a folder holds. */
export const relations = (id: string, g: Graph): { said: string; ids: string[] }[] =>
  (Object.keys(SAID) as (keyof typeof SAID)[])
    .flatMap((kind) => [
      { said: SAID[kind][0], ids: g.edges.filter(([a, , k]) => a === id && k === kind).map(([, b]) => b) },
      { said: SAID[kind][1], ids: g.edges.filter(([, b, k]) => b === id && k === kind).map(([a]) => a) },
    ])
    .filter((r) => r.ids.length);

/** Where a file sits among the others, in a few lines a model reads in place of the files themselves. "" when nothing joins it. */
export function describe(id: string, g: Graph, most = 12): string {
  const shown = (ids: string[]) => {
    const names = ids.map((p) => (p.startsWith("?") ? `${p.slice(1)} (not written yet)` : p));
    return names.length > most ? `${names.slice(0, most).join(", ")} and ${names.length - most} more` : names.join(", ");
  };
  return relations(id, g).map(({ said, ids }) => `${said}: ${shown(ids)}`).join("\n");
}

export type Point = { x: number; y: number; z: number };

const PHI = Math.PI * (3 - Math.sqrt(5));

const unit = (x: number, y: number, z: number): Point => {
  const l = Math.hypot(x, y, z) || 1;
  return { x: x / l, y: y / l, z: z / l };
};

/** Two axes perpendicular to `d`, so a child can sit in a cone around its parent. */
function frame(d: Point): [Point, Point] {
  const up = Math.abs(d.y) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const bx = unit(up.y * d.z - up.z * d.y, up.z * d.x - up.x * d.z, up.x * d.y - up.y * d.x);
  const by = unit(d.y * bx.z - d.z * bx.y, d.z * bx.x - d.x * bx.z, d.x * bx.y - d.y * bx.x);
  return [bx, by];
}

/** Even directions over a whole sphere. `n` of 1 points forward. */
function fib(i: number, n: number): Point {
  if (n <= 1) return { x: 0, y: 0, z: 1 };
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const t = PHI * i;
  return { x: Math.cos(t) * r, y, z: Math.sin(t) * r };
}

/** Direction `i` of `n`, inside a cone of `cone` radians around `d`. */
function coneDir(d: Point, i: number, n: number, cone: number): Point {
  const polar = n <= 1 ? 0 : cone * Math.sqrt((i + 0.5) / n);
  const az = PHI * i;
  const lx = Math.sin(polar) * Math.cos(az);
  const ly = Math.sin(polar) * Math.sin(az);
  const lz = Math.cos(polar);
  const [bx, by] = frame(d);
  return unit(bx.x * lx + by.x * ly + d.x * lz, bx.y * lx + by.y * ly + d.y * lz, bx.z * lx + by.z * ly + d.z * lz);
}

function hashAngle(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (((h >>> 0) % 10000) / 10000) * Math.PI * 2;
}

/**
 * The folder the sphere turns around. The unparented directory nearest the top of the tree.
 * A graph with no folders uses the first real file, so a missing note is never the center.
 */
export function graphRoot(g: Graph): string {
  const child = new Set(g.edges.filter(([, , k]) => k === "folder").map(([, b]) => b));
  const loose = g.nodes.filter((n) => !child.has(n.id));
  const before = (a: Node, b: Node) => {
    if (!!a.dir !== !!b.dir) return a.dir ? -1 : 1;
    const am = a.missing || a.id.startsWith("?") ? 1 : 0;
    const bm = b.missing || b.id.startsWith("?") ? 1 : 0;
    if (am !== bm) return am - bm;
    const as = a.id.split("/").length - b.id.split("/").length;
    if (as) return as;
    if (a.id.length !== b.id.length) return a.id.length - b.id.length;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
  loose.sort(before);
  return loose[0]?.id ?? "";
}

/**
 * Where each node sits: the root at the origin, each folder's children further out along a branch,
 * the whole tree inside a ball of radius 1. The same files always land the same way.
 * A node nothing holds (a missing note) sits just outside the file that names it.
 * ponytail: one walk of the folder tree. A force layout if a vault needs clusters tighter than the tree.
 */
export function coreLayout(g: Graph): Map<string, Point> {
  const at = new Map<string, Point>();
  const root = graphRoot(g);
  if (!root) return at;
  const kids = new Map<string, string[]>();
  for (const [a, b, k] of g.edges) {
    if (k !== "folder" || a === b) continue;
    const list = kids.get(a) ?? [];
    if (!list.includes(b)) list.push(b);
    kids.set(a, list);
  }
  for (const list of kids.values()) list.sort();
  const held = new Set(g.edges.filter(([, , k]) => k === "folder").map(([, b]) => b));
  const rootKids = [...(kids.get(root) ?? [])];
  // A file with no folder above it branches from the root. A missing note does not: it sits by the file that names it.
  for (const n of g.nodes) if (n.id !== root && !held.has(n.id) && !n.missing && !n.id.startsWith("?") && !rootKids.includes(n.id)) rootKids.push(n.id);
  rootKids.sort();
  kids.set(root, rootKids);

  const depth = new Map<string, number>([[root, 0]]);
  const queue = [root];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const d = depth.get(id)!;
    for (const k of kids.get(id) ?? []) {
      if (depth.has(k)) continue;
      depth.set(k, d + 1);
      queue.push(k);
    }
  }
  let max = 1;
  for (const d of depth.values()) if (d > max) max = d;

  const dir = new Map<string, Point>([[root, { x: 0, y: 0, z: 1 }]]);
  at.set(root, { x: 0, y: 0, z: 0 });
  const place = (id: string) => {
    const list = (kids.get(id) ?? []).filter((k) => !at.has(k) && depth.get(k) === (depth.get(id) ?? 0) + 1);
    const n = list.length;
    const parent = dir.get(id)!;
    list.forEach((k, i) => {
      const d = id === root ? fib(i, n) : coneDir(parent, i, n, Math.min(1.15, 0.34 + 0.14 * Math.sqrt(n)));
      dir.set(k, d);
      const shell = (depth.get(k) ?? 1) / max;
      const wobble = (((i * 17) % 5) - 2) * 0.012;
      const r = Math.min(1, Math.max(0.32, 0.22 + 0.78 * Math.pow(shell, 0.72) + wobble));
      at.set(k, { x: d.x * r, y: d.y * r, z: d.z * r });
      place(k);
    });
  };
  place(root);

  for (const id of g.nodes.map((n) => n.id).filter((id) => !at.has(id)).sort()) {
    const host = g.edges.find(([a, b]) => (a === id && at.has(b)) || (b === id && at.has(a)));
    const hid = host ? (at.has(host[0]) ? host[0] : host[1]) : root;
    const h = at.get(hid) ?? { x: 0, y: 0, z: 0 };
    const len = Math.hypot(h.x, h.y, h.z);
    const out = len < 1e-6 ? { x: 0, y: 0, z: 1 } : { x: h.x / len, y: h.y / len, z: h.z / len };
    const [bx, by] = frame(out);
    const ang = hashAngle(id);
    const p = {
      x: h.x + out.x * 0.22 + (bx.x * Math.cos(ang) + by.x * Math.sin(ang)) * 0.14,
      y: h.y + out.y * 0.22 + (bx.y * Math.cos(ang) + by.y * Math.sin(ang)) * 0.14,
      z: h.z + out.z * 0.22 + (bx.z * Math.cos(ang) + by.z * Math.sin(ang)) * 0.14,
    };
    const r = Math.hypot(p.x, p.y, p.z) || 1;
    const cap = Math.min(1, Math.max(r, 0.28));
    at.set(id, { x: (p.x / r) * cap, y: (p.y / r) * cap, z: (p.z / r) * cap });
  }
  return at;
}

/**
 * Where each node sits: on a sphere of radius 1. A force layout bound to its surface: every node pushes every other
 * away, an edge pulls its ends together, and each step puts every node back on the sphere. So files that hang together
 * gather into a region of one globe and the rest spread over it. Starts from a Fibonacci sphere (an even spread), so
 * the same files always land the same way.
 * ponytail: O(n²) per step, fine for a few hundred nodes; a Barnes-Hut octree when a vault holds thousands.
 */
export function sphereLayout(g: Graph, steps = 120): Map<string, Point> {
  const n = g.nodes.length;
  const p = new Float64Array(n * 3);
  const turn = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    p.set([Math.cos(turn * i) * r, y, Math.sin(turn * i) * r], i * 3);
  }
  const index = new Map(g.nodes.map((node, i) => [node.id, i]));
  const links = g.edges.map(([a, b, kind]) => [index.get(a), index.get(b), WEIGHT[kind]]).filter((l): l is [number, number, number] => l[0] !== undefined && l[1] !== undefined);
  const spacing = Math.sqrt((4 * Math.PI) / Math.max(n, 1)); // between neighbours in an even spread
  const PUSH = 0.04 * spacing * spacing; // tuned on Arcanus's own src: an even globe, clusters still 2.4x tighter than the rest
  const PULL = 0.04;
  const move = new Float64Array(n * 3);
  for (let s = 0; s < steps; s++) {
    const heat = 1 - s / steps;
    move.fill(0);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = p[i * 3] - p[j * 3];
        const dy = p[i * 3 + 1] - p[j * 3 + 1];
        const dz = p[i * 3 + 2] - p[j * 3 + 2];
        const f = PUSH / Math.max(dx * dx + dy * dy + dz * dz, 1e-6);
        move[i * 3] += dx * f;
        move[i * 3 + 1] += dy * f;
        move[i * 3 + 2] += dz * f;
        move[j * 3] -= dx * f;
        move[j * 3 + 1] -= dy * f;
        move[j * 3 + 2] -= dz * f;
      }
    for (const [i, j, w] of links)
      for (let c = 0; c < 3; c++) {
        const d = (p[j * 3 + c] - p[i * 3 + c]) * PULL * w;
        move[i * 3 + c] += d;
        move[j * 3 + c] -= d;
      }
    const cap = spacing * (0.5 * heat + 0.02); // never further than this in one step
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
      // Only the move along the surface counts: what points out of the sphere or into it is dropped.
      const out = move[i * 3] * x + move[i * 3 + 1] * y + move[i * 3 + 2] * z;
      let [mx, my, mz] = [move[i * 3] - out * x, move[i * 3 + 1] - out * y, move[i * 3 + 2] - out * z];
      const len = Math.hypot(mx, my, mz);
      if (len > cap) [mx, my, mz] = [(mx * cap) / len, (my * cap) / len, (mz * cap) / len];
      const [nx, ny, nz] = [x + mx, y + my, z + mz];
      const r = Math.hypot(nx, ny, nz) || 1;
      p.set([nx / r, ny / r, nz / r], i * 3);
    }
  }
  return new Map(g.nodes.map((node, i) => [node.id, { x: p[i * 3], y: p[i * 3 + 1], z: p[i * 3 + 2] }]));
}

/** The way from a to b along the sphere (a great-circle arc), as points at most `step` radians apart, both ends in. Two points straight across have no one way: a straight line. */
export function arc(a: Point, b: Point, step = 0.08): Point[] {
  const angle = Math.acos(Math.min(1, Math.max(-1, a.x * b.x + a.y * b.y + a.z * b.z)));
  const s = Math.sin(angle);
  if (angle < 1e-6 || s < 1e-3) return [a, b];
  const k = Math.max(1, Math.ceil(angle / step));
  return Array.from({ length: k + 1 }, (_, i) => {
    const [wa, wb] = [Math.sin((1 - i / k) * angle) / s, Math.sin((i / k) * angle) / s];
    return { x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb, z: a.z * wa + b.z * wb };
  });
}


// ------------------------------------------------------------------ the Graph of Thought, a web round the files

/** A thought of the Graph of Thought, as much of one as the web reads (modules/mind's Thought). */
export type ThoughtLike = { id: string; operation: string; content: string; parents: string[]; status: "active" | "complete" | "failed"; at: number; ms?: number; results?: string[] };
/** A thought in the web: `group` is its reasoning, 0 the newest; `root`: the one that reasoning grew from. */
export type Placed = { id: string; group: number; root: boolean; operation: string; content: string; status: ThoughtLike["status"] };
/** A thought reaching for a file. `ends`: when it lets go (ms since epoch); null while the thought is still running. */
export type Tie = { thought: string; node: string; ends: number | null };
/** `edges`: parent to child within a reasoning. `after`: an earlier reasoning's last thought to the next one's first. */
export type Web = { placed: Placed[]; edges: [string, string][]; after: [string, string][]; ties: Tie[] };

export const REASONINGS = 3; // the reasonings shown, the newest first
export const PER_REASONING = 24; // the latest thoughts of each
export const LINGER = 8_000; // how long a settled thought keeps hold of the files it read

/** The files a thought's results name, among the graph's nodes: a path, or its end ("self.md", "memory/plan"), with or
 *  without what a file search says after it ("self.md · 2"). A file the graph doesn't draw (one of the source's) names the
 *  nearest folder of it that is drawn. */
export function thoughtTargets(results: string[] = [], ids: string[]): string[] {
  const found = results.flatMap((r) => {
    let want = r.split(" · ")[0].trim().replace(/^\/+/, "");
    if (/\s/.test(want)) return [];
    for (; want.length >= 3; want = want.slice(0, Math.max(0, want.lastIndexOf("/")))) {
      const hit = ids.find((id) => id === want) ?? ids.find((id) => id.endsWith(`/${want}`) || id.endsWith(`/${want}.md`));
      if (hit) return [hit];
    }
    return [];
  });
  return [...new Set(found)];
}

/**
 * The Graph of Thought as the web round the files: the newest reasonings (each a root thought, a message or a wake, and
 * all that grew from it), their thoughts joined by parent, and one reasoning to the next in the order they came. A
 * thought reaches for the files its results name while it runs, and lets go LINGER after it settles: so the web
 * connects to the files only while the thinking needs them. The reasoning of `picked` is in it however old it is.
 */
export function thoughtWeb(thoughts: ThoughtLike[], ids: string[], now: number, picked = ""): Web {
  const root = new Map<string, string>();
  const groups = new Map<string, ThoughtLike[]>();
  for (const t of thoughts) {
    const up = t.parents.find((p) => root.has(p));
    const r = up ? root.get(up)! : t.id;
    root.set(t.id, r);
    groups.set(r, [...(groups.get(r) ?? []), t]);
  }
  const last = (list: ThoughtLike[]) => Math.max(...list.map((t) => t.at + (t.ms ?? 0)));
  const kept = groups.get(root.get(picked) ?? "");
  const recent = [...groups.values()]
    .sort((a, b) => last(b) - last(a))
    .filter((list, i) => i < REASONINGS || list === kept)
    .map((list) => (list === kept ? list : list.slice(-PER_REASONING)));
  const placed: Placed[] = recent.flatMap((list, group) => list.map((t) => ({ id: t.id, group, root: root.get(t.id) === t.id, operation: t.operation, content: t.content, status: t.status })));
  const group = new Map(placed.map((p) => [p.id, p.group]));
  const by = new Map(thoughts.map((t) => [t.id, t]));
  const edges = placed.flatMap((p) => by.get(p.id)!.parents.filter((q) => group.get(q) === p.group).map((q): [string, string] => [q, p.id]));
  const after = recent.slice(1).map((older, i): [string, string] => [older[older.length - 1].id, recent[i][0].id]);
  const ties: Tie[] = placed.flatMap((p) => {
    const t = by.get(p.id)!;
    const ends = t.status === "active" ? null : t.at + (t.ms ?? 0) + LINGER;
    if (ends !== null && ends <= now) return [];
    return thoughtTargets(t.results, ids).map((node) => ({ thought: t.id, node, ends }));
  });
  return { placed, edges, after, ties };
}

/** The shell the thoughts sit on, outside the files' ball (radius 1). */
export const NET = 1.34;

/**
 * Where each thought sits on that shell. One with no parent takes a direction of its own; one with a parent sits a
 * short step from it, so a reasoning grows as a branching web. A place depends only on the ids above it, so the
 * thoughts already there never move when new ones come.
 */
export function thoughtNet(placed: Placed[], edges: [string, string][]): Map<string, Point> {
  const parent = new Map<string, string>();
  for (const [a, b] of edges) if (!parent.has(b)) parent.set(b, a);
  const toward = new Map<string, Point>();
  const at = new Map<string, Point>();
  for (const p of placed) {
    const turn = hashAngle(p.id);
    const other = hashAngle(`${p.id}~`) / (Math.PI * 2); // 0 to 1, unrelated to `turn`
    const up = toward.get(parent.get(p.id) ?? "");
    let d: Point;
    if (up) {
      const [bx, by] = frame(up);
      const [c, s, step] = [Math.cos(turn), Math.sin(turn), 0.25 + 0.3 * other];
      d = unit(up.x + (bx.x * c + by.x * s) * step, up.y + (bx.y * c + by.y * s) * step, up.z + (bx.z * c + by.z * s) * step);
    } else {
      const y = other * 1.4 - 0.7; // away from the poles, where the turning would hardly move it
      const r = Math.sqrt(1 - y * y);
      d = { x: Math.cos(turn) * r, y, z: Math.sin(turn) * r };
    }
    toward.set(p.id, d);
    const radius = NET + 0.14 * (other - 0.5);
    at.set(p.id, { x: d.x * radius, y: d.y * radius, z: d.z * radius });
  }
  return at;
}

/** Faint threads from each thought to its nearest others, where no line joins them already, so the web is one piece.
 *  They say nearness and nothing more; what grew from what is the edges. */
export function threads(at: Map<string, Point>, joined: [string, string][], most = 2): [string, string][] {
  const pair = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const seen = new Set(joined.map(([a, b]) => pair(a, b)));
  const out: [string, string][] = [];
  const all = [...at];
  for (const [a, p] of all) {
    const far = (q: Point) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
    for (const [b] of all.filter(([b]) => b !== a).sort((x, y) => far(x[1]) - far(y[1])).slice(0, most)) {
      if (seen.has(pair(a, b))) continue;
      seen.add(pair(a, b));
      out.push([a, b]);
    }
  }
  return out;
}
