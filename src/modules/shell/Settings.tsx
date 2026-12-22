"use client";

// Settings, a page over the workbench in the manner of Lendbook's: the categories down the left, the open one on the
// right, each setting a card. A phone lists the categories first and opens one at a time (globals.css, .settings). It is
// a full-window dialog rather than a route, so the models loaded behind it stay loaded.
// To add a category, append it to SECTIONS; to add a setting, a Card or a Toggle in its category.
import { ArrowLeft, Bot, ChevronRight, Cloud as CloudIcon, Cpu, Info, KeyRound, LogOut, MonitorSmartphone, SlidersHorizontal, User, Volume2, Waypoints, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentType, type FormEvent, type ReactNode } from "react";
import { account, GENDERS, passwordError, saveAccount, signOut, type Gender } from "@/modules/account";
import { deviceSpecs, type Specs } from "@/modules/device";
import { listen } from "@/modules/listen";
import { canAskQwen, chosenModel, CLAUDE_MODELS, cloudSettings, llm, MODELS, OPENAI_BASES, phoneQwen, runsQwen, saveCloud, setModelSize, setPhoneQwen, type Cloud, type ModelSize, type Provider } from "@/modules/llm";
import { voice } from "@/modules/voice";
import { graphNames, hideGraphNames } from "@/modules/workspace";
import { useStore, type LoadState, type Store } from "@/shared/store";
import { Logo } from "@/shared/ui/logo";

export type SectionId = "preferences" | "models" | "account" | "about";
const SECTIONS: { id: SectionId; label: string; note: string; icon: LucideIcon; view: ComponentType }[] = [
  { id: "preferences", label: "Preferences", note: "How Arcanus sounds, and what it shows on this device.", icon: SlidersHorizontal, view: Preferences },
  { id: "models", label: "Models", note: "What writes the replies, and where it runs.", icon: Cpu, view: Models },
  { id: "account", label: "Account", note: "Your name, your password and this device.", icon: User, view: Account },
  { id: "about", label: "About", note: "What Arcanus is, and what each part of it does.", icon: Info, view: About },
];

/** `section`: the category to open on. None: the first, or on a phone the list of them. */
export function Settings({ section, onClose }: { section?: SectionId; onClose: () => void }) {
  const [at, setAt] = useState<SectionId | null>(section ?? null);
  const dialog = useRef<HTMLDialogElement>(null);
  const nav = useRef<HTMLElement>(null);
  const body = useRef<HTMLElement>(null);
  const id = useId();
  const open = SECTIONS.find((s) => s.id === at) ?? SECTIONS[0];

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  // On a phone the list and the category take each other's place: the focus follows, or it would be lost with the one hidden.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
    if (at && !nav.current?.offsetParent) body.current?.focus();
    else if (!at) nav.current?.querySelector("button")?.focus();
  }, [at]);

  return (
    <dialog ref={dialog} className="settings" aria-labelledby={`${id}-title`} data-menu={at ? undefined : true} onClose={onClose}>
      <header className="settings-bar">
        <button type="button" className="icon-btn settings-back" aria-label="Back to the categories" onClick={() => setAt(null)}>
          <ArrowLeft size={18} aria-hidden />
        </button>
        <span className="settings-mark">
          <Logo size={20} />
        </span>
        <h1 id={`${id}-title`}>Settings</h1>
        <button type="button" className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden />
        </button>
      </header>
      <nav ref={nav} className="settings-nav" aria-label="Settings categories">
        <ul>
          {SECTIONS.map(({ id: key, label, icon: Icon }) => (
            <li key={key}>
              <button type="button" className="side-item" aria-current={key === open.id ? "page" : undefined} onClick={() => setAt(key)}>
                <Icon size={18} aria-hidden />
                <span>{label}</span>
                <ChevronRight size={16} className="settings-more" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="side-item" data-danger onClick={signOut}>
          <LogOut size={18} aria-hidden />
          <span>Sign out</span>
        </button>
      </nav>
      <section ref={body} className="settings-body" aria-labelledby={`${id}-section`} tabIndex={-1}>
        <div className="settings-page">
          <div>
            <h2 id={`${id}-section`}>{open.label}</h2>
            <p>{open.note}</p>
          </div>
          <open.view />
        </div>
      </section>
    </dialog>
  );
}

function Card({ icon: Icon, title, note, children }: { icon: LucideIcon; title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <section className="settings-card">
      <div>
        <h3 className="settings-title">
          <Icon size={16} aria-hidden />
          {title}
        </h3>
        {note ? <p className="setting-note">{note}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** A setting that is on or off: the whole card is its switch. */
function Toggle({ icon: Icon, title, note, on, set }: { icon: LucideIcon; title: string; note: string; on: boolean; set: (on: boolean) => void }) {
  const id = useId();
  return (
    <label className="settings-card voice-row">
      <span>
        <span id={id} className="settings-title">
          <Icon size={16} aria-hidden />
          {title}
        </span>
        <span id={`${id}-note`} className="setting-note">
          {note}
        </span>
      </span>
      <input type="checkbox" role="switch" aria-labelledby={id} aria-describedby={`${id}-note`} checked={on} onChange={(event) => set(event.target.checked)} />
    </label>
  );
}

// ------------------------------------------------------------------ preferences

function Preferences() {
  const speak = useStore(voice.state, (s) => !s.off);
  const hide = useStore(graphNames, (s) => s.hide);
  return (
    <>
      <Toggle icon={Volume2} title="Speak replies" note="Paradee reads each answer aloud." on={speak} set={(on) => voice.setEnabled(on)} />
      <Toggle
        icon={Waypoints}
        title="Auto-hide file names"
        note="In the Graph Engine, a file's name shows only when you point at it, find it or open it. Folder names always show."
        on={hide}
        set={hideGraphNames}
      />
    </>
  );
}

// ------------------------------------------------------------------ models

const CHOICES: { size: ModelSize; note: string; weight: string }[] = [
  { size: "qwen", note: "Best answers, on your graphics chip", weight: "570 MB" },
  { size: "small", note: "Starts fastest", weight: "180 MB" },
  { size: "large", note: "Better answers, but slow", weight: "390 MB" },
];

function Models() {
  const model = useStore(chosenModel, (s) => s.size);
  const phone = useStore(phoneQwen, (s) => s.choice); // asked for on a phone, Qwen3 joins the choices
  return (
    <>
      <Card
        icon={Bot}
        title="Language model"
        note={
          <>
            {runsQwen()
              ? "Qwen3 follows your instructions, your books and the conversation far better. It takes a minute or two to start, so SmolLM2-135M answers until it is ready."
              : "SmolLM2 runs on this device. Qwen3 needs a recent graphics chip and a lot of memory."}{" "}
            A change takes effect from the next reply. ARC 1, which decides what each message needs, is built in.
          </>
        }
      >
        <div className="choices" role="radiogroup" aria-label="Language model">
          {CHOICES.filter((c) => c.size !== "qwen" || runsQwen()).map(({ size, note, weight }) => (
            <label key={size} className="choice">
              <input type="radio" name="language-model" checked={model === size} onChange={() => setModelSize(size)} />
              <span>
                <span className="setting-label">{MODELS[size].label}</span>
                <span className="setting-note">{note}</span>
                <span className="setting-note">{weight}</span>
              </span>
            </label>
          ))}
        </div>
        <ModelDownloads />
      </Card>
      {canAskQwen() ? (
        <Toggle
          icon={Cpu}
          title="Load Qwen3 anyway"
          note={
            phone === "crashed"
              ? "The page was closed while Qwen3 was working last time, so this was switched off. You can try again."
              : "It needs gigabytes of memory and may close the page on a phone. If it does, this switches itself off. Replies wait until it is ready."
          }
          on={phone === "on"}
          set={setPhoneQwen}
        />
      ) : null}
      <CloudModel />
    </>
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
    <Card
      icon={CloudIcon}
      title="Cloud model (optional)"
      note={
        <>
          Bring your own: a model of yours writes the replies instead of SmolLM2. Your key stays in this browser and goes only to that provider. Everything else stays on this device, and if the cloud can&apos;t answer, SmolLM2 does.
        </>
      }
    >
      <form className="settings-fields" onSubmit={save}>
        <label data-wide>
          <span className="setting-label">Provider</span>
          <select className="field" value={cloud.provider} onChange={(event) => pick(event.target.value as Provider)}>
            <option value="off">Off · on this device only</option>
            <option value="anthropic">Anthropic · Claude</option>
            <option value="openai">OpenAI-compatible · ChatGPT, Gemini, OpenRouter, Groq, Ollama</option>
          </select>
        </label>
        {cloud.provider === "off" ? null : (
          <>
            {cloud.provider === "openai" ? (
              <label data-wide>
                <span className="setting-label">Base URL</span>
                <input className="field" list={`${id}-bases`} value={cloud.base} onChange={(event) => set({ base: event.target.value })} required />
                <datalist id={`${id}-bases`}>
                  {OPENAI_BASES.map((b) => (
                    <option key={b.url} value={b.url}>
                      {b.label}
                    </option>
                  ))}
                </datalist>
              </label>
            ) : null}
            <label>
              <span className="setting-label">Model</span>
              <input className="field" placeholder={cloud.provider === "anthropic" ? "claude-opus-5-5" : "As the provider names it"} list={`${id}-models`} value={cloud.model} onChange={(event) => set({ model: event.target.value })} required />
              <datalist id={`${id}-models`}>{cloud.provider === "anthropic" ? CLAUDE_MODELS.map((m) => <option key={m} value={m} />) : null}</datalist>
            </label>
            <label>
              <span className="setting-label">API key</span>
              <input
                className="field"
                type="password"
                autoComplete="off"
                placeholder={cloud.provider === "openai" ? "None for Ollama" : undefined}
                value={cloud.key}
                onChange={(event) => set({ key: event.target.value })}
                required={cloud.provider === "anthropic"}
              />
            </label>
          </>
        )}
        <div className="settings-save">
          <span className="setting-note" role="status">
            {saved}
          </span>
          <button type="submit" className="btn btn-primary">
            Save
          </button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ account

/** Who is signed in: the name Arcanus greets, the password, and the device this account lives on. */
function Account() {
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
    <>
      <form className="settings-form" onSubmit={save}>
        <Card
          icon={User}
          title="Profile"
          note={
            <>
              Signed in as <strong>{user?.username}</strong>. This account&apos;s conversations, memory, skills and files are its own, and stay in this browser.
            </>
          }
        >
          <div className="settings-fields">
            <label>
              <span className="setting-label">Name</span>
              <input className="field" value={name} maxLength={60} autoComplete="name" onChange={(e) => setName(e.target.value)} />
              <span className="setting-note">Arcanus greets you by its first word.</span>
            </label>
            <label>
              <span className="setting-label">Gender</span>
              <select className="field" value={gender || "unsaid"} autoComplete="sex" onChange={(e) => setGender(e.target.value === "unsaid" ? "" : (e.target.value as Gender))}>
                {GENDERS.map((g) => (
                  <option key={g.label} value={g.value || "unsaid"}>
                    {g.label}
                  </option>
                ))}
              </select>
              <span className="setting-note">Arcanus calls you Sir or Ma&apos;am. Prefer not to say and it uses neither.</span>
            </label>
          </div>
        </Card>
        <Card icon={KeyRound} title="Password" note="Leave both empty to keep the one you have.">
          <div className="settings-fields">
            <label>
              <span className="setting-label">Current password</span>
              <input className="field" type="password" value={current} autoComplete="current-password" onChange={(e) => setCurrent(e.target.value)} />
            </label>
            <label>
              <span className="setting-label">New password</span>
              <input className="field" type="password" value={next} autoComplete="new-password" onChange={(e) => setNext(e.target.value)} />
            </label>
          </div>
        </Card>
        <div className="settings-save">
          <span className="setting-note" role={note?.bad ? "alert" : "status"} data-bad={note?.bad || undefined}>
            {note?.text}
          </span>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            Save changes
          </button>
        </div>
      </form>
      <DeviceDetails />
    </>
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
    <Card icon={MonitorSmartphone} title="This device" note={found && !found.full ? "Arcanus's device service isn't running, so this is only what the browser says." : "This account is kept on this device."}>
      <dl className="settings-facts" aria-busy={!found}>
        {(found?.rows ?? [["Device", "Reading…"]]).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

// ------------------------------------------------------------------ about

function About() {
  return (
    <Card icon={Info} title="Arcanus" note="Arcanus is a local assistant created by Gianne Bacay. It answers in this browser, speaks the reply, and the sphere moves with the voice.">
      <ul className="settings-list">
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
    </Card>
  );
}
