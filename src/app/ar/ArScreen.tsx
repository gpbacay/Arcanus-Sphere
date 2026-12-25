"use client";

// The AR page's composition: the camera view and orb, with Arcanus's chat laid over it. It boots the engines itself,
// since this page never loads the studio. Image tracking waits until the orb is on the picture.
import { useEffect, useState } from "react";
import { brainEngine } from "@/modules/brain";
import { ArChat, cancelGreet, greet, hydrateChats, useBusy } from "@/modules/chat";
import { listen, listenEngine } from "@/modules/listen";
import { llmEngine } from "@/modules/llm";
import { offlineReady } from "@/modules/offline";
import { ArView, hasOrb, readExperience, readExperienceModel, WORLD_ID, validExperienceId, type ArSession } from "@/modules/sphere";
import { voice, voiceEngine } from "@/modules/voice";
import { bootInTurn, engineSettled, useStore } from "@/shared/store";

// Smallest first, the voice early for the greeting.
const ENGINES = [brainEngine, voiceEngine, llmEngine, listenEngine];

export function ArScreen({ experienceId }: { experienceId?: string }) {
  const busy = useBusy();
  const [session, setSession] = useState<ArSession | null>(null);
  const [problem, setProblem] = useState("");
  const [projected, setProjected] = useState(false);
  const analyser = useStore(voice.state, (s) => s.analyser);
  const speaking = useStore(voice.state, (s) => s.speaking);
  const listening = useStore(listen.state, (s) => s.on);
  const hearing = useStore(listen.state, (s) => (s.hearing ? 1 : s.writing ? 0.5 : 0));

  useEffect(() => {
    let live = true;
    setProblem("");
    setProjected(false);
    const id = experienceId ?? "";
    if (!id || id === WORLD_ID) {
      setSession({ kind: "world", title: "Arcanus in your space" });
      return;
    }
    if (!validExperienceId(id)) {
      setSession(null);
      setProblem("This link does not match an AR experience.");
      return;
    }
    setSession(null);
    void readExperience(id)
      .then(async (experience) => {
        // A project of yours: its things, and the orb only if it is one of them.
        const what = experience?.model ? { orb: hasOrb(experience), model: await readExperienceModel(id) } : undefined;
        if (!live) return;
        if (!experience) {
          setProblem("That experience is not on this computer.");
          return;
        }
        if (experience.type === "image") {
          if (!experience.image) {
            setProblem("This image experience has no target image. Replace the image, then open the link again.");
            return;
          }
          setSession({ kind: "image", title: experience.name, imageUrl: experience.image, what });
          return;
        }
        setSession({ kind: "world", title: experience.name, what });
      })
      .catch((err: unknown) => {
        if (live) setProblem(err instanceof Error ? err.message : "Could not load this experience.");
      });
    return () => {
      live = false;
    };
  }, [experienceId]);

  /** Arcanus is there to talk to. A project without its orb is a thing to look at: no voice, no models to load. */
  const here = !!session && (session.what?.orb ?? true);
  useEffect(() => {
    // World tracking boots with the page. Image tracking boots once the orb is on the picture, and stays booted if tracking drops.
    if (!here || (session?.kind === "image" && !projected)) return;
    voice.restore();
    let current = true;
    void hydrateChats().then(() => current && greet(ENGINES)); // the boot message goes into a conversation
    void offlineReady().then(() => bootInTurn(ENGINES, () => current));
    // As in the studio (app/Arcanus.tsx): once SmolLM2 has loaded, the detectors the mic needs load too, so the first tap
    // on the mic listens at once instead of loading them first.
    const prepare = () => engineSettled(llmEngine) && (listen.prepare(), true);
    const unwatch = prepare() ? () => undefined : llmEngine.state.subscribe(() => prepare() && unwatch());
    return () => {
      current = false;
      unwatch();
      cancelGreet();
    };
  }, [session, projected, here]);

  // Same inputs as the studio's sphere: the thinking boost only until the voice starts, then the voice drives it.
  return (
    <ArView session={session} problem={problem} analyser={analyser} activity={busy && !speaking ? 0.55 : 0} listening={listening && !busy && !speaking ? 1 : 0} hearing={hearing} onGesture={() => voice.unlock()} onProjected={() => setProjected(true)}>
      {here ? <ArChat /> : null}
    </ArView>
  );
}
