// The files a project is read from and written to. GLB (glTF 2.0) is what the AR Engine draws, what a phone is sent, and
// what every other 3D program opens: a whole project is one GLB, the orb in it an empty node a phone puts Arcanus on.
// STL is for 3D printers. Pure bytes, no three.js: studio.check.ts reads them back in Node.
// eslint-disable-next-line no-restricted-imports -- Node runs studio.check.ts and can't resolve "@/"; motion.ts is pure
import { framesOf, lengthOf, type Clip } from "../../shared/motion.ts";
import type { Look, Pose, Vec } from "./shape.ts";

/** Triangles of one colour. Millimetres, Z up. */
export type Shell = { color: string; look: Look; points: Float32Array; normals: Float32Array; tris: Uint32Array };

type Json = Record<string, unknown>;
type Gltf = Json & { asset: { version: string }; buffers?: Json[]; bufferViews?: Json[]; nodes?: Json[]; scenes?: { nodes?: number[] }[]; scene?: number };

const GLB = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** How each look takes light, as glTF has it. */
const LOOK: Record<Look, { metallicFactor: number; roughnessFactor: number; alpha?: number }> = {
  matte: { metallicFactor: 0, roughnessFactor: 0.82 },
  gloss: { metallicFactor: 0, roughnessFactor: 0.28 },
  metal: { metallicFactor: 0.85, roughnessFactor: 0.34 },
  glass: { metallicFactor: 0, roughnessFactor: 0.06, alpha: 0.42 },
};

const linear = (hex: string, i: number) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return Number((c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5));
};
/** Millimetres, Z up, to metres, Y up. */
const stand = (from: Float32Array, times: number) => {
  const to = new Float32Array(from.length);
  for (let i = 0; i < from.length; i += 3) [to[i], to[i + 1], to[i + 2]] = [from[i] * times, from[i + 2] * times, -from[i + 1] * times];
  return to;
};
const four = (n: number) => (n + 3) & ~3;

/** One file of its JSON and its bytes. */
export function wrapGlb(json: unknown, bin: Uint8Array): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const [jl, bl] = [four(text.length), four(bin.length)];
  const out = new ArrayBuffer(12 + 8 + jl + (bl ? 8 + bl : 0));
  const view = new DataView(out);
  const bytes = new Uint8Array(out);
  [GLB, 2, out.byteLength, jl, JSON_CHUNK].forEach((n, i) => view.setUint32(i * 4, n, true));
  bytes.fill(32, 20, 20 + jl); // JSON is padded with spaces
  bytes.set(text, 20);
  if (bl) {
    view.setUint32(20 + jl, bl, true);
    view.setUint32(24 + jl, BIN_CHUNK, true);
    bytes.set(bin, 28 + jl);
  }
  return out;
}

/** A GLB's JSON and bytes. Throws, in words, on anything that isn't one. */
export function openGlb(bytes: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(0, true) !== GLB) throw new Error("That isn't a .glb file.");
  if (view.getUint32(4, true) !== 2) throw new Error("That .glb is from glTF 1. Export it again as glTF 2.0.");
  let json: Gltf | null = null;
  let bin = new Uint8Array();
  for (let at = 12; at + 8 <= bytes.length; ) {
    const [length, kind] = [view.getUint32(at, true), view.getUint32(at + 4, true)];
    const end = at + 8 + length;
    if (end > bytes.length) throw new Error("That .glb is cut short.");
    if (kind === JSON_CHUNK) {
      try {
        json = JSON.parse(new TextDecoder().decode(bytes.subarray(at + 8, end)));
      } catch {
        throw new Error("That .glb is damaged.");
      }
    } else if (kind === BIN_CHUNK) bin = new Uint8Array(bytes.subarray(at + 8, end));
    at = end;
  }
  if (!json?.asset) throw new Error("That .glb is damaged.");
  return { json, bin };
}

/** A solid's shells as a GLB: each a mesh of its own colour. */
export function writeGlb(shells: Shell[], name: string): ArrayBuffer {
  const blocks: Uint8Array[] = [];
  const views: Json[] = [];
  const accessors: Json[] = [];
  let at = 0;
  const add = (data: Float32Array | Uint32Array, target: number, accessor: Json) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length, target });
    accessors.push({ bufferView: views.length - 1, ...accessor });
    blocks.push(bytes);
    at += bytes.length;
    return accessors.length - 1;
  };
  const primitives = shells.map((shell, material) => {
    const points = stand(shell.points, 0.001);
    const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    points.forEach((v, i) => ((min[i % 3] = Math.min(min[i % 3], v)), (max[i % 3] = Math.max(max[i % 3], v))));
    const count = points.length / 3;
    return {
      attributes: { POSITION: add(points, 34962, { componentType: 5126, count, type: "VEC3", min, max }), NORMAL: add(stand(shell.normals, 1), 34962, { componentType: 5126, count, type: "VEC3" }) },
      indices: add(shell.tris, 34963, { componentType: 5125, count: shell.tris.length, type: "SCALAR" }),
      material,
    };
  });
  const materials = shells.map(({ color, look }) => {
    const { alpha, ...pbr } = LOOK[look];
    return { name: `${color} ${look}`, pbrMetallicRoughness: { baseColorFactor: [linear(color, 1), linear(color, 3), linear(color, 5), alpha ?? 1], ...pbr }, ...(alpha ? { alphaMode: "BLEND", doubleSided: true } : {}) };
  });
  const bin = new Uint8Array(at);
  let to = 0;
  for (const block of blocks) {
    bin.set(block, to);
    to += block.length;
  }
  return wrapGlb({ asset: { version: "2.0", generator: "Arcanus AR Engine" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }], meshes: [{ name, primitives }], materials, accessors, bufferViews: views, buffers: [{ byteLength: at }] }, bin);
}

/** Euler angles (radians, x then y then z, as three.js turns things) as glTF's quaternion. */
export function quaternion([x, y, z]: Vec): [number, number, number, number] {
  const [c1, c2, c3, s1, s2, s3] = [Math.cos(x / 2), Math.cos(y / 2), Math.cos(z / 2), Math.sin(x / 2), Math.sin(y / 2), Math.sin(z / 2)];
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

/** Where in glTF's JSON a number points into one of its lists: those numbers move when two files are joined. */
const POINTS: Record<string, string> = { bufferView: "bufferViews", mesh: "meshes", material: "materials", skin: "skins", camera: "cameras", sampler: "samplers", source: "images", indices: "accessors", input: "accessors", output: "accessors", inverseBindMatrices: "accessors", skeleton: "nodes", node: "nodes" };
const LISTS = ["bufferViews", "accessors", "images", "samplers", "textures", "materials", "meshes", "skins", "cameras", "animations", "nodes"];

type Placed = { name: string; pose: Pose; glb?: Uint8Array; orb?: boolean; motion?: Clip[] };

/** Several GLBs as one, each under a node that stands where its thing does. The orb is a node with nothing in it but `extras.arcanus`.
 *  How things move goes with them: as their clips, for Arcanus's own AR view (`extras.motion`, and in `extras.clips` where the
 *  animations of a file of yours are now), or with `bake` as one glTF animation, which any other program can play. */
export function joinGlbs(things: Placed[], name: string, bake = false): ArrayBuffer {
  const all: Record<string, unknown[]> = Object.fromEntries(LISTS.map((l) => [l, []]));
  const roots: number[] = [];
  const blocks: Uint8Array[] = [];
  const used = new Set<string>();
  const needed = new Set<string>();
  let at = 0;
  for (const { name: called, pose, glb, orb, motion = [] } of things) {
    const place = { name: called, translation: pose.p, rotation: quaternion(pose.r), scale: [pose.s, pose.s, pose.s] };
    const moves = motion.length && !bake ? { motion } : {};
    if (orb || !glb) {
      roots.push(all.nodes.push({ ...place, extras: { arcanus: "orb", ...moves } }) - 1);
      continue;
    }
    const { json, bin } = openGlb(glb);
    const from = Object.fromEntries(LISTS.map((l) => [l, all[l].length]));
    const own = ((json.animations as unknown[]) ?? []).map((_, i) => i + from.animations);
    const moved = (value: unknown, key: string, parent: string): unknown => {
      if (typeof value === "number") {
        if (parent === "attributes" || parent === "targets") return value + from.accessors;
        // A texture is named by `index` inside a material; an animation channel's `sampler` is its own, not the file's.
        if (key === "index") return value + from.textures;
        if (key === "sampler" && parent === "channels") return value;
        return POINTS[key] ? value + from[POINTS[key]] : value;
      }
      if (Array.isArray(value)) return value.map((v) => (typeof v === "number" ? (key === "children" || key === "joints" ? v + from.nodes : v) : moved(v, key, key)));
      if (value && typeof value === "object") return key === "extras" ? value : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, moved(v, k, key)]));
      return value;
    };
    for (const list of LISTS) {
      for (const one of (json[list] as Json[] | undefined) ?? []) {
        const next = moved(one, list, "") as Json;
        if (list === "bufferViews") Object.assign(next, { buffer: 0, byteOffset: ((one.byteOffset as number) ?? 0) + at });
        all[list].push(next);
      }
    }
    for (const x of (json.extensionsUsed as string[]) ?? []) used.add(x);
    for (const x of (json.extensionsRequired as string[]) ?? []) needed.add(x);
    const heads = json.scenes?.[json.scene ?? 0]?.nodes ?? (json.nodes ?? []).map((_, i) => i);
    roots.push(all.nodes.push({ ...place, children: heads.map((n) => n + from.nodes), ...("motion" in moves ? { extras: { arcanus: "thing", ...moves, ...(own.length ? { clips: own } : {}) } } : {}) }) - 1);
    blocks.push(bin);
    at += four(bin.length);
  }
  const seconds = bake ? lengthOf(things.map((t) => (t.motion ?? []).filter((c) => c.move !== "file"))) : 0;
  if (seconds) {
    const floats = (data: number[], type: "SCALAR" | "VEC3" | "VEC4", more: Json = {}) => {
      const bytes = new Uint8Array(new Float32Array(data).buffer);
      all.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: bytes.length });
      blocks.push(bytes);
      at += bytes.length;
      return all.accessors.push({ bufferView: all.bufferViews.length - 1, componentType: 5126, count: data.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type], type, ...more }) - 1;
    };
    const [samplers, channels]: [Json[], Json[]] = [[], []];
    let input = -1;
    things.forEach(({ pose, motion = [] }, i) => {
      const clips = motion.filter((c) => c.move !== "file");
      if (!clips.length) return;
      const frames = framesOf(pose, quaternion(pose.r), clips, seconds);
      if (input < 0) input = floats(frames.map((f) => f.t), "SCALAR", { min: [0], max: [Math.fround(seconds)] });
      const parts = [["translation", floats(frames.flatMap((f) => f.p), "VEC3")], ["rotation", floats(frames.flatMap((f) => f.q), "VEC4")], ["scale", floats(frames.flatMap((f) => [f.s, f.s, f.s]), "VEC3")]] as const;
      for (const [path, output] of parts) channels.push({ sampler: samplers.push({ input, output, interpolation: "LINEAR" }) - 1, target: { node: roots[i], path } });
    });
    all.animations.push({ name, samplers, channels });
  }
  const bin = new Uint8Array(at);
  let to = 0;
  for (const block of blocks) {
    bin.set(block, to);
    to += four(block.length);
  }
  const lists = Object.fromEntries(LISTS.filter((l) => all[l].length).map((l) => [l, all[l]]));
  return wrapGlb({ asset: { version: "2.0", generator: "Arcanus AR Engine" }, scene: 0, scenes: [{ name, nodes: roots }], ...lists, ...(at ? { buffers: [{ byteLength: at }] } : {}), ...(used.size ? { extensionsUsed: [...used] } : {}), ...(needed.size ? { extensionsRequired: [...needed] } : {}) }, bin);
}

export type Mesh = { points: Float32Array; tris: Uint32Array };

/** A point of a thing (mm, Z up) where its pose puts it in the project, still in mm and Z up. */
export function placer(pose: Pose): (x: number, y: number, z: number) => Vec {
  const [qx, qy, qz, qw] = quaternion(pose.r);
  return (x, y, z) => {
    // Into the page's frame (Y up), turned there as three.js would, and back.
    const v: Vec = [x * pose.s, z * pose.s, -y * pose.s];
    const t: Vec = [2 * (qy * v[2] - qz * v[1]), 2 * (qz * v[0] - qx * v[2]), 2 * (qx * v[1] - qy * v[0])];
    const w: Vec = [v[0] + qw * t[0] + qy * t[2] - qz * t[1], v[1] + qw * t[1] + qz * t[0] - qx * t[2], v[2] + qw * t[2] + qx * t[1] - qy * t[0]];
    return [w[0] + pose.p[0] * 1000, -(w[2] + pose.p[2] * 1000), w[1] + pose.p[1] * 1000];
  };
}

/** Where things stand together, as one mesh in mm. */
export function gather(things: { mesh: Mesh; pose: Pose }[]): Mesh {
  const points = new Float32Array(things.reduce((n, t) => n + t.mesh.points.length, 0));
  const tris = new Uint32Array(things.reduce((n, t) => n + t.mesh.tris.length, 0));
  let [p, t] = [0, 0];
  for (const { mesh, pose } of things) {
    const place = placer(pose);
    const first = p / 3;
    for (let i = 0; i < mesh.points.length; i += 3) points.set(place(mesh.points[i], mesh.points[i + 1], mesh.points[i + 2]), p + i);
    for (let i = 0; i < mesh.tris.length; i++) tris[t + i] = mesh.tris[i] + first;
    p += mesh.points.length;
    t += mesh.tris.length;
  }
  return { points, tris };
}

/** Binary STL, in mm, as slicers expect. */
export function writeStl({ points, tris }: Mesh): ArrayBuffer {
  const count = tris.length / 3;
  const out = new ArrayBuffer(84 + count * 50);
  const view = new DataView(out);
  new Uint8Array(out).set(new TextEncoder().encode("Made by Arcanus, in millimetres"));
  view.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    const at = 84 + t * 50;
    const v = [0, 1, 2].map((k) => tris[t * 3 + k] * 3).map((i): Vec => [points[i], points[i + 1], points[i + 2]]);
    const [a, b] = [v[1].map((n, x) => n - v[0][x]), v[2].map((n, x) => n - v[0][x])];
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const l = Math.hypot(...n) || 1;
    [...n.map((x) => x / l), ...v.flat()].forEach((x, i) => view.setFloat32(at + i * 4, x, true));
  }
  return out;
}

// ------------------------------------------------------------------ a file you brought

/** What a sealed page can't open: it would need a decoder of its own. */
const PACKED: Record<string, string> = { KHR_draco_mesh_compression: "Draco", EXT_meshopt_compression: "meshopt", KHR_texture_basisu: "Basis textures" };
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
type Many = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;
const ARRAYS: Record<number, new (buffer: ArrayBuffer) => Many> = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

/** glTF's 4 × 4 matrices, columns first. */
type Matrix = number[];
const times = (a: Matrix, b: Matrix): Matrix => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0));
function matrixOf(node: Json): Matrix {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix as Matrix;
  const [[x, y, z, w], [sx, sy, sz], t] = [(node.rotation as number[]) ?? [0, 0, 0, 1], (node.scale as number[]) ?? [1, 1, 1], (node.translation as number[]) ?? [0, 0, 0]];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    t[0], t[1], t[2], 1,
  ];
}

/** The triangles of any GLB, in mm and Z up, corners in the same place made one: what is measured, drawn as a blueprint and
 *  printed. Throws, in words, on what can't be opened here. */
export function readMesh(bytes: Uint8Array): Mesh {
  const { json, bin } = openGlb(bytes);
  const packed = ((json.extensionsRequired as string[]) ?? []).find((x) => PACKED[x]);
  if (packed) throw new Error(`That .glb is compressed with ${PACKED[packed]}, which I can't open. Export it again without compression.`);
  const list = <T extends Json>(name: string) => (json[name] as T[] | undefined) ?? [];
  const read = (index: number): { data: Float32Array; width: number } => {
    const accessor = list("accessors")[index] as { bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean };
    const width = WIDTH[accessor.type] ?? 1;
    const data = new Float32Array(accessor.count * width);
    if (accessor.bufferView === undefined) return { data, width };
    const view = list("bufferViews")[accessor.bufferView] as { byteOffset?: number; byteStride?: number; byteLength: number };
    const Kind = ARRAYS[accessor.componentType] as unknown as { new (buffer: ArrayBuffer): Many; BYTES_PER_ELEMENT: number };
    const step = view.byteStride ?? width * Kind.BYTES_PER_ELEMENT;
    const from = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const tight = new Uint8Array(accessor.count * width * Kind.BYTES_PER_ELEMENT);
    for (let i = 0; i < accessor.count; i++) tight.set(bin.subarray(from + i * step, from + i * step + width * Kind.BYTES_PER_ELEMENT), i * width * Kind.BYTES_PER_ELEMENT);
    const raw = new Kind(tight.buffer);
    const most = accessor.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[accessor.componentType] ?? 1 : 1;
    for (let i = 0; i < data.length; i++) data[i] = raw[i] / most;
    return { data, width };
  };
  const points: number[] = [];
  const tris: number[] = [];
  const seen = new Map<string, number>();
  const nodes = list("nodes");
  const walk = (index: number, above: Matrix, deep: number) => {
    const node = nodes[index];
    if (!node || deep > 60) return;
    const here = times(above, matrixOf(node));
    const mesh = typeof node.mesh === "number" ? (list("meshes")[node.mesh] as { primitives?: { attributes: Record<string, number>; indices?: number; mode?: number }[] }) : undefined;
    for (const part of mesh?.primitives ?? []) {
      if ((part.mode ?? 4) !== 4 || part.attributes.POSITION === undefined) continue; // lines, points and strips aren't solid
      const { data } = read(part.attributes.POSITION);
      const at = new Uint32Array(data.length / 3);
      for (let i = 0; i < at.length; i++) {
        const [x, y, z] = [data[i * 3], data[i * 3 + 1], data[i * 3 + 2]];
        const [X, Y, Z] = [0, 1, 2].map((r) => (here[r] * x + here[4 + r] * y + here[8 + r] * z + here[12 + r]) * 1000);
        const key = `${X.toFixed(3)} ${Y.toFixed(3)} ${Z.toFixed(3)}`;
        let to = seen.get(key);
        if (to === undefined) {
          seen.set(key, (to = points.length / 3));
          points.push(X, -Z, Y);
        }
        at[i] = to;
      }
      const order = part.indices === undefined ? null : read(part.indices).data;
      const count = order?.length ?? at.length;
      for (let t = 0; t + 2 < count; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at[order ? order[t + k] : t + k]);
        if (a !== b && b !== c && a !== c) tris.push(a, b, c);
      }
    }
    for (const child of (node.children as number[]) ?? []) walk(child, here, deep + 1);
  };
  const one: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const head of json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i)) walk(head, one, 0);
  if (!tris.length) throw new Error("There is nothing solid in that .glb.");
  return { points: new Float32Array(points), tris: new Uint32Array(tris) };
}

/** The box a mesh is in: its least corner and its size, in mm. */
export function boxOf({ points }: Mesh): { least: Vec; size: Vec } {
  const [least, most]: [Vec, Vec] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  points.forEach((v, i) => ((least[i % 3] = Math.min(least[i % 3], v)), (most[i % 3] = Math.max(most[i % 3], v))));
  return { least, size: most.map((v, i) => v - least[i]) as Vec };
}

/** The animations in a GLB, and how long each is, in seconds. */
export function clipsIn(bytes: Uint8Array): { name: string; length: number }[] {
  const { json } = openGlb(bytes);
  const accessors = (json.accessors as { max?: number[] }[] | undefined) ?? [];
  return ((json.animations as { name?: string; samplers?: { input: number }[] }[] | undefined) ?? []).map(({ name, samplers = [] }, i) => ({
    name: name?.trim() || `Animation ${i + 1}`,
    length: Math.max(0.1, ...samplers.map((s) => accessors[s.input]?.max?.[0] ?? 0)), // glTF has the last time of each in its `max`
  }));
}

/** A GLB you brought, standing on the floor with its middle over the origin as everything made here does. */
export function standGlb(bytes: Uint8Array, name: string): { glb: ArrayBuffer; size: Vec } {
  const { least, size } = boxOf(readMesh(bytes));
  const p: Vec = [-(least[0] + size[0] / 2) / 1000, -least[2] / 1000, (least[1] + size[1] / 2) / 1000];
  return { glb: joinGlbs([{ name, pose: { p, r: [0, 0, 0], s: 1 }, glb: bytes }], name), size };
}
