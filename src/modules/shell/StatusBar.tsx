"use client";

import { useEffect, useState } from "react";
import { Bell, CalendarClock, Cpu, Mic, Volume2, VolumeX, Wifi, WifiOff } from "lucide-react";
import { account } from "@/modules/account";
import { useBusy } from "@/modules/chat";
import { listen } from "@/modules/listen";
import { cloudModel, cloudSaved, llm, MODELS } from "@/modules/llm";
import { MAP } from "@/modules/location";
import { useOnline } from "@/modules/offline";
import { agenda, dateOf, planner, sayRule, showPlanner } from "@/modules/planner";
import { voice } from "@/modules/voice";
import { offlineMode } from "@/shared/net";
import { credits, pane, shownAt } from "@/shared/pane";
import { power } from "@/shared/power";
import { useStore } from "@/shared/store";
import { openSettings } from "./Settings";

const MODEL_STATE = { idle: "waiting", loading: "loading", ready: "ready", error: "didn't load" } as const;

/** Whose map it is, while the world map is on screen: its tiles are free to use as long as this shows. */
function MapCredits() {
  const shown = useStore(pane, (s) => s.artifact === MAP && !!shownAt(s, "artifacts"));
  const row = useStore(credits, (s) => s.row);
  if (!shown || !row.length) return null;
  return (
    <span className="status-item status-credits" title={row.map((c) => c.text).join("")}>
      <span className="truncate">
        {row.map(({ text, href }, i) =>
          href ? (
            <a key={i} href={href} target="_blank" rel="noopener noreferrer">
              {text}
            </a>
          ) : (
            text
          ),
        )}
      </span>
    </span>
  );
}

/** The reminder just given, else the next thing on your calendar within a day. Pressed, it opens the Planner there. */
function NextUp() {
  const boards = useStore(planner, (s) => s.boards);
  const notice = useStore(planner, (s) => s.notice);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const said = notice && now.getTime() - notice.at < 10 * 60_000 ? notice.text : "";
  const next = said ? undefined : agenda(boards, now, new Date(now.getTime() + 86_400_000)).find((x) => !x.done && x.at.length > 10 && dateOf(x.at)! > now);
  if (!said && !next) return null;
  const text = said || `${next!.title}, ${sayRule(next!.at, now)}`;
  return (
    <button type="button" className="status-item status-next" title={`${text}. Open the Planner`} onClick={() => (next ? showPlanner("calendar", { id: next.id, day: next.at.slice(0, 10) }, true) : showPlanner("board", {}, true))}>
      {said ? <Bell size={12} aria-hidden /> : <CalendarClock size={12} aria-hidden />}
      <span className="truncate">{text}</span>
    </button>
  );
}

/** The slim bar at the window's foot: what Arcanus is doing, its language model, its voice, the network, and who is in. */
export function StatusBar() {
  const on = useStore(power, (s) => s.on);
  const busy = useBusy();
  const speaking = useStore(voice.state, (s) => s.speaking);
  const hearing = useStore(listen.state, (s) => s.on);
  const turn = useStore(listen.state, (s) => s.turn);
  const muted = useStore(voice.state, (s) => !!s.off);
  const model = useStore(llm.state, (s) => s.status);
  const label = useStore(llm.state, () => MODELS[llm.size()].label); // Qwen3 taking over from SmolLM2
  const cloud = useStore(cloudSaved, cloudModel);
  const online = useOnline();
  const user = useStore(account, (s) => s.user?.username ?? "");
  const mood = !on ? "off" : speaking ? "speaking" : busy ? "thinking" : "ready";
  return (
    <footer className="app-status" aria-label="Status" data-turn={turn || undefined}>
      <span className="status-item" data-mood={mood}>
        <i className="status-dot" aria-hidden />
        {{ off: "Off", speaking: "Speaking", thinking: "Thinking", ready: "Ready" }[mood]}
      </span>
      <span className="status-item" title="The language model that writes replies, on this device" data-bad={model === "error" || undefined}>
        <Cpu size={12} aria-hidden />
        {cloud ? `${cloud} · cloud` : `${label} · ${MODEL_STATE[model]}`}
      </span>
      <span className="status-item" title={muted ? "Replies are not spoken (Settings)" : "Replies are spoken"}>
        {muted ? <VolumeX size={12} aria-hidden /> : <Volume2 size={12} aria-hidden />}
        {muted ? "Voice off" : "Voice on"}
      </span>
      {hearing ? (
        <span className="status-item" data-live title={turn ? "Smart Turn hears when you've finished" : "A pause ends what you say"}>
          <Mic size={12} aria-hidden />
          Listening
        </span>
      ) : null}
      <NextUp />
      <span className="status-gap" />
      <MapCredits />
      <button
        type="button"
        className="status-item status-net"
        title={`${online ? "Online: only the pages and searches you ask for leave this device" : offlineMode() ? "Offline mode is on: Arcanus keeps to this device" : "No network: everything but the web still works"}. Open the Offline settings`}
        onClick={() => openSettings("offline")}
      >
        {online ? <Wifi size={12} aria-hidden /> : <WifiOff size={12} aria-hidden />}
        {online ? "Online" : offlineMode() ? "Offline mode" : "Offline"}
      </button>
      {user ? <span className="status-item">{user}</span> : null}
    </footer>
  );
}
