"use client";

// The AR Engine in small, under a reply that used it: the thing it made or changed, or the project it is in, with the
// picture the engine took of it. Pressed, it opens the engine there: that thing picked, its blueprint, or the code for a phone.
// While the engine is on screen with that very project, there is nothing for it to open: the thing itself is right there.
import { Boxes, ChevronRight, DraftingCompass, Smartphone } from "lucide-react";
import { useState } from "react";
import { showCard, studio, type StudioCard as Card } from "@/modules/studio";
import { AR_ENGINE, pane, shownAt } from "@/shared/pane";
import { useStore } from "@/shared/store";

const OPENS = { blueprint: "Open the blueprint", phone: "View in AR", projects: "All projects", thing: "Open" };

export function StudioCard({ card }: { card: Card }) {
  const thumb = useStore(studio, (s) => (card.view === "projects" ? undefined : s.projects.find((p) => p.id === card.project)?.thumb));
  const [gone, setGone] = useState(false);
  const seen = useStore(pane, (s) => (!s.artifact || s.artifact === AR_ENGINE) && !!shownAt(s, "artifacts") && !s.arOpen);
  const open = useStore(studio, (s) => s.page === "editor" && s.open === card.project && (card.view === "blueprint" ? s.sheet !== null : card.view === undefined));
  const opens = OPENS[card.view ?? "thing"];
  if (seen && open) return null;
  const Icon = card.view === "blueprint" ? DraftingCompass : card.view === "phone" ? Smartphone : Boxes;
  return (
    <button type="button" className="chat-card plan-card" aria-label={`${opens}: ${[card.title, card.note].filter(Boolean).join(", ")}`} onClick={() => void showCard(card).then((there) => setGone(!there))}>
      <span className="plan-card-head">
        <span className="studio-card-shot" style={thumb ? { backgroundImage: `url(${thumb})` } : undefined} aria-hidden>
          {thumb ? null : <Icon size={20} strokeWidth={1.75} />}
        </span>
        <span className="chat-card-words">
          <span className="link-card-title">{card.title}</span>
          <span className="link-card-note">{gone ? "That project was deleted" : card.note}</span>
        </span>
        <span className="plan-card-open">
          {opens}
          <ChevronRight size={16} aria-hidden />
        </span>
      </span>
    </button>
  );
}
