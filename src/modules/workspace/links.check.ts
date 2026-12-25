// Run: node src/modules/workspace/links.check.ts
import assert from "node:assert/strict";
import { arc, communities, coreLayout, describe, fileGraph, graphRoot, hubs, LINGER, linked, linkGraph, neighbors, path, NET, PER_REASONING, plainLinks, relations, resolve, sphereLayout, threads, thoughtNet, thoughtWeb, thoughtTargets, wikiLinks, type ThoughtLike } from "./links.ts";

assert.deepEqual(wikiLinks("See [[Plan]], [[ideas/Sky#Blue|the sky]] and [[Plan]] again."), ["Plan", "ideas/Sky"]);
assert.deepEqual(wikiLinks("`[[not]]`\n```\n[[nor]]\n```\n<!-- see [[self]] -->"), ["self"]); // code isn't linked; a comment is
assert.equal(plainLinks("Read [[guardrails/rules]] and [[self#Files|what I am]]."), "Read rules and what I am.");

const paths = [".arcanus/memory/plan.md", ".arcanus/notes/ideas/sky.md", ".arcanus/sky.md"];
assert.equal(resolve("Plan", paths), ".arcanus/memory/plan.md");
assert.equal(resolve("ideas/Sky", paths), ".arcanus/notes/ideas/sky.md");
assert.equal(resolve("sky.md", paths), ".arcanus/sky.md"); // the nearest of two
assert.equal(resolve("nowhere", paths), null);
assert.equal(resolve("sky", paths, ".arcanus/notes/ideas/plan.md"), ".arcanus/notes/ideas/sky.md"); // the one beside the link wins

const g = linkGraph([
  { path: "a.md", text: "[[b]] and [[c]] and [[a]]" },
  { path: "b.md", text: "back to [[a]]" },
  { path: "lone.md", text: "" },
]);
assert.deepEqual(g.edges, [["a.md", "b.md", "link"], ["a.md", "?c", "link"], ["b.md", "a.md", "link"]]); // a link to itself is no edge
assert.ok(g.nodes.find((n) => n.id === "?c")?.missing);
assert.deepEqual(neighbors("a.md", g), ["b.md"]); // the missing note has no text to read
assert.deepEqual(neighbors("b.md", g), ["a.md"]);

const tree = fileGraph([".arcanus", ".arcanus/memory", ".arcanus/source"], [".arcanus/memory/plan.md", ".arcanus/self.md"], [{ path: ".arcanus/memory/plan.md", text: "see [[self]]" }]);
assert.equal(tree.nodes.find((n) => n.id === ".arcanus")?.dir, true);
assert.equal(tree.nodes.find((n) => n.id === ".arcanus/self.md")?.dir, undefined);
assert.ok(tree.edges.some(([a, b]) => a === ".arcanus" && b === ".arcanus/memory"));
assert.ok(tree.edges.some(([a, b]) => a === ".arcanus/memory" && b === ".arcanus/memory/plan.md"));
assert.ok(tree.edges.some(([a, b]) => a === ".arcanus" && b === ".arcanus/self.md"));
assert.ok(tree.edges.some(([a, b]) => a === ".arcanus/memory/plan.md" && b === ".arcanus/self.md")); // a [[link]], not a folder
assert.equal(tree.nodes.find((n) => n.id === ".arcanus/source")?.dir, true);
const laid = coreLayout(tree);
const rad = (id: string) => {
  const p = laid.get(id)!;
  return Math.hypot(p.x, p.y, p.z);
};
assert.equal(graphRoot(tree), ".arcanus");
assert.deepEqual(laid.get(".arcanus"), { x: 0, y: 0, z: 0 }); // the root folder is the center
assert.equal(laid.size, tree.nodes.length);
assert.ok(rad(".arcanus/memory/plan.md") > rad(".arcanus/memory")); // a file sits further out than the folder that holds it
assert.ok([...laid.values()].every((p) => Math.hypot(p.x, p.y, p.z) <= 1 + 1e-9)); // inside the ball, not pasted on a globe
assert.deepEqual(coreLayout(tree), laid);
assert.equal(graphRoot(g), "a.md"); // a missing note is not the center
assert.deepEqual(coreLayout(g).get("a.md"), { x: 0, y: 0, z: 0 });

const at = sphereLayout(g);
const d = (p: string, q: string) => Math.hypot(at.get(p)!.x - at.get(q)!.x, at.get(p)!.y - at.get(q)!.y, at.get(p)!.z - at.get(q)!.z);
assert.ok([...at.values()].every((p) => Math.abs(Math.hypot(p.x, p.y, p.z) - 1) < 1e-9)); // every node on the sphere
assert.ok(d("a.md", "b.md") < d("b.md", "lone.md")); // linked notes sit closer than unlinked ones
assert.deepEqual(sphereLayout(g), at); // the same notes land the same way
const quarter = arc({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
assert.ok(quarter.length > 2 && quarter.every((p) => Math.abs(Math.hypot(p.x, p.y, p.z) - 1) < 1e-9)); // along the surface, not through it
assert.deepEqual(quarter.at(-1), { x: 0, y: 1, z: 0 });
assert.equal(arc({ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }).length, 2); // straight across: no one great circle

// Code: imports, relative and "@/", a package is not a file, "./x.js" finds x.ts.
const code = fileGraph(["src", "src/lib"], ["src/app.tsx", "src/lib/a.ts", "src/lib/b.ts", "src/lib/index.ts", "src/style.css", "src/base.css"], [
  { path: "src/app.tsx", text: `import React from "react";\nimport { a } from "./lib/a";\nimport "@/lib";\nimport "./style.css";` },
  { path: "src/lib/a.ts", text: `export * from "./b.js";\nconst c = await import("../app");` },
  { path: "src/style.css", text: `@import url("./base.css");` },
]);
const kinds = (k: string) => code.edges.filter(([, , x]) => x === k).map(([a, b]) => `${a}>${b}`);
assert.deepEqual(kinds("import"), ["src/app.tsx>src/lib/a.ts", "src/app.tsx>src/lib/index.ts", "src/app.tsx>src/style.css", "src/lib/a.ts>src/lib/b.ts", "src/lib/a.ts>src/app.tsx", "src/style.css>src/base.css"]);
assert.equal(describe("src/lib/a.ts", code), "Imports: src/lib/b.ts, src/app.tsx\nImported by: src/app.tsx");
assert.deepEqual(relations("src/lib/a.ts", code), [{ said: "Imports", ids: ["src/lib/b.ts", "src/app.tsx"] }, { said: "Imported by", ids: ["src/app.tsx"] }]);
assert.equal(describe("src/lib", code), ""); // a folder is joined by holding, which says nothing new

// Notes: [text](links) are links; a note named in prose and not linked is an inferred mention, once, never to itself.
const vault = linkGraph([
  { path: "n/plan.md", text: "Read [the sky](../ideas/sky.md) and [web](https://x.dev). The Garden matters. `garden` in code doesn't." },
  { path: "ideas/sky.md", text: "About the plan, and the plan again. [[garden]]" },
  { path: "garden.md", text: "<!-- plan --> my own garden" },
]);
assert.deepEqual(vault.edges, [["n/plan.md", "ideas/sky.md", "link"], ["ideas/sky.md", "garden.md", "link"], ["n/plan.md", "garden.md", "mention"]]);
assert.deepEqual(neighbors("garden.md", vault, ["link"]), ["ideas/sky.md"]); // a reply's context follows what is written
// sky names "plan", but plan already links to sky: the pair is joined, no mention is added.

// Clusters: two triangles joined by one edge are two clusters, each named after its hub.
const tri = linkGraph([
  { path: "a.md", text: "[[b]] [[c]] [[x]]" },
  { path: "b.md", text: "[[c]]" },
  { path: "c.md", text: "" },
  { path: "x.md", text: "[[y]] [[z]]" },
  { path: "y.md", text: "[[z]]" },
  { path: "z.md", text: "" },
]);
const group = communities(tri);
assert.equal(group.get("a.md"), group.get("b.md"));
assert.equal(group.get("b.md"), group.get("c.md"));
assert.equal(group.get("x.md"), group.get("z.md"));
assert.notEqual(group.get("a.md"), group.get("x.md"));
assert.equal(group.get("b.md"), "a.md"); // a has the bridge: the most edges
assert.deepEqual(hubs(tri, 2), ["a.md", "x.md"]);

// Path: the shortest way, links before folders.
assert.deepEqual(path(tri, "b.md", "y.md"), ["b.md", "a.md", "x.md", "y.md"]);
assert.deepEqual(path(tree, ".arcanus/self.md", ".arcanus/memory/plan.md"), [".arcanus/self.md", ".arcanus/memory/plan.md"]); // the link, not the folders
assert.deepEqual(path(tree, ".arcanus/source", ".arcanus/memory"), [".arcanus/source", ".arcanus", ".arcanus/memory"]);
assert.deepEqual(path(g, "lone.md", "a.md"), []);


// The Graph of Thought as a web round the files: the newest reasonings, ties to files only while they're needed.
const files = [".arcanus/self.md", ".arcanus/memory/plan.md", ".arcanus/lore.md"];
const t = (id: string, parents: string[], at: number, extra: Partial<ThoughtLike> = {}): ThoughtLike => ({ id, operation: "retrieve", content: id, parents, status: "complete", at, ms: 100, ...extra });
const thoughts: ThoughtLike[] = [
  t("t1", [], 0, { operation: "wake" }),
  t("t2", ["t1"], 10),
  t("t3", [], 1000, { operation: "perceive" }), // a message: a reasoning of its own
  t("t4", ["t3"], 1010, { results: ["plan.md", "memory/plan", "Monday afternoon"], ms: 50 }),
  t("t5", ["t3", "t4"], 1100, { operation: "aggregate", status: "active", results: [".arcanus/self.md"] }),
];
assert.deepEqual(thoughtTargets(["memory/plan", "self.md", "graph-tester", "a b c"], files), [".arcanus/memory/plan.md", ".arcanus/self.md"]);
assert.deepEqual(thoughtTargets(["self.md · 2", "memory/plan.md · name", "web: go to self.md"], files), [".arcanus/self.md", ".arcanus/memory/plan.md"]); // a file search says how many lines it found in each
assert.deepEqual(thoughtTargets(["source/src/app/page.tsx · 3", "source/README.md", "Asia/Tokyo"], [...files, ".arcanus/source"]), [".arcanus/source"]); // a file the graph doesn't draw: the folder it is in
const web = thoughtWeb(thoughts, files, 2000);
assert.deepEqual(web.placed.map((p) => `${p.id}@${p.group}`), ["t3@0", "t4@0", "t5@0", "t1@1", "t2@1"]); // the newest reasoning first
assert.deepEqual(web.placed.filter((p) => p.root).map((p) => p.id), ["t3", "t1"]); // what each reasoning grew from, drawn as a folder is
assert.deepEqual(web.edges, [["t3", "t4"], ["t3", "t5"], ["t4", "t5"], ["t1", "t2"]]);
assert.deepEqual(web.after, [["t2", "t3"]]); // one reasoning's end to the next one's start, so the web is one
assert.deepEqual(web.ties, [{ thought: "t4", node: ".arcanus/memory/plan.md", ends: 1060 + LINGER }, { thought: "t5", node: ".arcanus/self.md", ends: null }]);
// Settled long enough ago, a thought lets go of its files; one still running keeps hold.
assert.deepEqual(thoughtWeb(thoughts, files, 1060 + LINGER + 1).ties.map((x) => x.thought), ["t5"]);
assert.equal(thoughtWeb(Array.from({ length: 30 }, (_, i) => t(`m${i}`, i ? [`m${i - 1}`] : [], i)), files, 0).placed.length, PER_REASONING);
// One picked in the list may be older than the newest reasonings: its reasoning joins the web, whole, so there is something to turn to.
const long = [...Array.from({ length: 30 }, (_, i) => t(`o${i}`, i ? [`o${i - 1}`] : [], i)), t("a", [], 1000), t("b", [], 2000), t("c", [], 3000)];
assert.deepEqual(thoughtWeb(long, files, 0).placed.map((p) => p.id), ["c", "b", "a"]);
assert.deepEqual(thoughtWeb(long, files, 0, "b").placed.map((p) => p.id), ["c", "b", "a"]);
const joined = thoughtWeb(long, files, 0, "o2");
assert.equal(joined.placed.length, 33);
assert.ok(joined.placed.some((p) => p.id === "o2" && p.group === 3));
// The web sits on a shell outside the files' ball, a thought by its parent, and new thoughts move none of the others.
const net = thoughtNet(web.placed, web.edges);
assert.equal(net.size, 5);
for (const p of net.values()) assert.ok(Math.abs(Math.hypot(p.x, p.y, p.z) - NET) <= 0.08, "on the shell");
const gap = (a: string, b: string) => Math.hypot(net.get(a)!.x - net.get(b)!.x, net.get(a)!.y - net.get(b)!.y, net.get(a)!.z - net.get(b)!.z);
for (const [a, b] of [["t3", "t4"], ["t3", "t5"], ["t1", "t2"]]) assert.ok(gap(a, b) > 0.1 && gap(a, b) < 0.95, `${b} by ${a}: ${gap(a, b)}`);
const more = thoughtWeb([...thoughts, t("t6", ["t5"], 1200)], files, 2000);
const grown = thoughtNet(more.placed, more.edges);
for (const [id, p] of net) assert.deepEqual(grown.get(id), p, `${id} stayed`);
// Faint threads to each thought's nearest make the web one piece: once each, never doubling a line already there.
const real = [...web.edges, ...web.after];
const pair = ([a, b]: [string, string]) => [a, b].sort().join(">");
const mesh = threads(net, real);
assert.equal(new Set(mesh.map(pair)).size, mesh.length);
assert.ok(mesh.every((e) => !real.map(pair).includes(pair(e))));
for (const id of net.keys()) assert.ok([...real, ...mesh].filter((e) => e.includes(id)).length >= 2, `${id} is woven in`);

// A link on a note's card goes to the node the graph drew for it.
const notesGraph = linkGraph([{ path: "a/one.md", text: "[[two]] [[Not Yet#part]]" }, { path: "a/two.md", text: "" }, { path: "two.md", text: "" }]);
assert.deepEqual(["two", "Not Yet#part"].map((t) => linked(t, "a/one.md", notesGraph)), ["a/two.md", "?not yet"]);
assert.ok(notesGraph.nodes.some((n) => n.id === "?not yet"));

console.log("links ok");
