// Run: node src/modules/workspace/links.check.ts
import assert from "node:assert/strict";
import { arc, communities, coreLayout, describe, fileGraph, graphRoot, hubs, linkGraph, neighbors, path, plainLinks, resolve, sphereLayout, wikiLinks } from "./links.ts";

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

console.log("links ok");
