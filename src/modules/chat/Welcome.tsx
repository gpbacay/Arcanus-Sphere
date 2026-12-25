"use client";

// A new conversation, in the chat's own tab: a question over the message field, which starts in the middle, and a few
// things to ask under it. The first message sends the field to the foot, where it stays (ChatPanel.tsx, globals.css).
import { Bot, ChevronDown, ChevronUp, Clock, FileSearch, Globe, MapPin, Shapes, Waypoints, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { account } from "@/modules/account";
import { useStore } from "@/shared/store";
import { send } from "./conversation";

/** Each is sent as it reads, and is something Arcanus does with a tool, whichever language model is loaded, every time it is asked.
 *  The first asks for the agents by name, so they work on it with any model: one looks it up, one writes, one checks. */
const IDEAS: { icon: LucideIcon; text: string }[] = [
  { icon: Bot, text: "Use your agents to compare Notion and Obsidian for note-taking in a short report" },
  { icon: MapPin, text: "Show me Mount Fuji on the map" },
  { icon: FileSearch, text: "Search your files for memory" },
  { icon: Waypoints, text: "Open the graph of thought" },
  { icon: Globe, text: "What is the population of Japan?" },
  { icon: Clock, text: "What time is it in Tokyo?" },
  { icon: Shapes, text: "What can you do?" },
];
const FIRST = 3;

export function Hello() {
  const name = useStore(account, (s) => (s.user?.name || s.user?.username || "").trim().split(/\s+/)[0]);
  return (
    <div className="hello">
      <h3>What can I do for you{name ? `, ${name}` : ""}?</h3>
    </div>
  );
}

export function Ideas() {
  const [all, setAll] = useState(false);
  const More = all ? ChevronUp : ChevronDown;
  return (
    <ul className="ideas-list" aria-label="Things to ask">
      {IDEAS.slice(0, all ? undefined : FIRST).map(({ icon: Icon, text }) => (
        <li key={text}>
          <button type="button" onClick={() => send(text)}>
            <Icon size={16} aria-hidden />
            {text}
          </button>
        </li>
      ))}
      <li>
        <button type="button" data-quiet aria-expanded={all} onClick={() => setAll(!all)}>
          <More size={16} aria-hidden />
          {all ? "Fewer ideas" : "More ideas"}
        </button>
      </li>
    </ul>
  );
}
