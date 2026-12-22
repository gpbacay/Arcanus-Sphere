"use client";

// Agents, a view of the Operating System (app/page.tsx hands it in): every conversation is an agent, and a role from
// .arcanus/AGENTS.md makes it one of the team. Here the team is put to work (/agents), a role gets a conversation of
// its own, and the agents' conversations are opened. The roles themselves are edited in AGENTS.md.
import { Bot, FilePen, MessageSquarePlus, Play } from "lucide-react";
import { useState } from "react";
import { HOME, openFile, workspace } from "@/modules/workspace";
import { openPane } from "@/shared/pane";
import { useStore } from "@/shared/store";
import { send, useBusyHere } from "./conversation";
import { chatStore, newChat, select } from "./store";

export function Agents() {
  const roles = useStore(workspace, (s) => s.agents);
  const chats = useStore(chatStore, (s) => s.chats);
  const current = useStore(chatStore, (s) => s.currentId);
  const busy = useBusyHere();
  const [task, setTask] = useState("");
  const agents = chats.filter((c) => c.role);
  const open = (id: string) => {
    select(id);
    openPane("chat");
  };

  return (
    <div className="pane-body agents">
      <form
        className="agents-run"
        onSubmit={(e) => {
          e.preventDefault();
          openPane("chat");
          send(`/agents ${task.trim()}`);
          setTask("");
        }}
      >
        <label className="setting-label" htmlFor="agents-task">
          Put the team to work
        </label>
        <textarea id="agents-task" className="field" rows={3} value={task} placeholder="A task for every role, in order: plan, code, review…" onChange={(e) => setTask(e.target.value)} />
        <button type="submit" className="btn btn-primary" disabled={!task.trim() || busy || !roles.length}>
          <Play size={13} aria-hidden /> Run the team
        </button>
      </form>

      <section aria-labelledby="agents-roles">
        <div className="agents-head">
          <h3 id="agents-roles">Roles</h3>
          <button type="button" className="icon-btn" aria-label="Edit the roles in AGENTS.md" title="Edit AGENTS.md" onClick={() => void openFile(`${HOME}/AGENTS.md`).catch(() => undefined)}>
            <FilePen size={14} />
          </button>
        </div>
        {roles.length ? (
          <ul className="agents-list">
            {roles.map((role) => (
              <li key={role.name}>
                <Bot size={14} aria-hidden />
                <span className="agents-text">
                  <strong>{role.name}</strong>
                  <span className="truncate">{role.description}</span>
                </span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`New conversation with the ${role.name}`}
                  title={`New conversation with the ${role.name}`}
                  onClick={() => {
                    newChat(role.name, role.name);
                    openPane("chat");
                  }}
                >
                  <MessageSquarePlus size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pane-note">No roles yet. Add a &quot;## name&quot; section to AGENTS.md for each.</p>
        )}
      </section>

      <section aria-labelledby="agents-working">
        <div className="agents-head">
          <h3 id="agents-working">Conversations</h3>
        </div>
        {agents.length ? (
          <ul className="agents-list">
            {agents.map((chat) => (
              <li key={chat.id}>
                <button type="button" className="agents-chat" aria-current={chat.id === current || undefined} onClick={() => open(chat.id)}>
                  <span className="truncate">{chat.title}</span>
                  <span className="agents-role">{chat.role}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pane-note">No agent has a conversation yet. Run the team, or start one from a role.</p>
        )}
      </section>
    </div>
  );
}
