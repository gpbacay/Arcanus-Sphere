"use client";

// The Graph Engine: the files as a sphere, and Arcanus's thinking turning round it. The root folder sits on the center
// point and every folder and file branches outward; the whole tree revolves around that center. Flat and plain: a
// folder is a cuboctahedron, a file a small ball, every edge a thin line (dashed for a link, dotted for a mention), each
// node named where it sits. Click a node to open it; click an edge to light the two nodes it joins; the search finds one.
//
// Round it turn the Graph of Thought's rings, built like the orb's outer rings (sphere/orb.ts), each on its own tilted
// axis. Nothing on them is decoration. A ring is one recent reasoning and is only there while it is: its bar is a curve
// of the ring itself, from its first thought to its last, so its length is how much thinking it took; its thoughts are
// slices standing on that curve, taller and colored by how they went; an edge that skips back is a smaller circle of
// the same curve. The rings turn only while Arcanus is thinking, and hold still when it is not. A thought reaches a
// file along that same curve, then a straight line at 90° to it; ties stack off the ring and leave from their own
// points (links.ts tieSweep). Click a thought to light the files it used.
// Drawn while this artifact is the open tab. Capped at 30 frames so it does not starve the models the way a free loop would.
import { FileText, Folder, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { mind } from "@/modules/mind";
import { errorText, useStore } from "@/shared/store";
import { workspace } from "./fs";
import { ide, openDir, openFile } from "./ide";
import { coreLayout, graphRoot, neighbors, path, RINGS, thoughtRings, tieLanes, tieStarts, tieSweep, type Edge, type Graph, type Kind, type Placed, type Point, type Tie } from "./links";
import { noteGraph, openNote } from "./notes";

const GOLD = new THREE.Color("#ff9a2e");
const HOT = new THREE.Color("#fff1c9");
const FILE = new THREE.Color("#ffb25a");
const FOLDER = new THREE.Color("#ff7a18");
const DIM = new THREE.Color("#6a3814");
const DARK = new THREE.Color("#140a04");
const THOUGHT: Record<Placed["status"], THREE.Color> = { active: HOT, complete: new THREE.Color("#ffc27a"), failed: new THREE.Color("#ff6b5a") };
const name = (id: string) => (id.startsWith("?") ? id.slice(1) : (id.split("/").pop() ?? id));
const PICK = 12; // px: how near the pointer a node must be to point at it
const PICK_EDGE = 5; // px: how near an edge
const FRAME = 1000 / 30;
const FADE = 2_000; // ms: a thought's hold on a file fades out over its last two seconds

/** The rings, from the inside out (newest reasoning first): radius, tilt (x, z), how fast and which way each turns while thinking. */
const RING = [
  { radius: 1.2, tilt: [0.42, 0.12], speed: 0.5 },
  { radius: 1.34, tilt: [1.15, -0.5], speed: -0.36 },
  { radius: 1.48, tilt: [-0.75, 0.9], speed: 0.28 },
] as const;
const SLICE = 0.075; // radians: one slice of a ring's bar, cut like the orb's
const OUTER = RING[RING.length - 1].radius;

/** How each kind of edge is drawn: a thin line, dashed where it is a link a note wrote, dotted where it is only a mention. */
const DRAWN: { kind: Kind; opacity: number; dash?: [number, number] }[] = [
  { kind: "folder", opacity: 0.55 },
  { kind: "import", opacity: 0.45 },
  { kind: "link", opacity: 0.6, dash: [0.03, 0.02] },
  { kind: "mention", opacity: 0.4, dash: [0.008, 0.02] },
];

/** A cuboctahedron of radius 1: the twelve midpoints of a cube's edges, every permutation of (±1, ±1, 0). */
function cuboctahedron(): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) points.push(new THREE.Vector3(a, b, 0), new THREE.Vector3(a, 0, b), new THREE.Vector3(0, a, b));
  return new ConvexGeometry(points.map((p) => p.multiplyScalar(Math.SQRT1_2)));
}

/** A chord bent away from the origin, so a link reads as a trace and does not cut through the center. */
function bow(a: Point, b: Point): Point[] {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const mz = (a.z + b.z) / 2;
  let ox = mx;
  let oy = my;
  let oz = mz;
  let len = Math.hypot(mx, my, mz);
  if (len < 0.08) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const side = Math.abs(dy) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    ox = dy * side.z - dz * side.y;
    oy = dz * side.x - dx * side.z;
    oz = dx * side.y - dy * side.x;
    len = Math.hypot(ox, oy, oz) || 1;
  }
  const lift = 0.22;
  const c = { x: mx + (ox / len) * lift, y: my + (oy / len) * lift, z: mz + (oz / len) * lift };
  const n = 7;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      z: u * u * a.z + 2 * u * t * c.z + t * t * b.z,
    };
  });
}

/** The points an edge is drawn through: straight from a folder to what it holds, bowed for the rest. */
const course = ([a, b, k]: Edge, at: Map<string, Point>): Point[] | null => {
  const [A, B] = [at.get(a), at.get(b)];
  return A && B ? (k === "folder" ? [A, B] : bow(A, B)) : null;
};

/** Line segments through each edge's points, as one geometry. */
function segments(edges: Edge[], at: Map<string, Point>): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (const edge of edges) {
    const line = course(edge, at);
    if (!line) continue;
    for (let i = 1; i < line.length; i++) pts.push(new THREE.Vector3(line[i - 1].x, line[i - 1].y, line[i - 1].z), new THREE.Vector3(line[i].x, line[i].y, line[i].z));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/** How far a point is from the segment p-q, on the screen. */
function toSegment(x: number, y: number, p: { x: number; y: number }, q: { x: number; y: number }) {
  const [dx, dy] = [q.x - p.x, q.y - p.y];
  const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (p.x + t * dx), y - (p.y + t * dy));
}

/** A point round a ring, in the ring's own plane. */
const onRing = (radius: number, angle: number) => new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);

type Rings = { placed: Placed[]; edges: [string, string][]; ties: Tie[] };

type Stage = {
  render: () => void;
  face: (id: string) => void;
  /** Light `near` and the edges in `lit`, dim the rest; nothing lit when `near` is empty. */
  paint: (near: Set<string>, lit: Edge[], current: string) => void;
  /** Put the Graph of Thought on the rings. */
  think: (rings: Rings) => void;
  pick: (x: number, y: number) => string | null;
  pickThought: (x: number, y: number) => string | null;
  pickEdge: (x: number, y: number) => Edge | null;
  dispose: () => void;
};

type Labels = { files: Map<string, HTMLSpanElement>; thoughts: Map<string, HTMLSpanElement> };

function build(mount: HTMLElement, graph: Graph, at: Map<string, Point>, root: string, size: (id: string) => number, labels: Labels, hold: { current: boolean }): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  mount.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 50);
  camera.position.set(0.55, 0.72, 2.15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.55;
  controls.target.set(0, 0, 0);
  controls.minDistance = 0.45;
  controls.maxDistance = 8;
  // A light that turns with the camera, so the faces of a folder or a ring slice read from any side, and nothing glows.
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(0.4, 0.8, 1);
  camera.add(sun);
  scene.add(camera);

  const disposables: { dispose: () => void }[] = [renderer, controls];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

  // ---- the files

  const spin = new THREE.Group();
  scene.add(spin);

  const lines = DRAWN.map((style) => {
    const material = keep(
      style.dash
        ? new THREE.LineDashedMaterial({ color: GOLD, transparent: true, opacity: style.opacity, dashSize: style.dash[0], gapSize: style.dash[1], depthWrite: false })
        : new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: style.opacity, depthWrite: false }),
    );
    const segs = new THREE.LineSegments(keep(segments(graph.edges.filter(([, , k]) => k === style.kind), at)), material);
    if (style.dash) segs.computeLineDistances();
    spin.add(segs);
    return { material, opacity: style.opacity };
  });
  const litLines = new THREE.LineSegments(new THREE.BufferGeometry(), keep(new THREE.LineBasicMaterial({ color: HOT, transparent: true, opacity: 1, depthWrite: false })));
  litLines.renderOrder = 1;
  spin.add(litLines);

  const dirs = new Set(graph.nodes.filter((n) => n.dir).map((n) => n.id));
  const groups = [false, true].flatMap((dir) => {
    const ids = graph.nodes.filter((n) => !!n.dir === dir).map((n) => n.id);
    if (!ids.length) return [];
    const mesh = new THREE.InstancedMesh(keep(dir ? cuboctahedron() : new THREE.IcosahedronGeometry(1, 1)), keep(new THREE.MeshLambertMaterial({ flatShading: true })), ids.length);
    mesh.count = ids.length;
    mesh.renderOrder = 2;
    const m = new THREE.Matrix4();
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.6, 0)); // a folder shows a corner, not a flat face
    ids.forEach((id, i) => {
      const p = at.get(id)!;
      const s = size(id);
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), dir ? turn : new THREE.Quaternion(), new THREE.Vector3(s, s, s)));
      mesh.setColorAt(i, id === root ? HOT : dir ? FOLDER : FILE);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    spin.add(mesh);
    return [{ ids, mesh }];
  });
  const missing = new Set(graph.nodes.filter((n) => n.missing).map((n) => n.id));

  // ---- the rings of thought

  const slice = keep(new THREE.BoxGeometry(1, 1, 1));
  const sliceMat = keep(new THREE.MeshLambertMaterial({ flatShading: true }));
  const curveMat = keep(new THREE.MeshLambertMaterial({ color: GOLD }));
  const arcMat = keep(new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: 0.6, depthWrite: false }));
  const rings = RING.map((r, i) => {
    const tilt = new THREE.Group();
    tilt.rotation.set(r.tilt[0], 0, r.tilt[1]);
    tilt.visible = false; // until a reasoning is on it
    const turn = new THREE.Group();
    tilt.add(turn);
    scene.add(tilt);
    return { ...r, i, tilt, turn, angle: i * 2.1, bar: null as THREE.InstancedMesh | null, curve: null as THREE.Mesh | null, arcs: null as THREE.LineSegments | null };
  });
  /** The thoughts of a ring, slices standing on its curve, taller while one is still running. */
  const barOf = (radius: number, thoughts: Placed[]) => {
    const width = Math.min(SLICE, thoughts.length > 1 ? thoughts[1].angle - thoughts[0].angle : SLICE) * radius * 0.8;
    const bar = new THREE.InstancedMesh(slice, sliceMat, thoughts.length);
    thoughts.forEach((t, k) => {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -t.angle - Math.PI / 2);
      const tall = t.status === "active" ? 0.075 : 0.05;
      bar.setMatrixAt(k, new THREE.Matrix4().compose(onRing(radius, t.angle), q, new THREE.Vector3(width, tall, 0.034)));
      bar.setColorAt(k, THOUGHT[t.status]);
    });
    return bar;
  };
  /** The bar between thoughts: an arc of the ring's own circle, from the first thought to the last. */
  const curveOf = (radius: number, thoughts: Placed[]) => {
    const span = thoughts[thoughts.length - 1].angle - thoughts[0].angle;
    if (span <= 0.08) return null;
    const geo = new THREE.TorusGeometry(radius, 0.011, 6, Math.max(16, Math.ceil(span * 28)), span);
    geo.rotateX(Math.PI / 2); // the torus lies in XY; this puts it on the ring's XZ circle
    geo.rotateY(-thoughts[0].angle); // so the arc starts at the first thought
    return new THREE.Mesh(geo, curveMat);
  };
  /** Where each thought sits: its ring, and its point in the ring's plane. */
  let beads = new Map<string, { ring: (typeof rings)[number]; local: THREE.Vector3 }>();
  let ties: Tie[] = [];
  let thinking = false;
  const tieLines = new THREE.LineSegments(new THREE.BufferGeometry(), keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false })));
  tieLines.frustumCulled = false;
  scene.add(tieLines);

  let radius = 0.01;
  for (const p of at.values()) radius = Math.max(radius, Math.hypot(p.x, p.y, p.z));

  const world = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const toward = new THREE.Vector3();
  /** Where a point (in world space) is on the screen, and how far round it faces you: 1 nearest you, -1 farthest. */
  const screenOf = (w: THREE.Vector3, reachOf: number) => {
    toward.copy(camera.position).normalize();
    projected.copy(w).project(camera);
    return { x: ((projected.x + 1) / 2) * mount.clientWidth, y: ((1 - projected.y) / 2) * mount.clientHeight, facing: w.dot(toward) / reachOf };
  };
  const screen = (p: Point) => screenOf(world.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld), radius);
  const beadAt = (id: string, out = world) => {
    const b = beads.get(id);
    return b ? b.ring.turn.localToWorld(out.copy(b.local)) : null;
  };
  let dimmed = false;
  let near = new Set<string>();
  const place = (el: HTMLElement, s: { x: number; y: number; facing: number }, below: number, faint: boolean) => {
    el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, ${below}px)`;
    const front = 0.35 + 0.65 * Math.max(0, Math.min(1, (s.facing + 1) / 2));
    el.style.opacity = String(faint ? front * 0.3 : front);
    el.style.zIndex = String(Math.round((s.facing + 1) * 100));
  };
  const render = () => {
    scene.updateMatrixWorld();
    renderer.render(scene, camera);
    // Every name shows; those round the back are fainter, and the unlit fade further while something is lit.
    for (const [id, el] of labels.files) {
      const p = at.get(id);
      if (p) place(el, screen(p), id === root ? 14 : 7, dimmed && !near.has(id));
    }
    for (const [id, el] of labels.thoughts) {
      const w = beadAt(id);
      if (w) place(el, screenOf(w, OUTER), 8, false);
    }
  };
  controls.addEventListener("change", render);

  /**
   * A thought reaches a file along the ring's own circle, then straight out at 90° to that circle.
   * Ties on one ring stack on their own heights, and ties that share a thought leave from their own points on it.
   * Rebuilt every frame: the ring and the files both turn.
   */
  const local = new THREE.Vector3();
  const nodeWorld = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const step = new THREE.Vector3();
  const reach = (now: number) => {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    const byRing = new Map<number, Tie[]>();
    for (const tie of ties) {
      const strength = tie.ends === null ? 1 : Math.max(0, Math.min(1, (tie.ends - now) / FADE));
      if (strength <= 0 || !beads.get(tie.thought) || !at.get(tie.node)) continue;
      const ring = beads.get(tie.thought)!.ring.i;
      const list = byRing.get(ring) ?? [];
      list.push(tie);
      byRing.set(ring, list);
    }
    const put = (v: THREE.Vector3) => {
      pos.push(v.x, v.y, v.z);
      col.push(c.r, c.g, c.b);
    };
    for (const group of byRing.values()) {
      const lanes = tieLanes(group.length);
      const count = new Map<string, number>();
      for (const tie of group) count.set(tie.thought, (count.get(tie.thought) ?? 0) + 1);
      const used = new Map<string, number>();
      group.forEach((tie, lane) => {
        const bead = beads.get(tie.thought)!;
        const p = at.get(tie.node)!;
        const slot = used.get(tie.thought) ?? 0;
        used.set(tie.thought, slot + 1);
        nodeWorld.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld);
        local.copy(nodeWorld);
        bead.ring.turn.worldToLocal(local); // the file, in the ring's own plane
        const end = Math.atan2(local.z, local.x); // so the last line is radial: 90° to the ring
        const start = tieStarts(Math.atan2(bead.local.z, bead.local.x), count.get(tie.thought)!)[slot];
        const { from, sweep } = tieSweep(start, end);
        const y = lanes[lane];
        const rad = bead.ring.radius;
        const m = bead.ring.turn.matrixWorld;
        const atAngle = (a: number, out: THREE.Vector3) => out.set(Math.cos(a) * rad, y, Math.sin(a) * rad).applyMatrix4(m);
        const strength = tie.ends === null ? 1 : Math.max(0, Math.min(1, (tie.ends - now) / FADE));
        c.copy(DARK).lerp(tie.ends === null ? HOT : GOLD, strength);
        const steps = Math.max(4, Math.ceil(Math.abs(sweep) / 0.07));
        atAngle(from, elbow);
        for (let k = 1; k <= steps; k++) {
          atAngle(from + (sweep * k) / steps, step);
          put(elbow);
          put(step);
          elbow.copy(step);
        }
        put(elbow); // the arc ends on the file's angle; this line leaves square to the ring
        put(nodeWorld);
      });
    }
    tieLines.geometry.dispose();
    tieLines.geometry = new THREE.BufferGeometry();
    tieLines.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    tieLines.geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  };

  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const half = Math.min(camera.fov / 2, (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI);
    const distance = (OUTER + 0.1) / Math.sin((half * Math.PI) / 180);
    camera.position.setLength(Math.max(distance, 1.4));
    controls.maxDistance = distance * 2.4;
    controls.update();
    renderer.setSize(w, h, false);
    render();
  };
  const resize = new ResizeObserver(fit);
  resize.observe(mount);
  fit();

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let drawn = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (document.hidden || mount.clientWidth < 2 || now - drawn < FRAME) return;
    const dt = Math.min(0.08, (now - drawn) / 1000);
    drawn = now;
    if (!reduced && !hold.current) spin.rotation.y += dt * 0.18;
    // The rings turn while Arcanus thinks, and only then: still rings mean it is not thinking.
    if (!reduced && thinking)
      for (const r of rings) {
        r.angle += dt * r.speed;
        r.turn.rotation.y = r.angle;
      }
    controls.update();
    scene.updateMatrixWorld();
    reach(Date.now());
    render();
  };
  raf = requestAnimationFrame(loop);

  return {
    render,
    face(id) {
      const p = at.get(id);
      if (!p) return;
      world.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld);
      // Turn to it, keeping the distance: read it before the camera moves, or facing the root would zoom right in.
      const distance = camera.position.length();
      if (world.length() < 0.05) camera.position.set(0.55, 0.72, 2.15).setLength(distance);
      else camera.position.copy(world).setLength(distance);
      controls.update();
      render();
    },
    paint(lit, edges, current) {
      near = lit;
      dimmed = lit.size > 0;
      const c = new THREE.Color();
      for (const { ids, mesh } of groups) {
        ids.forEach((id, i) => {
          if (id === root || id === current) c.copy(HOT);
          else if (dimmed && lit.has(id)) c.copy(HOT);
          else if (missing.has(id)) c.copy(DIM);
          else c.copy(dirs.has(id) ? FOLDER : FILE);
          if (dimmed && id !== root && id !== current && !lit.has(id)) c.multiplyScalar(0.3);
          mesh.setColorAt(i, c);
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      for (const l of lines) l.material.opacity = dimmed ? l.opacity * 0.3 : l.opacity;
      litLines.geometry.dispose();
      litLines.geometry = segments(edges, at);
      render();
    },
    think(model) {
      beads = new Map();
      ties = model.ties;
      thinking = model.placed.some((p) => p.status === "active");
      for (const r of rings) {
        r.bar?.removeFromParent();
        r.bar?.dispose();
        r.curve?.removeFromParent();
        r.curve?.geometry.dispose();
        r.arcs?.removeFromParent();
        r.arcs?.geometry.dispose();
        r.bar = null;
        r.curve = null;
        r.arcs = null;
        const mine = model.placed.filter((p) => p.ring === r.i);
        r.tilt.visible = mine.length > 0; // no reasoning, no ring
        if (!mine.length) continue;
        // The curve runs from the first thought to the last: the reasoning's length, no more. Its thoughts stand on it.
        r.bar = barOf(r.radius, mine);
        r.turn.add(r.bar);
        r.curve = curveOf(r.radius, mine);
        if (r.curve) r.turn.add(r.curve);
        for (const p of mine) beads.set(p.id, { ring: r, local: onRing(r.radius, p.angle) });
        // The curve already joins each thought to the next. An edge that skips back further is a smaller circle of the
        // same curve, so it reads as the ring and not as a straight chord.
        const index = new Map(mine.map((p, k) => [p.id, k]));
        const pts: THREE.Vector3[] = [];
        for (const [a, b] of model.edges) {
          const [ia, ib] = [index.get(a), index.get(b)];
          if (ia === undefined || ib === undefined || Math.abs(ib - ia) === 1) continue;
          const [start, end] = [mine[ia].angle, mine[ib].angle];
          const steps = Math.max(2, Math.ceil(Math.abs(end - start) / 0.08));
          const along = (k: number) => onRing(r.radius * 0.9, start + ((end - start) * k) / steps);
          for (let k = 1; k <= steps; k++) pts.push(along(k - 1), along(k));
        }
        if (pts.length) {
          r.arcs = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
          r.turn.add(r.arcs);
        }
      }
      render();
    },
    pick(x, y) {
      let best: string | null = null;
      let score = PICK;
      for (const [id, p] of at) {
        const s = screen(p);
        const d = Math.hypot(s.x - x, s.y - y) - s.facing; // of two under the pointer, the one in front
        if (d < score) [best, score] = [id, d];
      }
      return best;
    },
    pickThought(x, y) {
      let best: string | null = null;
      let score = PICK;
      for (const id of beads.keys()) {
        const s = screenOf(beadAt(id)!, OUTER);
        const d = Math.hypot(s.x - x, s.y - y) - s.facing;
        if (d < score) [best, score] = [id, d];
      }
      return best;
    },
    pickEdge(x, y) {
      let best: Edge | null = null;
      let score = PICK_EDGE;
      for (const edge of graph.edges) {
        const line = course(edge, at)?.map(screen);
        if (!line) continue;
        for (let i = 1; i < line.length; i++) {
          const d = toSegment(x, y, line[i - 1], line[i]);
          if (d < score) [best, score] = [edge, d];
        }
      }
      return best;
    },
    dispose() {
      cancelAnimationFrame(raf);
      resize.disconnect();
      litLines.geometry.dispose();
      tieLines.geometry.dispose();
      for (const r of rings) {
        r.bar?.dispose();
        r.curve?.geometry.dispose();
        r.arcs?.geometry.dispose();
      }
      for (const d of disposables) d.dispose();
      renderer.domElement.remove();
    },
  };
}

const SAID: Record<Kind, string> = { folder: "holds", link: "links to", import: "imports", mention: "names" };
const HITS = 8;

/** The nodes a search finds: a name that starts with it first, then one that holds it, then a path that does. */
function find(graph: Graph, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (id: string) => {
    const n = name(id).toLowerCase();
    return n.startsWith(q) ? 0 : n.includes(q) ? 1 : id.toLowerCase().includes(q) ? 2 : 3;
  };
  return graph.nodes
    .filter((n) => !n.missing && rank(n.id) < 3)
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.length - b.id.length)
    .slice(0, HITS);
}

export function NoteGraph({ current }: { current: string }) {
  const version = useStore(workspace, (s) => s.version);
  const thoughts = useStore(mind, (s) => s.thoughts);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [hoverThought, setHoverThought] = useState<string | null>(null);
  const [overEdge, setOverEdge] = useState(false);
  // The edge clicked: its two ends stay lit until another click. The node found by the search: lit until then too.
  const [chosen, setChosen] = useState<Edge | null>(null);
  const [found, setFound] = useState<string | null>(null);
  // The thought clicked on a ring: the files it used stay lit until another click.
  const [held, setHeld] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(0);
  const mount = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const stage = useRef<Stage | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const labels = useRef<Labels>({ files: new Map(), thoughts: new Map() });
  const hold = useRef(false);

  useEffect(() => {
    let live = true;
    noteGraph().then((g) => live && setGraph(g), (err) => live && setError(errorText(err)));
    return () => void (live = false);
  }, [version]);

  const at = useMemo(() => (graph ? coreLayout(graph) : new Map<string, Point>()), [graph]);
  const root = useMemo(() => (graph ? graphRoot(graph) : ""), [graph]);
  const degree = useMemo(() => {
    const d = new Map<string, number>();
    for (const [a, b] of graph?.edges ?? []) for (const id of [a, b]) d.set(id, (d.get(id) ?? 0) + 1);
    return d;
  }, [graph]);
  // Every tie, however old: the stage lets go of each as its time runs out, so this needs no clock.
  const rings = useMemo(() => thoughtRings(thoughts, graph ? graph.nodes.map((n) => n.id) : [], 0), [thoughts, graph]);
  const results = useMemo(() => (graph ? find(graph, query) : []), [graph, query]);

  useEffect(() => {
    const el = mount.current;
    if (!graph || !el) return;
    // Small: a folder a little bigger than a file, a busy node a little bigger again, the root the biggest.
    const size = (id: string) => (id === root ? 0.045 : (graph.nodes.find((n) => n.id === id)?.dir ? 0.026 : 0.018) + Math.min(Math.sqrt(degree.get(id) ?? 0) * 0.003, 0.012));
    let built: Stage;
    try {
      built = build(el, graph, at, root, size, labels.current, hold);
    } catch (err) {
      setError(`The 3D graph needs WebGL, which this browser could not start. ${errorText(err)}`);
      return;
    }
    stage.current = built;
    setChosen(null);
    setFound(null);
    return () => {
      built.dispose();
      stage.current = null;
    };
  }, [graph, at, degree, root]);
  useEffect(() => stage.current?.think(rings), [rings, graph]);

  const route = useMemo(() => (graph && !chosen && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, chosen, hover, current]);
  const lit = chosen || held ? null : (hover ?? found ?? (current || null));
  const used = useMemo(() => (held ? rings.ties.filter((t) => t.thought === held).map((t) => t.node) : []), [held, rings]);
  // What is lit: a chosen edge's two ends; else the node pointed at, found or open, what it connects to, and the way to it.
  const near = useMemo(() => {
    if (chosen) return new Set([chosen[0], chosen[1]]);
    if (held) return new Set(used);
    return new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []);
  }, [graph, chosen, held, used, lit, route]);

  useEffect(() => {
    if (!graph) return;
    hold.current = !!chosen || !!found || !!held; // what was clicked or found holds still, so it can be read
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    const edges = chosen ? [chosen] : held ? [] : graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`));
    stage.current?.paint(near, edges, current);
  }, [graph, chosen, found, held, lit, near, route, current]);
  useEffect(() => {
    if (current) stage.current?.face(current);
  }, [current, graph]);
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);

  if (error) return <p className="pane-note" role="alert">{error}</p>;
  if (!graph) return <p className="pane-note">Reading the files…</p>;

  const open = (id: string) => {
    const node = graph.nodes.find((n) => n.id === id);
    if (!node) return;
    if (node.dir) return void openDir(id);
    if (!node.missing) return void openFile(id).catch((err) => setError(errorText(err)));
    const from = graph.edges.find(([, b]) => b === id)?.[0] ?? "";
    void openNote(node.name, from).catch((err) => setError(errorText(err)));
  };
  /** Go to a node the search found: the sphere turns to it and lights it. Clicking it then opens it. */
  const go = (id: string) => {
    setChosen(null);
    setFound(id);
    stage.current?.face(id);
    setSearching(false);
    setQuery("");
  };
  const local = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const folders = graph.nodes.filter((n) => n.dir).length;
  const files = graph.nodes.filter((n) => !n.dir && !n.missing).length;
  const rootName = root ? name(root) : "Root";
  const shown = Math.min(RINGS, new Set(rings.placed.map((p) => p.ring)).size);
  const ringsSaid = shown === 0 ? "no thinking yet" : `${shown} ${shown === 1 ? "ring" : "rings"} of Arcanus's recent thinking round it`;
  // The thoughts named on their rings: those still running, and the one pointed at.
  const said = rings.placed.filter((p) => p.status === "active" || p.id === hoverThought || p.id === held);
  const heldThought = rings.placed.find((p) => p.id === held);
  const short = (p: Placed) => {
    const text = `${p.operation.replace("_", " ")} · ${p.content}`;
    return text.length > 56 ? `${text.slice(0, 55)}…` : text;
  };

  return (
    <div className="note-graph">
      <div
        ref={mount}
        className="note-graph-stage"
        role="img"
        aria-label={`The Graph Engine: a sphere of ${files} files and ${folders} folders around ${rootName}, and ${ringsSaid}. Drag to turn it.`}
        data-pointing={hover || hoverThought || overEdge ? true : undefined}
        onPointerDown={(e) => {
          hold.current = true;
          press.current = local(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons) {
            hold.current = true;
            return;
          }
          const p = local(e);
          const id = stage.current?.pick(p.x, p.y) ?? null;
          const thought = id ? null : (stage.current?.pickThought(p.x, p.y) ?? null);
          const edge = !id && !thought && !!stage.current?.pickEdge(p.x, p.y);
          hold.current = !!id || edge || !!chosen || !!found || !!held;
          if (id !== hover) setHover(id);
          if (thought !== hoverThought) setHoverThought(thought);
          if (edge !== overEdge) setOverEdge(edge);
        }}
        onPointerLeave={() => {
          hold.current = !!chosen || !!found || !!held;
          setHover(null);
          setHoverThought(null);
          setOverEdge(false);
        }}
        onPointerUp={(e) => {
          hold.current = !!chosen || !!found || !!held;
          const from = press.current;
          press.current = null;
          const p = local(e);
          if (!from || Math.hypot(p.x - from.x, p.y - from.y) > 4) return; // a drag, not a click
          // A node opens. A thought lights the files it used; an edge, the two it joins. Empty space lets go of all that.
          const id = stage.current?.pick(p.x, p.y);
          if (id) return open(id);
          const thought = stage.current?.pickThought(p.x, p.y) ?? null;
          setHeld(thought);
          setFound(null);
          setChosen(thought ? null : (stage.current?.pickEdge(p.x, p.y) ?? null));
        }}
        onDoubleClick={() => current && stage.current?.face(current)}
      />
      <div className="note-graph-labels" aria-hidden>
        {graph.nodes.map((n) =>
          at.has(n.id) ? (
            <span
              key={n.id}
              ref={(el) => {
                if (el) labels.current.files.set(n.id, el);
                else labels.current.files.delete(n.id);
              }}
              data-dir={n.dir || undefined}
              data-near={near.has(n.id) || undefined}
              data-current={n.id === current || undefined}
              data-root={n.id === root || undefined}
            >
              {name(n.id)}
            </span>
          ) : null,
        )}
        {said.map((p) => (
          <span
            key={`thought:${p.id}`}
            ref={(el) => {
              if (el) labels.current.thoughts.set(p.id, el);
              else labels.current.thoughts.delete(p.id);
            }}
            data-thought={p.status}
          >
            {short(p)}
          </span>
        ))}
      </div>
      <div className="graph-search">
        <button
          type="button"
          className="icon-btn graph-search-btn"
          aria-label="Find a file or folder"
          title="Find a file or folder"
          aria-expanded={searching}
          onClick={() => {
            setSearching(!searching);
            setQuery("");
          }}
        >
          <Search size={15} />
        </button>
        {searching ? (
          <div className="graph-search-box">
            <input
              ref={field}
              type="search"
              role="combobox"
              aria-label="Find a file or folder"
              aria-expanded={results.length > 0}
              aria-controls="graph-search-hits"
              aria-activedescendant={results[hit] ? `graph-hit-${hit}` : undefined}
              placeholder="Find a file or folder"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHit(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") return setSearching(false);
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  if (results.length) setHit((hit + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
                }
                if (e.key === "Enter" && results[hit]) go(results[hit].id);
              }}
            />
            {results.length ? (
              <ul id="graph-search-hits" role="listbox" aria-label="Files and folders found">
                {results.map((n, i) => (
                  <li
                    key={n.id}
                    id={`graph-hit-${i}`}
                    role="option"
                    aria-selected={i === hit}
                    onPointerDown={(e) => {
                      e.preventDefault(); // keep the field's focus
                      go(n.id);
                    }}
                    onPointerEnter={() => setHit(i)}
                  >
                    {n.dir ? <Folder size={13} aria-hidden /> : <FileText size={13} aria-hidden />}
                    <span className="graph-hit-name">{name(n.id)}</span>
                    <span className="graph-hit-path">{n.id.split("/").slice(0, -1).join("/")}</span>
                  </li>
                ))}
              </ul>
            ) : query.trim() ? (
              <p className="graph-search-none">No file or folder called that.</p>
            ) : null}
          </div>
        ) : null}
      </div>
      {chosen ? (
        <p className="graph-note">
          {name(chosen[0])} {SAID[chosen[2]]} {name(chosen[1])}
        </p>
      ) : heldThought ? (
        <p className="graph-note">
          {short(heldThought)} · {used.length ? `used ${used.map(name).join(", ")}` : "used no files"}
        </p>
      ) : null}
      <ul className="note-graph-keys" aria-label="Files and folders in the graph">
        {graph.nodes.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onFocus={() => {
                setHover(n.id);
                stage.current?.face(n.id);
              }}
              onBlur={() => setHover(null)}
              onClick={() => open(n.id)}
            >
              {n.dir ? `Open folder ${n.name}` : n.missing ? `${n.name}, not written yet: make it` : `Open ${n.name}`}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Graph Engine artifact. The file open in the editor, if any, is the one lit. */
export function KnowledgeGraph() {
  const current = useStore(ide, (s) => s.active);
  return <NoteGraph current={current} />;
}
