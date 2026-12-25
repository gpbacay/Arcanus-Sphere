"use client";

// The composition root: the only place that knows every module. Modules talk through their public APIs
// (src/modules/<name>/index.ts); to add an engine, append it to ENGINES and it gets a line in the chat's boot log.
// Moonshine (speech to text) is not in this boot: it loads once SmolLM2 has (listen.prepare), or when the mic opens, on the CPU, so it never shares SmolLM2's GPU.
import { Waypoints } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { account, Gate, signOut } from "@/modules/account";
import { Artifacts, Dock, type ArtifactPage } from "@/modules/artifacts";
import { brainEngine } from "@/modules/brain";
import { cancelGreet, ChatFallback, ChatPanel, greet, hydrateChats, stopReply, useBusy } from "@/modules/chat";
import { canListen, listen, listenEngine } from "@/modules/listen";
import { llm, llmEngine } from "@/modules/llm";
import { trackIfAllowed } from "@/modules/location";
import { mind } from "@/modules/mind";
import { offlineReady } from "@/modules/offline";
import { plans, startClock, startIdeas } from "@/modules/planner";
import { AppNav, NothingOpen, SectionEdges, SETTINGS_PAGE, StatusBar } from "@/modules/shell";
import { useBody } from "@/modules/sphere";
import { ArLink } from "@/modules/studio";
import { eyesEngine, finderEngine, prepareEyes } from "@/modules/vision";
import { voice, voiceEngine } from "@/modules/voice";
import { Player } from "@/modules/web";
import { EDITOR_PAGE, FileSystem, workspaceReady } from "@/modules/workspace";
import { Boundary } from "@/shared/boundary";
import { onReconnect } from "@/shared/net";
import { AR_ENGINE, EDITOR, editorInArtifacts, pane, phoneLayout, shownAt } from "@/shared/pane";
import { power, restorePower } from "@/shared/power";
import { showStage } from "@/shared/stage";
import { bootInTurn, engineSettled, useStore } from "@/shared/store";

// Speech waits until the mic is opened and stays on the CPU, and what sees waits until you show it something. The others start together.
const ENGINES = [brainEngine, voiceEngine, llmEngine, listenEngine, eyesEngine, finderEngine];

// The pages shown as artifacts, after the ones that are files in .arcanus/artifacts/ (the AR Engine, the search engine,
// the world map). The Graph Engine is app code, a WebGL scene of the open files with the thoughts round them, and draws
// the Graph of Thought, a file, beside it (Artifacts.tsx). So is the code editor, whose files are tabs of its own; View in AR is app code too (`ar` below), drawn beside the AR Engine, since the camera can't work in a sealed frame.
// Settings has its tab only while it is open.
// To add a page, append it here: it gets a tab, and openArtifact(id) shows it.
const KnowledgeGraph = dynamic(() => import("@/modules/workspace/NoteGraph").then((m) => m.KnowledgeGraph), {
  ssr: false,
  loading: () => <p className="pane-note">Opening the Graph Engine…</p>,
});
const PAGES: ArtifactPage[] = [
  { id: "knowledge-graph", label: "Graph Engine", icon: Waypoints, view: <KnowledgeGraph /> }, // the id stays: saved layouts name it
  EDITOR_PAGE,
  SETTINGS_PAGE,
];

/** Arcanus, behind its sign-in form: at "/" for someone signed in (Door.tsx), at /login and /signup for someone coming in. */
export default function Arcanus() {
  const { user, ready } = useStore(account);
  useEffect(() => {
    if (!ready) return;
    if (user) {
      document.title = "Arcanus AI";
      if (location.pathname !== "/") history.replaceState(null, "", "/"); // in: a reload opens Arcanus, not the form
    } else if (location.pathname === "/") signOut(); // the session's account is gone: the landing page
  }, [user, ready]);
  useEffect(() => {
    voice.restore();
    restorePower();
    // The models are the same for every account, so the two large ones start loading behind the sign-in form
    // (through the service worker, so they are kept for offline use): by the time you are in, they are further along.
    // Switched off, it still becomes ready for offline use: only the models wait.
    void offlineReady().then(() => power.state.on && bootInTurn([voiceEngine, llmEngine]));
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

/** This open was a resume, and it has been taken: the next power-on boots. */
let resumeSpent = false;

/** Arcanus for the signed-in account: its conversations and its files are read here, never before. */
function Home() {
  const on = useStore(power, (s) => s.on);
  const editor = useStore(pane, editorInArtifacts);
  const [hydrated, setHydrated] = useState(false); // the boot message goes into a conversation, so it waits for them

  useEffect(() => {
    void hydrateChats().then(() => setHydrated(true));
    workspaceReady().catch(() => undefined); // .arcanus/: its error shows in the File System
    void trackIfAllowed(); // live GPS if this site may already use it; otherwise asked when you ask where you are, or on the map
    // A phone opens on the chat with the orb above it; every other page waits to be asked for.
    if (window.matchMedia("(max-width: 767px)").matches) phoneLayout();
  }, []);

  // The planner's clock: reminders and scheduled jobs, while Arcanus is open. After the conversations are read, since
  // what it says goes into one. Switched off, Arcanus still reminds; its jobs wait (planner/clock.ts). And what the
  // Planner suggests you add next, learned beside the models that answer you (planner/ideas.ts).
  useEffect(() => {
    if (!hydrated) return;
    const stops = [plans.follow(), startClock(), startIdeas()];
    return () => stops.forEach((stop) => stop());
  }, [hydrated]);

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
    // Booted on this device before: opened again, it resumes. The models load quietly (the status bar shows them) and
    // the chat stays as it was. The power switch still boots it (resume is spent on the first run).
    if (power.state.resumed && !resumeSpent) resumeSpent = true;
    else greet(ENGINES);
    let current = true;
    void offlineReady().then(() => bootInTurn(ENGINES, () => current));
    // A model that couldn't download offline is asked for again once the internet is back: no reload needed.
    const settle = onReconnect(() => bootInTurn(ENGINES, () => current));
    // Once the language model has loaded, the detectors the microphone needs load too, so the first tap is ready.
    const prepare = () => engineSettled(llmEngine) && (listen.prepare(), true);
    const unwatch = prepare() ? () => undefined : llmEngine.state.subscribe(() => prepare() && unwatch());
    // What sees pictures is put on this device last, once no other model is on its way, so it is here with no network too.
    const eyes = () => {
      const [writer, better, ears] = [llm.state.state, llm.next.state, listen.state.state].map((s) => s.status);
      const waits = better !== "error" && llm.standIn(); // Qwen3 is still to come
      const heard = ears === "ready" || ears === "error" || !canListen(); // it starts a little after SmolLM2, and is a fifth of the size
      if (writer === "ready" && !waits && heard) void prepareEyes();
    };
    eyes();
    const watching = [llm.state.subscribe(eyes), llm.next.subscribe(eyes), listen.state.subscribe(eyes), onReconnect(eyes)];
    return () => {
      current = false;
      settle();
      unwatch();
      watching.forEach((stop) => stop());
      cancelGreet();
    };
  }, [on, hydrated]);

  // The workbench: the sidebar, the Artifacts in the center with the chat among their tabs (it floats over the sphere too, is
  // a column of the code editor, and the search bar of the map, the Graph Engine and the search engine), the File System (files, version control) on the right, a status bar below.
  return (
    <main className="app-shell">
      <Body />
      <AppNav />
      <Boundary fallback={<ChatFallback />}>
        <ChatPanel />
      </Boundary>
      <Boundary fallback={null}>
        {/* The code editor is an artifact while the File System isn't drawing it itself. */}
        <Artifacts pages={editor ? PAGES : PAGES.filter((p) => p.id !== EDITOR)} ar={<ArLink />} />
        <FileSystem dock={<Dock />} />
      </Boundary>
      <NothingOpen />
      <SectionEdges />
      <StatusBar />
      <Player />
    </main>
  );
}

/** What the sphere artifact is told (sphere's `body`). Its own component, so voice updates re-render only this. */
function Body() {
  const busy = useBusy();
  const analyser = useStore(voice.state, (s) => s.analyser);
  const speaking = useStore(voice.state, (s) => s.speaking);
  const heard = useStore(listen.state, (s) => s.hearing || s.writing); // you are talking, or your words are being written
  const listening = useStore(listen.state, (s) => s.on); // the microphone is open: live voice
  const hear = useStore(listen.state, (s) => (s.hearing ? 1 : s.writing ? 0.5 : 0));
  const on = useStore(power, (s) => s.on);
  const awake = useStore(power, (s) => s.resumed);
  // A model loading, or the boot greeting being written: the same work as a reply, before there is any reply.
  const thinking = useStore(mind, (s) => s.thoughts.some((t) => t.status === "active" && t.operation !== "speak"));
  // Paradee's audio runs through this analyser, so the sphere moves with the voice. While a model works, the sphere
  // draws fewer frames: the models get the machine.
  useBody({ analyser, state: !on ? "idle" : speaking ? "speaking" : busy ? "thinking" : listening ? "listening" : "idle", on, hear, awake, working: on && (busy || heard || thinking) });

  // The greeting waits for Arcanus's body to be on screen: the sphere's first frame (Artifacts.tsx hears it). While the
  // sphere isn't the tab shown there is no body to wait for. ponytail: 15 s, in case the sphere never draws.
  const sphere = useStore(pane, (s) => !!shownAt(s, "artifacts") && (!s.artifact || s.artifact === AR_ENGINE));
  useEffect(() => {
    if (!sphere) return showStage();
    const late = setTimeout(showStage, 15_000);
    return () => clearTimeout(late);
  }, [sphere]);
  return null;
}
