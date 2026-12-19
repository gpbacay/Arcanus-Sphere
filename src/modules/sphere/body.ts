"use client";

// Arcanus's body as the sphere artifact sees it (public/artifacts/sphere.html, told as the "orb" topic by
// artifacts/bridge.ts). The sphere is an artifact, a sealed page Arcanus can read, edit and run like any other, so it
// can't reach the voice's analyser or the models: this store is everything it is told about them.
import { useEffect } from "react";
import { Store } from "@/shared/store";
import { TALK_FPS, WORK_FPS } from "./pace";

export type SphereState = "idle" | "listening" | "thinking" | "speaking";

/** `boost` 0..1: how busy while there is no audio yet. `cap`: the frames a second the models leave it, 0 for no limit.
 *  `level` 0..1: the voice's loudness over the speech range, while it speaks. `hear` 0..1: you are speaking, while it
 *  listens (state "listening": the microphone is open and nothing is being answered). */
/** `awake`: this open resumes Arcanus on a device it booted on, so the sphere starts lit, without the boot-up. */
export const body = new Store({ state: "idle" as SphereState, on: true, awake: false, boost: 0, cap: 0, level: 0, hear: 0 });

/** Keep `body` in step with Arcanus. `working`: a model is running (loading, listening, thinking, writing), so the
 *  sphere draws less (pace.ts). While it speaks, the voice's loudness is read once a frame. */
export function useBody({ analyser, state, on, working, hear = 0, awake = false }: { analyser: AnalyserNode | null; state: SphereState; on: boolean; working: boolean; hear?: number; awake?: boolean }) {
  useEffect(() => {
    body.set({ state, on, hear, awake, boost: state === "thinking" ? 0.55 : 0, cap: !working ? 0 : state === "speaking" ? TALK_FPS : WORK_FPS });
  }, [state, on, working, hear, awake]);

  const speaking = state === "speaking";
  useEffect(() => {
    if (!analyser || !speaking) return body.set({ level: 0 });
    const bins = new Uint8Array(analyser.frequencyBinCount);
    let frame = 0;
    const read = () => {
      frame = requestAnimationFrame(read);
      analyser.getByteFrequencyData(bins);
      let sum = 0;
      for (let i = 1; i < 40; i++) sum += bins[i];
      body.set({ level: sum / (39 * 255) });
    };
    read();
    return () => cancelAnimationFrame(frame);
  }, [analyser, speaking]);
}
