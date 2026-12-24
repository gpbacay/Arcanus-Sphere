"use client";

// The Graph Engine: Arcanus's root folder as the core, and its thinking round it as a web. It holds still until you turn it. The root sits on the
// center point and every folder and file branches outward. Flat and plain: a folder is a cuboctahedron, a file a small
// ball, every edge a thin line (dashed for a link, dotted for a mention). A folder is named where it sits, a file once you
// point at it or at what it joins (always, when Settings says so: notes.ts graphNames). Click a node to open it; click an edge to light the two nodes it joins; the search finds one. When the files change, the picture moves
// to the new shape instead of starting over: what is new grows out of its folder and shows bright for a moment.
//
// Round the files, on a shell, is the Graph of Thought (links.ts thoughtNet), in blue where the files are orange, and in
// the same shapes: the thought a reasoning grew from as a folder is, the rest as files are. Nothing in it is decoration: a point is one
// thought, colored by how it went; a bright line joins it to what it grew from, a dashed line one reasoning to the next,
// and a line to a file is that thought reading it, there only while it does. The faint threads between near ones only
// hold the web together. Point at a thought to see it in the list beside this (Artifacts.tsx draws it), which is the
// mind's `pointed`; click it to light the files it used too: one picked in either is picked in both, the mind's `picked`.
// Drawn while this artifact is the open tab. Capped at 30 frames so it does not starve the models the way a free loop would.
import { Circle, FileText, Folder, Maximize, Search, Tags, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { mind, pickThought, pointThought, type Thought } from "@/modules/mind";
import { bars, dropBar, offerBar, showInBar } from "@/shared/bar";
import { barFor, GRAPH, pane, showThoughts } from "@/shared/pane";
import { errorText, useStore } from "@/shared/store";
import { Info } from "@/shared/ui/info";
import { workspace } from "./fs";
import { ide, openDir, openFile } from "./ide";
import { arc, coreLayout, graphRoot, NET, neighbors, path, REASONINGS, threads, thoughtNet, thoughtTargets, thoughtWeb, type Edge, type Graph, type Kind, type Placed, type Point, type Web } from "./links";
import { graphAsk, graphNames, hideGraphNames, noteGraph, openNote } from "./notes";

const GOLD = new THREE.Color("#ff9a2e");
const HOT = new THREE.Color("#fff1c9");
const FILE = new THREE.Color("#ffb25a");
const FOLDER = new THREE.Color("#ff7a18");
const DIM = new THREE.Color("#6a3814");
const DARK = new THREE.Color("#140a04");
const COOL = new THREE.Color("#6fe0ff"); // the thoughts: --primary, the list's colour for them too
const DEEP = new THREE.Color("#08171d");
const THOUGHT: Record<Placed["status"], THREE.Color> = { active: HOT, complete: COOL, failed: new THREE.Color("#ff6b5a") };
const name = (id: string) => (id.startsWith("?") ? id.slice(1) : (id.split("/").pop() ?? id));
const PICK = 12; // px: how near the pointer a node must be to point at it
const PICK_EDGE = 5; // px: how near an edge
const FRAME = 1000 / 30;
const FADE = 2_000; // ms: a thought's hold on a file fades out over its last two seconds
const MOVE = 650; // ms: a node takes to reach its new place
const SWING = 700; // ms: the view takes to turn to what you picked
const START = new THREE.Vector3(0.55, 0.72, 2.15); // where the view starts from
const FRESH = 2_500; // ms: what is new shows bright
const REACH = NET + 0.14; // the whole picture's radius, for the camera and for how far round a thought faces you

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

const vec = (p: Point) => new THREE.Vector3(p.x, p.y, p.z);
const ease = (k: number) => 1 - (1 - k) ** 3;

/** From a to b along the shell between them, so a link goes round the files and never through them. */
function overShell(a: Point, b: Point): Point[] {
  const [ra, rb] = [Math.hypot(a.x, a.y, a.z) || 1, Math.hypot(b.x, b.y, b.z) || 1];
  const line = arc({ x: a.x / ra, y: a.y / ra, z: a.z / ra }, { x: b.x / rb, y: b.y / rb, z: b.z / rb });
  return line.map((p, i) => {
    const r = ra + ((rb - ra) * i) / (line.length - 1);
    return { x: p.x * r, y: p.y * r, z: p.z * r };
  });
}

type Stage = {
  render: () => void;
  face: (id: string) => void;
  faceThought: (id: string) => void;
  /** The whole graph in view again, from where it started. */
  reset: () => void;
  /** The files as they are now: the ones that stay glide to their places, new ones grow out of their folder. */
  files: (graph: Graph, at: Map<string, Point>, root: string, size: (id: string) => number) => void;
  /** Light `near` and the edges in `lit`, dim the rest; nothing lit when `near` is empty. */
  paint: (near: Set<string>, lit: Edge[], current: string) => void;
  /** Put the Graph of Thought round the files. */
  think: (web: Web) => void;
  /** Light one thought's links. */
  light: (thought: string) => void;
  pick: (x: number, y: number) => string | null;
  pickThought: (x: number, y: number) => string | null;
  pickEdge: (x: number, y: number) => Edge | null;
  dispose: () => void;
};

type Labels = { files: Map<string, HTMLSpanElement>; thoughts: Map<string, HTMLSpanElement> };

function build(mount: HTMLElement, labels: Labels): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  mount.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 50);
  camera.position.copy(START);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.rotateSpeed = 0.55;
  controls.target.set(0, 0, 0);
  controls.minDistance = 0.45;
  controls.maxDistance = 8;
  // A light that turns with the camera, so the faces of a folder or a thought read from any side, and nothing glows.
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(0.4, 0.8, 1);
  camera.add(sun);
  scene.add(camera);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const disposables: { dispose: () => void }[] = [renderer, controls];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
  /** Lines whose geometry is replaced as things move. */
  const lineSegments = (material: THREE.LineBasicMaterial) => {
    const segs = new THREE.LineSegments(new THREE.BufferGeometry(), keep(material));
    segs.frustumCulled = false;
    return segs;
  };
  const redraw = (segs: THREE.LineSegments, pts: number[], colors?: number[]) => {
    segs.geometry.dispose();
    segs.geometry = new THREE.BufferGeometry();
    segs.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    if (colors) segs.geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  };

  // ---- the files, the core

  const lines = DRAWN.map((style) => {
    const segs = lineSegments(
      style.dash
        ? new THREE.LineDashedMaterial({ color: GOLD, transparent: true, opacity: style.opacity, dashSize: style.dash[0], gapSize: style.dash[1], depthWrite: false })
        : new THREE.LineBasicMaterial({ color: GOLD, transparent: true, opacity: style.opacity, depthWrite: false }),
    );
    scene.add(segs);
    return segs;
  });
  const litLines = lineSegments(new THREE.LineBasicMaterial({ color: HOT, transparent: true, opacity: 1, depthWrite: false }));
  litLines.renderOrder = 1;
  scene.add(litLines);
  const folderGeo = keep(cuboctahedron());
  const fileGeo = keep(new THREE.IcosahedronGeometry(1, 1));
  const nodeMat = keep(new THREE.MeshLambertMaterial({ flatShading: true }));
  const turned = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.6, 0)); // a folder shows a corner, not a flat face
  const straight = new THREE.Quaternion();

  let graph: Graph = { nodes: [], edges: [] };
  let home = new Map<string, Point>(); // where each node belongs
  const here = new Map<string, THREE.Vector3>(); // where it is, on its way there
  let root = "";
  let sizeOf: (id: string) => number = () => 0.02;
  let dirs = new Set<string>();
  let missing = new Set<string>();
  let meshes: { ids: string[]; mesh: THREE.InstancedMesh }[] = [];
  let moving: { from: Map<string, THREE.Vector3>; born: Set<string>; start: number } | null = null;
  const fresh = new Map<string, number>(); // new nodes, and until when they show bright
  let near = new Set<string>();
  let litEdges: Edge[] = [];
  let open = "";
  let radius = 1;

  /** Put the meshes and lines where the nodes are now; `k` is how far a new node has grown. */
  const lay = (k = 1) => {
    const m = new THREE.Matrix4();
    const size = new THREE.Vector3();
    for (const { ids, mesh } of meshes) {
      ids.forEach((id, i) => {
        const s = sizeOf(id) * (moving?.born.has(id) ? Math.max(k, 0.01) : 1);
        mesh.setMatrixAt(i, m.compose(here.get(id)!, dirs.has(id) ? turned : straight, size.set(s, s, s)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    DRAWN.forEach((style, i) => {
      lines[i].geometry.dispose();
      lines[i].geometry = segments(graph.edges.filter(([, , kind]) => kind === style.kind), here);
      if (style.dash) lines[i].computeLineDistances();
    });
    litLines.geometry.dispose();
    litLines.geometry = segments(litEdges, here);
  };
  const color = () => {
    const dimmed = near.size > 0;
    const c = new THREE.Color();
    for (const { ids, mesh } of meshes) {
      ids.forEach((id, i) => {
        const bright = id === root || id === open || near.has(id) || fresh.has(id);
        c.copy(bright ? HOT : missing.has(id) ? DIM : dirs.has(id) ? FOLDER : FILE);
        if (dimmed && !bright) c.multiplyScalar(0.3);
        mesh.setColorAt(i, c);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    DRAWN.forEach((style, i) => ((lines[i].material as THREE.LineBasicMaterial).opacity = dimmed ? style.opacity * 0.3 : style.opacity));
  };

  // ---- the thinking, the web round the core

  const webLines = lineSegments(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
  const afterLines = lineSegments(new THREE.LineDashedMaterial({ color: COOL, transparent: true, opacity: 0.35, dashSize: 0.04, gapSize: 0.03, depthWrite: false }));
  scene.add(webLines, afterLines);
  const tieLines = lineSegments(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  scene.add(tieLines);

  let model: Web = { placed: [], edges: [], after: [], ties: [] };
  let net = new Map<string, Point>(); // where each thought belongs
  const spot = new Map<string, THREE.Vector3>(); // where it is: a new one glides out from its parent
  const born = new Map<string, { from: THREE.Vector3; at: number }>();
  let beads: { list: Placed[]; mesh: THREE.InstancedMesh }[] = []; // the thoughts a reasoning grew from, and the rest
  let litThought = "";
  let mesh: [string, string][] = [];

  /** The thoughts' links, over the shell: brighter for the newest reasoning, lit for the thought pointed at. */
  const weave = () => {
    const pts: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    const group = new Map(model.placed.map((p) => [p.id, p.group]));
    for (const [a, b] of model.edges) {
      if (a === litThought || b === litThought) c.copy(HOT);
      else c.copy(COOL).lerp(DEEP, 0.2 + (group.get(a) ?? 0) * 0.25);
      const line = overShell(spot.get(a)!, spot.get(b)!);
      for (let i = 1; i < line.length; i++) {
        pts.push(line[i - 1].x, line[i - 1].y, line[i - 1].z, line[i].x, line[i].y, line[i].z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    // The faint threads that hold the web together (links.ts threads).
    c.copy(COOL).lerp(DEEP, 0.72);
    for (const [a, b] of mesh) {
      const line = overShell(spot.get(a)!, spot.get(b)!);
      for (let i = 1; i < line.length; i++) {
        pts.push(line[i - 1].x, line[i - 1].y, line[i - 1].z, line[i].x, line[i].y, line[i].z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    redraw(webLines, pts, col);
    redraw(afterLines, model.after.flatMap(([a, b]) => {
      const line = overShell(spot.get(a)!, spot.get(b)!);
      return line.slice(1).flatMap((p, i) => [line[i].x, line[i].y, line[i].z, p.x, p.y, p.z]);
    }));
    afterLines.computeLineDistances();
  };
  /** A thought's radius: a little smaller in an older reasoning, bigger while it is lit. */
  const beadSize = (p: Placed) => (p.root ? 0.036 : 0.026) * (p.id === litThought ? 1.4 : p.group ? 0.8 : 1);
  /** Put the thoughts where they are now. */
  const seat = () => {
    const m = new THREE.Matrix4();
    const size = new THREE.Vector3();
    for (const { list, mesh } of beads) {
      list.forEach((p, i) => {
        const s = beadSize(p);
        mesh.setMatrixAt(i, m.compose(spot.get(p.id)!, p.root ? turned : straight, size.set(s, s, s)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };

  const world = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const toward = new THREE.Vector3();
  /** Where a point (in world space) is on the screen, and how far round it faces you: 1 nearest you, -1 farthest. */
  const screenOf = (w: THREE.Vector3, reachOf: number) => {
    toward.copy(camera.position).normalize();
    projected.copy(w).project(camera);
    return { x: ((projected.x + 1) / 2) * mount.clientWidth, y: ((1 - projected.y) / 2) * mount.clientHeight, facing: w.dot(toward) / reachOf };
  };
  const screen = (p: Point) => screenOf(world.set(p.x, p.y, p.z), radius);
  /** The thought at a point on the screen: within PICK of it, or on it where it is drawn bigger. `over`: only one on this
   *  side of the web with the point on it, which covers the files behind it. */
  const thoughtAt = (x: number, y: number, over = false) => {
    const scale = mount.clientHeight / 2 / Math.tan((camera.fov * Math.PI) / 360); // the pixels a length of 1 takes, 1 away
    let best: string | null = null;
    let score = Infinity;
    for (const p of model.placed) {
      const w = spot.get(p.id)!;
      const s = screenOf(w, REACH);
      const drawn = (beadSize(p) * scale) / camera.position.distanceTo(w);
      const d = Math.hypot(s.x - x, s.y - y);
      if (over ? d > drawn || s.facing < 0 : d > Math.max(PICK, drawn)) continue;
      if (d - s.facing < score) [best, score] = [p.id, d - s.facing]; // of two under the pointer, the one in front
    }
    return best;
  };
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
      const p = here.get(id);
      if (p) place(el, screen(p), id === root ? 14 : 7, near.size > 0 && !near.has(id));
    }
    for (const [id, el] of labels.thoughts) {
      const w = spot.get(id);
      if (w) place(el, screenOf(w, REACH), 8, false);
    }
  };
  controls.addEventListener("change", render);

  /**
   * A thought's line to a file it is reading, bowed out so it goes round the core instead of through it.
   * Rebuilt every frame: it fades out, and either end may be on its way to its place.
   */
  const reach = (now: number) => {
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (const tie of model.ties) {
      const strength = tie.ends === null ? 1 : Math.max(0, Math.min(1, (tie.ends - now) / FADE));
      const node = here.get(tie.node);
      const bead = spot.get(tie.thought);
      if (strength <= 0 || !node || !bead) continue;
      const [from, to] = [bead.clone(), node.clone()];
      const mid = from.clone().add(to).multiplyScalar(0.5);
      const curve = new THREE.QuadraticBezierCurve3(from, mid.length() < 0.05 ? from : mid.setLength(Math.max(mid.length() * 1.3, 0.7)), to).getPoints(18);
      c.copy(DARK).lerp(tie.ends === null ? HOT : COOL, strength);
      for (let i = 1; i < curve.length; i++) {
        pos.push(curve[i - 1].x, curve[i - 1].y, curve[i - 1].z, curve[i].x, curve[i].y, curve[i].z);
        col.push(c.r, c.g, c.b, c.r, c.g, c.b);
      }
    }
    redraw(tieLines, pos, col);
  };

  /** Swing the view round until `to` is in front, so you see where you are taken. */
  let turn: { from: THREE.Vector3; by: THREE.Quaternion; near: number; far: number; at: number } | null = null;
  const swing = (to: THREE.Vector3, far = camera.position.length()) => {
    const near = camera.position.length();
    const from = camera.position.clone().normalize();
    turn = { from, by: new THREE.Quaternion().setFromUnitVectors(from, to.clone().normalize()), near, far, at: performance.now() - (reduced ? SWING : 0) };
  };
  controls.addEventListener("start", () => (turn = null)); // your hand on it wins
  let whole = 1.4; // the distance that shows all of it

  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    const half = Math.min(camera.fov / 2, (Math.atan((Math.tan((camera.fov * Math.PI) / 360) * w) / h) * 180) / Math.PI);
    const distance = REACH / Math.sin((half * Math.PI) / 180);
    whole = Math.max(distance, 1.4);
    if (turn) turn.far = whole; // still on its way to what you picked: it gets there, at the new distance
    else camera.position.setLength(whole);
    controls.maxDistance = distance * 2.4;
    controls.update();
    renderer.setSize(w, h, false);
    render();
  };
  const resize = new ResizeObserver(fit);
  resize.observe(mount);
  fit();

  let raf = 0;
  let drawn = 0;
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    if (document.hidden || mount.clientWidth < 2 || now - drawn < FRAME) return;
    drawn = now;
    if (turn) {
      const k = Math.max(0, Math.min(1, (now - turn.at) / SWING));
      camera.position.copy(turn.from).applyQuaternion(new THREE.Quaternion().slerp(turn.by, ease(k))).setLength(turn.near + (turn.far - turn.near) * ease(k));
      if (k >= 1) turn = null;
    }
    if (moving) {
      const k = Math.min(1, (now - moving.start) / MOVE);
      for (const [id, p] of home) here.get(id)!.lerpVectors(moving.from.get(id)!, world.set(p.x, p.y, p.z), ease(Math.max(0, k)));
      lay(ease(Math.max(0, k)));
      if (k >= 1) moving = null;
    }
    let settled = false;
    for (const [id, until] of fresh) if (now > until) settled = fresh.delete(id);
    if (settled) color();
    if (born.size) {
      for (const [id, b] of born) {
        const k = Math.max(0, Math.min(1, (now - b.at) / MOVE));
        spot.get(id)!.lerpVectors(b.from, world.copy(vec(net.get(id)!)), ease(k));
        if (k >= 1) born.delete(id);
      }
      weave();
      seat();
    }
    controls.update();
    reach(Date.now());
    render();
  };
  raf = requestAnimationFrame(loop);

  const dropMeshes = () => {
    for (const { mesh } of meshes) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    meshes = [];
  };
  const dropBeads = () => {
    for (const { mesh } of beads) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    beads = [];
  };

  return {
    render,
    face(id) {
      const p = home.get(id);
      if (!p) return;
      world.set(p.x, p.y, p.z);
      swing(world.length() < 0.05 ? START : world); // the root is at the center, in no direction
    },
    faceThought(id) {
      const p = net.get(id);
      if (p) swing(vec(p));
    },
    reset: () => swing(START, whole),
    files(next, at, rootId, size) {
      const was = new Map(here);
      graph = next;
      home = at;
      root = rootId;
      sizeOf = size;
      dirs = new Set(graph.nodes.filter((n) => n.dir).map((n) => n.id));
      missing = new Set(graph.nodes.filter((n) => n.missing).map((n) => n.id));
      litEdges = [];
      radius = 0.01;
      const parent = new Map(graph.edges.filter(([, , k]) => k === "folder").map(([a, b]) => [b, a]));
      const from = new Map<string, THREE.Vector3>();
      const added = new Set<string>();
      here.clear();
      for (const [id, p] of at) {
        radius = Math.max(radius, Math.hypot(p.x, p.y, p.z));
        const old = was.get(id);
        if (!old) added.add(id);
        const start = old ?? was.get(parent.get(id) ?? "") ?? new THREE.Vector3(); // a new one grows out of its folder
        from.set(id, start.clone());
        here.set(id, reduced ? vec(p) : start.clone());
      }
      // Bright for a moment, so you see what changed. Not the first time, when everything is new.
      if (was.size) for (const id of added) fresh.set(id, performance.now() + FRESH);
      dropMeshes();
      meshes = [false, true].flatMap((dir) => {
        const ids = graph.nodes.filter((n) => !!n.dir === dir && at.has(n.id)).map((n) => n.id);
        if (!ids.length) return [];
        const mesh = new THREE.InstancedMesh(dir ? folderGeo : fileGeo, nodeMat, ids.length);
        mesh.renderOrder = 2;
        mesh.frustumCulled = false;
        scene.add(mesh);
        return [{ ids, mesh }];
      });
      moving = reduced ? null : { from, born: added, start: performance.now() };
      color();
      lay(reduced ? 1 : 0);
      render();
    },
    paint(lit, edges, current) {
      near = lit;
      litEdges = edges;
      open = current;
      color();
      litLines.geometry.dispose();
      litLines.geometry = segments(edges, here);
      render();
    },
    think(next) {
      model = next;
      net = thoughtNet(next.placed, next.edges);
      mesh = threads(net, [...next.edges, ...next.after]);
      const parent = new Map(next.edges.map(([a, b]) => [b, a]));
      for (const id of [...spot.keys()])
        if (!net.has(id)) {
          spot.delete(id);
          born.delete(id);
        }
      // A place depends only on the ids above it (thoughtNet), so the ones already shown stay put.
      for (const p of next.placed) {
        if (spot.has(p.id)) continue;
        const from = (spot.get(parent.get(p.id) ?? "") ?? vec(net.get(p.id)!)).clone();
        spot.set(p.id, reduced ? vec(net.get(p.id)!) : from.clone());
        if (!reduced) born.set(p.id, { from, at: performance.now() });
      }
      dropBeads();
      beads = [true, false].flatMap((root) => {
        const list = next.placed.filter((p) => p.root === root);
        if (!list.length) return [];
        const mesh = new THREE.InstancedMesh(root ? folderGeo : fileGeo, nodeMat, list.length);
        list.forEach((p, i) => mesh.setColorAt(i, THOUGHT[p.status]));
        mesh.frustumCulled = false;
        scene.add(mesh);
        return [{ list, mesh }];
      });
      weave();
      seat();
      render();
    },
    light(thought) {
      litThought = thought;
      weave();
      seat();
      render();
    },
    pick(x, y) {
      if (thoughtAt(x, y, true)) return null; // a thought in front of it
      let best: string | null = null;
      let score = PICK;
      for (const [id, p] of here) {
        const s = screen(p);
        const d = Math.hypot(s.x - x, s.y - y) - s.facing; // of two under the pointer, the one in front
        if (d < score) [best, score] = [id, d];
      }
      return best;
    },
    pickThought: (x, y) => thoughtAt(x, y),
    pickEdge(x, y) {
      let best: Edge | null = null;
      let score = PICK_EDGE;
      for (const edge of graph.edges) {
        const line = course(edge, here)?.map(screen);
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
      dropMeshes();
      dropBeads();
      for (const segs of [...lines, litLines, webLines, afterLines, tieLines]) segs.geometry.dispose();
      for (const d of disposables) d.dispose();
      renderer.domElement.remove();
    },
  };
}

const SAID: Record<Kind, string> = { folder: "holds", link: "links to", import: "imports", mention: "names" };
const HITS = 8;
const HIT_ICONS = { folder: Folder, file: FileText, thought: Circle };

/** What a search found: a file or folder, or a thought. */
type Hit = { id: string; kind: "folder" | "file" | "thought"; label: string; where: string };
const said = (t: { operation: string; content: string }) => `${t.operation.replace("_", " ")} · ${t.content}`;

/** The nodes a search finds: a name that starts with it first, then one that holds it, then a path that does. Then the
 *  newest thoughts that say it. */
function find(graph: Graph, thoughts: Thought[], query: string): Hit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rank = (id: string) => {
    const n = name(id).toLowerCase();
    return n.startsWith(q) ? 0 : n.includes(q) ? 1 : id.toLowerCase().includes(q) ? 2 : 3;
  };
  const nodes = graph.nodes
    .filter((n) => !n.missing && rank(n.id) < 3)
    .sort((a, b) => rank(a.id) - rank(b.id) || a.id.length - b.id.length)
    .slice(0, HITS)
    .map((n): Hit => ({ id: n.id, kind: n.dir ? "folder" : "file", label: name(n.id), where: n.id.split("/").slice(0, -1).join("/") }));
  const thought = thoughts.filter((t) => t.content.toLowerCase().includes(q)).slice(-HITS / 2).reverse();
  return [...nodes, ...thought.map((t): Hit => ({ id: t.id, kind: "thought", label: t.content, where: t.operation.replace("_", " ") }))];
}

export function NoteGraph({ current }: { current: string }) {
  const version = useStore(workspace, (s) => s.version);
  const thoughts = useStore(mind, (s) => s.thoughts);
  const hideNames = useStore(graphNames, (s) => s.hide);
  const asked = useStore(graphAsk, (s) => s.path);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [hoverThought, setHoverThought] = useState<string | null>(null);
  const [overEdge, setOverEdge] = useState(false);
  // The edge clicked: its two ends stay lit until another click. The node found by the search: lit until then too.
  const [chosen, setChosen] = useState<Edge | null>(null);
  const [found, setFound] = useState<string | null>(null);
  // The thought picked, in the web or in the list beside it: the files it used stay lit until another click.
  const picked = useStore(mind, (s) => s.picked);
  const heldThought = useMemo(() => thoughts.find((t) => t.id === picked), [thoughts, picked]);
  const held = heldThought?.id ?? null;
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(0);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const labels = useRef<Labels>({ files: new Map(), thoughts: new Map() });
  const field = useRef<HTMLDivElement>(null);
  const offered = useStore(bars, (s) => !!s[GRAPH]);
  const barred = useStore(pane, (s) => barFor(s) === GRAPH) && offered; // the chat's bar stands over the search and does its work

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
  const web = useMemo(() => thoughtWeb(thoughts, graph ? graph.nodes.map((n) => n.id) : [], 0, held ?? ""), [thoughts, graph, held]);
  const results = useMemo(() => (graph ? find(graph, thoughts, query) : []), [graph, thoughts, query]);

  // The stage is made once and kept: a change of files moves it, so the view and what you were looking at stay.
  const ready = !!graph;
  useEffect(() => {
    const el = mount.current;
    if (!ready || !el) return;
    let built: Stage;
    try {
      built = build(el, labels.current);
    } catch (err) {
      setError(`The 3D graph needs WebGL, which this browser could not start. ${errorText(err)}`);
      return;
    }
    stage.current = built;
    return () => {
      built.dispose();
      stage.current = null;
    };
  }, [ready]);
  useEffect(() => {
    if (!graph) return;
    // Small: a folder a little bigger than a file, a busy node a little bigger again, the root the biggest.
    const dirs = new Set(graph.nodes.filter((n) => n.dir).map((n) => n.id));
    const size = (id: string) => (id === root ? 0.05 : (dirs.has(id) ? 0.028 : 0.019) + Math.min(Math.sqrt(degree.get(id) ?? 0) * 0.003, 0.012));
    stage.current?.files(graph, at, root, size);
    // What was clicked or found stays lit while it is still there.
    setChosen((c) => (c && graph.edges.some(([a, b, k]) => a === c[0] && b === c[1] && k === c[2]) ? c : null));
    setFound((f) => (f && at.has(f) ? f : null));
  }, [graph, at, degree, root]);
  useEffect(() => stage.current?.think(web), [web]);
  useEffect(() => stage.current?.light(hoverThought ?? held ?? ""), [hoverThought, held, web]);
  // The one pointed at shows in the list beside this, until the pointer leaves it or this closes.
  useEffect(() => {
    pointThought(hoverThought);
    return () => void pointThought(null);
  }, [hoverThought]);
  useEffect(() => {
    if (!held) return;
    setChosen(null);
    setFound(null);
    stage.current?.faceThought(held);
  }, [held, ready]);

  const route = useMemo(() => (graph && !chosen && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, chosen, hover, current]);
  const lit = chosen || held ? null : (hover ?? found ?? (current || null));
  const used = useMemo(() => (heldThought && graph ? thoughtTargets(heldThought.results, graph.nodes.map((n) => n.id)) : []), [heldThought, graph]);
  // What is lit: a chosen edge's two ends; else the node pointed at, found or open, what it connects to, and the way to it.
  const near = useMemo(() => {
    if (chosen) return new Set([chosen[0], chosen[1]]);
    if (held) return new Set(used);
    return new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []);
  }, [graph, chosen, held, used, lit, route]);

  useEffect(() => {
    if (!graph) return;
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    const edges = chosen ? [chosen] : held ? [] : graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`));
    stage.current?.paint(near, edges, current);
  }, [graph, chosen, held, lit, near, route, current]);
  // Turn to the open file when another one is opened, not every time the files change.
  const faced = useRef("");
  useEffect(() => {
    if (current === faced.current || (current && !at.has(current))) return;
    faced.current = current;
    if (current) stage.current?.face(current);
  }, [current, at]);
  /** Turn to a file or folder and light it, letting go of what was picked before. */
  const turnTo = useCallback((id: string) => {
    pickThought(null);
    setChosen(null);
    setFound(id);
    stage.current?.face(id);
  }, []);
  // "View in graph" in the File System. After the effects above, so it wins over the open file and the thought picked;
  // it waits for the files to be read, when that is what opened the graph.
  useEffect(() => {
    if (!asked || !at.has(asked)) return;
    graphAsk.set({ path: "" });
    turnTo(asked);
  }, [asked, at, turnTo]);

  /** Pick a thought: the view turns to it, and the list shows it, opened if it was minimized or hidden. */
  const openThought = (id: string) => {
    pickThought(id);
    showThoughts();
  };
  /** Go to what the search found: the view turns to it and lights it. Clicking a file or folder then opens it. */
  const go = ({ id, kind }: Hit) => {
    setQuery("");
    if (kind === "thought") return openThought(id);
    turnTo(id);
  };
  const letGo = () => {
    pickThought(null);
    setChosen(null);
    setFound(null);
  };
  // The chat's bar finds the same things (shared/bar.ts), in the place of this field.
  const search = useRef<{ find: (q: string) => Hit[]; go: (hit: Hit) => void; letGo: () => void }>({ find: () => [], go, letGo });
  useEffect(() => {
    search.current = { find: (q) => (graph ? find(graph, thoughts, q) : []), go, letGo };
  });
  useEffect(() => {
    if (!ready) return;
    const finder = {
      hits: (text: string) => search.current.find(text).map((hit) => ({ id: hit.id, label: hit.label, detail: hit.where, icon: hit.kind, data: hit })),
      go: (_text: string, hit?: { data?: unknown }) => hit && search.current.go(hit.data as Hit),
      clear: () => search.current.letGo(),
    };
    offerBar(GRAPH, { finder, anchor: () => field.current, at: null, text: "", filled: false });
    return () => dropBar(GRAPH);
  }, [ready]);
  const shownName = found ? name(found) : (heldThought?.content ?? "");
  const holding = !!(found || heldThought || chosen);
  useEffect(() => {
    if (ready) showInBar(GRAPH, { text: shownName, filled: holding });
  }, [ready, shownName, holding]);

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
  const local = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const folders = graph.nodes.filter((n) => n.dir).length;
  const files = graph.nodes.filter((n) => !n.dir && !n.missing).length;
  const rootName = root ? name(root) : "Root";
  const thinkingSaid = web.placed.length ? `${web.placed.length} of Arcanus's recent thoughts in a web round them` : "no thinking yet";
  const thinking = web.placed.some((p) => p.status === "active");
  // The thoughts named where they are: those still running, and the one pointed at.
  const named = web.placed.filter((p) => p.status === "active" || p.id === hoverThought || p.id === held);
  // With names hidden, a file is named while something you pointed at, clicked or searched for lights it, or while it is open.
  // What is picked, in words, and the files it concerns, each a way to open one.
  const card = chosen
    ? { text: `${name(chosen[0])} ${SAID[chosen[2]]} ${name(chosen[1])}`, files: [chosen[0], chosen[1]] }
    : heldThought
      ? { text: said(heldThought) + (used.length ? " · used" : ""), files: used }
      : found
        ? { text: `Found in ${found.split("/").slice(0, -1).join("/") || rootName}`, files: [found] }
        : null;
  const pointed = !!(hover || found || chosen || held);
  const nameless = (n: Graph["nodes"][number]) => hideNames && !n.dir && n.id !== current && !(pointed && near.has(n.id));
  const short = (p: Placed) => {
    const text = said(p);
    return text.length > 56 ? `${text.slice(0, 55)}…` : text;
  };

  return (
    <div className="note-graph">
      <div className="graph-bar">
        <div className="graph-search" ref={field} data-barred={barred || undefined}>
          <Search size={15} aria-hidden />
          <input
            type="search"
            role="combobox"
            aria-label="Find a file, folder or thought"
            aria-expanded={results.length > 0}
            aria-controls="graph-search-hits"
            aria-activedescendant={results[hit] ? `graph-hit-${hit}` : undefined}
            placeholder="Find a file, folder or thought"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHit(0);
            }}
            onBlur={() => setQuery("")}
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (results.length) setHit((hit + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length);
              }
              if (e.key === "Enter" && results[hit]) go(results[hit]);
            }}
          />
          {results.length ? (
            <ul id="graph-search-hits" role="listbox" aria-label="Found">
              {results.map((r, i) => {
                const Icon = HIT_ICONS[r.kind];
                return (
                  <li
                    key={r.id}
                    id={`graph-hit-${i}`}
                    role="option"
                    aria-selected={i === hit}
                    data-kind={r.kind}
                    onPointerDown={(e) => {
                      e.preventDefault(); // keep the field's focus
                      go(r);
                    }}
                    onPointerEnter={() => setHit(i)}
                  >
                    <Icon size={13} aria-hidden />
                    <span className="graph-hit-name">{r.label}</span>
                    <span className="graph-hit-path">{r.where}</span>
                  </li>
                );
              })}
            </ul>
          ) : query.trim() ? (
            <p className="graph-search-none">Nothing called that, in the files or the thoughts.</p>
          ) : null}
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Show every file name"
          aria-pressed={!hideNames}
          title={hideNames ? "Show every file name" : "Name a file only when you point at it"}
          onClick={() => hideGraphNames(!hideNames)}
        >
          <Tags size={15} />
        </button>
        <button type="button" className="icon-btn" aria-label="Show the whole graph" title="Show the whole graph" onClick={() => stage.current?.reset()}>
          <Maximize size={15} />
        </button>
        <Info label="How to read this graph">
          <p>
            <b>Your files.</b> Folders and files branch out from the root at the center. A solid line is a folder and what it holds, or code and what it imports. A dashed line is a link written in a note, <code>[[a note&apos;s name]]</code> or <code>[text](path)</code>. A dotted line is a note that only names another.
          </p>
          <p>
            <b>Arcanus&apos;s thoughts.</b> Its {REASONINGS} latest reasonings are a web round the files, and all of them are in the list; an older one joins the web while you have it picked. The thought a reasoning grew from has a folder&apos;s shape, the rest a file&apos;s. While a thought reads a file, a line joins the two.
          </p>
          <p>Point at a thought in the graph to see it in the list. Pick one in either: the graph turns to it and lights the files it used, and the list opens at it. Click a file to open it. Drag to look round, scroll to come closer.</p>
        </Info>
      </div>
      <div className="graph-view">
        <div
          ref={mount}
          className="note-graph-stage"
          role="img"
          aria-label={`The Graph Engine: a sphere of ${files} files and ${folders} folders around ${rootName}, and ${thinkingSaid}. Drag to turn it.`}
          data-pointing={hover || hoverThought || overEdge ? true : undefined}
          onPointerDown={(e) => {
            const p = (press.current = local(e));
            if (e.pointerType !== "mouse") setHover(stage.current?.pick(p.x, p.y) ?? null); // a finger points by pressing; slid off, it opens nothing
          }}
          onPointerMove={(e) => {
            if (e.buttons) return;
            const p = local(e);
            const id = stage.current?.pick(p.x, p.y) ?? null;
            const thought = id ? null : (stage.current?.pickThought(p.x, p.y) ?? null);
            const edge = !id && !thought && !!stage.current?.pickEdge(p.x, p.y);
            if (id !== hover) setHover(id);
            if (thought !== hoverThought) setHoverThought(thought);
            if (edge !== overEdge) setOverEdge(edge);
          }}
          onPointerLeave={() => {
            setHover(null);
            setHoverThought(null);
            setOverEdge(false);
          }}
          onPointerUp={(e) => {
            const from = press.current;
            press.current = null;
            const p = local(e);
            if (!from || Math.hypot(p.x - from.x, p.y - from.y) > 4) return; // a drag, not a click
            // A node opens. A thought lights the files it used; an edge, the two it joins. Empty space lets go of all that.
            const id = stage.current?.pick(p.x, p.y);
            if (id) return open(id);
            const thought = stage.current?.pickThought(p.x, p.y) ?? null;
            if (thought) openThought(thought);
            else pickThought(null);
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
                hidden={nameless(n)}
              >
                {name(n.id)}
              </span>
            ) : null,
          )}
          {named.map((p) => (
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
        {card ? (
          <div className="graph-note" role="status">
            <p className="truncate" title={card.text}>
              {card.text}
            </p>
            {card.files.map((id) => (
              <button key={id} type="button" className="graph-chip" title={`Open ${id.replace(/^\?/, "")}`} onClick={() => open(id)}>
                {name(id)}
              </button>
            ))}
            <button type="button" className="icon-btn" aria-label="Let go" title="Let go: or click an empty place in the graph" onClick={letGo}>
              <X size={14} />
            </button>
          </div>
        ) : null}
        <ul className="graph-key" aria-hidden>
          <li data-kind="folder">
            {folders} {folders === 1 ? "folder" : "folders"}
          </li>
          <li data-kind="file">
            {files} {files === 1 ? "file" : "files"}
          </li>
          <li data-kind="thought" data-live={thinking || undefined}>
            {thinking ? "thinking" : `${web.placed.length < thoughts.length ? `${web.placed.length} of ` : ""}${thoughts.length} ${thoughts.length === 1 ? "thought" : "thoughts"}`}
          </li>
        </ul>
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
    </div>
  );
}

/** The Graph Engine artifact. The file open in the editor, if any, is the one lit. */
export function KnowledgeGraph() {
  const current = useStore(ide, (s) => s.active);
  return <NoteGraph current={current} />;
}
