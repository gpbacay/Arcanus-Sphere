"use client";

// The composition root: the only place that knows every module. Modules talk through their public APIs
// (src/modules/<name>/index.ts); to add an engine, append it to ENGINES and it gets a line in the chat's boot log.
// Moonshine (speech to text) is not in this boot: it loads when the mic opens, on the CPU, so it never shares SmolLM2's GPU.
import { View, Waypoints } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Gate } from "@/modules/account";
import { Artifacts, type ArtifactPage } from "@/modules/artifacts";
import { brainEngine } from "@/modules/brain";
import { cancelGreet, ChatFallback, ChatPanel, greet, hydrateChats, stopReply, useBusy } from "@/modules/chat";
import { listen, listenEngine } from "@/modules/listen";
import { llmEngine } from "@/modules/llm";
import { trackIfAllowed } from "@/modules/location";
import { mind } from "@/modules/mind";
import { offlineReady } from "@/modules/offline";
import { AppNav } from "@/modules/shell";
import { ArLink, Sphere } from "@/modules/sphere";
import { voice, voiceEngine } from "@/modules/voice";
import { EDITOR_PAGE, OperatingSystem, workspaceReady } from "@/modules/workspace";
import { Boundary } from "@/shared/boundary";
import { closeAllPanes, editorInArtifacts, pane } from "@/shared/pane";
import { power, restorePower } from "@/shared/power";
import { bootInTurn, useStore } from "@/shared/store";

// Speech waits until the mic is opened and stays on the CPU. The others start together.
const ENGINES = [brainEngine, voiceEngine, llmEngine, listenEngine];

// The pages shown as artifacts, after the ones that are files in .arcanus/artifacts/ (the Graph of Thought, the search
// engine, the world map). The Graph Engine and AR are app code: the graph is a WebGL scene of the open files, and
// the camera can't work in a sealed frame. To add a page, append it here: it gets a tab, and openArtifact(id) shows it.
const KnowledgeGraph = dynamic(() => import("@/modules/workspace/NoteGraph").then((m) => m.KnowledgeGraph), {
  ssr: false,
  loading: () => <p className="pane-note">Opening the Graph Engine…</p>,
});
const PAGES: ArtifactPage[] = [
  { id: "knowledge-graph", label: "Graph Engine", icon: Waypoints, view: <KnowledgeGraph /> }, // the id stays: saved layouts name it
  { id: "ar", label: "View in AR", icon: View, view: <ArLink /> },
];

export default function Page() {
  useEffect(() => {
    voice.restore();
    restorePower();
    // The models are the same for every account, so the two large ones start loading behind the sign-in form
    // (through the service worker, so they are kept for offline use): by the time you are in, they are further along.
    if (power.state.on) void offlineReady().then(() => bootInTurn([voiceEngine, llmEngine]));
    // A click anywhere, signing in included, lets the boot greeting be spoken.
    const unlock = () => voice.unlock();
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  return (
    <Gate>
      <Home />
    </Gate>
  );
}

/** Arcanus for the signed-in account: its conversations and its files are read here, never before. */
function Home() {
  const on = useStore(power, (s) => s.on);
  const away = useStore(pane, (s) => editorInArtifacts(s));
  const [hydrated, setHydrated] = useState(false); // the boot message goes into a conversation, so it waits for them

  useEffect(() => {
    void hydrateChats().then(() => setHydrated(true));
    workspaceReady().catch(() => undefined); // .arcanus/: its error shows in the Operating System
    void trackIfAllowed(); // live GPS if this site may already use it; otherwise asked when you ask where you are, or on the map
    // A phone opens on the sphere and the chat: there a pane takes the whole screen, so it waits to be asked for.
    if (window.matchMedia("(max-width: 767px)").matches) {
      closeAllPanes();
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!on) {
      // Switched off: finish nothing, say nothing, listen to nothing. The models stay loaded for the next boot.
      cancelGreet();
      stopReply();
      voice.cancel();
      listen.cancel();
      return;
    }
    // Engines start once the service worker controls the page, so everything they download is kept for offline use.
    // Off at load: nothing downloads yet. The boot message goes up first, so the chat shows each model waiting.
    greet(ENGINES);
    let current = true;
    void offlineReady().then(() => bootInTurn(ENGINES, () => current));
    return () => {
      current = false;
      cancelGreet();
    };
  }, [on, hydrated]);

  // Left: the Artifacts (the Graph of Thought, the search engine, the world map, AR). Center: the chat, over the orb. Right: the Operating System.
  return (
    <main className="app-shell">
      <Stage />
      <AppNav />
      <Boundary fallback={null}>
        {/* The editor is an Artifacts tab while the Operating System isn't drawing it, and it stays after that pane closes. */}
        <Artifacts pages={away ? [EDITOR_PAGE, ...PAGES] : PAGES} />
        <OperatingSystem />
      </Boundary>
      <Boundary fallback={<ChatFallback />}>
        <ChatPanel />
      </Boundary>
    </main>
  );
}

/** The sphere. Its own component, so voice updates re-render only this, never the chat. Replies live in the chat. */
function Stage() {
  const busy = useBusy();
  const analyser = useStore(voice.state, (s) => s.analyser);
  const speaking = useStore(voice.state, (s) => s.speaking);
  const heard = useStore(listen.state, (s) => s.hearing || s.writing); // you are talking, or your words are being written
  const on = useStore(power, (s) => s.on);
  // A model loading, or the boot greeting being written: the same work as a reply, before there is any reply.
  const thinking = useStore(mind, (s) => s.thoughts.some((t) => t.status === "active" && t.operation !== "speak"));
  const state = !on ? "off" : speaking ? "speaking" : busy ? "thinking" : "idle";
  return (
    <div className="app-stage">
      {/* Paradee's audio runs through this analyser, so the sphere moves with the voice. */}
      {/* While a model works, the sphere draws fewer frames: the models get the machine. */}
      <Sphere analyser={analyser} state={state === "off" ? "idle" : state} on={on} working={on && (busy || heard || thinking)} />
    </div>
  );
}
