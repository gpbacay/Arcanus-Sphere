"use client";

// The knowledge graph, as its own artifact: a sphere, not a globe. The root folder sits on the center point and
// every folder and file branches outward. The whole tree revolves around that center. Traces are the orb's orange
// circuit lines (sphere/orb.ts): gold, a pulse running along each one, a spike now and then.
// Drawn while this artifact is the open tab. Capped at 30 frames so it does not starve the models the way a free loop would.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { errorText, useStore } from "@/shared/store";
import { workspace } from "./fs";
import { ide, openDir, openFile } from "./ide";
import { communities, coreLayout, graphRoot, hubs, neighbors, path, type Graph, type Kind, type Point } from "./links";
import { noteGraph, openNote } from "./notes";

const GOLD = new THREE.Color("#ff9a2e");
const HOT = new THREE.Color("#fff1c9");
const FILE = new THREE.Color("#ffb25a");
const FOLDER = new THREE.Color("#ff7a18");
const DIM = new THREE.Color("#6a3814");
const name = (id: string) => (id.startsWith("?") ? id.slice(1) : (id.split("/").pop() ?? id));
const PICK = 14;
const FRAME = 1000 / 30;

const TRACE_VERT = /* glsl */ `
  attribute vec3 other;
  attribute float side;
  attribute float along;
  attribute float seed;
  uniform float uWidth;
  uniform vec2 uRes;
  varying float vAlong;
  varying float vSeed;
  void main() {
    vec4 c = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 n = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
    vec2 a = c.xy / c.w;
    vec2 b = n.xy / n.w;
    vec2 dir = b - a;
    float len = length(dir);
    dir = len < 1e-6 ? vec2(1.0, 0.0) : dir / len;
    c.xy += vec2(-dir.y, dir.x) * side * uWidth * 2.0 / uRes * c.w;
    gl_Position = c;
    vAlong = along;
    vSeed = seed;
  }
`;

const TRACE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHot;
  uniform float uTime;
  uniform float uPower;
  uniform float uDash;
  varying float vAlong;
  varying float vSeed;
  void main() {
    if (uDash > 1.5) {
      if (fract(vAlong * 28.0) > 0.18) discard;
    } else if (uDash > 0.5) {
      if (fract(vAlong * 10.0) > 0.55) discard;
    }
    float head = fract(uTime * (0.28 + vSeed * 0.45) + vSeed * 7.0);
    float pulse = smoothstep(0.14, 0.0, abs(vAlong - head));
    float cycle = uTime * (0.22 + vSeed * 0.3) + vSeed * 31.0;
    float fires = step(0.82, fract(sin(floor(cycle) * 127.1 + vSeed * 57.0) * 43758.5));
    float tip = fract(cycle) / 0.35;
    float behind = tip - vAlong;
    float spike = fires * (behind >= 0.0 ? exp(-behind * 14.0) : exp(behind * 40.0)) * step(tip, 1.2);
    float glow = uPower * (0.55 + pulse * 3.2 + spike * 4.0);
    gl_FragColor = vec4(mix(uColor, uHot, clamp(pulse * 0.7 + spike, 0.0, 1.0)) * glow, 1.0);
  }
`;

const CORE_VERT = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CORE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uHot;
  uniform float uGlow;
  varying vec3 vNormal;
  void main() {
    float f = pow(clamp(vNormal.z, 0.0, 1.0), 1.4);
    gl_FragColor = vec4(mix(uColor, uHot, f) * (0.45 + 0.95 * f) * uGlow, 1.0);
  }
`;

type Stage = {
  render: () => void;
  face: (id: string) => void;
  paint: (lit: string | null, near: Set<string>, steps: Set<string>, current: string) => void;
  pick: (x: number, y: number) => string | null;
  dispose: () => void;
};

type TraceKind = { kind: Kind; dash: number; power: number; width: number };

const DRAWN: TraceKind[] = [
  { kind: "folder", dash: 0, power: 0.95, width: 2.6 },
  { kind: "import", dash: 0, power: 0.6, width: 1.6 },
  { kind: "link", dash: 1, power: 0.75, width: 1.8 },
  { kind: "mention", dash: 2, power: 0.45, width: 1.2 },
];

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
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

function traceGeometry(pairs: { a: Point; b: Point; seed: number; t0: number; t1: number }[]): THREE.BufferGeometry | null {
  if (!pairs.length) return null;
  const pos: number[] = [];
  const oth: number[] = [];
  const side: number[] = [];
  const along: number[] = [];
  const seed: number[] = [];
  const push = (p: Point, q: Point, s: number, t: number, sd: number) => {
    pos.push(p.x, p.y, p.z);
    oth.push(q.x, q.y, q.z);
    side.push(s);
    along.push(t);
    seed.push(sd);
  };
  for (const seg of pairs) {
    if (Math.hypot(seg.a.x - seg.b.x, seg.a.y - seg.b.y, seg.a.z - seg.b.z) < 1e-5) continue;
    push(seg.a, seg.b, -1, seg.t0, seg.seed);
    push(seg.a, seg.b, 1, seg.t0, seg.seed);
    push(seg.b, seg.a, -1, seg.t1, seg.seed);
    push(seg.a, seg.b, 1, seg.t0, seg.seed);
    push(seg.b, seg.a, -1, seg.t1, seg.seed);
    push(seg.b, seg.a, 1, seg.t1, seg.seed);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("other", new THREE.Float32BufferAttribute(oth, 3));
  g.setAttribute("side", new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  g.setAttribute("seed", new THREE.Float32BufferAttribute(seed, 1));
  return g;
}

function edgeGeometry(edges: Graph["edges"], at: Map<string, Point>): THREE.BufferGeometry | null {
  const pairs: { a: Point; b: Point; seed: number; t0: number; t1: number }[] = [];
  for (const [a, b, k] of edges) {
    const A = at.get(a);
    const B = at.get(b);
    if (!A || !B) continue;
    const pts = k === "folder" ? [A, B] : bow(A, B);
    const sd = hash01(`${a}>${b}`);
    for (let i = 1; i < pts.length; i++) pairs.push({ a: pts[i - 1], b: pts[i], seed: sd, t0: (i - 1) / (pts.length - 1), t1: i / (pts.length - 1) });
  }
  return traceGeometry(pairs);
}

function ringAt(radius: number, angle: number, tilt: number): Point {
  const x = Math.cos(angle) * radius;
  const z = Math.sin(angle) * radius;
  return { x, y: -z * Math.sin(tilt), z: z * Math.cos(tilt) };
}

/** Broken circuit rings around the center, the orb's rings rather than a globe's latitudes. */
function ringGeometry(radius: number, tilt: number, seed: number): THREE.BufferGeometry | null {
  const arcs = 3;
  const gap = 0.42;
  const segs = 22;
  const sweep = (Math.PI * 2) / arcs;
  const draw = sweep * (1 - gap);
  const pairs: { a: Point; b: Point; seed: number; t0: number; t1: number }[] = [];
  for (let t = 0; t < arcs; t++) {
    for (let i = 0; i < segs; i++) {
      const a0 = t * sweep + (i / segs) * draw;
      const a1 = t * sweep + ((i + 1) / segs) * draw;
      pairs.push({ a: ringAt(radius, a0, tilt), b: ringAt(radius, a1, tilt), seed, t0: i / segs, t1: (i + 1) / segs });
    }
  }
  return traceGeometry(pairs);
}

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

  const disposables: { dispose: () => void }[] = [renderer, controls];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);
  const shared = {
    uTime: { value: 0 },
    uHot: { value: HOT },
    uRes: { value: new THREE.Vector2(1, 1) },
  };
  const traceMat = (power: number, dash: number, width: number, color = GOLD) =>
    keep(new THREE.ShaderMaterial({
      uniforms: {
        uTime: shared.uTime,
        uHot: shared.uHot,
        uRes: shared.uRes,
        uColor: { value: color },
        uPower: { value: power },
        uDash: { value: dash },
        uWidth: { value: width },
      },
      vertexShader: TRACE_VERT,
      fragmentShader: TRACE_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    }));

  const spin = new THREE.Group();
  scene.add(spin);
  const rings: THREE.Object3D[] = [];
  for (const [radius, tilt, seed, power] of [[1.04, 0.5, 0.2, 0.38], [1.16, 1.2, 0.55, 0.26], [0.46, 2.1, 0.8, 0.32]] as const) {
    const geo = ringGeometry(radius, tilt, seed);
    if (!geo) continue;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(keep(geo), traceMat(power, 0, 1.15)));
    scene.add(group);
    rings.push(group);
  }

  const lines = DRAWN.map((style) => {
    const geo = edgeGeometry(graph.edges.filter(([, , k]) => k === style.kind), at);
    const material = traceMat(style.power, style.dash, style.width);
    if (geo) spin.add(new THREE.Mesh(keep(geo), material));
    return { material, power: style.power };
  });
  const litMaterial = traceMat(1.35, 0, 2.6, HOT);
  const litLines = new THREE.Mesh(new THREE.BufferGeometry(), litMaterial);
  spin.add(litLines);

  const dirs = new Set(graph.nodes.filter((n) => n.dir).map((n) => n.id));
  const groups = [false, true].flatMap((dir) => {
    const ids = graph.nodes.filter((n) => !!n.dir === dir).map((n) => n.id);
    if (!ids.length) return [];
    const geo = keep(dir ? new THREE.OctahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, 1));
    const mesh = new THREE.InstancedMesh(geo, keep(new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })), ids.length);
    mesh.count = ids.length;
    mesh.renderOrder = 2;
    const m = new THREE.Matrix4();
    ids.forEach((id, i) => {
      const p = at.get(id)!;
      const s = size(id);
      mesh.setMatrixAt(i, m.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
      mesh.setColorAt(i, id === root ? HOT : dir ? FOLDER : FILE);
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    spin.add(mesh);
    return [{ ids, mesh }];
  });
  const missing = new Set(graph.nodes.filter((n) => n.missing).map((n) => n.id));

  const coreMat = keep(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: GOLD }, uHot: { value: HOT }, uGlow: { value: 1 } },
    vertexShader: CORE_VERT,
    fragmentShader: CORE_FRAG,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  }));
  const core = new THREE.Mesh(keep(new THREE.SphereGeometry(0.095, 28, 20)), coreMat);
  core.renderOrder = 3;
  scene.add(core);
  const dot = new THREE.Points(
    keep(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3))),
    keep(new THREE.PointsMaterial({ color: HOT, size: 10, sizeAttenuation: false, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })),
  );
  dot.renderOrder = 4;
  scene.add(dot);

  const world = new THREE.Vector3();
  const projected = new THREE.Vector3();
  const screen = (p: Point) => {
    world.set(p.x, p.y, p.z).applyMatrix4(spin.matrixWorld);
    projected.copy(world).project(camera);
    return {
      x: ((projected.x + 1) / 2) * mount.clientWidth,
      y: ((1 - projected.y) / 2) * mount.clientHeight,
      depth: projected.z,
    };
  };
  const render = () => {
    spin.updateMatrixWorld();
    renderer.render(scene, camera);
    for (const [id, el] of labels) {
      const p = at.get(id);
      if (!p) continue;
      const s = screen(p);
      const place = id === root ? "-56px" : "10px";
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, ${place})`;
      const fade = Math.max(0, Math.min(1, (1.05 - s.depth) * 1.35));
      el.style.opacity = String(id === root ? Math.max(0.92, fade) : fade);
    }
  };
  controls.addEventListener("change", render);

  let radius = 1.2;
  for (const p of at.values()) radius = Math.max(radius, Math.hypot(p.x, p.y, p.z));
  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    shared.uRes.value.set(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const half = Math.min(camera.fov / 2, (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI);
    const distance = (radius + 0.12) / Math.sin((half * Math.PI) / 180);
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
    if (!reduced) {
      if (rings[0]) rings[0].rotation.y += dt * 0.32;
      if (rings[1]) rings[1].rotation.z += dt * 0.2;
      if (rings[2]) rings[2].rotation.x += dt * 0.26;
    }
    shared.uTime.value += dt;
    coreMat.uniforms.uGlow.value = 0.82 + 0.18 * Math.sin(shared.uTime.value * 1.7);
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
    paint(lit, near, steps, current) {
      const c = new THREE.Color();
      for (const { ids, mesh } of groups) {
        ids.forEach((id, i) => {
          if (id === root || id === current) c.copy(HOT);
          else if (lit && near.has(id)) c.copy(GOLD);
          else if (missing.has(id)) c.copy(DIM);
          else c.copy(dirs.has(id) ? FOLDER : FILE);
          if (lit && id !== root && id !== current && !near.has(id)) c.multiplyScalar(0.22);
          mesh.setColorAt(i, c);
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      for (const l of lines) l.material.uniforms.uPower.value = lit ? l.power * 0.28 : l.power;
      litLines.geometry.dispose();
      litLines.geometry = edgeGeometry(
        graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`)),
        at,
      ) ?? new THREE.BufferGeometry();
      render();
    },
    pick(x, y) {
      let best: string | null = null;
      let score = PICK;
      for (const id of at.keys()) {
        const s = screen(at.get(id)!);
        const d = Math.hypot(s.x - x, s.y - y) + (s.depth > 0.85 ? PICK : 0);
        if (d < score) [best, score] = [id, d];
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

export function NoteGraph({ current }: { current: string }) {
  const version = useStore(workspace, (s) => s.version);
  const [graph, setGraph] = useState<Graph | null>(null);
  const [error, setError] = useState("");
  const [hover, setHover] = useState<string | null>(null);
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
    const size = (id: string) => (id === root ? 0.11 : (graph.nodes.find((n) => n.id === id)?.dir ? 0.064 : 0.046) + Math.min(Math.sqrt(degree.get(id) ?? 0) * 0.008, 0.025));
    let built: Stage;
    try {
      built = build(el, graph, at, root, size, names.current, hold);
    } catch (err) {
      setError(`The 3D graph needs WebGL, which this browser could not start. ${errorText(err)}`);
      return;
    }
    stage.current = built;
    return () => {
      built.dispose();
      stage.current = null;
    };
  }, [graph, at, degree, root]);

  const route = useMemo(() => (graph && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, hover, current]);
  const lit = hover ?? (current || null);
  const near = useMemo(
    () => new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []),
    [graph, lit, route],
  );
  const named = useMemo(() => {
    return [...new Set([root, ...(current ? [current] : []), ...(hover ? [hover] : []), ...route, ...[...near].slice(0, 8)])].filter((id) => at.has(id));
  }, [current, hover, route, near, at, root]);

  useEffect(() => {
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    stage.current?.paint(lit, near, steps, current);
  }, [lit, near, route, current, named, graph]);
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
        data-pointing={hover ? true : undefined}
        onPointerDown={(e) => {
          hold.current = true;
          press.current = local(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons) {
            hold.current = true;
            return;
          }
          const id = stage.current?.pick(local(e).x, local(e).y) ?? null;
          hold.current = !!id;
          if (id !== hover) setHover(id);
        }}
        onPointerLeave={() => {
          hold.current = false;
          setHover(null);
        }}
        onPointerUp={(e) => {
          hold.current = false;
          const from = press.current;
          press.current = null;
          const p = local(e);
          if (!from || Math.hypot(p.x - from.x, p.y - from.y) > 4) return;
          const id = stage.current?.pick(p.x, p.y);
          if (id) open(id);
        }}
        onDoubleClick={() => current && stage.current?.face(current)}
      />
      <div className="note-graph-labels" aria-hidden>
        {named.map((id) => (
          <span
            key={id}
            ref={(el) => {
              if (el) names.current.set(id, el);
              else names.current.delete(id);
            }}
            data-near={near.has(id) || undefined}
            data-current={id === current || undefined}
            data-root={id === root || undefined}
          >
            {name(id)}
          </span>
        ))}
      </div>
      <p className="note-graph-sum">
        {graph.nodes.length ? (
          <>
            {rootName} at the center · {folders} folders · {files} files{count("link", "link")}{count("import", "import")}{count("mention", "mention")}
            {clusters ? ` · ${clusters} ${clusters === 1 ? "cluster" : "clusters"}` : ""}
            {top.length ? <><br />Hubs: {top.map(name).join(", ")}</> : null}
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
