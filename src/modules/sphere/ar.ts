import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { imageTargetData } from "./image-target";
import { loadModel } from "./model";
import { loadOrb, ORB_BLOOM, type OrbInputs } from "./orb";

/**
 * Arcanus's orb, or an AR project of yours (modules/studio), in the real world, using the 8th Wall XR engine (XR8). The engine files are copied to
 * public/external/xr by `npm install` (scripts/copy-8thwall-engine.mjs).
 *
 * This product includes the XR Engine software developed by Niantic Spatial, Inc.
 * Copyright © 2026 Niantic Spatial, Inc. All rights reserved. License: https://github.com/8thwall/engine/blob/main/LICENSE
 *
 * World tracking: drag the orb to move it along surfaces, tap a surface to put it there, pinch to resize, twist to
 * turn. Tap the orb to lock it where it is: no drag or surface tap moves it until you tap the orb (or anywhere) again.
 * A project does the same, standing on the surface at its own size.
 *
 * Image tracking: the same orb, hidden until the camera sees the experience's picture, then parented to that
 * picture's pose (position, quaternion, scale), the way an image target holds a model. The picture lies on XY
 * with Z coming out of it; the orb sits one radius out along that Z, at 42% of the picture's width. A project stands on
 * the picture as on a table, as wide as the picture.
 */

type Hit = { type: string; position: { x: number; y: number; z: number } };
type Xr8 = {
  XrController: {
    configure: (options: object) => void;
    pipelineModule: () => object;
    updateCameraProjectionMatrix: (options: object) => void;
    hitTest: (x: number, y: number, types: string[]) => Hit[];
  };
  GlTextureRenderer: { pipelineModule: () => object };
  Threejs: {
    pipelineModule: () => object;
    xrScene: () => { scene: THREE.Scene; camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer };
  };
  XrConfig: { device: () => { ANY: unknown } };
  addCameraPipelineModules: (modules: object[]) => void;
  clearCameraPipelineModules: () => void;
  run: (options: object) => void;
  stop: () => void;
};

declare global {
  interface Window {
    XR8?: Xr8;
    THREE?: typeof THREE; // XR8.Threejs looks for this global
  }
}

const ENGINE = "/external/xr/xr.js";
const CAMERA_HEIGHT = 1.5; // metres: sets the world's scale, so the ground sits at y = 0
const START_DISTANCE = 1.5; // metres in front of the camera
const REST = 1.45; // the orb's radius in its own units
const SCALE_START = 0.2; // a ~30 cm radius orb
const SCALE_RANGE = [0.04, 1.2] as const;
const ORB_OPACITY = 1.6; // how much the orb covers the camera behind it, from its brightness: solid at the core, a veil at the halo
const MODEL_FILL = 0.95; // a project's footprint as a share of the target picture's width
/** Wider or higher than this, in metres, a project starts as a model of itself: a house in a living room is only a wall. */
const TOO_LARGE = 4;
const AS_MODEL = 1.2;
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

let loading: Promise<Xr8> | undefined;
function loadEngine(): Promise<Xr8> {
  loading ??= new Promise<Xr8>((resolve, reject) => {
    window.THREE = THREE;
    const done = () => (window.XR8 ? resolve(window.XR8) : reject(new Error("The AR engine loaded without XR8.")));
    if (window.XR8) return done();
    const script = document.createElement("script");
    script.src = ENGINE;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.dataset.preloadChunks = "slam"; // the world-tracking chunk
    script.onerror = () => reject(new Error("Could not load the AR engine."));
    window.addEventListener("xrloaded", done, { once: true });
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = undefined; // let a retry try again
    throw error;
  });
  return loading;
}

export type ArEvents = { onReady: () => void; onError: (message: string) => void; onLock?: (locked: boolean) => void; onSeen?: (seen: boolean) => void; /** How large a project is shown, 1 its own size, as it starts and as it is pinched. */ onSize?: (times: number) => void };
/** What is shown: Arcanus's orb, and a project's things as one .glb. A node in it says where the orb goes. */
export type ArThing = { orb: boolean; model?: ArrayBuffer };

export type ArMode = { kind: "world" } | { kind: "image"; imageUrl: string };

type ImagePose = {
  name?: string;
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number; w: number };
  scale?: number;
  /** Image width in anchor units. The engine's `scale` is the long edge; width is `scale * scaledWidth`. */
  scaledWidth?: number;
};

const IMAGE_FILL = 0.42; // the orb's diameter as a share of the target picture's width

/** Starts the camera and the orb inside `container`. Resolves to a function that stops everything. */
export async function startAr(container: HTMLElement, { onReady, onError, onLock, onSeen, onSize }: ArEvents, inputs: OrbInputs = {}, mode: ArMode = { kind: "world" }, what: ArThing = { orb: true }): Promise<() => void> {
  const [xr8, orb, project, target] = await Promise.all([loadEngine(), what.orb ? loadOrb(inputs) : null, what.model ? loadModel(what.model) : null, mode.kind === "image" ? imageTargetData(mode.imageUrl) : Promise.resolve(null)]);

  const canvas = document.createElement("canvas");
  container.appendChild(canvas);

  // An invisible dome: the target for touches, as thousands of thin lines are no good to aim at. Nothing is drawn behind
  // the orb, so the camera feed shows right through it.
  const dome = new THREE.Mesh(new THREE.SphereGeometry(REST, 32, 16), new THREE.MeshBasicMaterial({ visible: false }));
  const rig = new THREE.Group();
  /** The orb and its dome. Alone it is the rig's middle; in a project it is where the project has it. */
  const ball = new THREE.Group();
  if (orb) ball.add(dome, orb.root);
  rig.add(ball);
  /** What a finger can take hold of. */
  const grips: THREE.Object3D[] = orb ? [dome] : [];
  if (project) {
    ball.matrixAutoUpdate = false;
    ball.matrix.copy(project.orbAt);
    rig.add(project.veil); // hides the orb where it is behind something, in the plate the orb is drawn on
    rig.add(project.grip);
    grips.push(project.grip);
  }
  // Image tracking: the anchor is the picture. The rig is a child, so the picture's quaternion turns the orb.
  // Hidden until a pose arrives. The power animation sets orb.root.visible itself, which would show the orb at the
  // origin (a screen-stuck glow) if that flag were the only gate.
  const anchor = new THREE.Group();
  anchor.add(rig);
  /** A project's scale to begin with: its own size, or a model of it when a room can't hold it. */
  const from = project && Math.max(project.wide, project.high) > TOO_LARGE ? AS_MODEL / Math.max(project.wide, project.high) : project ? 1 : SCALE_START;
  const range = project ? [Math.min(0.1, from / 8), Math.max(10, from * 8)] : SCALE_RANGE;
  if (target && project) {
    // Its up is the picture's out, and its footprint the picture's width.
    rig.rotation.x = Math.PI / 2;
    rig.scale.setScalar(MODEL_FILL / Math.max(project.wide, 0.001));
    anchor.visible = false;
  } else if (target) {
    const local = IMAGE_FILL / (2 * REST);
    rig.position.set(0, 0, REST * local);
    rig.scale.setScalar(local);
    anchor.visible = false;
  } else rig.scale.setScalar(from);
  // The orb is drawn on black with the studio's bloom, then added onto the camera. Drawing it straight on the
  // feed (or as flat gold) loses the halo and the hot core.
  const bloomScene = new THREE.Scene();
  bloomScene.add(anchor);
  const glowMat = new THREE.RawShaderMaterial({
    uniforms: { tDiffuse: { value: null }, uOpacity: { value: ORB_OPACITY } },
    vertexShader: /* glsl */ `
      attribute vec3 position;
      attribute vec2 uv;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D tDiffuse;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        // Linear to sRGB here, what the studio's OutputPass does: one full-screen pass fewer. No extra gain, so the orb
        // is exactly as bright as in the studio.
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        c = mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
        // The orb covers the camera behind it in proportion to how bright it is there, so it reads as a thing, not a tint.
        float a = clamp(max(c.r, max(c.g, c.b)) * uOpacity, 0.0, 1.0);
        gl_FragColor = vec4(c, a);
      }
    `,
    // Premultiplied over: the orb's light, plus what is left of the camera behind it.
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glowMat);
  glow.frustumCulled = false;

  const clock = new THREE.Clock();
  let since = 0; // seconds what moves in the project has been at it
  const caster = new THREE.Raycaster(); // reused by every touch: pointer moves fire many times a second
  const ndc = new THREE.Vector2();
  let camera: THREE.PerspectiveCamera | null = null;
  let renderer: THREE.WebGLRenderer | null = null;
  let composer: EffectComposer | null = null;
  let placed = false;
  let stopped = false;
  let locked = false; // tapped in place: nothing moves it until it is tapped again (or anywhere else is)
  const lock = (next: boolean) => {
    locked = next;
    onLock?.(next);
  };

  /** Where the finger points in the world: a detected surface if SLAM has one, else the ground plane. */
  const pick = (clientX: number, clientY: number) => {
    if (!camera) return null;
    const box = container.getBoundingClientRect();
    const nx = (clientX - box.left) / box.width;
    const ny = (clientY - box.top) / box.height;
    try {
      const hits = xr8.XrController.hitTest(nx, ny, ["ESTIMATED_SURFACE", "FEATURE_POINT"]);
      const hit = hits.find((h) => h.type !== "FEATURE_POINT") ?? hits[0]; // a surface beats a lone feature point
      if (hit) return new THREE.Vector3(hit.position.x, hit.position.y, hit.position.z);
    } catch {
      // SLAM is still warming up: fall through to the ground plane.
    }
    caster.setFromCamera(ndc.set(nx * 2 - 1, 1 - ny * 2), camera);
    return caster.ray.intersectPlane(GROUND, new THREE.Vector3());
  };

  /** The orb rests on a point, its centre one radius above it. A project stands on it. */
  const putOn = (point: THREE.Vector3) => rig.position.set(point.x, point.y + (project ? 0 : REST * rig.scale.x), point.z);

  const aimsAtIt = (clientX: number, clientY: number) => {
    if (!camera) return false;
    const box = container.getBoundingClientRect();
    caster.setFromCamera(ndc.set(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), camera);
    return caster.intersectObjects(grips).length > 0;
  };

  // The engine sizes the canvas to the camera feed; keep it filling the screen instead (also when the phone turns).
  // Pixel ratio capped at 1.5, under the studio's 2: the bloom plate is the frame's main cost and this roughly halves it
  // on a 3x phone. Ratio 1 made every trace a full CSS pixel wide, so it is only the floor when frames run slow (onUpdate).
  let sharpness = 1.5;
  let plate = ""; // the size the bloom plate was last made at: resizing it reallocates a dozen render targets
  const layout = () => {
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
    if (!renderer) return;
    const ratio = Math.min(window.devicePixelRatio || 1, sharpness);
    const w = container.clientWidth;
    const h = container.clientHeight;
    // Mobile browsers fire resize all the time (the address bar sliding): only touch what actually changed.
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
    }
    if (composer && plate !== `${w}x${h}@${ratio}`) {
      plate = `${w}x${h}@${ratio}`;
      composer.setPixelRatio(ratio);
      composer.setSize(w, h);
    }
  };
  let slow = 0; // seconds of slow frames, less the fast ones since
  layout();
  window.addEventListener("resize", layout);
  window.visualViewport?.addEventListener("resize", layout);

  // ---- gestures
  const touches = new Map<number, { x: number; y: number }>();
  let grabbed = false;
  let start = { x: 0, y: 0, at: 0 };
  let moved = false;
  let pinch: { distance: number; angle: number; scale: number; turn: number } | null = null;
  const pair = () => {
    const [a, b] = [...touches.values()];
    return { distance: Math.hypot(b.x - a.x, b.y - a.y), angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };

  const down = (event: PointerEvent) => {
    canvas.setPointerCapture(event.pointerId);
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (touches.size === 1) {
      grabbed = aimsAtIt(event.clientX, event.clientY);
      moved = false;
      start = { x: event.clientX, y: event.clientY, at: performance.now() };
    } else if (touches.size === 2) {
      grabbed = false;
      pinch = { ...pair(), scale: rig.scale.x, turn: rig.rotation.y };
    }
  };
  const move = (event: PointerEvent) => {
    const touch = touches.get(event.pointerId);
    if (!touch) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) moved = true;
    touch.x = event.clientX;
    touch.y = event.clientY;
    if (touches.size === 1 && grabbed && moved && !locked) {
      const point = pick(event.clientX, event.clientY);
      if (point) putOn(point);
    } else if (touches.size === 2 && pinch) {
      const now = pair();
      const scale = pinch.scale * (now.distance / pinch.distance);
      rig.scale.setScalar(Math.min(range[1], Math.max(range[0], scale)));
      if (project) onSize?.(rig.scale.x);
      rig.rotation.y = pinch.turn - (now.angle - pinch.angle); // a clockwise twist on screen turns the orb clockwise from above
    }
  };
  const up = (event: PointerEvent) => {
    const tap = touches.size === 1 && !moved && performance.now() - start.at < 350;
    touches.delete(event.pointerId);
    if (touches.size < 2) pinch = null;
    if (tap && grabbed) lock(!locked); // tapped the orb: lock it here, or let it go again
    else if (tap && locked) lock(false); // tapped elsewhere: unlock only, the next tap places it
    else if (tap) {
      const point = pick(event.clientX, event.clientY);
      if (point) putOn(point);
    }
    grabbed = false;
  };
  // Image tracking owns the orb's place: a pinch here would fight the pose written every frame.
  if (!target) {
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
  }

  const name = "arcanus-orb";
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.removeEventListener("resize", layout);
    window.visualViewport?.removeEventListener("resize", layout);
    canvas.removeEventListener("pointerdown", down);
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerup", up);
    canvas.removeEventListener("pointercancel", up);
    try {
      xr8.stop();
      xr8.clearCameraPipelineModules();
    } catch {
      // already stopped
    }
    orb?.dispose();
    project?.dispose();
    composer?.dispose();
    glow.geometry.dispose();
    glowMat.dispose();
    dome.geometry.dispose();
    dome.material.dispose();
    renderer = null;
    canvas.remove();
  };

  // Image-only skips the room map: lower latency, and no motion-sensor prompt. World tracking clears any picture
  // left from a previous run in this tab (the engine object survives the page).
  xr8.XrController.configure(target ? { disableWorldTracking: true, imageTargetData: [target] } : { disableWorldTracking: false, imageTargetData: [] });

  // The picture's pose, copied onto the anchor. The orb is already one radius out along the anchor's local Z.
  let seen = false;
  const hold = (detail: ImagePose) => {
    if (!target || detail.name !== target.name || !detail.position || !detail.rotation) return;
    const { x, y, z, w } = detail.rotation;
    if (![detail.position.x, detail.position.y, detail.position.z, x, y, z, w].every((n) => typeof n === "number" && Number.isFinite(n))) return;
    const edge = typeof detail.scale === "number" && Number.isFinite(detail.scale) && detail.scale > 0 ? detail.scale : 1;
    const span = edge * (typeof detail.scaledWidth === "number" && detail.scaledWidth > 0 ? detail.scaledWidth : 1);
    anchor.position.set(detail.position.x, detail.position.y, detail.position.z);
    anchor.quaternion.set(x, y, z, w);
    anchor.scale.setScalar(Math.max(span, 0.0001));
    anchor.updateMatrixWorld(true);
    if (anchor.visible) return;
    anchor.visible = true;
    if (seen) return;
    seen = true;
    onSeen?.(true);
  };
  const release = () => {
    if (!anchor.visible) return;
    anchor.visible = false;
    if (!seen) return;
    seen = false;
    onSeen?.(false);
  };
  xr8.addCameraPipelineModules([
    {
      name: "arcanus-bloom",
      // Before the engine draws anything: bloom the orb on black, then the engine draws the camera and lays that plate
      // over it. The plate comes first so the canvas is drawn in one go: a phone's GPU pays to leave and come back to it.
      onRender: () => {
        // Anchor hidden: the picture is not in frame. orb.root.visible is the power switch, not the tracker.
        glow.visible = anchor.visible && !!orb?.root.visible;
        if (project) {
          // The project is lit and drawn in the engine's own scene, exactly where the rig is.
          rig.updateWorldMatrix(true, false);
          project.stage.matrix.copy(rig.matrixWorld);
          project.stage.visible = anchor.visible;
          project.stage.updateMatrixWorld(true);
        }
        if (!composer || !renderer || !camera || !glow.visible) return;
        camera.updateMatrixWorld();
        anchor.updateMatrixWorld(true);
        const clearColor = renderer.autoClearColor;
        const clearDepth = renderer.autoClearDepth;
        // The camera pass turns color clearing off. The bloom plate still has to start from black each frame.
        renderer.autoClearColor = true;
        renderer.autoClearDepth = true;
        composer.render();
        renderer.resetState();
        renderer.autoClearColor = clearColor;
        renderer.autoClearDepth = clearDepth;
        glowMat.uniforms.tDiffuse.value = composer.readBuffer.texture;
      },
    },
    xr8.GlTextureRenderer.pipelineModule(),
    xr8.Threejs.pipelineModule(),
    xr8.XrController.pipelineModule(),
    {
      name,
      onStart: () => {
        const xr = xr8.Threejs.xrScene();
        camera = xr.camera;
        renderer = xr.renderer;
        renderer.setClearColor(0x000000, 0);
        composer = new EffectComposer(renderer);
        composer.renderToScreen = false;
        composer.addPass(new RenderPass(bloomScene, camera, null, new THREE.Color(0x000000), 1));
        composer.addPass(new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), ORB_BLOOM.strength, ORB_BLOOM.radius, ORB_BLOOM.threshold));
        if (project) {
          project.light(renderer);
          xr.scene.environment = project.environment();
          xr.scene.environmentIntensity = 0.38;
          xr.scene.add(project.stage);
          renderer.resetState();
        }
        layout(); // sizes the renderer and the bloom plate alike: a plate at 1x on a 3x screen draws every trace fat and soft
        xr.scene.add(glow);
        camera.position.set(0, target ? 3 : CAMERA_HEIGHT, 0); // 3 is the image-target sample's camera; world tracking keeps the room's scale
        xr8.XrController.updateCameraProjectionMatrix({ origin: camera.position, facing: camera.quaternion });
        onReady();
      },
      onCanvasSizeChange: () => layout(),
      onUpdate: (frame: { processCpuResult?: { reality?: { detectedImages?: ImagePose[] } } }) => {
        const raw = clock.getDelta();
        const dt = Math.min(raw, 0.05);
        // Running under ~25 fps for two seconds straight: drop the resolution a step (1.5 -> 1.25 -> 1). It never goes
        // back up, so it can't flip back and forth.
        slow = raw > 1 / 25 ? slow + raw : Math.max(0, slow - raw);
        if (slow > 2 && sharpness > 1) {
          sharpness -= 0.25;
          slow = 0;
          layout();
        }
        if (target) {
          const detected = frame?.processCpuResult?.reality?.detectedImages;
          if (Array.isArray(detected)) {
            const hit = detected.find((item) => item?.name === target.name);
            if (hit) hold(hit);
            else release();
          }
        } else if (camera && !placed) {
          // First frame with a real camera pose: float the orb at the middle of the screen.
          placed = true;
          const ahead = new THREE.Vector3(0, 0, -START_DISTANCE).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
          const at = camera.getWorldPosition(new THREE.Vector3());
          if (project) {
            // On the floor, wholly in front of you, turned to face you.
            const away = ahead.setY(0).normalize();
            if (!away.lengthSq()) away.set(0, 0, -1); // the phone points straight down
            putOn(at.setY(0).addScaledVector(away, START_DISTANCE * 0.8 + (project.deep * from) / 2));
            rig.rotation.y = Math.atan2(-away.x, -away.z);
            onSize?.(from);
          } else rig.position.copy(at).add(ahead);
        }
        // What moves begins when it is first there to be seen: put on the floor, or the picture found.
        if (project?.play && (target ? anchor.visible : placed)) {
          project.play((since += dt));
          ball.matrix.copy(project.orbAt);
        }
        orb?.update(dt);
      },
      ...(target
        ? {
            listeners: [
              { event: "reality.imagefound", process: ({ detail }: { detail: ImagePose }) => hold(detail) },
              { event: "reality.imageupdated", process: ({ detail }: { detail: ImagePose }) => hold(detail) },
              { event: "reality.imagelost", process: () => release() },
            ],
          }
        : {}),
      onCameraStatusChange: ({ status }: { status: string }) => {
        if (status === "failed") onError("Arcanus needs your camera to appear in your space. Allow camera access and try again.");
      },
      onException: (error: unknown) => {
        console.error(error);
        onError("Something went wrong with the camera tracking.");
      },
    },
  ]);
  // No multisampling for the orb: only two full-screen quads (the camera and the plate) are drawn on the canvas then. Its lines are
  // drawn into the plate, which MSAA on the canvas does nothing for, so it would only cost a full-screen resolve a frame.
  // A project's things are drawn on the canvas itself, where their edges need it.
  xr8.run({ canvas, allowedDevices: xr8.XrConfig.device().ANY, glContextConfig: { antialias: !!project } });
  return stop;
}
