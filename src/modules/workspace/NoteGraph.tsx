"use client";

// The Graph Engine: Arcanus's root folder as the core, and its thinking round it as a web. It holds still until you turn it. The root sits on the
// center point and every folder and file branches outward. Flat and plain: a folder is a cuboctahedron, a file a small
// ball, every edge a thin line (dashed for a link, dotted for a mention). A folder is named where it sits, a file once you
// point at it or at what it joins (always, when Settings says so: notes.ts graphNames), and no name is written over another (names.ts). Click a node and the view comes in to it, the rest fades, and a card tied to it by a line says what it is and opens it (NodeCard.tsx); click an edge to light the two nodes it joins; the search finds one. When the files change, the picture moves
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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { arc, coreLayout, graphRoot, NET, neighbors, path, REASONINGS, threads, thoughtNet, thoughtTargets, thoughtWeb, type Edge, type Graph, type Kind, type Node, type Placed, type Point, type Web } from "./links";
import { offset, placeNames, type Disc, type Name, type Side } from "./names";
import { lead, meets, type Corner } from "./frame";
import { NodeCard } from "./NodeCard";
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
const ASIDE = new THREE.Vector3(0.3, 0.3, 0); // how far past a node the view turns to it
const CLOSE = 0.4; // how near the view comes to the node you clicked, of the distance that shows the whole
const GROWN = 1.35; // how much bigger that node is drawn
const GHOST = 0.14; // how much of the rest is left meanwhile
const HAZE = 300; // ms: it takes to fade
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
  /** Come in to a node and turn round it. `around`: from its own side, not from where you are looking now. Says which side
   *  of it has less of what it joins, for its card. */
  visit: (id: string, around: boolean) => "left" | "right";
  /** Back out from the node visited, to as far as you were. */
  leave: () => void;
  /** The whole graph in view again, from where it started. */
  reset: () => void;
  /** The files as they are now: the ones that stay glide to their places, new ones grow out of their folder. */
  files: (graph: Graph, at: Map<string, Point>, root: string, size: (id: string) => number) => void;
  /** Light `near` and the edges in `lit`, dim the rest; nothing lit when `near` is empty. `picked`: the node clicked, the
   *  one bright thing while all but `near` fades. */
  paint: (near: Set<string>, lit: Edge[], current: string, picked: string) => void;
  /** Put the Graph of Thought round the files. */
  think: (web: Web) => void;
  /** Light one thought's links. */
  light: (thought: string) => void;
  pick: (x: number, y: number) => string | null;
  pickThought: (x: number, y: number) => string | null;
  pickEdge: (x: number, y: number) => Edge | null;
  /** The names changed: they are measured and placed again. */
  rename: () => void;
  dispose: () => void;
};

/** What the page puts over the picture and the stage places: the names, and the card of the node picked with its line. */
type Labels = { files: Map<string, HTMLSpanElement>; thoughts: Map<string, HTMLSpanElement>; card: HTMLElement | null; link: SVGSVGElement | null };

function build(mount: HTMLElement, labels: Labels): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
  // What fades behind the node picked: seen through, and never hiding it.
  const ghostMat = keep(new THREE.MeshLambertMaterial({ flatShading: true, transparent: true, depthWrite: false }));
  const beadMat = keep(new THREE.MeshLambertMaterial({ flatShading: true, transparent: true }));
  const turned = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 0.6, 0)); // a folder shows a corner, not a flat face
  const straight = new THREE.Quaternion();

  let graph: Graph = { nodes: [], edges: [] };
  let home = new Map<string, Point>(); // where each node belongs
  const here = new Map<string, THREE.Vector3>(); // where it is, on its way there
  let root = "";
  let sizeOf: (id: string) => number = () => 0.02;
  let dirs = new Set<string>();
  let missing = new Set<string>();
  let meshes: { ids: string[]; mesh: THREE.InstancedMesh; ghost: boolean }[] = []; // each node is in two, the plain and the faded, and drawn in one
  let moving: { from: Map<string, THREE.Vector3>; born: Set<string>; start: number } | null = null;
  const fresh = new Map<string, number>(); // new nodes, and until when they show bright
  let near = new Set<string>();
  let litEdges: Edge[] = [];
  let open = "";
  let radius = 1;
  let picked = ""; // the node clicked
  let ghosts = new Set<string>(); // the nodes faded behind it
  let haze = 0; // how far they have: 0 not at all, 1 all the way
  const sizeNow = (id: string) => sizeOf(id) * (id === picked ? GROWN : 1);

  /** Put the meshes and lines where the nodes are now; `k` is how far a new node has grown. */
  const lay = (k = 1) => {
    const m = new THREE.Matrix4();
    const size = new THREE.Vector3();
    for (const { ids, mesh, ghost } of meshes) {
      ids.forEach((id, i) => {
        const s = ghosts.has(id) !== ghost ? 0 : sizeNow(id) * (moving?.born.has(id) ? Math.max(k, 0.01) : 1);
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
        const bright = fresh.has(id) || (picked ? id === picked : id === root || id === open || near.has(id));
        c.copy(bright ? HOT : missing.has(id) ? DIM : dirs.has(id) ? FOLDER : FILE);
        if (dimmed && !bright && !picked) c.multiplyScalar(0.3);
        mesh.setColorAt(i, c);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    tint();
  };

  // ---- the thinking, the web round the core

  const webLines = lineSegments(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false }));
  const afterLines = lineSegments(new THREE.LineDashedMaterial({ color: COOL, transparent: true, opacity: 0.35, dashSize: 0.04, gapSize: 0.03, depthWrite: false }));
  scene.add(webLines, afterLines);
  const tieLines = lineSegments(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
  scene.add(tieLines);
  /** How much of everything but the lit is left, as the haze comes and goes. */
  const tint = () => {
    const left = THREE.MathUtils.lerp(1, GHOST, haze);
    ghostMat.opacity = beadMat.opacity = left;
    const fade = (segs: THREE.LineSegments, opacity: number) => ((segs.material as THREE.LineBasicMaterial).opacity = opacity);
    DRAWN.forEach((style, i) => fade(lines[i], style.opacity * THREE.MathUtils.lerp(near.size && !picked ? 0.3 : 1, GHOST, haze)));
    fade(webLines, 0.8 * left);
    fade(afterLines, 0.35 * left);
    fade(tieLines, 0.9 * left);
  };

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
  /** Where a point (in world space) is on the screen, and how far round it faces you: 1 nearest you, -1 farthest.
   *  One behind the camera is nowhere on it. */
  const screenOf = (w: THREE.Vector3, reachOf: number) => {
    toward.copy(camera.position).sub(controls.target).normalize();
    projected.copy(w).project(camera);
    return { x: projected.z > 1 ? Infinity : ((projected.x + 1) / 2) * mount.clientWidth, y: ((1 - projected.y) / 2) * mount.clientHeight, facing: w.dot(toward) / reachOf };
  };
  const screen = (p: Point) => screenOf(world.set(p.x, p.y, p.z), radius);
  /** The pixels a length takes on the screen, at a point. */
  const drawnAs = (length: number, w: THREE.Vector3) => (length * mount.clientHeight) / 2 / Math.tan((camera.fov * Math.PI) / 360) / camera.position.distanceTo(w);
  /** The thought at a point on the screen: within PICK of it, or on it where it is drawn bigger. `over`: only one on this
   *  side of the web with the point on it, which covers the files behind it. */
  const thoughtAt = (x: number, y: number, over = false) => {
    let best: string | null = null;
    let score = Infinity;
    for (const p of model.placed) {
      const w = spot.get(p.id)!;
      const s = screenOf(w, REACH);
      const drawn = drawnAs(beadSize(p), w);
      const d = Math.hypot(s.x - x, s.y - y);
      if (over ? d > drawn || s.facing < 0 : d > Math.max(PICK, drawn)) continue;
      if (d - s.facing < score) [best, score] = [p.id, d - s.facing]; // of two under the pointer, the one in front
    }
    return best;
  };
  const MARK = 8; // px between a picked node and the mark round it
  let stale = true; // something other than the camera moved, or the names themselves changed
  const seenFrom = new THREE.Matrix4();
  let sides = new Map<HTMLElement, Side>();
  /**
   * Write the names beside their nodes. Those round the back are a little fainter, and the unlit while something is lit,
   * but not too faint to read, unless a node is picked and they are only its background. Where there is no room for all of them, what is lit is named first, then folders, then
   * what is nearest you (names.ts).
   */
  const writeNames = () => {
    if (!stale && camera.matrixWorld.equals(seenFrom)) return;
    stale = false;
    seenFrom.copy(camera.matrixWorld);
    const room = { w: mount.clientWidth, h: mount.clientHeight };
    const discs: Disc[] = [];
    const names: Name<HTMLElement>[] = [];
    const shade = new Map<HTMLElement, number>();
    const add = (el: HTMLElement | undefined, w: THREE.Vector3, size: number, reachOf: number, rank: number, faint: boolean) => {
      const s = screenOf(w, reachOf);
      if (!(s.x >= 0 && s.x <= room.w && s.y >= 0 && s.y <= room.h)) return;
      const r = drawnAs(size, w);
      discs.push({ x: s.x, y: s.y, r });
      if (!el?.offsetWidth) return; // not named now
      names.push({ key: el, x: s.x, y: s.y, gap: r + 3, w: el.offsetWidth, h: el.offsetHeight, rank: rank + s.facing * 0.4 });
      shade.set(el, faint ? (picked ? 0.4 : 0.6) : 0.85 + 0.15 * Math.max(-1, Math.min(1, s.facing)));
    };
    const [first] = near; // the one pointed at, found or open: the rest of `near` is what it joins
    for (const [id, w] of here) {
      const rank = id === first ? 5 : near.has(id) ? 4 : id === root || id === open ? 3 : dirs.has(id) ? 1 : 0;
      const el = id === picked ? undefined : labels.files.get(id); // its card names it
      add(el, w, sizeNow(id), radius, rank, near.size > 0 && !near.has(id));
    }
    for (const p of model.placed) add(labels.thoughts.get(p.id), spot.get(p.id)!, beadSize(p), REACH, picked ? 0 : 6, !!picked);
    const { card } = labels;
    const under = card ? [{ l: card.offsetLeft, t: card.offsetTop, r: card.offsetLeft + card.offsetWidth, b: card.offsetTop + card.offsetHeight }] : [];
    sides = placeNames(names, discs, room, sides, under);
    for (const el of [...labels.files.values(), ...labels.thoughts.values()]) if (!sides.has(el)) el.style.opacity = "0";
    for (const n of names) {
      const side = sides.get(n.key);
      if (!side) continue;
      const { dx, dy } = offset(n, side);
      // On whole pixels: between two, small letters blur and lose the dots of their i's.
      n.key.style.transform = `translate(${Math.round(n.x)}px, ${Math.round(n.y)}px) translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
      n.key.style.opacity = shade.get(n.key)!.toFixed(2);
    }
  };
  let tied = "";
  /**
   * The mark round the node picked and the line from it to its card: out from the mark's corner at 45°, then level into the
   * card (frame.ts); or straight down to it where the card is under the node.
   */
  const tie = () => {
    const { card, link } = labels;
    const w = here.get(picked);
    if (!card || !link || !w) return;
    const s = screen(w);
    if (!Number.isFinite(s.x)) return;
    const [x, y, r] = [Math.round(s.x) + 0.5, Math.round(s.y) + 0.5, Math.round(drawnAs(sizeNow(picked), w)) + MARK];
    const [left, top] = [card.offsetLeft, card.offsetTop];
    const now = [x, y, r, left, top, card.offsetWidth, card.offsetHeight].join();
    if (now === tied) return;
    tied = now;
    stale = true; // the names keep clear of the card
    const arm = Math.round(r * 0.45);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => `M${x + i * r} ${y + j * (r - arm)}V${y + j * r}H${x + i * (r - arm)}`).join("");
    const far = left + card.offsetWidth;
    const out = left > x ? 1 : far < x ? -1 : 0; // the way to the card: 0 is under the node
    const side = out > 0 ? left : far;
    const level = meets(top, y, Math.abs(side - x));
    const end: Corner = out ? [side, level] : [x, top];
    const line = out ? lead([x + out * r, level > y ? y + r : y - r], end) : [[x, y + r], end];
    link.children[0].setAttribute("d", `M${line.map((p) => p.join(" ")).join("L")}`);
    link.children[1].setAttribute("d", `${corners}M${end[0] - 2.5} ${end[1] - 2.5}h5v5h-5z`);
  };
  const render = () => {
    scene.updateMatrixWorld();
    renderer.render(scene, camera);
    tie();
    writeNames();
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

  const away = () => camera.position.distanceTo(controls.target);
  /** Swing the view round until `to` is in front, so you see where you are taken, or keep to this side (null). */
  let turn: { from: THREE.Vector3; by: THREE.Quaternion; near: number; far: number; at: number } | null = null;
  const swing = (to: THREE.Vector3 | null, far = turn?.far ?? away()) => {
    const near = away();
    const from = camera.position.clone().sub(controls.target).normalize();
    const by = new THREE.Quaternion();
    if (to) by.setFromUnitVectors(from, to.clone().normalize());
    turn = { from, by, near, far, at: performance.now() - (reduced ? SWING : 0) };
  };
  controls.addEventListener("start", () => (turn = null)); // your hand on it wins
  /** Move what the view turns round. Your hand doesn't stop this one: it can turn the view on the way. */
  let glide: { from: THREE.Vector3; to: THREE.Vector3; at: number } | null = null;
  const glideTo = (to: THREE.Vector3) => {
    glide = { from: controls.target.clone(), to, at: performance.now() - (reduced ? SWING : 0) };
  };
  const CENTER = new THREE.Vector3();
  let visited = ""; // the node the view is round, or "" for the whole graph
  let rest = 1.4; // how far away you were before
  const side = (p: Point) => {
    const w = vec(p);
    // The root is at the center, in no direction. The rest are seen a little from the side, or they would hide it.
    return w.length() < 0.05 ? START : w.normalize().add(ASIDE);
  };
  /** Where the card is under the node (a narrow view), the picture moves up, so the node is in the middle of what is left. */
  let raised = 0;
  const lens = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    camera.aspect = w / h; // the pane's own shape, or the picture is stretched to it
    if (raised) camera.setViewOffset(w, h, 0, raised, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    stale = true;
  };
  let whole = 1.4; // the distance that shows all of it
  camera.position.setLength(whole);

  const sharpness = () => Math.min(window.devicePixelRatio, 2);
  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    lens();
    const half = Math.min(camera.fov / 2, (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI);
    const distance = REACH / Math.sin((half * Math.PI) / 180);
    const by = Math.max(distance, 1.4) / whole;
    whole *= by;
    // As near as you had come, at the new size too; so is where a turn on its way ends.
    if (turn) [turn.near, turn.far] = [turn.near * by, turn.far * by];
    rest *= by;
    camera.position.sub(controls.target).multiplyScalar(by).add(controls.target);
    controls.maxDistance = distance * 2.4;
    controls.update();
    renderer.setPixelRatio(sharpness());
    renderer.setSize(w, h, false);
    stale = true;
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
    const since = now - drawn;
    drawn = now;
    if (renderer.getPixelRatio() !== sharpness()) fit(); // on another screen now, with the pane the size it was
    const { card } = labels;
    const middle = mount.clientWidth / 2;
    const up = picked && card && card.offsetLeft < middle && card.offsetLeft + card.offsetWidth > middle ? Math.round((mount.clientHeight - card.offsetTop) / 2) : 0;
    if (up !== raised) {
      raised = reduced || Math.abs(up - raised) < 2 ? up : raised + (up - raised) * 0.25;
      lens();
    }
    if (haze !== (picked ? 1 : 0)) {
      haze = reduced ? (picked ? 1 : 0) : Math.max(0, Math.min(1, haze + ((picked ? 1 : -1) * since) / HAZE));
      tint();
      if (!haze && ghosts.size) {
        ghosts = new Set();
        lay();
      }
    }
    if (glide) {
      const k = Math.max(0, Math.min(1, (now - glide.at) / SWING));
      world.lerpVectors(glide.from, glide.to, ease(k)).sub(controls.target);
      controls.target.add(world);
      camera.position.add(world);
      if (k >= 1) glide = null;
    }
    if (turn) {
      const k = Math.max(0, Math.min(1, (now - turn.at) / SWING));
      camera.position.copy(turn.from).applyQuaternion(new THREE.Quaternion().slerp(turn.by, ease(k))).setLength(turn.near + (turn.far - turn.near) * ease(k)).add(controls.target);
      if (k >= 1) turn = null;
    }
    if (moving) {
      const k = Math.min(1, (now - moving.start) / MOVE);
      for (const [id, p] of home) here.get(id)!.lerpVectors(moving.from.get(id)!, world.set(p.x, p.y, p.z), ease(Math.max(0, k)));
      lay(ease(Math.max(0, k)));
      stale = true;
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
      stale = true;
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
      if (p && !visited) swing(side(p));
    },
    visit(id, around) {
      const p = home.get(id);
      if (!p) return "right";
      if (!visited) rest = turn?.far ?? away();
      visited = id;
      glideTo(vec(p));
      swing(around ? side(p) : null, Math.max(controls.minDistance, Math.min(rest, whole * CLOSE)));
      // Which way is right, once the view is there; then how far that way what it joins lies.
      const from = around ? side(p) : camera.position.clone().sub(controls.target);
      const right = new THREE.Vector3().crossVectors(camera.up, from);
      const joined = graph.edges.filter(([a, b]) => a === id || b === id).map(([a, b]) => home.get(a === id ? b : a));
      return joined.reduce((sum, q) => (q ? sum + Math.sign(Math.round(vec(q).sub(vec(p)).dot(right) * 20)) : sum), 0) > 0 ? "left" : "right";
    },
    leave() {
      if (!visited) return;
      visited = "";
      glideTo(CENTER);
      swing(null, rest);
    },
    faceThought(id) {
      const p = net.get(id);
      if (!p) return;
      swing(vec(p), visited ? rest : undefined);
      if (visited) glideTo(CENTER);
      visited = "";
    },
    reset() {
      visited = "";
      glideTo(CENTER);
      swing(START, whole);
    },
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
      const visiting = home.get(visited);
      if (visiting) glideTo(vec(visiting)); // it may have moved
      dropMeshes();
      meshes = [false, true].flatMap((dir) => {
        const ids = graph.nodes.filter((n) => !!n.dir === dir && at.has(n.id)).map((n) => n.id);
        if (!ids.length) return [];
        return [false, true].map((ghost) => {
          const mesh = new THREE.InstancedMesh(dir ? folderGeo : fileGeo, ghost ? ghostMat : nodeMat, ids.length);
          mesh.renderOrder = 2;
          mesh.frustumCulled = false;
          scene.add(mesh);
          return { ids, mesh, ghost };
        });
      });
      moving = reduced ? null : { from, born: added, start: performance.now() };
      color();
      lay(reduced ? 1 : 0);
      stale = true;
      render();
    },
    paint(lit, edges, current, clicked) {
      near = lit;
      litEdges = edges;
      open = current;
      picked = clicked;
      if (picked) ghosts = new Set([...here.keys()].filter((id) => !near.has(id))); // let go, they stay so until the haze is gone
      tied = "";
      color();
      lay();
      stale = true;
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
        const mesh = new THREE.InstancedMesh(root ? folderGeo : fileGeo, beadMat, list.length);
        list.forEach((p, i) => mesh.setColorAt(i, THOUGHT[p.status]));
        mesh.frustumCulled = false;
        scene.add(mesh);
        return [{ list, mesh }];
      });
      weave();
      seat();
      stale = true;
      render();
    },
    light(thought) {
      litThought = thought;
      weave();
      seat();
      stale = true;
      render();
    },
    pick(x, y) {
      if (!picked && thoughtAt(x, y, true)) return null; // a thought in front of it
      let best: string | null = null;
      let score = Infinity;
      for (const [id, p] of here) {
        const s = screen(p);
        const off = Math.hypot(s.x - x, s.y - y);
        if (off > Math.max(PICK, drawnAs(sizeNow(id), p))) continue; // near it, or on it where it is drawn bigger
        const d = off - s.facing; // of two under the pointer, the one in front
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
    rename: () => void (stale = true),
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
  // The edge clicked: its two ends stay lit until another click. The node clicked, or found by the search: lit until then too.
  const [chosen, setChosen] = useState<Edge | null>(null);
  // The view comes in to it, and a card beside it says what it is (NodeCard.tsx). `keys`: the keyboard goes to the card.
  const [found, setFound] = useState<string | null>(null);
  const [keys, setKeys] = useState(false);
  const [beside, setBeside] = useState<"left" | "right">("right");
  const around = useRef(false); // whether the view turns to that node's own side, as when you couldn't see it to click it
  // The thought picked, in the web or in the list beside it: the files it used stay lit until another click.
  const picked = useStore(mind, (s) => s.picked);
  const heldThought = useMemo(() => thoughts.find((t) => t.id === picked), [thoughts, picked]);
  const held = heldThought?.id ?? null;
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(0);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const labels = useRef<Labels>({ files: new Map(), thoughts: new Map(), card: null, link: null });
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

  const route = useMemo(() => (graph && !chosen && !found && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, chosen, found, hover, current]);
  const lit = chosen || held ? null : (found ?? hover ?? (current || null));
  const used = useMemo(() => (heldThought && graph ? thoughtTargets(heldThought.results, graph.nodes.map((n) => n.id)) : []), [heldThought, graph]);
  // What is lit: a chosen edge's two ends; else the node pointed at, found or open, what it connects to, and the way to it.
  const near = useMemo(() => {
    if (chosen) return new Set([chosen[0], chosen[1]]);
    if (held) return new Set(used);
    return new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b), ...(hover ? [hover] : [])] : []);
  }, [graph, chosen, held, used, lit, route, hover]);

  useEffect(() => {
    if (!graph) return;
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    const edges = chosen ? [chosen] : held ? [] : graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`));
    stage.current?.paint(near, edges, current, found ?? "");
  }, [graph, chosen, held, lit, near, route, current, found]);
  // In to the node picked, and back out when it is let go. Before it is drawn, so its card doesn't change sides in sight.
  useLayoutEffect(() => {
    if (found) setBeside(stage.current?.visit(found, around.current) ?? "right");
    else stage.current?.leave();
  }, [found, ready]);
  // Every change of a name (shown, hidden, lit, a thought's) is a render of this: the stage places them again.
  useEffect(() => stage.current?.rename());
  // Turn to the open file when another one is opened, not every time the files change.
  const faced = useRef("");
  useEffect(() => {
    if (current === faced.current || (current && !at.has(current))) return;
    faced.current = current;
    if (current) stage.current?.face(current);
  }, [current, at]);
  /** Light a file or folder and show its details, letting go of what was picked before. */
  const show = useCallback((id: string, how: { keys: boolean; around: boolean }) => {
    pickThought(null);
    setChosen(null);
    around.current = how.around;
    setKeys(how.keys);
    setFound(id);
  }, []);
  // "View in graph" in the File System. After the effects above, so it wins over the open file and the thought picked;
  // it waits for the files to be read, when that is what opened the graph.
  useEffect(() => {
    if (!asked || !at.has(asked)) return;
    graphAsk.set({ path: "" });
    show(asked, { keys: false, around: true });
  }, [asked, at, show]);

  /** Pick a thought: the view turns to it, and the list shows it, opened if it was minimized or hidden. */
  const openThought = (id: string) => {
    pickThought(id);
    showThoughts();
  };
  /** Go to what the search found: the view turns to it, lights it and shows its details. */
  const go = ({ id, kind }: Hit) => {
    setQuery("");
    if (kind === "thought") return openThought(id);
    show(id, { keys: false, around: true });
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

  /** From a node's card: a file opens in the code editor, a folder in the File System; a note not written yet is made. */
  const open = async ({ id, name, dir, missing }: Node) => {
    if (dir) return openDir(id);
    if (!missing) return openFile(id);
    await openNote(name, graph.edges.find(([, b]) => b === id)?.[0] ?? "");
  };
  const about = graph.nodes.find((n) => n.id === found);
  const goTo = (id: string) => at.has(id) && show(id, { keys: true, around: true });
  const local = (e: React.MouseEvent) => {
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
  // The edge or thought picked, in words, and the files it concerns, each a way to its details.
  const card = chosen
    ? { text: `${name(chosen[0])} ${SAID[chosen[2]]} ${name(chosen[1])}`, files: [chosen[0], chosen[1]] }
    : heldThought
      ? { text: said(heldThought) + (used.length ? " · used" : ""), files: used }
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
        <button type="button" className="icon-btn" aria-label="Show the whole graph" title="Show the whole graph" onClick={() => (setFound(null), stage.current?.reset())}>
          <Maximize size={15} />
        </button>
        <Info label="How to read this graph">
          <p>
            <b>Your files.</b> Folders and files branch out from the root at the center. A solid line is a folder and what it holds, or code and what it imports. A dashed line is a link written in a note, <code>[[a note&apos;s name]]</code> or <code>[text](path)</code>. A dotted line is a note that only names another.
          </p>
          <p>
            <b>Arcanus&apos;s thoughts.</b> Its {REASONINGS} latest reasonings are a web round the files, and all of them are in the list; an older one joins the web while you have it picked. The thought a reasoning grew from has a folder&apos;s shape, the rest a file&apos;s. While a thought reads a file, a line joins the two.
          </p>
          <p>Point at a thought in the graph to see it in the list. Pick one in either: the graph turns to it and lights the files it used, and the list opens at it. Click a file or folder to come in to it: the rest fades, and a card shows what is in it, its dates and what it joins, and opens it. Drag to look round, scroll to come closer.</p>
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
            // A node shows its details. A thought lights the files it used; an edge, the two it joins. Empty space lets go of all that.
            const id = stage.current?.pick(p.x, p.y);
            if (id) return show(id, { keys: true, around: false });
            const thought = stage.current?.pickThought(p.x, p.y) ?? null;
            if (thought) openThought(thought);
            else pickThought(null);
            setFound(null);
            setChosen(thought ? null : (stage.current?.pickEdge(p.x, p.y) ?? null));
          }}
          onDoubleClick={(e) => {
            const p = local(e);
            if (current && !stage.current?.pick(p.x, p.y)) stage.current?.face(current);
          }}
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
              <button key={id} type="button" className="graph-chip" title={`About ${id.replace(/^\?/, "")}`} onClick={() => goTo(id)}>
                {name(id)}
              </button>
            ))}
            <button type="button" className="icon-btn" aria-label="Let go" title="Let go: or click an empty place in the graph" onClick={letGo}>
              <X size={14} />
            </button>
          </div>
        ) : null}
        {about ? (
          <>
            <svg key={about.id} ref={(el) => void (labels.current.link = el)} className="node-link" data-kind={about.dir ? "folder" : "file"} aria-hidden>
              <path pathLength={1} />
              <path />
            </svg>
            <NodeCard node={about} graph={graph} beside={beside} keys={keys} hold={(el) => (labels.current.card = el)} onGo={goTo} onOpen={open} onClose={letGo} />
          </>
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
                onClick={() => show(n.id, { keys: true, around: true })}
              >
                {n.dir ? `Folder ${n.name}: details` : n.missing ? `${n.name}, not written yet: details` : `${n.name}: details`}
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
