"use client";

// The graph view: a globe of files. Every file is a dot on a sphere, colored by its cluster, every folder a diamond;
// the edges run along the surface, a folder's to what is in it, a dashed one where a note links another, a solid one
// where code imports a file, a dotted one where a note names another without linking it. Drag to turn the globe, the
// wheel to come closer; the far side fades. The file open in the editor is lit and turned to face you; pointing at a
// node lights it, what it connects to, and the shortest way to it from the open file. Click a file to open it, a
// folder to show it, a missing note to make it. Tab walks the nodes from the keyboard.
//
// It draws only when something changes (a turn, a hover, a resize), never on a loop: the sphere's own render loop
// already starves the models (sphere/pace.ts), and a still globe costs nothing.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { errorText, useStore } from "@/shared/store";
import { workspace } from "./fs";
import { openDir, openFile } from "./ide";
import { arc, communities, hubs, neighbors, path, sphereLayout, type Graph, type Kind, type Point } from "./links";
import { noteGraph, openNote } from "./notes";

const name = (id: string) => (id.startsWith("?") ? id.slice(1) : (id.split("/").pop() ?? id));
const DISTANCE = 3.1; // the camera from the globe's middle; the globe's radius is 1
const FOG = "#080c12"; // --glass-solid, what the far side fades into
const LABELS = 10; // the most connected nodes keep their names on; the rest show theirs when lit
const PICK = 14; // px: how near the pointer a node must be to point at it

type Stage = {
  render: () => void;
  face: (id: string) => void;
  paint: (lit: string | null, near: Set<string>, steps: Set<string>, current: string) => void;
  pick: (x: number, y: number) => string | null;
  dispose: () => void;
};

const token = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

/** The globe, in `mount`. Pure three.js: the component tells it what is lit and when to draw. */
function build(mount: HTMLElement, graph: Graph, at: Map<string, Point>, size: (id: string) => number, tint: (id: string) => THREE.Color | null, labels: Map<string, HTMLSpanElement>): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  mount.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(FOG, DISTANCE - 0.6, DISTANCE + 1.4);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 50);
  camera.position.set(0, 0, DISTANCE);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.rotateSpeed = 0.6;
  controls.minDistance = 1.5;
  controls.maxDistance = 7;

  const color = { muted: new THREE.Color(token("--text-muted") || "#98aebc"), faint: new THREE.Color(token("--text-faint") || "#71899a"), accent: new THREE.Color(token("--accent") || "#6fe0ff"), hot: new THREE.Color(token("--accent-hot") || "#b6f0ff"), fog: new THREE.Color(FOG) };
  const disposables: { dispose: () => void }[] = [renderer, controls];
  const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

  // The boundary: a faint shell, and its lines of latitude and longitude, so the globe reads as one even when sparse.
  scene.add(new THREE.Mesh(keep(new THREE.SphereGeometry(0.985, 48, 32)), keep(new THREE.MeshBasicMaterial({ color: color.accent, transparent: true, opacity: 0.035, depthWrite: false }))));
  const grid: Point[] = [];
  const ring = (f: (t: number) => Point) => {
    for (let i = 0; i < 96; i++) grid.push(f((i / 96) * 2 * Math.PI), f(((i + 1) / 96) * 2 * Math.PI));
  };
  for (const lat of [-60, -30, 0, 30, 60].map((d) => (d * Math.PI) / 180)) ring((t) => ({ x: Math.cos(lat) * Math.cos(t), y: Math.sin(lat), z: Math.cos(lat) * Math.sin(t) }));
  for (let m = 0; m < 6; m++) ring((t) => ({ x: Math.cos((m * Math.PI) / 6) * Math.cos(t), y: Math.sin(t), z: Math.sin((m * Math.PI) / 6) * Math.cos(t) }));
  scene.add(new THREE.LineSegments(keep(new THREE.BufferGeometry().setFromPoints(grid.map((p) => new THREE.Vector3(p.x, p.y, p.z)))), keep(new THREE.LineBasicMaterial({ color: color.accent, transparent: true, opacity: 0.07, depthWrite: false }))));

  // Edges, one set of segments per kind, along the surface.
  const segments = (edges: Graph["edges"]) => {
    const pts: THREE.Vector3[] = [];
    for (const [a, b] of edges) {
      const line = arc(at.get(a)!, at.get(b)!);
      for (let i = 1; i < line.length; i++) pts.push(new THREE.Vector3(line[i - 1].x, line[i - 1].y, line[i - 1].z), new THREE.Vector3(line[i].x, line[i].y, line[i].z));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  };
  const STYLE: Record<Kind, { color: THREE.Color; opacity: number; dash?: [number, number] }> = {
    folder: { color: color.faint, opacity: 0.28 },
    link: { color: color.muted, opacity: 0.7, dash: [0.03, 0.02] },
    import: { color: color.muted, opacity: 0.5 },
    mention: { color: color.muted, opacity: 0.45, dash: [0.008, 0.024] },
  };
  const lines = (Object.keys(STYLE) as Kind[]).map((kind) => {
    const s = STYLE[kind];
    const material = keep(s.dash ? new THREE.LineDashedMaterial({ color: s.color, transparent: true, opacity: s.opacity, dashSize: s.dash[0], gapSize: s.dash[1], depthWrite: false }) : new THREE.LineBasicMaterial({ color: s.color, transparent: true, opacity: s.opacity, depthWrite: false }));
    const segs = new THREE.LineSegments(keep(segments(graph.edges.filter(([, , k]) => k === kind))), material);
    if (s.dash) segs.computeLineDistances();
    scene.add(segs);
    return { material, opacity: s.opacity };
  });
  const litMaterial = keep(new THREE.LineBasicMaterial({ color: color.accent, transparent: true, opacity: 0.95, depthWrite: false }));
  const litLines = new THREE.LineSegments(new THREE.BufferGeometry(), litMaterial);
  scene.add(litLines);

  // Nodes: a dot for a file, a diamond for a folder, one instanced mesh each.
  const groups = [false, true].map((dir) => {
    const ids = graph.nodes.filter((n) => !!n.dir === dir).map((n) => n.id);
    const mesh = new THREE.InstancedMesh(keep(dir ? new THREE.OctahedronGeometry(1) : new THREE.IcosahedronGeometry(1, 2)), keep(new THREE.MeshBasicMaterial()), Math.max(ids.length, 1));
    mesh.count = ids.length;
    const m = new THREE.Matrix4();
    ids.forEach((id, i) => {
      const p = at.get(id)!;
      const s = size(id) * (dir ? 1.25 : 1);
      mesh.setMatrixAt(i, m.makeScale(s, s, s).setPosition(p.x, p.y, p.z));
      mesh.setColorAt(i, color.muted);
    });
    scene.add(mesh);
    keep(mesh);
    return { ids, mesh };
  });
  const missing = new Set(graph.nodes.filter((n) => n.missing).map((n) => n.id));

  const v = new THREE.Vector3();
  const toward = new THREE.Vector3();
  /** Where a node is on the screen, and how far round it faces you: 1 straight at you, 0 on the rim, below that behind. */
  const screen = (p: Point) => {
    toward.copy(camera.position).normalize();
    v.set(p.x, p.y, p.z).project(camera);
    return { x: ((v.x + 1) / 2) * mount.clientWidth, y: ((1 - v.y) / 2) * mount.clientHeight, facing: p.x * toward.x + p.y * toward.y + p.z * toward.z };
  };
  const render = () => {
    // The far side fades however near the camera has come.
    const d = camera.position.length();
    [fog.near, fog.far] = [d - 0.6, d + 1.4];
    renderer.render(scene, camera);
    for (const [id, el] of labels) {
      const p = at.get(id);
      if (!p) continue;
      const s = screen(p);
      el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, 9px)`;
      el.style.opacity = String(Math.max(0, Math.min(1, (s.facing + 0.15) * 2.5)));
    }
  };
  controls.addEventListener("change", render);

  const fit = () => {
    const [w, h] = [mount.clientWidth, mount.clientHeight];
    if (w < 2 || h < 2) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Back far enough that the whole globe, and the names on its rim, fit the narrower of the pane's two sides.
    const half = Math.min(camera.fov / 2, (Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI);
    const distance = 1.2 / Math.sin((half * Math.PI) / 180);
    camera.position.setLength(distance);
    controls.maxDistance = distance * 2;
    controls.update();
    renderer.setSize(w, h, false);
    render();
  };
  const resize = new ResizeObserver(fit);
  resize.observe(mount);
  fit();

  return {
    render,
    face(id) {
      const p = at.get(id);
      if (!p) return;
      camera.position.set(p.x, p.y, p.z).multiplyScalar(camera.position.length());
      controls.update();
      render();
    },
    paint(lit, near, steps, current) {
      const c = new THREE.Color();
      for (const { ids, mesh } of groups) {
        ids.forEach((id, i) => {
          if (id === current) c.copy(color.hot);
          else if (lit && near.has(id)) c.copy(color.accent);
          else if (missing.has(id)) c.copy(color.faint);
          else c.copy(tint(id) ?? (mesh === groups[1].mesh ? color.accent : color.muted));
          if (mesh === groups[1].mesh && id !== current && !(lit && near.has(id))) c.lerp(color.fog, 0.35);
          if (lit && !near.has(id) && id !== current) c.lerp(color.fog, 0.7);
          mesh.setColorAt(i, c);
        });
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      for (const l of lines) l.material.opacity = lit ? l.opacity * 0.35 : l.opacity;
      litLines.geometry.dispose();
      litLines.geometry = segments(graph.edges.filter(([a, b]) => a === lit || b === lit || steps.has(`${a}>${b}`) || steps.has(`${b}>${a}`)));
      render();
    },
    pick(x, y) {
      let best: string | null = null;
      let score = PICK;
      for (const id of at.keys()) {
        const s = screen(at.get(id)!);
        const d = Math.hypot(s.x - x, s.y - y) + (s.facing < 1 / camera.position.length() ? PICK : 0); // the far side only when nothing near is
        if (d < score) [best, score] = [id, d];
      }
      return best;
    },
    dispose() {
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
  const names = useRef(new Map<string, HTMLSpanElement>()); // the name labels on screen, which the globe moves as it turns

  useEffect(() => {
    let live = true;
    noteGraph().then((g) => live && setGraph(g), (err) => live && setError(errorText(err)));
    return () => void (live = false);
  }, [version]);

  const at = useMemo(() => (graph ? sphereLayout(graph) : new Map<string, Point>()), [graph]);
  // A hue for each cluster of three or more, the biggest first, a golden angle apart so neighbours in the list differ.
  const { hue, clusters, top, degree } = useMemo(() => {
    const group = graph ? communities(graph) : new Map<string, string>();
    const count = new Map<string, number>();
    for (const h of group.values()) count.set(h, (count.get(h) ?? 0) + 1);
    const big = [...count].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const of = new Map(big.map(([h], i) => [h, Math.round((200 + i * 137.5) % 360)]));
    const degree = new Map<string, number>();
    for (const [a, b] of graph?.edges ?? []) for (const id of [a, b]) degree.set(id, (degree.get(id) ?? 0) + 1);
    return { hue: (id: string) => of.get(group.get(id) ?? ""), clusters: big.length, top: graph ? hubs(graph) : [], degree };
  }, [graph]);

  useEffect(() => {
    const el = mount.current;
    if (!graph || !el || !graph.nodes.length) return;
    // A dot's size follows how many edges it has, and the room each node has on the globe.
    const room = Math.sqrt((4 * Math.PI) / graph.nodes.length);
    const size = (id: string) => Math.min(Math.max(room * 0.1, 0.008), 0.03) + Math.min(Math.sqrt(degree.get(id) ?? 0) * 0.004, 0.03);
    const tint = (id: string) => {
      const h = hue(id);
      return h === undefined ? null : new THREE.Color().setHSL(h / 360, 0.55, 0.56);
    };
    let built: Stage;
    try {
      built = build(el, graph, at, size, tint, names.current);
    } catch (err) {
      setError(`The 3D graph needs WebGL, which this browser could not start. ${errorText(err)}`);
      return;
    }
    stage.current = built;
    return () => {
      built.dispose();
      stage.current = null;
    };
  }, [graph, at, degree, hue]);

  // Pointing at a node away from the open file shows the shortest way between them: how the two are related.
  const route = useMemo(() => (graph && hover && current && hover !== current ? path(graph, current, hover) : []), [graph, hover, current]);
  const lit = hover ?? (current || null);
  const near = useMemo(
    () => new Set(graph && lit ? [lit, ...route, ...neighbors(lit, graph), ...graph.edges.filter(([a]) => a === lit).map(([, b]) => b)] : []),
    [graph, lit, route],
  );
  // Names: the busiest nodes always, and what is lit.
  const named = useMemo(() => {
    const busiest = [...degree].sort((a, b) => b[1] - a[1]).slice(0, LABELS).map(([id]) => id);
    return [...new Set([...(current ? [current] : []), ...(hover ? [hover] : []), ...route, ...[...near].slice(0, 24), ...busiest])].filter((id) => at.has(id));
  }, [degree, current, hover, route, near, at]);

  useEffect(() => {
    const steps = new Set(route.slice(1).map((id, i) => `${route[i]}>${id}`));
    stage.current?.paint(lit, near, steps, current);
  }, [lit, near, route, current, named, graph]);
  useEffect(() => {
    if (current) stage.current?.face(current);
  }, [current, graph]);

  if (error) return <p className="pane-note" role="alert">{error}</p>;
  if (!graph) return <p className="pane-note">Reading the files…</p>;
  if (!graph.nodes.length) return <p className="pane-note">No files yet.</p>;

  const open = (id: string) => {
    const node = graph.nodes.find((n) => n.id === id);
    if (node?.dir) return void openDir(id);
    if (!node?.missing) return void openFile(id).catch((err) => setError(errorText(err)));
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

  return (
    <div className="note-graph">
      <div
        ref={mount}
        className="note-graph-stage"
        role="img"
        aria-label={`A globe of ${files} files and ${folders} folders and the edges between them. Drag to turn it.`}
        data-pointing={hover ? true : undefined}
        onPointerDown={(e) => (press.current = local(e))}
        onPointerMove={(e) => {
          if (e.buttons) return; // turning the globe, not pointing
          const id = stage.current?.pick(local(e).x, local(e).y) ?? null;
          if (id !== hover) setHover(id);
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => {
          const from = press.current;
          press.current = null;
          const p = local(e);
          if (!from || Math.hypot(p.x - from.x, p.y - from.y) > 4) return; // a drag, not a click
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
          >
            {name(id)}
          </span>
        ))}
      </div>
      <p className="note-graph-sum">
        {folders} folders · {files} files{count("link", "link")}{count("import", "import")}{count("mention", "mention")}
        {clusters ? ` · ${clusters} ${clusters === 1 ? "cluster" : "clusters"}` : ""}
        {top.length ? <><br />Hubs: {top.map(name).join(", ")}</> : null}
        {route.length > 2 ? <><br />{route.map(name).join(" → ")}</> : null}
      </p>
      {/* The keyboard's way in: each node a button, out of sight; the globe turns to the one focused and lights it. */}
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
