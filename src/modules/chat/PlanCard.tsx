"use client";

// The Planner in small, under a reply that used it: the appointment, task, day or job it was about, and when. Pressed,
// it opens the Planner there: the calendar on that day, the board with that task outlined, the schedule, a note, a mind map.
import { Bot, ChevronRight, Clock, Network, SquareKanban, StickyNote, type LucideIcon } from "lucide-react";
import { cardWords, dateOf, lineWhen, OPENS, showPlanner, type PlanCard as Card } from "@/modules/planner";

const ICONS: Record<Exclude<Card["view"], "calendar">, LucideIcon> = { board: SquareKanban, schedule: Clock, automations: Bot, notes: StickyNote, map: Network };

/** A calendar's leaf for a day, the view's own icon otherwise. */
function Tile({ view, day }: Card) {
  if (view !== "calendar") {
    const Icon = ICONS[view];
    return <Icon size={20} strokeWidth={1.75} />;
  }
  const date = (day && dateOf(day)) || new Date();
  return (
    <>
      <span className="plan-card-month">{date.toLocaleDateString("en-US", { month: "short" })}</span>
      <span className="plan-card-day">{date.getDate()}</span>
    </>
  );
}

export function PlanCard({ card }: { card: Card }) {
  const { title, note } = cardWords(card);
  const opens = OPENS[card.view];
  const oneDay = card.view === "calendar" && (card.days ?? 1) === 1;
  return (
    <button type="button" className="chat-card plan-card" aria-label={`${opens}: ${[title, note].filter(Boolean).join(", ")}`} onClick={() => showPlanner(card.view, card, true)}>
      <span className="plan-card-head">
        <span className="plan-card-tile" aria-hidden>
          <Tile {...card} />
        </span>
        <span className="chat-card-words">
          <span className="link-card-title">{title}</span>
          {note ? <span className="link-card-note">{note}</span> : null}
        </span>
        <span className="plan-card-open">
          {opens}
          <ChevronRight size={16} aria-hidden />
        </span>
      </span>
      {card.lines ? (
        <span className="plan-card-lines">
          {card.lines.map((line, i) => (
            <span key={i} className="plan-card-line">
              <span className="truncate">{line.title}</span>
              <span className="plan-card-when">{lineWhen(line, oneDay)}</span>
            </span>
          ))}
          {card.more ? <span className="plan-card-when">{card.more} more</span> : null}
        </span>
      ) : null}
    </button>
  );
}
