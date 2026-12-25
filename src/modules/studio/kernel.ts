// The solid modeller: parts (shape.ts) in, one watertight solid out, each face still knowing what colour it is.
// It is Manifold (github.com/elalish/manifold, Apache-2.0): 600 KB of WebAssembly, no dependencies, no network, and its
// unions and cuts are always closed solids, so what Arcanus makes can be 3D printed as it is. It runs in a worker
// (kernel.worker.ts); this file has no browser in it, so kernel.check.ts builds the whole library in Node.
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { LEAST, type Look, type Part, type Point, type Vec } from "./shape.ts";
import type { Shell } from "./files.ts";
import { holeOf, type Plan } from "./floor.ts";

/** A typeface as three.js keeps them (examples/fonts): each glyph an outline of moves, lines and curves. */
export type Font = { resolution: number; glyphs: Record<string, { ha: number; o?: string } | undefined> };

export type Solid = {
  /** What is drawn: one shell for each colour and look. Millimetres, Z up, normals creased at sharp edges. */
  shells: Shell[];
  /** What is measured, printed and drawn as a blueprint: every corner once, three to a triangle. */
  points: Float32Array;
  tris: Uint32Array;
  size: Vec;
  volume: number;
};

/** How many sides a circle this far across has: enough to look round, few enough to stay light. */
const sidesOf = (across: number, most = 96) => Math.min(most, Math.max(16, Math.ceil((12 * across ** 0.35) / 4) * 4));

/** A path with its corners eased, when it has too few points to be a curve already. */
function eased(path: Vec[]): Vec[] {
  if (path.length < 3 || path.length > 10) return path;
  const at = (i: number) => path[Math.min(path.length - 1, Math.max(0, i))];
  return [
    ...path.slice(0, -1).flatMap((_, i) =>
      Array.from({ length: 6 }, (_u, k): Vec => {
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const t = k / 6;
        return [0, 1, 2].map((x) => 0.5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t * t * t)) as Vec;
      }),
    ),
    path.at(-1)!,
  ];
}

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A round pipe along a path, as a closed mesh: rings carried along it without twisting, and a flat cap at each end. */
function pipeMesh(raw: Vec[], across: number) {
  const path = eased(raw).filter((p, i, all) => !i || Math.hypot(...sub(p, all[i - 1])) > 1e-6);
  if (path.length < 2) throw new Error("A pipe needs somewhere to go.");
  const n = sidesOf(across, 24);
  const verts: number[] = [];
  let ahead = unit(sub(path[1], path[0]));
  let side = unit(cross(ahead, Math.abs(ahead[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  path.forEach((p, i) => {
    const [into, out] = [i ? unit(sub(p, path[i - 1])) : null, i < path.length - 1 ? unit(sub(path[i + 1], p)) : null];
    const next = into && out ? unit([into[0] + out[0], into[1] + out[1], into[2] + out[2]]) : (into ?? out)!;
    side = unit(sub(side, next.map((v) => v * dot(side, next)) as Vec));
    ahead = next;
    const up = cross(ahead, side);
    // At a corner the ring is cut across it, so it has to be wider there for the pipe to keep its width.
    const wide = into && out ? 1 / Math.max(0.5, dot(next, out)) : 1;
    for (let k = 0; k < n; k++) {
      const u = (2 * Math.PI * k) / n;
      for (let x = 0; x < 3; x++) verts.push(p[x] + (across / 2) * wide * (Math.cos(u) * side[x] + Math.sin(u) * up[x]));
    }
  });
  const tris: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const [a, b] = [i * n + k, i * n + ((k + 1) % n)];
      tris.push(a, b, b + n, a, b + n, a + n);
    }
  }
  const last = (path.length - 1) * n;
  for (let k = 1; k < n - 1; k++) tris.push(0, k + 1, k, last, last + k, last + k + 1);
  return { numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) };
}

/** The outlines of a line of words, its letters `high`, the line's middle at x = 0. What the typeface hasn't is left out. */
export function letters(font: Font, text: string, high: number): Point[][] {
  const caps = (font.glyphs.H?.o ?? "").split(" ").filter((_, i, all) => i && !Number.isNaN(Number(all[i])) && Number.isNaN(Number(all[i - 2]))).map(Number);
  const scale = high / (Math.max(...caps, 0) || font.resolution * 0.7);
  const rings: Point[][] = [];
  let x = 0;
  for (const letter of text) {
    const glyph = font.glyphs[letter] ?? font.glyphs[letter.normalize("NFD")[0]];
    if (!glyph) continue;
    const step = (glyph.o ?? "").split(" ");
    let ring: Point[] = [];
    const read = (i: number): Point => [x + Number(step[i]) * scale, Number(step[i + 1]) * scale];
    for (let i = 0; i < step.length; ) {
      const kind = step[i++];
      const from = ring.at(-1);
      if (kind === "m") {
        if (ring.length > 2) rings.push(ring);
        ring = [read(i)];
        i += 2;
      } else if (kind === "l") {
        ring.push(read(i));
        i += 2;
      } else if ((kind === "q" || kind === "b") && from) {
        // The end comes first in these files, then the points that pull the curve.
        const pulls = kind === "q" ? [from, read(i + 2), read(i)] : [from, read(i + 2), read(i + 4), read(i)];
        for (let k = 1; k <= 5; k++) {
          const t = k / 5;
          let row = pulls;
          while (row.length > 1) row = row.slice(1).map(([px, py], j): Point => [row[j][0] + (px - row[j][0]) * t, row[j][1] + (py - row[j][1]) * t]);
          ring.push(row[0]);
        }
        i += kind === "q" ? 4 : 6;
      }
    }
    if (ring.length > 2) rings.push(ring);
    x += glyph.ha * scale;
  }
  return rings.map((ring) => ring.map(([px, py]): Point => [px - x / 2, py]));
}

type Body = { solid: Manifold; color: string; look: Look };

export function kernel(top: ManifoldToplevel, font: Font) {
  const { Manifold: M, CrossSection: C, Mesh } = top;

  /** Every solid made on the way is freed at the end, whatever happened: WebAssembly memory has no collector. */
  function run<T>(job: (keep: <S extends Manifold | CrossSection>(made: S) => S) => T): T {
    const made = new Set<Manifold | CrossSection>();
    try {
      return job((one) => (made.add(one), one));
    } finally {
      for (const one of made) one.delete();
    }
  }

  function shape(part: Part, keep: <S extends Manifold | CrossSection>(made: S) => S): Manifold {
    const size = part.size ?? [];
    const flat = () => keep(part.outline!.length > 1 ? C.evenOdd(part.outline!) : C.nonZero(part.outline!));
    switch (part.kind) {
      case "box": {
        const [w, d, h] = size;
        const r = Math.min(part.round ?? 0, w / 2.01, d / 2.01, part.soft ? h / 2.01 : Infinity);
        if (r < LEAST) return keep(keep(M.cube([w, d, h], true)).translate(0, 0, h / 2));
        const n = sidesOf(2 * r, part.soft ? 24 : 32);
        if (!part.soft) return keep(keep(keep(C.square([w - 2 * r, d - 2 * r], true)).offset(r, "Round", 2, n)).extrude(h));
        const corner = keep(M.sphere(r, n));
        const all = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [r, h - r].map((z) => keep(corner.translate(x * (w / 2 - r), y * (d / 2 - r), z)))));
        return keep(M.hull(all));
      }
      case "rod": {
        const [foot, head, h] = size;
        const n = part.sides ?? sidesOf(Math.max(foot, head));
        // Manifold's cylinder stands on its wider end when the other is a point.
        if (foot > 0) return keep(M.cylinder(h, foot / 2, head / 2, n));
        return keep(keep(keep(M.cylinder(h, head / 2, 0, n)).mirror([0, 0, 1])).translate(0, 0, h));
      }
      case "ball": {
        const [x, y, z] = size;
        return keep(keep(keep(M.sphere(0.5, sidesOf(Math.max(x, y, z), 56))).scale([x, y, z])).translate(0, 0, z / 2));
      }
      case "ring": {
        const [across, thick] = size;
        const tube = Math.min(thick, across * 0.499);
        return keep(keep(keep(C.circle(tube / 2, sidesOf(tube, 32))).translate(across / 2 - tube / 2, tube / 2)).revolve(sidesOf(across)));
      }
      case "wedge": {
        const [w, d, h] = size;
        const side = keep(C.nonZero([[[-d / 2, 0], [d / 2, 0], [d / 2, h]]]));
        return keep(keep(keep(side.extrude(w)).rotate(90, 0, 90)).translate(-w / 2, 0, 0));
      }
      case "slab": {
        const twist = part.twist ?? 0;
        return keep(flat().extrude(size[0], twist ? Math.min(400, Math.ceil(Math.abs(twist) / 12)) : 0, twist, part.taper ?? 1));
      }
      case "lathe": {
        const reach = Math.max(...part.outline!.flat().map(([x]) => x)) * 2;
        return keep(flat().revolve(sidesOf(reach), part.turned ?? 360));
      }
      case "pipe":
        return keep(new M(new Mesh(pipeMesh(part.path!, size[0]))));
      case "text": {
        const rings = letters(font, part.text!, size[0]);
        if (!rings.length) throw new Error(`I have no letters for “${part.text}”: my typeface is Latin only.`);
        return keep(keep(C.evenOdd(rings)).extrude(size[1]));
      }
    }
  }

  const apart = (a: Manifold, b: Manifold) => {
    const [p, q] = [a.boundingBox(), b.boundingBox()];
    return [0, 1, 2].some((x) => p.min[x] >= q.max[x] || q.min[x] >= p.max[x]);
  };

  /** Parts, in their order, as one solid standing on z = 0 with its middle over the origin. */
  function solid(parts: Part[]): Solid {
    return run((keep) => {
      const paint = new Map<number, { color: string; look: Look }>();
      const painted = (made: Manifold, color: string, look: Look): Manifold => {
        const own = keep(made.asOriginal());
        paint.set(own.originalID(), { color, look });
        return own;
      };
      let bodies: Body[] = [];
      for (const part of parts) {
        let made = shape(part, keep);
        if (part.turn?.some(Boolean)) made = keep(made.rotate(part.turn));
        if (part.at?.some(Boolean)) made = keep(made.translate(part.at));
        const color = part.color ?? "#9aa3ad";
        const look = part.look ?? "matte";
        if (!part.op || part.op === "add") bodies.push({ solid: painted(made, color, look), color, look });
        else if (part.op === "cut") {
          bodies = bodies.flatMap((body) => {
            if (apart(body.solid, made)) return [body];
            const left = keep(body.solid.subtract(painted(made, part.color ?? body.color, body.look)));
            return left.isEmpty() ? [] : [{ ...body, solid: left }];
          });
        } else {
          bodies = bodies.flatMap((body) => {
            if (apart(body.solid, made)) return [];
            const left = keep(body.solid.intersect(painted(made, part.color ?? body.color, body.look)));
            return left.isEmpty() ? [] : [{ ...body, solid: left }];
          });
        }
      }
      if (!bodies.length) throw new Error("Nothing is left of it.");
      const joined = bodies.length > 1 ? keep(M.union(bodies.map((b) => b.solid))) : bodies[0].solid;
      const { min, max } = joined.boundingBox();
      const whole = keep(joined.translate(-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]));
      const plain = whole.getMesh();
      return {
        shells: shellsOf(keep(whole.calculateNormals(38)), paint),
        points: plain.numProp === 3 ? plain.vertProperties : positions(plain.vertProperties, plain.numProp),
        tris: plain.triVerts,
        size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
        volume: whole.volume(),
      };
    });
  }

  function shellsOf(made: Manifold, paint: Map<number, { color: string; look: Look }>): Shell[] {
    const { numProp, vertProperties, triVerts, runIndex, runOriginalID } = made.getMesh();
    const runs = new Map<string, { color: string; look: Look; tris: number[] }>();
    for (let i = 0; i < runOriginalID.length; i++) {
      const { color, look } = paint.get(runOriginalID[i]) ?? { color: "#9aa3ad", look: "matte" as Look };
      const key = `${color} ${look}`;
      const run = runs.get(key) ?? { color, look, tris: [] };
      for (let t = runIndex[i]; t < runIndex[i + 1]; t++) run.tris.push(triVerts[t]);
      runs.set(key, run);
    }
    return [...runs.values()].filter((run) => run.tris.length).map(({ color, look, tris }) => {
      const seen = new Map<number, number>();
      const order: number[] = [];
      const at = Uint32Array.from(tris, (v) => {
        let to = seen.get(v);
        if (to === undefined) seen.set(v, (to = order.push(v) - 1));
        return to;
      });
      const points = new Float32Array(order.length * 3);
      const normals = new Float32Array(order.length * 3);
      order.forEach((v, i) => {
        for (let x = 0; x < 3; x++) [points[i * 3 + x], normals[i * 3 + x]] = [vertProperties[v * numProp + x], vertProperties[v * numProp + 3 + x]];
      });
      return { color, look, points, normals, tris: at };
    });
  }

  /** What is left of a plan's walls, from above, once its rooms and openings are cut out of them. */
  function walls(plan: Plan): Point[][] {
    return run((keep) => {
      const block = (x: number, y: number, w: number, d: number) => keep(keep(C.square([w, d], true)).translate(x, y));
      const gone = [...plan.rooms.map((r) => block(r.x + r.w / 2, r.y + r.d / 2, r.w, r.d)), ...plan.openings.map((o) => { const h = holeOf(plan, o); return block(h.x, h.y, h.w, h.d); })];
      return keep(block(plan.w / 2, plan.d / 2, plan.w, plan.d).subtract(keep(C.union(gone)))).toPolygons().map((ring) => ring.map(([x, y]): Point => [x, y]));
    });
  }

  return { solid, walls };
}

function positions(all: Float32Array, props: number): Float32Array {
  const out = new Float32Array((all.length / props) * 3);
  for (let i = 0; i < out.length / 3; i++) out.set(all.subarray(i * props, i * props + 3), i * 3);
  return out;
}

export type Kernel = ReturnType<typeof kernel>;
