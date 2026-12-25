"use client";

import { FolderOpen, Menu, MessageSquare, PanelLeft, Plus, Settings as SettingsIcon, Shapes, type LucideIcon } from "lucide-react";
import { useRef, useState, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { account } from "@/modules/account";
import { Conversations, startNew, useFresh } from "@/modules/chat";
import { mind } from "@/modules/mind";
import { chatShown, openPane, pane, sectionOf, SETTINGS, shownAt, togglePane, type Page } from "@/shared/pane";
import { useStore } from "@/shared/store";
import { Logo } from "@/shared/ui/logo";
import { Edge } from "./Edge";
import { InstallButton } from "./Install";
import { openSettings } from "./Settings";

export const PAGES: { page: Page; label: string; title: string; icon: LucideIcon }[] = [
  { page: "chat", label: "Chat", title: "Chat", icon: MessageSquare },
  { page: "artifacts", label: "Artifacts", title: "Artifacts: the sphere, the Graph Engine (your files and Arcanus's thoughts), the search engine, the world map, AR and your open files", icon: Shapes },
  { page: "files", label: "File System", title: "File System: files, version control and terminal", icon: FolderOpen },
];

const RAIL_KEY = "arcanus_side_v1";
/** The sidebar as icons alone: as you left it, else where a full one would crowd the panes. Drawn only once signed in, in the browser. */
function startsAsRail() {
  try {
    const saved = localStorage.getItem(RAIL_KEY);
    if (saved) return saved === "rail";
  } catch {
    /* storage blocked */
  }
  return !matchMedia("(min-width: 1440px)").matches;
}

function Item({ icon: Icon, label, title = label, ...button }: { icon: LucideIcon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="side-item" aria-label={label} title={title} {...button}>
      <Icon size={18} aria-hidden />
      <span>{label}</span>
    </button>
  );
}

/** You: the first letter of your name. */
function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden>
      {[...name.trim()][0]?.toUpperCase() ?? "?"}
    </span>
  );
}

/**
 * The left sidebar: a new conversation, the three pages (the chat, the Artifacts with the open files, the File
 * System), your conversations, then you and Settings, side by side. A phone has no room
 * for it: there the same sidebar is a drawer (a popover, so Esc or a tap beside it closes it) behind the menu button of
 * a bar that holds only that button, the mark and you. Arcanus's power switch is on the sphere's own toolbar.
 */
export function AppNav() {
  const [rail, setRail] = useState(startsAsRail);
  const side = useRef<HTMLElement>(null);
  const toggles = useRef<HTMLDivElement>(null);
  // Which pages are open, in whatever section: one string, so the selector returns a primitive.
  const shown = useStore(pane, (s) => PAGES.map((p) => p.page).filter((p) => (p === "chat" ? chatShown(s) : sectionOf(s, p))).join(" "));
  const front = useStore(pane, (s) => s.front);
  const inSettings = useStore(pane, (s) => s.artifact === SETTINGS && !!shownAt(s, "artifacts"));
  const thinking = useStore(mind, (s) => s.thoughts.some((t) => t.status === "active"));
  const fresh = useFresh();
  const name = useStore(account, (s) => s.user?.name || s.user?.username || "");
  const drawer = () => !!side.current?.matches(":popover-open");

  // The drawer has done its work once something in it is pressed; a button that opens a popover of its own keeps it, and so
  // does what a conversation's menu does to it here: a name to type, a delete to take back.
  const pressed = (e: MouseEvent) => {
    const button = (e.target as Element).closest("button");
    if (button && !button.hasAttribute("popovertarget") && !button.closest("[role=menu], .undo") && drawer()) side.current?.hidePopover();
  };
  const fold = (to: boolean) => {
    setRail(to);
    try {
      localStorage.setItem(RAIL_KEY, to ? "rail" : "full");
    } catch {
      /* storage blocked: it lasts until the next visit */
    }
  };
  /** Folded or opened by its button, which gives way to the other: the keyboard goes on from there. */
  const press = () => {
    fold(!rail);
    requestAnimationFrame(() => toggles.current?.querySelector("button")?.focus());
  };

  return (
    <>
      <header className="app-topbar">
        <button type="button" className="app-nav-btn" aria-label="Menu" title="Menu" popoverTarget="app-side">
          <Menu size={20} aria-hidden />
        </button>
        <span className="app-brand">
          <Logo size={20} />
          Arcanus
        </span>
        <button type="button" className="app-nav-btn" aria-label="Account" title={name} onClick={() => openSettings("account")}>
          <Avatar name={name} />
        </button>
      </header>
      <nav ref={side} id="app-side" popover="auto" className="app-side" data-rail={rail || undefined} aria-label="Arcanus" onClick={pressed}>
        {/* In line with the strips of tabs beside it. Folded, the mark is the button that opens it again. */}
        <div ref={toggles} className="app-side-head" data-folded={rail || undefined}>
          <span className="app-brand">
            <Logo size={20} />
            <span>Arcanus</span>
          </span>
          {rail ? (
            <button type="button" className="side-expand" aria-label="Expand the sidebar" title="Expand the sidebar" aria-expanded={false} onClick={press}>
              <Logo size={20} />
              <PanelLeft size={18} aria-hidden />
            </button>
          ) : (
            <button type="button" className="icon-btn" aria-label="Collapse the sidebar" title="Collapse the sidebar" aria-expanded onClick={press}>
              <PanelLeft size={16} aria-hidden />
            </button>
          )}
        </div>
        <Item icon={Plus} label="New conversation" aria-current={(fresh && shown.split(" ").includes("chat")) || undefined} onClick={() => startNew()} />
        {PAGES.map(({ page, label, title, icon }) => (
          <Item
            key={page}
            icon={icon}
            label={label}
            title={title}
            aria-expanded={shown.split(" ").includes(page)}
            data-front={(page === front && !(page === "chat" && fresh)) || undefined} // a new conversation has its own row
            data-live={(page === "artifacts" && thinking) || undefined}
            onClick={() => (drawer() ? openPane(page) : togglePane(page))} // the drawer goes to a page; the sidebar also closes one
          />
        ))}
        <Conversations />
        <div className="app-side-foot">
          <InstallButton />
          <button type="button" className="side-item side-you" aria-label="Account" title={`${name} · your account`} onClick={() => openSettings("account")}>
            <Avatar name={name} />
            <span className="truncate">{name}</span>
          </button>
          <button type="button" className="icon-btn" aria-label="Settings" title="Settings" aria-current={inSettings || undefined} onClick={() => openSettings()}>
            <SettingsIcon size={18} aria-hidden />
          </button>
        </div>
      </nav>
      <Edge name="side" label="Resize the sidebar" folded={rail} fold={fold} />
    </>
  );
}
