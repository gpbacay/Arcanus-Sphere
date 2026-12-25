// Run: node src/modules/studio/studio.check.ts   (Node 22.18+ strips the types)
// Everything Arcanus can build by itself, built: each a closed solid of the size asked for, read back from the files it is
// saved as, and drawn. The kernel is the real one, the same WebAssembly the app runs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
// eslint-disable-next-line no-restricted-imports -- Node can't resolve "@/"; motion.ts is pure
import { clipOf } from "../../shared/motion.ts";
import { blueprint, look, planSheet, writeDxf, writeSvg } from "./drawing.ts";
import { boxOf, clipsIn, gather, joinGlbs, openGlb, quaternion, readMesh, standGlb, writeGlb, writeStl } from "./files.ts";
import { floorArea, layout, planOf, planParts, roomsIn } from "./floor.ts";
import { type Font, kernel } from "./kernel.ts";
import { restingOn, stand } from "./place.ts";
import { build, recipeOf, RECIPES, settle } from "./recipes.ts";
import { newId, type Part, partOf, partsOf, projectOf, reach, saySize, type Thing, type Vec } from "./shape.ts";
import { isOwn, modelTurns, readParts } from "./writer.ts";

const { default: load } = await import("manifold-3d");
const top = await load();
top.setup();
const font = JSON.parse(readFileSync(createRequire(import.meta.url).resolve("three/examples/fonts/helvetiker_bold.typeface.json"), "utf8")) as Font;
const k = kernel(top, font);
const near = (a: number, b: number, by = 0.5) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);
/** Every edge of a closed solid is shared by exactly two triangles, each running it the other way. */
const closed = (tris: Uint32Array) => {
  const most = 2 ** 21;
  const way = new Map<number, number>();
  for (let t = 0; t < tris.length; t += 3) for (let i = 0; i < 3; i++) {
    const edge = tris[t + i] * most + tris[t + ((i + 1) % 3)];
    way.set(edge, (way.get(edge) ?? 0) + 1);
  }
  return [...way].every(([edge, n]) => way.get((edge % most) * most + Math.floor(edge / most)) === n);
};

// —— The library: every recipe, as it comes and at its least and most.
for (const recipe of RECIPES) {
  const s = k.solid(build(recipe));
  assert.ok(s.volume > 0 && s.size.every((n) => n > 0) && s.tris.length > 0, recipe.id);
  assert.ok(closed(s.tris), `${recipe.id} is not closed`);
  assert.ok(s.tris.length / 3 < 45_000, `${recipe.id} has ${s.tris.length / 3} triangles`);
  for (const end of ["least", "most"] as const) {
    const set = Object.fromEntries(recipe.params.filter((p) => p.is === "count" || p.is === "yes").map((p) => [p.id, Math.min(p[end]!, 12)]));
    assert.ok(k.solid(build(recipe, set)).volume > 0, `${recipe.id} at its ${end}`);
  }
  assert.equal(new Set(recipe.params.map((p) => p.id)).size, recipe.params.length, recipe.id);
}
// The sizes said are the sizes made.
const size = (id: string, set: Record<string, number | string>) => k.solid(build(recipeOf(id)!, set)).size;
const sized: [string, Record<string, number>, Vec][] = [["table", { w: 1200, d: 600, h: 750 }, [1200, 600, 750]], ["box", { w: 40, d: 20, h: 10, hole: 5 }, [40, 20, 10]], ["cylinder", { a: 60, h: 100 }, [60, 60, 100]], ["shelf", { w: 900, d: 280, h: 2000 }, [900, 280, 2000]], ["bracket", { w: 60, d: 60, h: 60, t: 5 }, [60, 60, 60]]];
for (const [id, set, want] of sized) size(id, set).forEach((n, i) => near(n, want[i], 0.6));
near(k.solid(build(recipeOf("box")!, { w: 10, d: 20, h: 30 })).volume, 6000, 0.01);
near(k.solid(build(recipeOf("tube")!, { a: 50, h: 100, t: 5 })).volume, Math.PI * (25 ** 2 - 20 ** 2) * 100, 700);
assert.deepEqual(settle(recipeOf("table")!, { legs: 900, w: Number.NaN, h: "tall" }), settle(recipeOf("table")!, { legs: 12 }));
// A cut is the colour of what it was cut from, and colours stay apart.
assert.equal(k.solid(build(recipeOf("box")!, { hole: 20 })).shells.length, 1);
assert.deepEqual(k.solid([{ kind: "box", size: [10, 10, 10], color: "#ff0000" }, { kind: "ball", size: [8, 8, 8], at: [0, 0, 8], color: "#0000ff" }]).shells.map((s) => s.color).sort(), ["#0000ff", "#ff0000"]);
assert.throws(() => k.solid([{ kind: "text", size: [10, 2], text: "日本" }]), /letters/);
assert.throws(() => k.solid([{ kind: "box", size: [1, 1, 1] }, { kind: "box", size: [9, 9, 9], op: "cut", at: [0, 0, -1] }]), /Nothing is left/);

// —— Parts from outside: what can't be a solid is dropped, what is wild is held.
assert.equal(partOf({ kind: "box", size: [1, 2] }), null);
assert.equal(partOf({ kind: "slab", size: [4] }), null);
assert.deepEqual(partOf({ kind: "rod", size: [0, 0, 5] }), null);
assert.deepEqual(partOf({ kind: "box", size: [1, -2, 1e12], color: "#ABC", op: "explode" }), { kind: "box", size: [1, 2, 200_000], color: "#aabbcc" });
assert.equal(partsOf("nothing").length, 0);

// —— Floor plans: inside their walls, every room reached by a door, nobody walking through a bathroom.
assert.deepEqual(roomsIn("a 2 bedroom house"), ["Living room", "Kitchen", "Bedroom", "Bedroom", "Bathroom"]);
assert.deepEqual(roomsIn("3 bedrooms, two bathrooms, a kitchen and a living room").sort(), ["Bathroom", "Bathroom", "Bedroom", "Bedroom", "Bedroom", "Kitchen", "Living room"]);
for (const [said, to] of [["a 2 bedroom house", {}], ["3 bedroom house with 2 bathrooms, kitchen, dining room, living room and garage", { w: 14_000, d: 11_000 }], ["office", {}], ["studio apartment", {}], ["4 bedrooms, 3 bathrooms, laundry, office, living room, kitchen, dining room", { w: 18_000, d: 12_000 }]] as const) {
  const names = roomsIn(said);
  const plan = layout(names, to);
  assert.equal(plan.rooms.filter((r) => !/^Hallway/.test(r.name)).length, names.length, said);
  for (const r of plan.rooms) assert.ok(r.w > 500 && r.d > 500 && r.x >= plan.outer - 1 && r.y >= plan.outer - 1 && r.x + r.w <= plan.w - plan.outer + 1 && r.y + r.d <= plan.d - plan.outer + 1, `${said}: ${r.name}`);
  assert.equal(plan.openings.filter((o) => o.kind === "door" || o.kind === "gap").length, plan.rooms.length - 1, said);
  assert.equal(plan.openings.filter((o) => o.kind === "front").length, 1, said);
  assert.ok(floorArea(plan) < (plan.w * plan.d) / 1e6);
  const s = k.solid(planParts(plan));
  assert.ok(closed(s.tris), said);
  const svg = writeSvg(planSheet(plan, k.walls(plan), { name: said, date: "2026-12-25" }));
  for (const r of plan.rooms.filter((q) => q.w > 1500)) assert.ok(svg.includes(r.name.toUpperCase()), `${said}: ${r.name} is not on its drawing`);
  assert.deepEqual(planOf(JSON.parse(JSON.stringify(plan))), plan);
}
assert.equal(planOf({ w: 1 }), null);

// —— Files. GLB: metres, Y up, read back; a project's things each where they stand; STL in mm.
const mug = k.solid(build(recipeOf("mug")!));
const glb = new Uint8Array(writeGlb(mug.shells, "Mug"));
const one = openGlb(glb).json as never as { accessors: { type: string; min?: number[]; max?: number[] }[]; meshes: { primitives: unknown[] }[] };
near(one.accessors[0].max![1] - one.accessors[0].min![1], mug.size[2] / 1000, 1e-4);
const table = new Uint8Array(writeGlb(k.solid(build(recipeOf("table")!)).shells, "Table"));
const both = openGlb(new Uint8Array(joinGlbs([{ name: "Mug", glb, pose: { p: [1, 0, 0], r: [0, 1, 0], s: 2 } }, { name: "Table", glb: table, pose: { p: [0, 0, 0], r: [0, 0, 0], s: 1 } }, { name: "Arcanus", orb: true, pose: { p: [0, 1, 0], r: [0, 0, 0], s: 0.1 } }], "Kitchen")));
const joined = both.json as never as { nodes: { name: string; mesh?: number; children?: number[]; extras?: unknown }[]; meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[]; accessors: { bufferView: number; count: number; componentType: number; type: string }[]; bufferViews: { byteOffset: number; byteLength: number }[]; materials: unknown[]; scenes: { nodes: number[] }[] };
assert.deepEqual(joined.scenes[0].nodes.map((n) => joined.nodes[n].name), ["Mug", "Table", "Arcanus"]);
assert.deepEqual(joined.nodes.find((n) => n.name === "Arcanus")!.extras, { arcanus: "orb" });
for (const mesh of joined.meshes) for (const p of mesh.primitives) {
  assert.ok(joined.materials[p.material]);
  const [a, i] = [joined.accessors[p.attributes.POSITION], joined.accessors[p.indices]];
  assert.ok(a.type === "VEC3" && i.type === "SCALAR");
  const view = joined.bufferViews[i.bufferView];
  assert.ok(view.byteOffset + view.byteLength <= both.bin.length);
  const at = new Uint32Array(both.bin.slice(view.byteOffset, view.byteOffset + view.byteLength).buffer);
  assert.ok(at.every((v) => v < a.count), "an index points past its corners");
}
assert.throws(() => openGlb(new TextEncoder().encode("this is not a model at all")), /isn't a \.glb/);
assert.throws(() => openGlb(glb.slice(0, 200)), /cut short/);
// What moves: named for the phone's player as it is; in a file for other programs, worked out frame by frame, and read back
// as an animation of its own.
const spin = clipOf({ move: "spin", length: 2 })!;
const launch = clipOf({ move: "launch", at: 1, length: 3, plays: 1 })!;
const moving = [{ name: "Mug", glb, pose: { p: [1, 0, 0] as Vec, r: [0, 0, 0] as Vec, s: 2 }, motion: [spin, launch] }, { name: "Table", glb: table, pose: { p: [0, 0, 0] as Vec, r: [0, 0, 0] as Vec, s: 1 } }];
type Animated = { nodes: { name: string; extras?: { arcanus: string; motion?: unknown[]; clips?: number[] } }[]; animations?: { samplers: { input: number; output: number }[]; channels: { sampler: number; target: { node: number; path: string } }[] }[]; accessors: { bufferView: number; count: number; type: string }[]; bufferViews: { byteOffset: number; byteLength: number }[]; scenes: { nodes: number[] }[] };
const live = openGlb(new Uint8Array(joinGlbs(moving, "Shelf"))).json as never as Animated;
assert.deepEqual(live.nodes[live.scenes[0].nodes[0]].extras, { arcanus: "thing", motion: [spin, launch] });
assert.equal(live.nodes[live.scenes[0].nodes[1]].extras, undefined);
assert.equal(live.animations, undefined);
const baked = new Uint8Array(joinGlbs(moving, "Shelf", true));
const { json: film, bin: data } = openGlb(baked) as never as { json: Animated; bin: Uint8Array };
assert.deepEqual(clipsIn(baked), [{ name: "Shelf", length: 4 }]);
assert.deepEqual(film.animations![0].channels.map((c) => [film.nodes[c.target.node].name, c.target.path]), [["Mug", "translation"], ["Mug", "rotation"], ["Mug", "scale"]]);
for (const { input, output } of film.animations![0].samplers) {
  const [times, values] = [film.accessors[input], film.accessors[output]];
  assert.equal(times.count, values.count);
  const { byteOffset, byteLength } = film.bufferViews[values.bufferView];
  assert.equal(byteLength, values.count * { VEC3: 12, VEC4: 16 }[values.type]!);
  assert.ok(byteOffset % 4 === 0 && byteOffset + byteLength <= data.length, "the frames run past the file's end");
}
// Joined again, its animation still points at its own nodes, behind another thing's; and only a moving one names it.
const again = openGlb(new Uint8Array(joinGlbs([{ ...moving[1] }, { name: "Film", glb: baked, pose: moving[1].pose, motion: [clipOf({ move: "file", clip: 0, length: 4 })!] }], "Two"))).json as never as Animated;
assert.deepEqual(again.animations![0].channels.map((c) => again.nodes[c.target.node].name), ["Mug", "Mug", "Mug"]);
assert.deepEqual(again.nodes[again.scenes[0].nodes[1]].extras!.clips, [0]);
const stl = new DataView(writeStl(mug));
assert.equal(stl.getUint32(80, true), mug.tris.length / 3);
assert.equal(stl.byteLength, 84 + (mug.tris.length / 3) * 50);
// A file brought in: read back to the millimetre, corners made one, and stood on the floor with its middle over the origin.
const off = joinGlbs([{ name: "Mug", pose: { p: [3, 2, 1], r: [0, 0, 0], s: 2 }, glb: new Uint8Array(glb) }], "Mug");
const readBack = boxOf(readMesh(new Uint8Array(off)));
readBack.size.forEach((v, i) => near(v, mug.size[i] * 2, 0.05));
near(readBack.least[2], 2000, 0.05);
const stood = standGlb(new Uint8Array(off), "Mug");
const on = boxOf(readMesh(new Uint8Array(stood.glb)));
[on.least[0] + on.size[0] / 2, on.least[1] + on.size[1] / 2, on.least[2]].forEach((v) => near(v, 0, 0.05));
assert.ok(closed(readMesh(new Uint8Array(glb)).tris), "a solid read back isn't closed");
const q = quaternion([0, Math.PI / 2, 0]);
near(q[1], Math.SQRT1_2, 1e-6);
// Turned a quarter to the left and moved: what was in front (toward you) is now on the right.
const moved = gather([{ mesh: { points: new Float32Array([0, -1000, 0]), tris: new Uint32Array() }, pose: { p: [5, 0, 0], r: [0, Math.PI / 2, 0], s: 1 } }]).points;
near(moved[0], 6000, 0.01);
near(moved[1], 0, 0.01);

// —— Drawings: a cube from the front is four lines, one behind another left out; a bore shows dashed; the sizes are on it.
const cube = k.solid([{ kind: "box", size: [100, 100, 100] }]);
const view = { right: [1, 0, 0] as Vec, up: [0, 0, 1] as Vec, near: [0, -1, 0] as Vec };
const from = look(cube, view, true);
near(from.seen.reduce((sum, l) => sum + l.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0), 0), 400, 4);
assert.equal(from.hidden.length, 0);
const drilled: Part[] = [{ kind: "box", size: [100, 60, 40] }, { kind: "rod", size: [20, 20, 200], at: [0, 0, -50], op: "cut" }];
const s = k.solid(drilled);
near(look(s, view, true).hidden.reduce((sum, l) => sum + Math.abs(l.at(-1)![1] - l[0][1]), 0), 80, 4);
const sheet = blueprint(s, { name: "Block <1>", parts: drilled, volume: s.volume, date: "2026-12-25" });
const svg = writeSvg(sheet);
for (const text of [">100<", ">60<", ">40<", "Ø20", "1:1", "Block &lt;1&gt;"]) assert.ok(svg.includes(text), `${text} is not on the drawing`);
const dxf = writeDxf(sheet);
assert.ok(dxf.startsWith("  0\r\nSECTION") && dxf.trimEnd().endsWith("EOF") && dxf.includes("%%c20") && /^[\x00-\x7f]*$/.test(dxf));
for (const m of sheet.marks) for (const p of m.kind === "line" ? m.pts : m.kind === "text" ? [m.at] : m.rings.flat()) assert.ok(p[0] >= 0 && p[0] <= sheet.w && p[1] >= 0 && p[1] <= sheet.h, "a mark is off the sheet");

// —— Projects as their files have them.
const id = "0123456789abcdef";
const project = projectOf({ id, name: "  Kitchen  ", things: [{ id, kind: "made", make: { by: "recipe", recipe: "table", set: { w: 900 } }, pose: { p: [1, 0, Infinity], s: -3 } }, { id, kind: "orb" }, { id, kind: "orb" }, { id, kind: "file", file: "../secret" }], thumb: "https://example.com/x.png" })!;
assert.equal(project.name, "Kitchen");
assert.deepEqual(project.things.map((t) => t.kind), ["made", "orb"]);
assert.deepEqual(project.things[0].pose, { p: [0, 0, 0], r: [0, 0, 0], s: 1 });
assert.equal(project.thumb, undefined);
assert.equal(projectOf({ id: "../x" }), null);
const [acts] = projectOf({ id, name: "Moves", things: [{ id, kind: "made", make: { by: "recipe", recipe: "table", set: {} }, motion: [{ move: "spin", at: -3, length: 1e9 }, { move: "teleport" }, "no"], pose: {} }] })!.things;
assert.deepEqual(acts.motion!.map((c) => [c.move, c.at >= 0, Number.isFinite(c.length) && c.length < 1e4]), [["spin", true, true]]);
assert.equal(saySize([1200, 600, 750]), "120 × 60 × 75 cm");
assert.equal(saySize([40, 20, 10]), "40 × 20 × 10 mm");
near(reach({ id, name: "", kind: "made", pose: { p: [0, 0, 0], r: [0, Math.PI / 2, 0], s: 1 }, size: [2000, 1000, 500] }).z[1], 1, 1e-6);

// —— Where things stand: chairs round a table facing it, a lamp on it, nothing through anything else.
const made = (name: string, size: Vec, p: Vec, recipe = "box"): Thing => ({ id: newId(), name, kind: "made", make: { by: "recipe", recipe, set: {} }, size, pose: { p, r: [0, 0, 0], s: 1 } });
const desk = made("Table", [1600, 800, 750], [2, 0, -1], "table");
const seats = stand([desk], [450, 500, 900], 6, { how: "round", thing: desk });
assert.equal(seats.length, 6);
for (const { p, r } of seats) {
  const toTable = p[2] > -1 ? -1 : 1;
  near(Math.cos(r[1]), toTable, 1e-6); // its front is +z before it is turned
  assert.ok(Math.abs(p[2] + 1) > 0.4 && Math.abs(p[0] - 2) < 0.8);
}
assert.deepEqual(stand([desk], [200, 200, 400], 1, { how: "on", thing: desk })[0].p, [2, 0.75, -1]);
const crowd: Thing[] = [];
for (let i = 0; i < 12; i++) crowd.push(made(`Box ${i}`, [500 + i * 90, 700, 400], stand(crowd, [500 + i * 90, 700, 400], 1)[0].p));
for (const a of crowd) for (const b of crowd) if (a !== b) assert.ok(reach(a).x[0] >= reach(b).x[1] || reach(b).x[0] >= reach(a).x[1] || reach(a).z[0] >= reach(b).z[1] || reach(b).z[0] >= reach(a).z[1], `${a.name} stands in ${b.name}`);
const lamp = made("Lamp", [200, 200, 400], [2.2, 0.75, -1]);
assert.deepEqual(restingOn([desk, lamp, ...crowd], desk).map((t) => t.name), ["Lamp"]);

// —— What a language model writes: its solids, whatever is round them, and never one the kernel can't build.
const wrote = readParts('Here is a snowman:\n1. ball 500 500 500 color #ffffff\n- ball 350 350 350 at 0 0 430 color #FFFFFF look gloss\nrod 30 0 120 at 0 -170 620 turn 90 0 0 color orange\npipe 12 path 160,0,600 320,0,700 340,-40,760\nslab 20 outline 0,0 100,0 50,80 at 0 0 900\ntext 40 5 "HI" at 0 -240 200\nbox 10 cut\nThat is all.');
assert.deepEqual(wrote.map((p) => p.kind), ["ball", "ball", "rod", "pipe", "slab", "text"]);
assert.deepEqual([wrote[1].at, wrote[1].look, wrote[2].color, wrote[5].text], [[0, 0, 430], "gloss", undefined, "HI"]);
assert.ok(closed(k.solid(wrote).tris));
assert.equal(isOwn(wrote, "a snowman"), true);
assert.equal(isOwn(readParts(modelTurns("x")[2].content), "a dragon"), false);
assert.ok(closed(k.solid(readParts(modelTurns("x")[4].content)).tris));
console.log(`studio: ok (${RECIPES.length} recipes)`);
