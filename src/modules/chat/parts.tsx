"use client";

const PATHS = {
  plus: "M12 5v14M5 12h14",
  history: "M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2", // the conversations: a clock turning back
  pencil: "M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16z",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  close: "M6 6l12 12M18 6L6 18",
  send: "M5 12h14M13 6l6 6-6 6",
  stop: "M7 7h10v10H7z",
  voice: "M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11",
  mute: "M4 9v6h4l5 4V5L8 9zM17 9l4 6M21 9l-4 6",
  live: "M3 10v4M7.5 6.5v11M12 3v18M16.5 7.5v9M21 10v4", // a sound wave: live voice chat
  chevron: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  check: "M5 12l5 5 9-10",
};

/** What live voice chat is doing, in the same words in the chat's composer and in AR: your words as they are written
 *  while you talk. "" while the mic is closed. */
export function heardLine(mic: { on: boolean; hearing: boolean; writing: boolean; partial: string }) {
  if (!mic.on) return "";
  if (mic.hearing) return mic.partial || "Hearing you… I'll answer when you pause";
  if (mic.writing) return mic.partial || "Writing down what you said…";
  return "Listening… just talk, or talk over Arcanus to interrupt";
}

export function Icon({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
