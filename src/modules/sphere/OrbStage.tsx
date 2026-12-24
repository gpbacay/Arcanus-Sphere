"use client";

// The orb on its stage, for a page outside the workbench (the landing page): the real one (orb.ts), with the bloom and
// the grid it has in the AR Engine, whose sealed page can't be used here. Drag to turn it. It brings three.js and the
// orb's 4 MB shape, so whoever shows it imports it only when it is about to be seen:
//   dynamic(() => import("@/modules/sphere/OrbStage"), { ssr: false })
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { loadOrb, ORB_BLOOM, type Orb } from "./orb";

/** The AR Engine's floor (public/artifacts/sphere.html): keep the two in step. */
function floor() {
  const grid = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color("#6fe0ff") } },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec3 vWorld;
        float lines(vec2 p) {
          vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
          return 1.0 - min(min(g.x, g.y), 1.0);
        }
        void main() {
          float fade = 1.0 - smoothstep(4.0, 18.0, distance(vWorld.xz, cameraPosition.xz));
          float a = (lines(vWorld.xz) * 0.22 + lines(vWorld.xz / 5.0) * 0.35) * fade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  grid.position.y = -1.75; // just under the outermost ring
  grid.frustumCulled = false;
  return grid;
}

/** A voice for the orb to move with where nothing is being said: syllables, in phrases with a breath between them. */
const murmur = {
  getByteFrequencyData(into: Uint8Array) {
    const t = performance.now() / 1000;
    const phrase = Math.max(0, Math.min(1, 1.6 * Math.sin(t * 1.5) + 0.9));
    const syllables = 0.55 + 0.3 * Math.sin(t * 13) + 0.15 * Math.sin(t * 21 + 1);
    into.fill(255 * (0.1 + 0.34 * phrase * syllables));
  },
};

export type Doing = "thinking" | "speaking";

/** `aside`: how far left of the middle the orb stands, as a share of the width. `onFail`: there is no WebGL here, or the
 *  orb couldn't be had, and something else should be shown. */
export default function OrbStage({ doing, aside = 0, onFail }: { doing: Doing; aside?: number; onFail: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const now = useRef({ doing, aside, onFail });
  useEffect(() => {
    now.current = { doing, aside, onFail };
  });

  useEffect(() => {
    const el = mount.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch {
      return now.current.onFail();
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); // the bloom draws it several times over
    renderer.setClearColor(0x000000, 1); // the AR Engine's: its gold and cyan are made for black, and so is the page's panel
    el.append(renderer.domElement);

    const scene = new THREE.Scene();
    const grid = floor();
    scene.add(grid);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 1.75, 3.55);
    const controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(controls, { enableZoom: false, enablePan: false, enableDamping: true, dampingFactor: 0.05, minPolarAngle: 0.5, maxPolarAngle: 1.7, autoRotateSpeed: 0.5 });
    controls.autoRotate = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    // A finger scrolls the page: only a mouse turns the orb.
    controls.enabled = matchMedia("(pointer: fine)").matches;
    if (!controls.enabled) renderer.domElement.style.touchAction = "auto";

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), ORB_BLOOM.strength, ORB_BLOOM.radius, ORB_BLOOM.threshold));
    composer.addPass(new OutputPass());

    let orb: Orb | null = null;
    let gone = false, seen = false, frame = 0, met = false;
    const clock = new THREE.Clock();
    const draw = () => {
      frame = requestAnimationFrame(draw);
      controls.update();
      grid.position.x = camera.position.x;
      grid.position.z = camera.position.z;
      orb?.update(Math.min(clock.getDelta(), 0.1));
      composer.render();
    };
    const play = () => {
      cancelAnimationFrame(frame);
      if (!seen || gone) return;
      clock.getDelta(); // the time it was out of sight isn't played back
      draw();
    };
    const fit = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      if (width < 2 || height < 2) return;
      camera.aspect = width / height;
      camera.setViewOffset(width, height, width * now.current.aside, 0, width, height);
      renderer.setSize(width, height, false);
      composer.setSize(width, height);
    });
    const watch = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      met ||= entry.intersectionRatio > 0.35; // it powers up in front of you, not before you get here
      play();
    }, { threshold: [0, 0.35] });
    fit.observe(el);
    watch.observe(el);

    loadOrb({
      analyser: () => (now.current.doing === "speaking" ? murmur : null),
      think: () => (now.current.doing === "thinking" ? 1 : 0),
      boost: () => (now.current.doing === "thinking" ? 0.35 : 0),
      on: () => met,
    }).then(
      (loaded) => {
        if (gone) return loaded.dispose();
        orb = loaded;
        scene.add(orb.root);
      },
      () => gone || now.current.onFail(),
    );
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      fit.disconnect();
      watch.disconnect();
      controls.dispose();
      orb?.dispose();
      grid.geometry.dispose();
      grid.material.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);
  return <div ref={mount} className="orb-stage" aria-hidden />;
}
