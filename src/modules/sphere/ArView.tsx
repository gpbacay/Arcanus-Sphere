"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { hideStage, showStage } from "@/shared/stage";
import { startAr, type ArMode, type ArThing } from "./ar";

/** `what`: a project of yours, with the orb in it or not. Without it, the orb alone. */
export type ArSession = ({ kind: "world"; title: string } | { kind: "image"; title: string; imageUrl: string }) & { what?: ArThing };

/** "Shown at its own size", "at 12%": what a pinch does to a project. */
const saySize = (times: number) => (Math.abs(times - 1) < 0.02 ? "Its own size" : times < 1 ? `${times < 0.1 ? (times * 100).toFixed(1) : Math.round(times * 100)}% of its size` : `${times.toFixed(1)} × its size`);

/** The AR page: a camera view with Arcanus's orb, or a project of yours. The camera only starts after a tap. */
export default function ArView({ session = null, problem = "", analyser = null, activity = 0, listening = 0, hearing = 0, onGesture, onProjected, children }: { session?: ArSession | null; problem?: string; analyser?: AnalyserNode | null; activity?: number; listening?: number; hearing?: number; onGesture?: () => void; onProjected?: () => void; children?: ReactNode }) {
  // The orb reads these every frame, so they live in refs: a new voice or busy state never restarts the camera.
  const analyserRef = useRef(analyser);
  const activityRef = useRef(activity);
  const listeningRef = useRef(listening);
  const hearingRef = useRef(hearing);
  useEffect(() => {
    analyserRef.current = analyser;
    activityRef.current = activity;
    listeningRef.current = listening;
    hearingRef.current = hearing;
  }, [analyser, activity, listening, hearing]);
  const mount = useRef<HTMLDivElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const alive = useRef(false);
  const [phase, setPhase] = useState<"idle" | "starting" | "running" | "error">("idle");
  const [error, setError] = useState("");
  const [hint, setHint] = useState(true);
  const [locked, setLocked] = useState(false);
  const [size, setSize] = useState<number | null>(null); // how large a project is shown
  const [seen, setSeen] = useState(false);
  const [placed, setPlaced] = useState(false); // image tracking: the orb has been on the picture at least once this camera run
  const sessionRef = useRef(session);
  sessionRef.current = session;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stopRef.current?.();
      hideStage();
    };
  }, []);

  useEffect(() => {
    setSeen(false);
    setPlaced(false);
  }, [session]);

  useEffect(() => {
    if (phase !== "running") return;
    setHint(true);
    const timer = setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(timer);
  }, [phase]);

  const fail = (message: string) => {
    stopRef.current?.();
    stopRef.current = null;
    setError(message);
    setPhase("error");
  };

  const start = async () => {
    const current = sessionRef.current;
    if (!current) return;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return fail("AR needs a secure (HTTPS) connection and a camera. Open this page over HTTPS on your phone.");
    }
    setSeen(false);
    setPlaced(false);
    setPhase("starting");
    const mode: ArMode = current.kind === "image" ? { kind: "image", imageUrl: current.imageUrl } : { kind: "world" };
    try {
      const stop = await startAr(mount.current!, {
        onReady: () => (showStage(), setPhase("running")),
        onError: fail,
        onLock: setLocked,
        onSize: setSize,
        onSeen: (value) => {
          setSeen(value);
          if (!value) return;
          setPlaced(true);
          onProjected?.();
        },
      }, { analyser: () => analyserRef.current, boost: () => activityRef.current, think: () => (activityRef.current > 0 ? 1 : 0), listen: () => listeningRef.current, hear: () => hearingRef.current }, mode, current.what);
      if (alive.current) stopRef.current = stop;
      else stop();
    } catch (cause) {
      console.error(cause);
      fail(cause instanceof Error && cause.message ? cause.message : "Could not start AR on this device.");
    }
  };

  /** What stands there, in words: the orb, or a project by its name. */
  const it = session?.what?.model ? session.title : "the orb";
  if (!session) {
    return (
      <div className="ar">
        <Link href="/" className="ar-back">
          ← Arcanus
        </Link>
        <div className="ar-card" role="status">
          <h1>{problem ? "Experience not found" : "Arcanus in your space"}</h1>
          <p>{problem || "Loading this experience…"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ar">
      <div ref={mount} className="ar-stage" />
      <Link href="/" className="ar-back">
        ← Arcanus
      </Link>
      {phase === "running" ? (
        <>
          {session.kind === "image" ? (
            !seen && <p className="ar-hint">Point the camera at the image</p>
          ) : locked ? (
            <p className="ar-hint" role="status">
              Locked in place · tap it or anywhere to unlock
            </p>
          ) : (
            hint && <p className="ar-hint">Tap a surface to place {it} · drag it to move · tap it to lock it in place · pinch to resize · twist to turn</p>
          )}
          {size !== null && session.kind !== "image" ? (
            <p className="ar-size" role="status">
              {saySize(size)}
            </p>
          ) : null}
          {(session.kind !== "image" || placed) && children}
        </>
      ) : (
        <div className="ar-card" role="dialog" aria-label="Start AR">
          <h1>{session.title}</h1>
          {phase === "error" ? (
            <p role="alert">{error}</p>
          ) : session.kind === "image" ? (
            <p>Allow the camera, then point it at the target image. {it.charAt(0).toUpperCase() + it.slice(1)} appears on the image and stays with it.</p>
          ) : (
            <p>Allow the camera, then move your phone slowly so it can find the floor. {it.charAt(0).toUpperCase() + it.slice(1)} appears in front of you.</p>
          )}
          <button type="button" className="btn btn-primary" disabled={phase === "starting"} onClick={() => (onGesture?.(), void start())}>
            {phase === "starting" ? "Starting…" : phase === "error" ? "Try again" : "Start AR"}
          </button>
        </div>
      )}
    </div>
  );
}
