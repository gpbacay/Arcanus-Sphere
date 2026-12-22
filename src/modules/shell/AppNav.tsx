"use client";

import { FolderOpen, Info, MessageSquare, Settings, Shapes, User, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { account, GENDERS, passwordError, saveAccount, signOut, type Gender } from "@/modules/account";
import { pane, sectionOf, togglePane, type Page } from "@/shared/pane";
import { useStore, type LoadState, type Store } from "@/shared/store";
import { Logo } from "@/shared/ui/logo";
import { listen } from "@/modules/listen";
import { canAskQwen, chosenModel, CLAUDE_MODELS, cloudSettings, llm, MODELS, OPENAI_BASES, phoneQwen, runsQwen, saveCloud, setModelSize, setPhoneQwen, type Cloud, type ModelSize, type Provider } from "@/modules/llm";
import { deviceSpecs, type Specs } from "@/modules/device";
import { mind } from "@/modules/mind";
import { voice } from "@/modules/voice";
import { InstallButton } from "./Install";

type DialogName = "about" | "settings" | "account";

/**
 * The slim bar on top: the mark, the three pages (the chat, the Artifacts with the open files, the Operating System),
 * then Install (on a phone), and the Account, About and Settings dialogs. Arcanus's power switch is on the sphere's own toolbar.
 */
export function AppNav() {
  const [open, setOpen] = useState<DialogName | null>(null);
  // Which pages are open, in whatever section: one string, so the selector returns a primitive.
  const shown = useStore(pane, (s) => (["chat", "artifacts", "os"] as Page[]).filter((p) => sectionOf(s, p)).join(" "));
  const isOpen = (page: Page) => shown.split(" ").includes(page);
  const thinking = useStore(mind, (s) => s.thoughts.some((t) => t.status === "active"));
  return (
    <nav className="app-topbar" aria-label="Arcanus">
      <div className="app-nav-brand" title="Arcanus">
        <Logo size={20} />
        <span className="app-topbar-title">Arcanus</span>
      </div>
      <button type="button" className="app-nav-btn" aria-label="Chat" title="Chat" aria-expanded={isOpen("chat")} onClick={() => togglePane("chat")}>
        <MessageSquare size={18} aria-hidden />
      </button>
      <button
        type="button"
        className="app-nav-btn"
        aria-label="Artifacts"
        title="Artifacts: the sphere, the Graph of Thought, the Graph Engine, the search engine, the world map, AR and your open files"
        aria-expanded={isOpen("artifacts")}
        data-live={thinking || undefined}
        onClick={() => togglePane("artifacts")}
      >
        <Shapes size={18} aria-hidden />
      </button>
      <button type="button" className="app-nav-btn" aria-label="Operating System" title="Operating System: files, version control, git graph, agents and terminal" aria-expanded={isOpen("os")} onClick={() => togglePane("os")}>
        <FolderOpen size={18} aria-hidden />
      </button>
      <div className="app-nav-gap" />
      <InstallButton />
      <button type="button" className="app-nav-btn" aria-label="Account" title="Account" aria-expanded={open === "account"} aria-haspopup="dialog" onClick={() => setOpen("account")}>
        <User size={18} aria-hidden />
      </button>
      <button type="button" className="app-nav-btn" aria-label="About" title="About" aria-expanded={open === "about"} aria-haspopup="dialog" onClick={() => setOpen("about")}>
        <Info size={18} aria-hidden />
      </button>
      <button type="button" className="app-nav-btn" aria-label="Settings" title="Settings" aria-expanded={open === "settings"} aria-haspopup="dialog" onClick={() => setOpen("settings")}>
        <Settings size={18} aria-hidden />
      </button>
      {open === "about" ? <AboutDialog onClose={() => setOpen(null)} /> : null}
      {open === "settings" ? <SettingsDialog onClose={() => setOpen(null)} /> : null}
      {open === "account" ? <AccountDialog onClose={() => setOpen(null)} /> : null}
    </nav>
  );
}

function AppDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="app-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && dialog.current.close()}
    >
      <div className="app-dialog-head">
        <Logo size={20} />
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
          <X size={16} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

type Row = [label: string, value: string];
const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

const deviceRows = (s: Specs): Row[] => [
  ["Device", s.host],
  ["System", `${s.os.name} (${s.os.arch})`],
  ["Processor", `${s.cpu.model} · ${s.cpu.cores} threads`],
  ["Memory", gb(s.memory.total)],
  ...(s.gpu ? ([["Graphics", s.gpu]] as Row[]) : []),
];

/** What the browser alone says, when Arcanus's device service isn't running. It never gives the computer's name. */
function browserRows(): Row[] {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string }; deviceMemory?: number };
  return [
    ["System", nav.userAgentData?.platform || navigator.platform || "Unknown"],
    ["Processor", `${navigator.hardwareConcurrency} threads`],
    ...(nav.deviceMemory ? ([["Memory", `${nav.deviceMemory}+ GB`]] as Row[]) : []),
  ];
}

/** The device this account lives on: its name and hardware, read from the operating system when the device service runs. */
function DeviceDetails() {
  const [found, setFound] = useState<{ rows: Row[]; full: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    deviceSpecs().then(
      (s) => live && setFound({ rows: deviceRows(s), full: true }),
      () => live && setFound({ rows: browserRows(), full: false }),
    );
    return () => void (live = false);
  }, []);
  return (
    <div>
      <span className="setting-label">This device</span>
      <span className="setting-note">{found && !found.full ? "Arcanus's device service isn't running, so this is only what the browser says." : "This account is kept on this device."}</span>
      <ul className="device-details" aria-busy={!found}>
        {(found?.rows ?? [["Device", "Reading…"]]).map(([label, value]) => (
          <li key={label}>
            <span>{label}</span>
            {value}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Who is signed in: the name Arcanus greets, the password, and the way out. */
function AccountDialog({ onClose }: { onClose: () => void }) {
  const user = useStore(account, (s) => s.user);
  const [name, setName] = useState(user?.name ?? "");
  const [gender, setGender] = useState<Gender>(user?.gender ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const bad = next ? passwordError(next) : "";
    if (bad) return setNote({ text: bad, bad: true });
    setPending(true);
    const error = await saveAccount({ name, gender, current, next: next || undefined }).catch(() => "This browser could not save the change.");
    setPending(false);
    setNote(error ? { text: error, bad: true } : { text: next ? "Saved. The new password works from now on." : "Saved." });
    if (!error) {
      setCurrent("");
      setNext("");
    }
  }
  return (
    <AppDialog title="Account" onClose={onClose}>
      <p>
        Signed in as <strong>{user?.username}</strong>. This account&apos;s conversations, memory, skills and files are its own, and stay in this browser.
      </p>
      <DeviceDetails />
      <form className="account-form" onSubmit={save}>
        <label>
          <span className="setting-label">Name</span>
          <span className="setting-note">Arcanus greets you by its first word.</span>
          <input className="field" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span className="setting-label">Gender</span>
          <span className="setting-note">Arcanus calls you Sir or Ma&apos;am. Prefer not to say and it uses neither.</span>
          <select className="field" value={gender || "unsaid"} autoComplete="sex" onChange={(e) => setGender(e.target.value === "unsaid" ? "" : (e.target.value as Gender))}>
            {GENDERS.map((g) => (
              <option key={g.label} value={g.value || "unsaid"}>
                {g.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="setting-label">Current password</span>
          <input className="field" type="password" value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label>
          <span className="setting-label">New password</span>
          <span className="setting-note">Leave both empty to keep the one you have.</span>
          <input className="field" type="password" value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
        </label>
        {note ? (
          <p role={note.bad ? "alert" : "status"} data-bad={note.bad || undefined}>
            {note.text}
          </p>
        ) : null}
        <div className="row">
          <button type="button" className="btn" onClick={signOut}>
            Sign out
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            Save
          </button>
        </div>
      </form>
    </AppDialog>
  );
}

function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <AppDialog title="About Arcanus" onClose={onClose}>
      <p>Arcanus is a local assistant created by Gianne Bacay. It answers in this browser, speaks the reply, and the sphere moves with the voice.</p>
      <ul>
        <li>Hippocampus decides what a message needs.</li>
        <li>The sphere is its body, and one of its artifacts: a page Arcanus can read, edit and run like the others.</li>
        <li>The Graph of Thought shows what Arcanus is thinking and doing, live. It is one of its artifacts, beside the Graph Engine, the search engine, the world map and AR.</li>
        <li>The Graph Engine is a sphere of your folders and files, the root at the center, with Arcanus&apos;s Graph of Thought revolving round it as a web of linked thoughts, reaching for the files it reads as it thinks.</li>
        <li>SmolLM2 writes the reply on this device.</li>
        <li>Paradee speaks it. The sphere reacts to that audio.</li>
        <li>Messages stay here. Models download once and are cached.</li>
        <li>Its own files live in .arcanus/: instructions, skills, memory and artifacts.</li>
        <li>Its browser reads the web when you browse or ask it to look something up, and when you ask a fact that isn&apos;t in your books. It says an answer from the web only when independent sites agree on it, and otherwise says it doesn&apos;t know.</li>
      </ul>
    </AppDialog>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const speak = useStore(voice.state, (s) => !s.off);
  const model = useStore(chosenModel, (s) => s.size);
  const phone = useStore(phoneQwen, (s) => s.choice);
  return (
    <AppDialog title="Settings" onClose={onClose}>
      <label className="voice-row">
        <span>
          <span className="setting-label">Speak replies</span>
          <span className="setting-note">Paradee reads each answer aloud.</span>
        </span>
        <input type="checkbox" checked={speak} onChange={(event) => voice.setEnabled(event.target.checked)} />
      </label>
      <label className="model-row">
        <span className="setting-label">Language model</span>
        <span className="setting-note">
          {runsQwen()
            ? "Qwen3 follows your instructions, your books and the conversation far better, on your graphics chip. It takes a minute or two to start, so SmolLM2-135M answers until it is ready."
            : "SmolLM2 runs on this device. Qwen3 needs a recent graphics chip and a lot of memory."}{" "}
          A change takes effect from the next reply. ARC 1, which decides what each message needs, is built in.
        </span>
        <select className="field" value={model} onChange={(event) => setModelSize(event.target.value as ModelSize)}>
          {runsQwen() ? <option value="qwen">{MODELS.qwen.label} · best answers, on the GPU · 570 MB</option> : null}
          <option value="small">{MODELS.small.label} · starts fastest · 180 MB</option>
          <option value="large">{MODELS.large.label} · better answers, slow · 390 MB</option>
        </select>
      </label>
      {canAskQwen() ? (
        <label className="voice-row">
          <span>
            <span className="setting-label">Load Qwen3 anyway</span>
            <span className="setting-note">
              {phone === "crashed"
                ? "The page was closed while Qwen3 was working last time, so this was switched off. You can try again."
                : "It needs gigabytes of memory and may close the page on a phone. If it does, this switches itself off. Replies wait until it is ready."}
            </span>
          </span>
          <input type="checkbox" checked={phone === "on"} onChange={(event) => setPhoneQwen(event.target.checked)} />
        </label>
      ) : null}
      <ModelDownloads />
      <CloudModel />
    </AppDialog>
  );
}

/** A model on its way to this device, as it arrives. Nothing when it isn't downloading. */
function Download<T extends LoadState>({ store, name }: { store: Store<T>; name: string }) {
  const { status, downloading, loaded, total } = useStore(store);
  if (status !== "loading" || !downloading || !total || loaded >= total) return null; // all here: the note below says what is next
  return (
    <label className="model-download">
      <span className="setting-note">
        Downloading {name} · {Math.floor((loaded / total) * 100)}% ({Math.round(loaded / 1e6)} of {Math.round(total / 1e6)} MB)
      </span>
      <progress max={total} value={loaded} />
    </label>
  );
}

/** What is downloading now, and, once it isn't, why SmolLM2 is still standing in for Qwen3. */
function ModelDownloads() {
  const writing = useStore(llm.state, () => MODELS[llm.size()].label);
  useStore(llm.state, () => llm.standIn());
  const standIn = useStore(llm.next, () => llm.standIn());
  const arriving = useStore(llm.next, (s) => s.status === "loading" && !!s.downloading && s.loaded < s.total);
  const failed = useStore(llm.next, (s) => s.status === "error");
  return (
    <>
      <Download store={llm.state} name={writing} />
      <Download store={llm.next} name={MODELS.qwen.label} />
      <Download store={listen.state} name="speech to text" />
      {standIn && !arriving ? (
        <div className="model-download">
          <span className="setting-note" role="status">
            {standIn}.
          </span>
          {failed ? (
            <button type="button" className="btn" onClick={() => setModelSize("qwen")}>
              Try again
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Optional: your own cloud model (Claude, ChatGPT, or any OpenAI-compatible service) writes the replies. */
function CloudModel() {
  const [cloud, setCloud] = useState<Cloud>(cloudSettings);
  const [saved, setSaved] = useState("");
  const set = (patch: Partial<Cloud>) => (setCloud((c) => ({ ...c, ...patch })), setSaved(""));
  const pick = (provider: Provider) =>
    set({ provider, model: provider === "anthropic" ? CLAUDE_MODELS[0] : "", base: provider === "openai" ? OPENAI_BASES[0].url : "", key: "" });
  const save = (event: FormEvent) => {
    event.preventDefault();
    saveCloud(cloud);
    setSaved(cloud.provider === "off" ? "Replies are written on this device." : `Replies are written by ${cloud.model}.`);
  };
  const id = useId();
  return (
    <form className="model-row cloud-form" onSubmit={save}>
      <span className="setting-label">Cloud model (optional)</span>
      <span className="setting-note">
        Bring your own: a model of yours writes the replies instead of SmolLM2. Your key stays in this browser and goes only to that provider. Everything else stays on this device, and if the cloud can&apos;t answer, SmolLM2 does.
      </span>
      <select className="field" aria-label="Provider" value={cloud.provider} onChange={(event) => pick(event.target.value as Provider)}>
        <option value="off">Off · on this device only</option>
        <option value="anthropic">Anthropic · Claude</option>
        <option value="openai">OpenAI-compatible · ChatGPT, Gemini, OpenRouter, Groq, Ollama</option>
      </select>
      {cloud.provider === "off" ? null : (
        <>
          {cloud.provider === "openai" ? (
            <>
              <input className="field" aria-label="Base URL" placeholder="Base URL" list={`${id}-bases`} value={cloud.base} onChange={(event) => set({ base: event.target.value })} required />
              <datalist id={`${id}-bases`}>
                {OPENAI_BASES.map((b) => (
                  <option key={b.url} value={b.url}>
                    {b.label}
                  </option>
                ))}
              </datalist>
            </>
          ) : null}
          <input className="field" aria-label="Model" placeholder={cloud.provider === "anthropic" ? "claude-opus-5-5" : "Model name, as the provider calls it"} list={`${id}-models`} value={cloud.model} onChange={(event) => set({ model: event.target.value })} required />
          <datalist id={`${id}-models`}>{cloud.provider === "anthropic" ? CLAUDE_MODELS.map((m) => <option key={m} value={m} />) : null}</datalist>
          <input
            className="field"
            type="password"
            autoComplete="off"
            aria-label="API key"
            placeholder={cloud.provider === "openai" ? "API key (none for Ollama)" : "API key"}
            value={cloud.key}
            onChange={(event) => set({ key: event.target.value })}
            required={cloud.provider === "anthropic"}
          />
        </>
      )}
      <div className="row">
        <button type="submit" className="btn btn-primary">
          Save
        </button>
        <span className="setting-note" role="status">
          {saved}
        </span>
      </div>
    </form>
  );
}
