// Blueprints: a solid as the drawing a workshop reads. Front, top and right side views in line with each other, edges you
// can see drawn solid and those behind dashed, the overall sizes, every hole's diameter, a view from the corner, and a
// title block with the scale. A floor plan is drawn as one: walls cut through, doors swinging, windows, rooms and sizes.
// A drawing is a list of marks on a sheet in mm, written out as SVG (any browser prints it) or DXF (any CAD program opens
// it). Hidden lines are found with a depth buffer, like a game's: it takes any mesh, an imported file's too.
// Pure; studio.check.ts runs it in Node. In the app it runs in the kernel's worker.
import { floorArea, type Plan } from "./floor.ts";
import type { Mesh } from "./files.ts";
import { sayLength, type Part, type Point, type Vec } from "./shape.ts";

export type Ink = "edge" | "hidden" | "dim" | "frame" | "wall" | "light";
export type Mark =
  | { kind: "line"; ink: Ink; pts: Point[]; closed?: boolean }
  | { kind: "fill"; ink: Ink; rings: Point[][] }
  | { kind: "text"; ink: Ink; at: Point; text: string; high: number; anchor?: "start" | "middle" | "end"; turn?: number };
/** Marks on paper: mm, x to the right, y down from the top left corner. */
export type Sheet = { w: number; h: number; name: string; scale: string; marks: Mark[] };

const A3 = { w: 420, h: 297, edge: 10 };
/** The scales drawings are made at: paper over life. */
const SCALES = [20, 10, 5, 2, 1, 1 / 2, 1 / 5, 1 / 10, 1 / 20, 1 / 50, 1 / 100, 1 / 200, 1 / 500, 1 / 1000, 1 / 2000, 1 / 5000];
const sayScale = (s: number) => (s >= 1 ? `${s}:1` : `1:${Math.round(1 / s)}`);
const say = (mm: number) => String(Number(mm.toFixed(mm < 100 ? 1 : 0)));

// ------------------------------------------------------------------ what a view shows

type View = { right: Vec; up: Vec; near: Vec };
const FRONT: View = { right: [1, 0, 0], up: [0, 0, 1], near: [0, -1, 0] };
const TOP: View = { right: [1, 0, 0], up: [0, 1, 0], near: [0, 0, 1] };
const SIDE: View = { right: [0, 1, 0], up: [0, 0, 1], near: [1, 0, 0] };
const S = Math.SQRT1_2;
const CORNER: View = { right: [S, S, 0], up: [-0.40825, 0.40825, 0.8165], near: [0.57735, -0.57735, 0.57735] };

const dot = (a: Vec, x: number, y: number, z: number) => a[0] * x + a[1] * y + a[2] * z;

/** The lines a mesh shows from one side, in mm on the view's own axes, and the box they are in. */
export function look({ points, tris }: Mesh, view: View, hiddenToo: boolean, grain = 1000): { seen: Point[][]; hidden: Point[][]; box: { x: number; y: number; w: number; h: number } } {
  const count = points.length / 3;
  const [u, v, near] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
  let [u0, u1, v0, v1, n0, n1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    u[i] = dot(view.right, x, y, z);
    v[i] = dot(view.up, x, y, z);
    near[i] = dot(view.near, x, y, z);
    [u0, u1, v0, v1, n0, n1] = [Math.min(u0, u[i]), Math.max(u1, u[i]), Math.min(v0, v[i]), Math.max(v1, v[i]), Math.min(n0, near[i]), Math.max(n1, near[i])];
  }
  const box = { x: u0, y: v0, w: u1 - u0, h: v1 - v0 };
  const px = Math.max(box.w, box.h, 1e-6) / grain; // mm to a pixel of the depth buffer
  const [W, H] = [Math.ceil(box.w / px) + 5, Math.ceil(box.h / px) + 5];
  const X = (i: number) => (u[i] - u0) / px + 2;
  const Y = (i: number) => (v[i] - v0) / px + 2;

  // How near the nearest surface is at every pixel.
  const depth = new Float32Array(W * H).fill(-Infinity);
  const faces = tris.length / 3;
  const normal = new Float32Array(faces * 3);
  for (let t = 0; t < faces; t++) {
    const [a, b, c] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]];
    const [ax, ay, az] = [points[a * 3], points[a * 3 + 1], points[a * 3 + 2]];
    const [ex, ey, ez] = [points[b * 3] - ax, points[b * 3 + 1] - ay, points[b * 3 + 2] - az];
    const [fx, fy, fz] = [points[c * 3] - ax, points[c * 3 + 1] - ay, points[c * 3 + 2] - az];
    const n: Vec = [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
    const l = Math.hypot(...n) || 1;
    normal.set([n[0] / l, n[1] / l, n[2] / l], t * 3);
    const [xa, ya, xb, yb, xc, yc] = [X(a), Y(a), X(b), Y(b), X(c), Y(c)];
    const area = (xb - xa) * (yc - ya) - (xc - xa) * (yb - ya);
    if (Math.abs(area) < 1e-9) continue; // edge on
    const [left, right] = [Math.max(0, Math.ceil(Math.min(xa, xb, xc) - 0.5)), Math.min(W - 1, Math.floor(Math.max(xa, xb, xc) + 0.5))];
    const [low, high] = [Math.max(0, Math.ceil(Math.min(ya, yb, yc) - 0.5)), Math.min(H - 1, Math.floor(Math.max(ya, yb, yc) + 0.5))];
    for (let y = low; y <= high; y++) {
      for (let x = left; x <= right; x++) {
        const wb = ((x - xa) * (yc - ya) - (xc - xa) * (y - ya)) / area;
        const wc = ((xb - xa) * (y - ya) - (x - xa) * (yb - ya)) / area;
        if (wb < -1e-4 || wc < -1e-4 || wb + wc > 1.0001) continue;
        const at = near[a] + wb * (near[b] - near[a]) + wc * (near[c] - near[a]);
        if (at > depth[y * W + x]) depth[y * W + x] = at;
      }
    }
  }

  // The lines: where two faces meet at an angle, and where a curved one turns away.
  const sides = new Map<number, [number, number, number]>(); // edge -> its two faces, and how many it had
  const key = (a: number, b: number) => (a < b ? a * count + b : b * count + a);
  for (let t = 0; t < faces; t++) {
    for (let k = 0; k < 3; k++) {
      const id = key(tris[t * 3 + k], tris[t * 3 + ((k + 1) % 3)]);
      const was = sides.get(id);
      if (!was) sides.set(id, [t, -1, 1]);
      else {
        was[1] = t;
        was[2]++;
      }
    }
  }
  const N = (t: number): Vec => [normal[t * 3], normal[t * 3 + 1], normal[t * 3 + 2]];
  const edges: { a: number; b: number; sharp: boolean; long: number }[] = [];
  for (const [id, [p, q, many]] of sides) {
    const [a, b] = [Math.floor(id / count), id % count];
    const [m, n] = [N(p), q >= 0 ? N(q) : null];
    const sharp = !n || many > 2 || dot(m, ...n) < 0.88; // over 28 degrees
    const turns = !!n && dot(view.near, ...m) > 1e-4 !== dot(view.near, ...n) > 1e-4;
    if (sharp || turns) edges.push({ a, b, sharp, long: Math.hypot(u[a] - u[b], v[a] - v[b]) });
  }
  edges.sort((a, b) => b.long - a.long);

  // Walk each line and ask, pixel by pixel, whether anything is in front of it.
  const slack = Math.max((n1 - n0) * 0.0025, px * 1.2);
  const inked = new Uint8Array(W * H);
  const seen: [Point, Point][] = [];
  const behind: [Point, Point][] = [];
  const covered = (x: number, y: number, at: number) => {
    let least = Infinity;
    const [cx, cy] = [Math.round(x), Math.round(y)];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) least = Math.min(least, depth[(cy + j) * W + cx + i] ?? -Infinity);
    return at < least - slack;
  };
  const isInked = (x: number, y: number) => inked[Math.round(y) * W + Math.round(x)] === 1;
  const walk = (only: boolean) => {
    for (const { a, b, sharp, long } of edges) {
      // Behind, a curve's outline is drawn when it is long, as a bore's is; a ball's many short ones would only be noise.
      if (long < px * 0.3 || (only && !sharp && long < px * grain * 0.03)) continue;
      const steps = Math.max(1, Math.ceil(long / px / 2));
      const at = (t: number): Point => [u[a] + (u[b] - u[a]) * t, v[a] + (v[b] - v[a]) * t];
      const flags = Array.from({ length: steps }, (_, i) => {
        const t = (i + 0.5) / steps;
        const [x, y] = [X(a) + (X(b) - X(a)) * t, Y(a) + (Y(b) - Y(a)) * t];
        const hid = covered(x, y, near[a] + (near[b] - near[a]) * t);
        return hid === only && !(isInked(x, y) && (only || steps > 2));
      });
      for (let i = 1; i < steps - 1; i++) if (flags[i] !== flags[i - 1] && flags[i - 1] === flags[i + 1]) flags[i] = flags[i - 1]; // one pixel's doubt
      for (let i = 0; i < steps; ) {
        const from = i;
        while (i < steps && flags[i] === flags[from]) i++;
        if (flags[from]) (only ? behind : seen).push([at(from / steps), at(i / steps)]);
      }
      for (let i = 0; i <= steps * 2; i++) {
        const t = i / (steps * 2);
        if (flags[Math.min(steps - 1, Math.floor(t * steps))]) inked[Math.round(Y(a) + (Y(b) - Y(a)) * t) * W + Math.round(X(a) + (X(b) - X(a)) * t)] = 1;
      }
    }
  };
  walk(false);
  if (hiddenToo) walk(true);
  return { seen: chain(seen, px), hidden: behind.length > 6000 ? [] : chain(behind, px), box };
}

/** Pieces of line that meet end to end, as one line, so a dash runs on round a curve and a file stays small. */
function chain(pieces: [Point, Point][], px: number): Point[][] {
  const spot = ([x, y]: Point) => `${Math.round(x / (px * 0.7))},${Math.round(y / (px * 0.7))}`;
  const ends = new Map<string, number[]>();
  pieces.forEach((piece, i) => piece.forEach((p) => ends.set(spot(p), [...(ends.get(spot(p)) ?? []), i])));
  const used = new Uint8Array(pieces.length);
  const grow = (line: Point[]) => {
    for (;;) {
      const [from, tip] = [line.at(-2)!, line.at(-1)!];
      const next = (ends.get(spot(tip)) ?? []).filter((i) => !used[i]).map((i) => ({ i, to: spot(pieces[i][0]) === spot(tip) ? pieces[i][1] : pieces[i][0] }));
      const ahead = next.find(({ to }) => {
        const [ax, ay, bx, by] = [tip[0] - from[0], tip[1] - from[1], to[0] - tip[0], to[1] - tip[1]];
        return (ax * bx + ay * by) / ((Math.hypot(ax, ay) || 1) * (Math.hypot(bx, by) || 1)) > 0.8;
      });
      if (!ahead) return line;
      used[ahead.i] = 1;
      line.push(ahead.to);
    }
  };
  return pieces.flatMap((piece, i) => {
    if (used[i]) return [];
    used[i] = 1;
    const line = grow(grow([...piece]).reverse());
    // Points in a straight line are one line.
    const lean = line.filter((p, k) => {
      if (!k || k === line.length - 1) return true;
      const [a, b] = [line[k - 1], line[k + 1]];
      return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > px * 0.05 * Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
    return [lean];
  });
}

// ------------------------------------------------------------------ marks

const line = (ink: Ink, ...pts: Point[]): Mark => ({ kind: "line", ink, pts });
const words = (at: Point, text: string, high = 3.2, more: Partial<Extract<Mark, { kind: "text" }>> = {}): Mark => ({ kind: "text", ink: "dim", at, text, high, anchor: "middle", ...more });
const arrow = ([x, y]: Point, [dx, dy]: Point): Mark => ({ kind: "fill", ink: "dim", rings: [[[x, y], [x - dx * 2.6 - dy * 0.55, y - dy * 2.6 + dx * 0.55], [x - dx * 2.6 + dy * 0.55, y - dy * 2.6 - dx * 0.55]]] });

/** A size across: its two extension lines, the line between, an arrow at each end and the number. */
function across(x0: number, x1: number, from: number, y: number, text: string): Mark[] {
  const way = Math.sign(y - from) || 1;
  const tight = x1 - x0 < 12;
  return [
    ...[x0, x1].map((x) => line("dim", [x, from + way * 1.2], [x, y + way * 1.6])),
    line("dim", [x0 - (tight ? 5 : 0), y], [x1 + (tight ? 5 : 0), y]),
    arrow([x0, y], [tight ? 1 : -1, 0]),
    arrow([x1, y], [tight ? -1 : 1, 0]),
    words([(x0 + x1) / 2, y - 1.3], text),
  ];
}
/** The same, upright: the number reads from the right, as drawings have it. */
function upright(y0: number, y1: number, from: number, x: number, text: string): Mark[] {
  const way = Math.sign(x - from) || 1;
  const tight = y1 - y0 < 12;
  return [
    ...[y0, y1].map((y) => line("dim", [from + way * 1.2, y], [x + way * 1.6, y])),
    line("dim", [x, y0 - (tight ? 5 : 0)], [x, y1 + (tight ? 5 : 0)]),
    arrow([x, y0], [0, tight ? 1 : -1]),
    arrow([x, y1], [0, tight ? -1 : 1]),
    words([x - 1.3, (y0 + y1) / 2], text, 3.2, { turn: -90 }),
  ];
}

/** The border, and the box in the corner that says what this is. */
function framed(name: string, scale: string, notes: [string, string][], date: string): Mark[] {
  const { w, h, edge } = A3;
  const [x, y] = [w - edge - 150, h - edge - 27];
  const cell = (cx: number, cy: number, label: string, value: string, high = 3.4): Mark[] => [words([cx, cy + 3.6], label, 2.1, { anchor: "start", ink: "frame" }), words([cx, cy + 9.6], value, high, { anchor: "start", ink: "frame" })];
  return [
    { kind: "line", ink: "frame", closed: true, pts: [[edge, edge], [w - edge, edge], [w - edge, h - edge], [edge, h - edge]] },
    { kind: "line", ink: "frame", closed: true, pts: [[x, y], [w - edge, y], [w - edge, h - edge], [x, h - edge]] },
    line("frame", [x, y + 14], [w - edge, y + 14]),
    ...cell(x + 3, y, "TITLE", name.length > 34 ? `${name.slice(0, 33)}…` : name, name.length > 22 ? 4 : 5.2),
    ...[["SCALE", scale] as [string, string], ...notes, ["DATE", date] as [string, string]].flatMap(([label, value], i, all) => [...cell(x + 3 + (150 * i) / all.length, y + 14, label, value), ...(i ? [line("frame", [x + (150 * i) / all.length, y + 14], [x + (150 * i) / all.length, h - edge])] : [])]),
    words([w - edge - 3, y + 9.6], "ARCANUS AR ENGINE", 2.3, { anchor: "end", ink: "frame" }),
  ];
}

/** The round holes of a recipe that run straight along x, y or z: which view shows them as circles, where, and how wide. */
type Hole = { view: "front" | "top" | "side"; at: Point; dia: number };
function holesIn(parts: Part[]): Hole[] {
  return parts.flatMap((part): Hole[] => {
    if (part.kind !== "rod" || part.op !== "cut" || part.sides || !part.size || part.size[0] !== part.size[1]) return [];
    const [tx, ty, tz] = part.turn ?? [0, 0, 0];
    if (tz % 90 || (tx % 180 && ty % 180)) return [];
    const [x, y, z] = part.at ?? [0, 0, 0];
    const dia = part.size[0];
    if (tx % 180 === 0 && ty % 180 === 0) return [{ view: "top", at: [x, y], dia }];
    if (Math.abs(tx % 180) === 90 && ty % 180 === 0) return [{ view: "front", at: [x, z], dia }];
    return Math.abs(ty % 180) === 90 && tx % 180 === 0 ? [{ view: "side", at: [y, z], dia }] : [];
  });
}

/**
 * The three views, the corner view and the sizes of a solid, on an A3 sheet. `parts`: what it was made of, for its holes.
 * `volume` in cubic mm, for the title block.
 */
export function blueprint(mesh: Mesh, about: { name: string; parts?: Part[]; volume?: number; date: string }): Sheet {
  const views = { front: look(mesh, FRONT, true), top: look(mesh, TOP, true), side: look(mesh, SIDE, true), corner: look(mesh, CORNER, false) };
  const [W, H] = [views.front.box.w, views.front.box.h];
  const D = views.top.box.h;
  const { w, h, edge } = A3;
  const gap = 26; // room between views, for a size each
  const room = { x: edge + 20, y: edge + 12, w: w - 2 * edge - 30, h: h - 2 * edge - 24 };
  // The corner view has the top right; the title block the foot of the right. The three views fit beside both.
  const under = (s: number) => (room.x + 6 + (W + D) * s + gap + 4 > w - edge - 150 ? 20 : 0); // the side view's size stays over the title block
  const scale = SCALES.find((s) => (W + D) * s + gap + 14 <= room.w && (H + D) * s + gap + 14 <= room.h - under(s)) ?? SCALES.at(-1)!;
  const [fw, fh, dd] = [W * scale, H * scale, D * scale];
  const left = room.x + 6;
  const tall = dd + gap + fh;
  const topY = room.y + Math.max(0, (room.h - under(scale) - tall - 14) / 2) + 2;
  const at = {
    top: { x: left, y: topY },
    front: { x: left, y: topY + dd + gap },
    side: { x: left + fw + gap, y: topY + dd + gap },
  };
  const put = (view: keyof typeof at): Mark[] => {
    const { seen, hidden, box } = views[view];
    const to = ([x, y]: Point): Point => [at[view].x + (x - box.x) * scale, at[view].y + (box.y + box.h - y) * scale];
    return [...hidden.map((pts): Mark => ({ kind: "line", ink: "hidden", pts: pts.map(to) })), ...seen.map((pts): Mark => ({ kind: "line", ink: "edge", pts: pts.map(to) }))];
  };
  const marks: Mark[] = [...put("top"), ...put("front"), ...put("side")];
  const round = about.parts?.length && Math.abs(W - D) < W * 0.002 && about.parts.some((p) => !p.op && (p.kind === "lathe" || (p.kind === "rod" && !p.sides)) && !p.turn);
  marks.push(
    ...across(at.front.x, at.front.x + fw, at.front.y + fh, at.front.y + fh + 10, `${round ? "Ø" : ""}${say(W)}`),
    ...upright(at.front.y, at.front.y + fh, at.front.x, at.front.x - 10, say(H)),
    ...upright(at.top.y, at.top.y + dd, at.top.x, at.top.x - 10, say(D)),
    ...across(at.side.x, at.side.x + dd, at.side.y + fh, at.side.y + fh + 10, say(D)),
    words([at.top.x + fw / 2, at.top.y - 3.4], "TOP", 2.6),
    words([at.front.x + fw / 2, at.front.y - 3.4], "FRONT", 2.6),
    words([at.side.x + dd / 2, at.side.y - 3.4], "RIGHT SIDE", 2.6),
  );
  // Holes of one size in a view are said once, at the first of them. The kernel put the solid's middle over the origin.
  const boxOf = { front: views.front.box, top: views.top.box, side: views.side.box };
  const groups = new Map<string, Omit<Hole, "at"> & { at: Point[] }>();
  for (const hole of holesIn(about.parts ?? [])) {
    const id = `${hole.view} ${hole.dia.toFixed(2)}`;
    const group = groups.get(id) ?? { ...hole, at: [] };
    if (!group.at.some(([x, y]) => Math.hypot(x - hole.at[0], y - hole.at[1]) < 0.01)) group.at.push(hole.at);
    groups.set(id, group);
  }
  const told: Record<string, number> = {};
  for (const { view, dia, at: spots } of [...groups.values()].slice(0, 6)) {
    const box = boxOf[view];
    const to = ([x, y]: Point): Point => [at[view].x + (x - box.x) * scale, at[view].y + (box.y + box.h - y) * scale];
    const r = (dia / 2) * scale;
    for (const spot of spots.slice(0, 40)) {
      const [x, y] = to(spot);
      marks.push(line("light", [x - r - 1.5, y], [x + r + 1.5, y]), line("light", [x, y - r - 1.5], [x, y + r + 1.5]));
    }
    const [x, y] = to([...spots].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]);
    const n = (told[view] = (told[view] ?? 0) + 1);
    const tip: Point = [x + r * S, y - r * S];
    const bend: Point = [tip[0] + 5 + n * 3, Math.min(tip[1], at[view].y) - 3 - n * 4.4];
    marks.push(line("dim", tip, bend, [bend[0] + 4, bend[1]]), arrow(tip, [(tip[0] - bend[0]) / Math.hypot(tip[0] - bend[0], tip[1] - bend[1]), (tip[1] - bend[1]) / Math.hypot(tip[0] - bend[0], tip[1] - bend[1])]), words([bend[0] + 5, bend[1] + 1.1], `${spots.length > 1 ? `${spots.length} × ` : ""}Ø${say(dia)}`, 3.2, { anchor: "start" }));
  }
  // From the corner, as large as the room beside the top view allows.
  const { seen, box } = views.corner;
  const free = { x: at.side.x + 4, y: edge + 8, w: w - edge - 8 - at.side.x - 4, h: at.front.y - 14 - edge - 8 };
  const alone = Math.min(free.w / box.w, free.h / box.h, scale * 1.4);
  if (free.w > 25 && free.h > 25) {
    const off: Point = [free.x + (free.w - box.w * alone) / 2, free.y + (free.h - box.h * alone) / 2];
    marks.push(...seen.map((pts): Mark => ({ kind: "line", ink: "edge", pts: pts.map(([x, y]): Point => [off[0] + (x - box.x) * alone, off[1] + (box.y + box.h - y) * alone]) })));
  }
  const says = sayScale(scale);
  marks.push(...framed(about.name, says, [["UNITS", "mm"], ["PROJECTION", "3rd angle"], ...(about.volume ? [["MATERIAL", about.volume >= 1e8 ? `${(about.volume / 1e9).toFixed(2)} m³` : `${(about.volume / 1000).toFixed(about.volume < 1e4 ? 1 : 0)} cm³`] as [string, string]] : [])], about.date));
  return { w, h, name: about.name, scale: says, marks };
}

/** A floor plan's sheet. `walls`: what is left of its walls once every room and opening is cut out (kernel.walls). */
export function planSheet(plan: Plan, walls: Point[][], about: { name: string; date: string }): Sheet {
  const { w, h, edge } = A3;
  const room = { w: w - 2 * edge - 60, h: h - 2 * edge - 68 };
  const scale = SCALES.find((s) => s <= 1 && plan.w * s <= room.w && plan.d * s <= room.h) ?? SCALES.at(-1)!;
  const [pw, pd] = [plan.w * scale, plan.d * scale];
  const [x0, y0] = [(w - pw) / 2 + 6, edge + 24 + (room.h - pd) / 2];
  const to = ([x, y]: Point): Point => [x0 + x * scale, y0 + pd - y * scale];
  const marks: Mark[] = [{ kind: "fill", ink: "wall", rings: walls.map((ring) => ring.map(to)) }];
  for (const o of plan.openings) {
    const [cx, cy] = o.at;
    const half = o.wide / 2;
    const thick = o.kind === "window" || o.kind === "front" || o.kind === "garage" ? plan.outer / 2 : plan.inner / 2;
    const turn = (along: number, off: number): Point => to(o.side === "x" ? [cx + along, cy + off] : [cx + off, cy + along]);
    if (o.kind === "window") marks.push(...[-1, 0, 1].map((k) => line(k ? "edge" : "light", turn(-half, k * thick), turn(half, k * thick))));
    else if (o.kind === "garage") marks.push({ kind: "line", ink: "hidden", pts: [turn(-half, 0), turn(half, 0)] });
    else if (o.kind !== "gap") {
      const open = Array.from({ length: 13 }, (_, i): Point => { const a = (Math.PI / 2) * (i / 12); return turn(-half + o.wide * Math.cos(a), o.into * (thick + o.wide * Math.sin(a))); });
      marks.push(line("edge", turn(-half, o.into * thick), open.at(-1)!), { kind: "line", ink: "light", pts: open });
    }
  }
  for (const r of plan.rooms) {
    const [cx, cy] = to([r.x + r.w / 2, r.y + r.d / 2]);
    const [wide, deep] = [r.w * scale, r.d * scale];
    const high = Math.min(4, (wide * 0.98) / r.name.length, deep * 0.3);
    if (high < 1) continue;
    const small = Math.min(high * 0.72, wide / 14);
    const size = `${(r.w / 1000).toFixed(2)} × ${(r.d / 1000).toFixed(2)} m`;
    const area = `${((r.w * r.d) / 1e6).toFixed(1)} m²`;
    // A low room, a hallway, has room for one line under its name.
    const under = deep > high * 5 ? [size, area] : [wide > high * 16 ? `${size} · ${area}` : area];
    marks.push(words([cx, cy - 0.3], r.name.toUpperCase(), high, { ink: "edge" }), ...under.map((text, i) => words([cx, cy + high * 0.45 + small * 1.5 * (i + 0.65)], text, small)));
  }
  // Sizes along the front and the left: each room's, then the whole.
  const cuts = (list: [number, number][]) => [...new Set(list.flat().map((n) => Math.round(n)))].sort((a, b) => a - b);
  const xs = cuts(plan.rooms.filter((r) => r.y <= plan.outer + 1).map((r) => [r.x, r.x + r.w]));
  const ys = cuts(plan.rooms.filter((r) => r.x <= plan.outer + 1).map((r) => [r.y, r.y + r.d]));
  for (let i = 0; i + 1 < xs.length; i++) if (xs[i + 1] - xs[i] > plan.inner * 2.2) marks.push(...across(x0 + xs[i] * scale, x0 + xs[i + 1] * scale, y0 + pd, y0 + pd + 8, say(xs[i + 1] - xs[i])));
  for (let i = 0; i + 1 < ys.length; i++) if (ys[i + 1] - ys[i] > plan.inner * 2.2) marks.push(...upright(y0 + pd - ys[i + 1] * scale, y0 + pd - ys[i] * scale, x0, x0 - 8, say(ys[i + 1] - ys[i])));
  marks.push(...across(x0, x0 + pw, y0 + pd, y0 + pd + 17, say(plan.w)), ...upright(y0, y0 + pd, x0, x0 - 17, say(plan.d)));
  const says = sayScale(scale);
  marks.push(...framed(about.name, says, [["UNITS", "mm"], ["FLOOR AREA", `${floorArea(plan).toFixed(1)} m²`], ["CEILING", sayLength(plan.h)]], about.date));
  return { w, h, name: about.name, scale: says, marks };
}

// ------------------------------------------------------------------ written out

const xml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const n = (v: number) => String(Number(v.toFixed(2)));
const WEIGHT: Record<Ink, number> = { edge: 0.5, hidden: 0.25, dim: 0.18, frame: 0.35, wall: 0, light: 0.13 };

/** As a picture that prints at its true scale: black on white, or `blue`, light on blue, as on the AR Engine's screen. */
export function writeSvg(sheet: Sheet, blue = false): string {
  const color: Record<Ink, string> = blue ? { edge: "#f4f9ff", hidden: "#8fb6e0", dim: "#a9cbee", frame: "#c5dcf5", wall: "#f4f9ff", light: "#7ba5d3" } : { edge: "#111418", hidden: "#5a6370", dim: "#2f5f9e", frame: "#111418", wall: "#22262c", light: "#8b95a2" };
  const path = (pts: Point[], closed?: boolean) => `M${pts.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}${closed ? "Z" : ""}`;
  // One path for every ink keeps a drawing of thousands of lines a small, quick file.
  const lines = (["light", "hidden", "dim", "frame", "edge"] as Ink[]).flatMap((ink) => {
    const d = sheet.marks.flatMap((m) => (m.kind === "line" && m.ink === ink && m.pts.length > 1 ? [path(m.pts, m.closed)] : [])).join("");
    return d ? [`<path d="${d}" stroke="${color[ink]}" stroke-width="${WEIGHT[ink]}"${ink === "hidden" ? ' stroke-dasharray="2 1.1"' : ""}/>`] : [];
  });
  const fills = sheet.marks.flatMap((m) => (m.kind === "fill" ? [`<path d="${m.rings.map((r) => path(r, true)).join("")}" fill="${color[m.ink]}" fill-rule="evenodd" stroke="none"/>`] : []));
  const texts = sheet.marks.flatMap((m) => (m.kind === "text" ? [`<text x="${n(m.at[0])}" y="${n(m.at[1])}" font-size="${n(m.high * 1.38)}" fill="${color[m.ink]}" text-anchor="${m.anchor ?? "middle"}"${m.turn ? ` transform="rotate(${m.turn} ${n(m.at[0])} ${n(m.at[1])})"` : ""}>${xml(m.text)}</text>`] : []));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${sheet.w}mm" height="${sheet.h}mm" viewBox="0 0 ${sheet.w} ${sheet.h}" role="img"><title>${xml(sheet.name)}, ${sheet.scale}</title><rect width="${sheet.w}" height="${sheet.h}" fill="${blue ? "#12365f" : "#ffffff"}"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${fills.join("")}${lines.join("")}</g><g font-family="ui-sans-serif, system-ui, 'Segoe UI', Arial, sans-serif">${texts.join("")}</g></svg>`;
}

/** For a CAD program: DXF R12, the one every one of them reads. Lines and words on a layer for each ink, in paper mm. */
export function writeDxf(sheet: Sheet): string {
  const out: (string | number)[] = [];
  const put = (...pairs: (string | number)[]) => out.push(...pairs);
  const LAYERS: Record<Ink, [string, number, string]> = { edge: ["VISIBLE", 7, "CONTINUOUS"], hidden: ["HIDDEN", 8, "DASHED"], dim: ["DIMENSIONS", 5, "CONTINUOUS"], frame: ["TITLE", 7, "CONTINUOUS"], wall: ["WALLS", 7, "CONTINUOUS"], light: ["CENTER", 9, "CONTINUOUS"] };
  const y = (v: number) => n(sheet.h - v); // CAD counts up from the foot
  put(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4, 0, "ENDSEC");
  put(0, "SECTION", 2, "TABLES", 0, "TABLE", 2, "LTYPE", 70, 2);
  put(0, "LTYPE", 2, "CONTINUOUS", 70, 0, 3, "Solid", 72, 65, 73, 0, 40, 0);
  put(0, "LTYPE", 2, "DASHED", 70, 0, 3, "Dashed", 72, 65, 73, 2, 40, 3.1, 49, 2, 49, -1.1, 0, "ENDTAB");
  put(0, "TABLE", 2, "LAYER", 70, 6);
  for (const [name, color, type] of Object.values(LAYERS)) put(0, "LAYER", 2, name, 70, 0, 62, color, 6, type);
  put(0, "ENDTAB", 0, "ENDSEC", 0, "SECTION", 2, "ENTITIES");
  const strokes = (ink: Ink, pts: Point[], closed?: boolean) => {
    const all = closed ? [...pts, pts[0]] : pts;
    for (let i = 0; i + 1 < all.length; i++) put(0, "LINE", 8, LAYERS[ink][0], 10, n(all[i][0]), 20, y(all[i][1]), 30, 0, 11, n(all[i + 1][0]), 21, y(all[i + 1][1]), 31, 0);
  };
  for (const m of sheet.marks) {
    if (m.kind === "line") strokes(m.ink, m.pts, m.closed);
    else if (m.kind === "fill") m.rings.forEach((ring) => strokes(m.ink, ring, true));
    else {
      const how = { start: 0, middle: 1, end: 2 }[m.anchor ?? "middle"];
      // R12 has no Unicode: a diameter is %%c, and what else isn't ASCII is spelled.
      const text = m.text.replaceAll("Ø", "%%c").replaceAll("×", "x").replaceAll("²", "2").replaceAll("³", "3").replaceAll("…", "...").normalize("NFD").replace(/[^\x20-\x7e]/g, "");
      put(0, "TEXT", 8, LAYERS[m.ink][0], 10, n(m.at[0]), 20, y(m.at[1]), 30, 0, 40, n(m.high), 1, text, 50, -(m.turn ?? 0), 72, how, 11, n(m.at[0]), 21, y(m.at[1]), 31, 0);
    }
  }
  put(0, "ENDSEC", 0, "EOF");
  const lines: string[] = [];
  for (let i = 0; i < out.length; i += 2) lines.push(String(out[i]).padStart(3), String(out[i + 1]));
  return `${lines.join("\r\n")}\r\n`;
}
