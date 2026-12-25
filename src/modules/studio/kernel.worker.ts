// The solid modeller (kernel.ts) in a worker of its own, so a hundred parts being cut never hold up the chat or the orb.
// Its .wasm comes from this app's own server (scripts/copy-manifold.mjs), and from the service worker's cache offline.
import Module from "manifold-3d";
import helvetiker from "three/examples/fonts/helvetiker_bold.typeface.json";
import { Lru } from "@/shared/lru";
import type { Clip } from "@/shared/motion";
import { blueprint, planSheet, type Sheet } from "./drawing";
import { boxOf, clipsIn, gather, joinGlbs, readMesh, standGlb, writeGlb, writeStl, type Mesh } from "./files";
import { planOf } from "./floor";
import { kernel, type Font, type Kernel, type Solid } from "./kernel";
import { partsFor } from "./making";
import type { Making, Pose, Vec } from "./shape";

/** One thing of a project, as the worker is told of it: how it is made, a file's bytes, or the orb, which has no solid. */
export type Source = { name: string; pose: Pose; make?: Making; glb?: ArrayBuffer; orb?: boolean; motion?: Clip[] };
export type Jobs = {
  /** A made thing, to draw and to measure. */
  make: { ask: { make: Making; name: string }; answer: { glb: ArrayBuffer; size: Vec; volume: number } };
  /** A file you brought: checked, stood on the floor, measured. */
  bring: { ask: { glb: ArrayBuffer; name: string }; answer: { glb: ArrayBuffer; size: Vec; clips: { name: string; length: number }[] } };
  /** The drawing of one thing, or of things as they stand. */
  sheet: { ask: { things: Source[]; name: string; date: string }; answer: Sheet };
  /** For a 3D printer: one thing standing on the plate, or things as they stand. */
  stl: { ask: { things: Source[] }; answer: ArrayBuffer };
  /** Everything as one GLB: for a phone, or with `bake` for other programs, how it moves as an animation they can play. */
  pack: { ask: { things: Source[]; name: string; bake?: boolean }; answer: ArrayBuffer };
};

// Named by its version (scripts/copy-manifold.mjs), and whole: a worker made from a blob has no page to be relative to.
const WASM = `${self.origin}/manifold/4.0.0/manifold.wasm`;

let loading: Promise<Kernel> | null = null;
const loaded = () =>
  (loading ??= Module({ locateFile: () => WASM }).then((top) => {
    top.setup();
    return kernel(top, helvetiker as unknown as Font);
  }).catch((err: unknown) => {
    loading = null; // the next thing asked for tries again
    throw new Error(`The 3D modeller couldn't start: ${err instanceof Error ? err.message : String(err)}`);
  }));

/** What was just built, by how it is made: a blueprint or an export after it costs no second build. */
const built = new Lru<string, Solid>(24);
async function solidOf(make: Making): Promise<Solid> {
  const { solid } = await loaded();
  const key = JSON.stringify(make);
  let made = built.get(key);
  if (!made) built.set(key, (made = solid(partsFor(make))));
  return made;
}
async function meshOf(one: Source): Promise<Mesh | null> {
  if (one.orb) return null;
  return one.make ? solidOf(one.make) : one.glb ? readMesh(new Uint8Array(one.glb)) : null;
}
const meshes = async (things: Source[]) => (await Promise.all(things.map(async (one) => ({ mesh: await meshOf(one), pose: one.pose })))).filter((t): t is { mesh: Mesh; pose: Pose } => !!t.mesh);
/** More than this and a drawing is a black smudge that takes a minute. */
const MOST_DRAWN = 400_000;

const jobs: { [K in keyof Jobs]: (ask: Jobs[K]["ask"]) => Promise<Jobs[K]["answer"]> } = {
  async make({ make, name }) {
    const { shells, size, volume } = await solidOf(make);
    return { glb: writeGlb(shells, name), size, volume };
  },
  bring: async ({ glb, name }) => ({ ...standGlb(new Uint8Array(glb), name), clips: clipsIn(new Uint8Array(glb)) }),
  async sheet({ things, name, date }) {
    const [only] = things;
    const plan = things.length === 1 && only.make?.by === "plan" ? planOf(only.make.plan) : null;
    if (plan) return planSheet(plan, (await loaded()).walls(plan), { name, date });
    const all = await meshes(things);
    if (!all.length) throw new Error("There is nothing here to draw yet: the orb is light, not a solid.");
    if (all.reduce((n, t) => n + t.mesh.tris.length / 3, 0) > MOST_DRAWN) throw new Error("That is too finely made for a blueprint: over 400,000 triangles.");
    if (things.length === 1 && only.make && only.pose.s === 1) return blueprint(all[0].mesh, { name, parts: partsFor(only.make), volume: (await solidOf(only.make)).volume, date });
    // One thing is drawn square to the paper however it was turned; together they are drawn as they stand.
    return blueprint(centred(gather(things.length === 1 ? [{ ...all[0], pose: { p: [0, 0, 0], r: [0, 0, 0], s: only.pose.s } }] : all)), { name, date });
  },
  async stl({ things }) {
    const all = await meshes(things);
    if (!all.length) throw new Error("There is nothing solid to print here: the orb is light.");
    return writeStl(centred(gather(all.length === 1 ? [{ ...all[0], pose: { ...all[0].pose, p: [0, 0, 0] } }] : all)));
  },
  async pack({ things, name, bake }) {
    const all = await Promise.all(things.map(async ({ make, glb, ...one }) => ({ ...one, glb: make ? new Uint8Array(writeGlb((await solidOf(make)).shells, one.name)) : glb ? new Uint8Array(glb) : undefined })));
    return joinGlbs(all, name, bake);
  },
};

/** On the plate, its middle over the origin. */
function centred(mesh: Mesh): Mesh {
  const { least, size } = boxOf(mesh);
  return { ...mesh, points: mesh.points.map((v, i) => v - least[i % 3] - (i % 3 < 2 ? size[i % 3] / 2 : 0)) };
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; job: keyof Jobs; ask: never }>) => {
  try {
    const answer = await jobs[data.job](data.ask);
    const bytes = answer instanceof ArrayBuffer ? answer : "glb" in (answer as object) ? (answer as { glb: ArrayBuffer }).glb : null;
    self.postMessage({ id: data.id, answer }, { transfer: bytes ? [bytes] : [] });
  } catch (err) {
    // Out of memory, or a fault in the modeller: it can't be used again, so the next thing gets a new one.
    if (err instanceof WebAssembly.RuntimeError) {
      loading = null;
      built.clear();
    }
    self.postMessage({ id: data.id, error: err instanceof Error ? err.message : String(err) });
  }
};
