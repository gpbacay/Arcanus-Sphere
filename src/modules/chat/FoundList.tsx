"use client";

// What was found on this computer, listed under an answer (brain/skills.ts). In the chat it is a short list of rows, the
// closest three and the rest on a press. On the search engine's page it is a column of cards at the answer's right
// (Overview.tsx), all of them, which scrolls.
// A path is never read out here: the answer's words are the sentence above the list.
import { AppWindow, FileText, Folder, Sparkles, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { openDocument } from "@/modules/device";
import { openFound, type FoundRow } from "@/modules/search";
import { errorText } from "@/shared/store";

const SHOWN = 3;
const ICONS: Record<FoundRow["kind"], LucideIcon> = { app: AppWindow, folder: Folder, file: FileText };

/** A folder as a person reads it: its last two folders, with the rest left out ("…\prisma\migrations"). */
export function nearFolder(folder: string) {
  const sep = folder.includes("\\") ? "\\" : "/";
  const parts = folder.split(/[\\/]/).filter(Boolean);
  return parts.length > 3 ? `…${sep}${parts.slice(-2).join(sep)}` : folder;
}

/** What to do with the first thing found: open it, or show the folder it is in. The press is the permission, as in the
 *  search engine's own rows. Nothing is started from here. */
export function FoundActions({ rows }: { rows: FoundRow[] }) {
  const [trouble, setTrouble] = useState("");
  const first = rows[0];
  if (!first?.path) return null;
  const path = first.path;
  const run = async (folder: boolean) => {
    setTrouble("");
    try {
      const done = await openFound(path, folder);
      if (done.launch) await openDocument(done.launch);
    } catch (err) {
      setTrouble(errorText(err));
    }
  };
  return (
    <div className="found-actions">
      <button type="button" className="found-action" data-primary="" onClick={() => void run(false)}>
        Open the first one
      </button>
      <button type="button" className="found-action" onClick={() => void run(true)}>
        Show its folder
      </button>
      {trouble ? (
        <p className="found-trouble" role="alert">
          {trouble}
        </p>
      ) : null}
    </div>
  );
}

/** `side`: the column of cards. `whole`: it is tall enough for all of them. */
export function FoundList({ rows, side = false, whole = false }: { rows: FoundRow[]; side?: boolean; whole?: boolean }) {
  const [more, setMore] = useState(false);
  const [trouble, setTrouble] = useState("");
  const shown = side || more ? rows : rows.slice(0, SHOWN);

  const open = async (path: string) => {
    setTrouble("");
    try {
      // The press is the permission, as in the search engine's own rows: a program is never started from here.
      const done = await openFound(path);
      if (done.launch) await openDocument(done.launch);
    } catch (err) {
      setTrouble(errorText(err));
    }
  };

  return (
    <section className="found" data-side={side ? "" : undefined} data-whole={whole || undefined} aria-label="Found on this computer">
      <p className="found-label">
        <Sparkles size={12} aria-hidden />
        The closest
      </p>
      <ul className="found-rows">
        {shown.map((row, i) => {
          const Icon = ICONS[row.kind];
          const where = `${nearFolder(row.folder)}${row.line ? ` · line ${row.line}` : ""}`;
          const body = side ? (
            <>
              <span className="found-words">
                <small className="found-where truncate" title={row.folder}>
                  {where}
                </small>
                <span className="found-name">{row.name}</span>
              </span>
              <span className="found-thumb" aria-hidden>
                <Icon size={20} />
              </span>
            </>
          ) : (
            <>
              <span className="found-icon" aria-hidden>
                <Icon size={16} />
              </span>
              <span className="found-words">
                <span className="found-name truncate">{row.name}</span>
                <small className="found-where truncate" title={row.folder}>
                  {where}
                </small>
              </span>
            </>
          );
          const cls = side ? "found-card" : "found-row";
          return (
            <li key={`${row.path ?? row.name}:${i}`}>
              {row.path ? (
                <button type="button" className={cls} title={row.path} onClick={() => void open(row.path!)}>
                  {body}
                </button>
              ) : (
                <div className={cls} data-static>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!side && rows.length > SHOWN ? (
        <button type="button" className="found-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? "Show fewer" : `Show ${rows.length - SHOWN} more`}
        </button>
      ) : null}
      {trouble ? (
        <p className="found-trouble" role="alert">
          {trouble}
        </p>
      ) : null}
    </section>
  );
}
