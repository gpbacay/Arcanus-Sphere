"use client";

// The knowledge graph, as its own artifact: a sphere, not a globe. The root folder sits on the center point and
// every folder and file branches outward. The whole tree revolves around that center. Flat and plain: a folder is a
// cuboctahedron, a file a small ball, every edge a thin line (dashed for a link, dotted for a mention), each node named
// where it sits. Click a node to open it; click an edge to light the two nodes it joins.
// Drawn while this artifact is the open tab. Capped at 30 frames so it does not starve the models the way a free loop would.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import { errorText, useStore } from "@/shared/store";
import { workspace } from "./fs";
import { ide, openDir, openFile } from "./ide";
import { communities, coreLayout, graphRoot, hubs, neighbors, path, type Edge, type Graph, type Kind, type Point } from "./links";
import { noteGraph, openNote } from "./notes";

const GOLD = new THREE.Color("#ff9a2e");
const HOT = new THREE.Color("#fff1c9");
const FILE = new THREE.Color("#ffb25a");
const FOLDER = new THREE.Color("#ff7a18");
const DIM = new THREE.Color("#6a3814");
const name = (id: string) => (id.startsWith("?") ? id.slice(1) : (id.split("/").pop() ?? id));
const PICK = 12; // px: how near the pointer a node must be to point at it
const PICK_EDGE = 5; // px: how near an edge
const FRAME = 1000 / 30;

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

type Stage = {
  render: () => void;
  face: (id: string) => void;
  /** Light `near` and the edges in `lit`, dim the rest; nothing lit when `near` is empty. */
  paint: (near: Set<string>, lit: Edge[], current: string) => void;
  pick: (x: number, y: number) => string | null;
  pickEdge: (x: number, y: number) => Edge | null;
  dispose: () => void;
};

function build(mount: HTMLElement, graph: Graph, at: Map<string, Point>, root: string, size: (id: string) => number, labels: Map<string, HTMLSpanElement>, hold: { current: boolean }): Stage {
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
  // A light that turns with the camera, so the faces of a folder read from any side, and nothing glows.
  scene.add(new THREE.AmbientLight(0xffffff, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(0.4, 0.8, 1);
  camera.add(sun);
  scene.add(camera);

  const disposables: { dispose: () => void }[] = [renderer, controls];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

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

  let radius = 0.01;
  for (const p of at.values()) radius = Math.max(radius, Math.hypot(p.x, p.y, p.z));

  const world = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const toward = new THREE.Vector3();
  /** Where a point is on the screen, and how far round it faces you: 1 nearest you, -1 farthest. */
  const screen = (p: Point) => {
    world.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld);
    toward.copy(camera.position).normalize();
    projected.copy(world).project(camera);
    return {
      x: ((projected.x + 1) / 2) * mount.clientWidth,
      y: ((1 - projected.y) / 2) * mount.clientHeight,
      facing: world.dot(toward) / radius,
    };
  };
  let dimmed = false;
  let near = new Set<string>();
  const render = () => {
    spin.updateMatrixWorld();
    renderer.render(scene, camera);
    for (const [id, el] of labels) {
      const p = at.get(id);
      if (!p) continue;
      const s = screen(p);
      const below = id === root ? 14 : 7;
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, ${below}px)`;
      // Every name shows; those round the back are fainter, and the unlit fade further while something is lit.
      const front = 0.35 + 0.65 * Math.max(0, Math.min(1, (s.facing + 1) / 2));
      el.style.opacity = String(dimmed && !near.has(id) ? front * 0.3 : front);
      el.style.zIndex = String(Math.round((s.facing + 1) * 100));
    }
  };
  controls.addEventListener("change", render);

  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const half = Math.min(camera.fov / 2, (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI);
    const distance = (Math.max(radius, 1) + 0.18) / Math.sin((half * Math.PI) / 180);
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
    controls.update();
    render();
  };
  raf = requestAnimationFrame(loop);

  return {
    render,
    face(id) {
      const p = at.get(id);
      if (!p) return;
      world.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld);
      if (world.length() < 0.05) camera.position.set(0.55, 0.72, 2.15).setLength(camera.position.length());
      else camera.position.copy(world).setLength(camera.position.length());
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
      for (const d of disposables) d.dispose();
      renderer.domElement.remove();
    },
  };
}

const SAID: Record<Kind, string> = { folder: "holds", link: "links to", import: "imports", mention: "names" };

export function NoteGraph({ current }: { current: string }) {
  const version = useStore(workspace, (s) => s.version);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [overEdge, setOverEdge] = useState(false);
  // The edge clicked: its two ends stay lit until another click.
  const [chosen, setChosen] = useState<Edge | null>(null);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<Stage | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const names = useRef(new Map<string, HTMLSpanElement>());
  const hold = useRef(false);

  useEffect(() => {
    let live = true;
    noteGraph().then((g) => live && setGraph(g), (err) => live && setError(errorText(err)));
    return () => void (live = false);
  }, [version]);

  const at = useMemo(() => (graph ? coreLayout(graph) : new Map<string, Point>()), [graph]);
  const root = useMemo(() => (graph ? graphRoot(graph) : ""), [graph]);
  const { clusters, top, degree } = useMemo(() => {
    const group = graph ? communities(graph) : new Map<string, string>();
    const count = new Map<string, number>();
    for (const h of group.values()) count.set(h, (count.get(h) ?? 0) + 1);
    const big = [...count].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const degree = new Map<string, number>();
    for (const [a, b] of graph?.edges ?? []) for (const id of [a, b]) degree.set(id, (degree.get(id) ?? 0) + 1);
    return { clusters: big.length, top: graph ? hubs(graph) : [], degree };
  }, [graph]);

  useEffect(() => {
    const el = mount.current;
    if (!graph || !el) return;
    // Small: a folder a little bigger than a file, a busy node a little bigger again, the root the biggest.
    const size = (id: string) => (id === root ? 0.045 : (graph.nodes.find((n) => n.id === id)?.dir ? 0.026 : 0.018) + Math.min(Math.sqrt(degree.get(id) ?? 0) * 0.003, 0.012));
    let built: Stage;
    try {
      built = build(el, graph, at, root, size, names.current, hold);
    } catch (err) {
      setError(`The 3D graph needs WebGL, which this browser could not start. ${errorText(err)}`);
      return;
    }
    stage.current = built;
    setChosen(null);
    return () => {
      built.dispose();
      stage.current = null;
    };
  }, [graph, at, degree, root]);

  const route = useMemo(() => (graph && !chosen && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, chosen, hover, current]);
  const lit = chosen ? null : (hover ?? (current || null));
  // What is lit: a chosen edge's two ends; else the node pointed at (or open), what it connects to, and the way to it.
  const near = useMemo(() => {
    if (chosen) return new Set([chosen[0], chosen[1]]);
    return new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []);
  }, [graph, chosen, lit, route]);

  useEffect(() => {
    if (!graph) return;
    hold.current = !!chosen; // a chosen edge holds still, so it can be read
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    const edges = chosen ? [chosen] : graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`));
    stage.current?.paint(near, edges, current);
  }, [graph, chosen, lit, near, route, current]);
  useEffect(() => {
    if (current) stage.current?.face(current);
  }, [current, graph]);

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
  const count = (kind: string, one: string, many = `${one}s`) => {
    const n = graph.edges.filter(([, , k]) => k === kind).length;
    return n ? ` · ${n} ${n === 1 ? one : many}` : "";
  };
  const rootName = root ? name(root) : "Root";

  return (
    <div className="note-graph">
      <div
        ref={mount}
        className="note-graph-stage"
        role="img"
        aria-label={graph.nodes.length ? `A sphere of ${files} files and ${folders} folders around ${rootName}. Drag to turn it.` : "A sphere with its center marked. No files yet."}
        data-pointing={hover || overEdge ? true : undefined}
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
          const edge = !id && !!stage.current?.pickEdge(p.x, p.y);
          hold.current = !!id || edge || !!chosen;
          if (id !== hover) setHover(id);
          if (edge !== overEdge) setOverEdge(edge);
        }}
        onPointerLeave={() => {
          hold.current = !!chosen;
          setHover(null);
          setOverEdge(false);
        }}
        onPointerUp={(e) => {
          hold.current = !!chosen;
          const from = press.current;
          press.current = null;
          const p = local(e);
          if (!from || Math.hypot(p.x - from.x, p.y - from.y) > 4) return; // a drag, not a click
          // A node opens; an edge lights the two it joins; empty space lets go of the edge.
          const id = stage.current?.pick(p.x, p.y);
          if (id) return open(id);
          setChosen(stage.current?.pickEdge(p.x, p.y) ?? null);
        }}
        onDoubleClick={() => current && stage.current?.face(current)}
      />
      <div className="note-graph-labels" aria-hidden>
        {graph.nodes.map((n) =>
          at.has(n.id) ? (
            <span
              key={n.id}
              ref={(el) => {
                if (el) names.current.set(n.id, el);
                else names.current.delete(n.id);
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
      </div>
      <p className="note-graph-sum">
        {graph.nodes.length ? (
          <>
            {rootName} at the center · {folders} folders · {files} files{count("link", "link")}{count("import", "import")}{count("mention", "mention")}
            {clusters ? ` · ${clusters} ${clusters === 1 ? "cluster" : "clusters"}` : ""}
            {top.length ? <><br />Hubs: {top.map(name).join(", ")}</> : null}
            {chosen ? <><br />{name(chosen[0])} {SAID[chosen[2]]} {name(chosen[1])} · click empty space to let go</> : null}
            {route.length > 2 ? <><br />{route.map(name).join(" → ")}</> : null}
          </>
        ) : (
          "The center is here. No files yet."
        )}
      </p>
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

/** The knowledge graph artifact. The file open in the editor, if any, is the one lit. */
export function KnowledgeGraph() {
  const current = useStore(ide, (s) => s.active);
  return <NoteGraph current={current} />;
}
