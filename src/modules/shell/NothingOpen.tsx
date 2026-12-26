"use client";

// Every page closed: the pages to open, in the middle of the window, in place of a blank one. On a phone the chat is a page
// of its own, so an open one is not nothing.
import { FolderOpen, MessageSquare, Shapes, type LucideIcon } from "lucide-react";
import { openPane, pane, SECTIONS, type Page } from "@/shared/pane";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { useStore } from "@/shared/store";

const PAGES: { page: Page; label: string; icon: LucideIcon }[] = [
  { page: "chat", label: "chat", icon: MessageSquare },
  { page: "artifacts", label: "Artifacts", icon: Shapes },
  { page: "files", label: "File System", icon: FolderOpen },
];

export function NothingOpen() {
  const phone = useIsMobile();
  const none = useStore(pane, (s) => SECTIONS.every((k) => !s[k]) && !(phone && s.chat));
  if (!none) return null;
  return (
    <section className="nothing-open" aria-label="Nothing is open">
      <h2>Nothing is open</h2>
      <ul className="ideas-list">
        {PAGES.map(({ page, label, icon: Icon }) => (
          <li key={page}>
            <button type="button" onClick={() => openPane(page)}>
              <Icon size={16} aria-hidden />
              Open the {label}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
