"use client";

// Arcanus's sphere as a field of dots, in its own gold and with its bright core. It turns slowly, and now and then a ripple
// runs over it from one point, as the real one moves with its voice. The dots near your pointer lean away from it.
// A plain 2D canvas: the real sphere (public/artifacts/sphere.html) is 5 MB of three.js and its shape, too much for a
// first visit. It draws only while it is on screen; with reduced motion it is one still picture.
import { useEffect, useRef } from "react";

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const TILT = 0.42;
/** Where the voice comes from: up, and a little toward you. */
const MOUTH = [0.18, 0.78, 0.6];
const SHADES = 6; // the dots are drawn in this many batches, by depth: one path each
const REACH = 130; // px round the pointer

// The sphere artifact's GOLD and HOT (public/artifacts/sphere.html): keep them in step.
const GOLD = "255 154 46", HOT = "255 241 201";

/** How loud the voice is at `t` seconds: syllables, in phrases with a rest between them. */
const voice = (t: number) => Math.max(0, Math.sin(t * 0.55)) * (0.55 + 0.3 * Math.sin(t * 5.3) + 0.15 * Math.sin(t * 8.9 + 1));

export function DotSphere({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const ink = canvas.getContext("2d");
    if (!ink) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const pointer = { x: -1e4, y: -1e4, pull: 0, wanted: 0 };
    let points: [number, number, number][] = [];
    let width = 0, height = 0, frame = 0, seen = false;

    const draw = (ms: number) => {
      const t = ms / 1000;
      const radius = Math.min(width, height) * 0.46;
      const [cx, cy] = [width / 2, height / 2];
      const [sin, cos] = [Math.sin(t * 0.09), Math.cos(t * 0.09)];
      const [tiltSin, tiltCos] = [Math.sin(TILT), Math.cos(TILT)];
      const loud = voice(t) * 0.05;
      const dot = Math.min(2.3, Math.max(1.35, radius / 210));
      pointer.pull += (pointer.wanted - pointer.pull) * 0.08;
      const front = Array.from({ length: SHADES }, () => new Path2D());
      const back = new Path2D();
      for (const [px, py, pz] of points) {
        const x = px * cos + pz * sin;
        const flat = pz * cos - px * sin;
        const y = py * tiltCos + flat * tiltSin; // up the screen
        const z = flat * tiltCos - py * tiltSin; // toward you
        const away = Math.acos(Math.min(1, Math.max(-1, x * MOUTH[0] + y * MOUTH[1] + z * MOUTH[2])));
        const swell = 1 + loud * Math.sin(away * 10 - t * 5) * Math.exp(-away * 0.9);
        let sx = cx + x * radius * swell;
        let sy = cy - y * radius * swell;
        let size = dot * (0.75 + 0.75 * Math.max(0, z)) * (1 + (swell - 1) * 9);
        if (pointer.pull > 0.01) {
          const [dx, dy] = [sx - pointer.x, sy - pointer.y];
          const far2 = dx * dx + dy * dy;
          const push = pointer.pull * Math.exp(-far2 / (REACH * REACH));
          const gap = Math.sqrt(far2) || 1;
          sx += (dx / gap) * push * 22;
          sy += (dy / gap) * push * 22;
          size *= 1 + push * 0.9;
        }
        const path = z > 0 ? front[Math.min(SHADES - 1, Math.floor(z * SHADES))] : back;
        path.moveTo(sx + size, sy);
        path.arc(sx, sy, Math.max(0.3, size), 0, Math.PI * 2);
      }
      ink.clearRect(0, 0, width, height);
      // The core, brighter while it speaks: the shape of the glow the app shows until the sphere has loaded.
      const core = ink.createRadialGradient(cx, cy, 0, cx, cy, radius * (0.72 + loud * 2));
      for (const [at, colour] of [[0, `rgb(${HOT} / 0.95)`], [0.03, `rgb(${HOT} / 0.9)`], [0.1, `rgb(${GOLD} / 0.42)`], [0.45, `rgb(${GOLD} / 0.09)`], [1, `rgb(${GOLD} / 0)`]] as const) core.addColorStop(at, colour);
      ink.fillStyle = core;
      ink.fillRect(0, 0, width, height);
      ink.fillStyle = `rgb(${GOLD} / 0.22)`;
      ink.fill(back);
      front.forEach((path, i) => {
        ink.fillStyle = `rgb(${GOLD} / ${0.25 + (0.75 * (i + 1)) / SHADES})`;
        ink.fill(path);
      });
    };

    const loop = (ms: number) => {
      draw(ms);
      frame = requestAnimationFrame(loop);
    };
    const play = () => {
      cancelAnimationFrame(frame);
      if (!width) return;
      if (still.matches) draw(3400); // mid-phrase, so the ripple shows
      else if (seen) frame = requestAnimationFrame(loop);
    };

    const resized = new ResizeObserver(() => {
      const box = canvas.getBoundingClientRect();
      const sharp = Math.min(2, devicePixelRatio || 1);
      [width, height] = [box.width, box.height];
      canvas.width = Math.round(width * sharp);
      canvas.height = Math.round(height * sharp);
      ink.setTransform(sharp, 0, 0, sharp, 0, 0);
      // As many as keep the same distance between them, whatever the size.
      const count = Math.round(Math.min(4600, Math.max(900, (Math.min(width, height) * 0.46) ** 2 / 70)));
      points = Array.from({ length: count }, (_, i) => {
        const y = 1 - (2 * (i + 0.5)) / count;
        const ring = Math.sqrt(1 - y * y);
        return [Math.cos(i * GOLDEN) * ring, y, Math.sin(i * GOLDEN) * ring];
      });
      play();
    });
    const watched = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      play();
    });
    const moved = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const box = canvas.getBoundingClientRect();
      pointer.x = e.clientX - box.left;
      pointer.y = e.clientY - box.top;
      pointer.wanted = 1;
    };
    const left = () => (pointer.wanted = 0);
    resized.observe(canvas);
    watched.observe(canvas);
    still.addEventListener("change", play);
    window.addEventListener("pointermove", moved, { passive: true });
    document.documentElement.addEventListener("pointerleave", left);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      watched.disconnect();
      still.removeEventListener("change", play);
      window.removeEventListener("pointermove", moved);
      document.documentElement.removeEventListener("pointerleave", left);
    };
  }, []);
  return <canvas ref={ref} className={className} aria-hidden />;
}
