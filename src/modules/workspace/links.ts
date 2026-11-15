// Links between notes, as Obsidian has them: [[note]], [[folder/note]], [[note#heading]] or [[note|shown as]] in a
// markdown file links it to another, so one subject can be split over small files that point at each other. Pure data,
// no React, so links.check.ts runs it in Node. notes.ts reads the files; NoteGraph.tsx draws what this works out.

export type Note = { path: string; text: string };
/** A file or folder, or a link's target no file answers yet (`missing`: clicking it makes the file). `dir`: a folder. */
export type Node = { id: string; name: string; missing?: boolean; dir?: boolean };
export type Graph = { nodes: Node[]; edges: [from: string, to: string][] };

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

export function linkGraph(notes: Note[]): Graph {
  const paths = notes.map((n) => n.path);
  const nodes: Node[] = notes.map((n) => ({ id: n.path, name: noteName(n.path) }));
  const edges: Graph["edges"] = [];
  const ghosts = new Map<string, Node>();
  for (const n of notes) {
    for (const target of wikiLinks(n.text)) {
      let to = resolve(target, paths, n.path);
      if (!to) {
        to = `?${key(target)}`;
        if (!ghosts.has(to)) ghosts.set(to, { id: to, name: noteName(target), missing: true });
      }
      if (to !== n.path && !edges.some(([a, b]) => a === n.path && b === to)) edges.push([n.path, to]);
    }
  }
  return { nodes: [...nodes, ...ghosts.values()], edges };
}

/**
 * Folders, the files inside them, and the [[links]] between notes. A folder's edge is to each file and folder
 * directly under it. A link that is not that parent-child line is a note pointing at another.
 * ponytail: parents are the path up to the last slash, so an empty folder only appears when it is passed in `dirs`.
 */
export function fileGraph(dirs: string[], files: string[], notes: Note[] = []): Graph {
  const nodes = new Map<string, Node>();
  const edges: Graph["edges"] = [];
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
    if (!edges.some(([a, b]) => a === parent && b === id)) edges.push([parent, id]);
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
  const text = new Map(notes.map((n) => [n.path, n.text]));
  for (const path of files) if (/\.(md|markdown)$/i.test(path)) text.set(path, text.get(path) ?? "");
  const linked = linkGraph([...text].map(([path, body]) => ({ path, text: body })));
  for (const node of linked.nodes) if (!nodes.has(node.id)) nodes.set(node.id, node);
  for (const [a, b] of linked.edges) if (!edges.some(([x, y]) => x === a && y === b)) edges.push([a, b]);
  return { nodes: [...nodes.values()], edges };
}

/** What a note links to, then what links to it: the notes beside it in the graph. */
export function neighbors(id: string, g: Graph): string[] {
  const out = g.edges.filter(([a]) => a === id).map(([, b]) => b);
  const back = g.edges.filter(([, b]) => b === id).map(([a]) => a);
  return [...new Set([...out, ...back])].filter((n) => !n.startsWith("?"));
}

/**
 * Where each node sits: a force layout. Every node pushes every other away, a link pulls its ends together, and a
 * weak pull to the middle keeps lone notes close. Starts from a circle, so the same notes always land the same way.
 * ponytail: O(n²) per step, fine for a few hundred notes; a quadtree (Barnes-Hut) when a vault holds thousands.
 */
export function layout(g: Graph, steps = 300): Map<string, { x: number; y: number }> {
  const n = g.nodes.length;
  const at = g.nodes.map((_, i) => ({ x: Math.cos((2 * Math.PI * i) / n) * 10 * Math.sqrt(n), y: Math.sin((2 * Math.PI * i) / n) * 10 * Math.sqrt(n) }));
  const index = new Map(g.nodes.map((node, i) => [node.id, i]));
  const links = g.edges.map(([a, b]) => [index.get(a)!, index.get(b)!]);
  for (let s = 0; s < steps; s++) {
    const heat = 1 - s / steps;
    const move = at.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = at[i].x - at[j].x || 0.01;
        const dy = at[i].y - at[j].y;
        const d2 = Math.max(dx * dx + dy * dy, 1);
        const f = 900 / d2;
        move[i].x += dx * f;
        move[i].y += dy * f;
        move[j].x -= dx * f;
        move[j].y -= dy * f;
      }
    for (const [i, j] of links) {
      const dx = at[j].x - at[i].x;
      const dy = at[j].y - at[i].y;
      move[i].x += dx * 0.05;
      move[i].y += dy * 0.05;
      move[j].x -= dx * 0.05;
      move[j].y -= dy * 0.05;
    }
    for (let i = 0; i < n; i++) {
      const mx = move[i].x - at[i].x * 0.01;
      const my = move[i].y - at[i].y * 0.01;
      const len = Math.hypot(mx, my);
      const cap = (10 * heat + 0.5) / Math.max(len, 10 * heat + 0.5); // never further than this in one step
      at[i].x += mx * cap;
      at[i].y += my * cap;
    }
  }
  return new Map(g.nodes.map((node, i) => [node.id, at[i]]));
}
