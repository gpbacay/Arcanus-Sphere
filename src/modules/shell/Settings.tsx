"use client";

// Settings, a tab of the Artifacts while it is open (shared/sections.ts, SETTINGS). A page built into Arcanus, not a file:
// it takes passwords and keys. The categories stand down the left where the pane is wide and in a row above where it is
// not, a phone included (globals.css, .settings), and the open one's settings are rows in boxes.
// To add a category, append it to SECTIONS; to add a setting, a Group or a Toggle in its category.
import { Cpu, Info, LogOut, Settings as SettingsIcon, SlidersHorizontal, User, WifiOff, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentType, type FormEvent, type ReactNode } from "react";
import { account, GENDERS, passwordError, saveAccount, signOut, type Gender } from "@/modules/account";
import { deviceSpecs, type Specs } from "@/modules/device";
import { listen } from "@/modules/listen";
import { ahead } from "@/modules/vision";
import { canAskQwen, chosenModel, CLAUDE_MODELS, cloudModel, cloudSaved, cloudSettings, llm, llmEngine, MODELS, OPENAI_BASES, phoneQwen, runsQwen, saveCloud, setModelSize, setPhoneQwen, type Cloud, type ModelSize, type Provider } from "@/modules/llm";
import { appKept, useOnline } from "@/modules/offline";
import { voice } from "@/modules/voice";
import { graphNames, hideGraphNames } from "@/modules/workspace";
import { offlineMode, setOfflineMode, watchNet } from "@/shared/net";
import { openArtifact, SETTINGS } from "@/shared/pane";
import { loadingText, Store, useStore, type LoadState } from "@/shared/store";

type SectionId = "preferences" | "models" | "offline" | "account" | "about";
const SECTIONS: { id: SectionId; label: string; note: string; icon: LucideIcon; view: ComponentType }[] = [
  { id: "preferences", label: "Preferences", note: "How Arcanus sounds, and what it shows on this device.", icon: SlidersHorizontal, view: Preferences },
  { id: "models", label: "Models", note: "What writes the replies, and where it runs.", icon: Cpu, view: Models },
  { id: "offline", label: "Offline", note: "Using Arcanus without the internet.", icon: WifiOff, view: Offline },
  { id: "account", label: "Account", note: "Your name, your password and this device.", icon: User, view: Account },
  { id: "about", label: "About", note: "What Arcanus is, and what each part of it does.", icon: Info, view: About },
];

/** The category in view. It outlives the tab: Settings opens again where you left it. */
const at = new Store<{ id: SectionId }>({ id: "preferences" });

/** Open Settings in its tab, on a category or on the one last read. */
export function openSettings(id: SectionId = at.state.id) {
  at.set({ id });
  openArtifact(SETTINGS);
}

export const SETTINGS_PAGE = { id: SETTINGS, label: "Settings", icon: SettingsIcon, view: <SettingsPage /> };

function SettingsPage() {
  const open = useStore(at, (s) => SECTIONS.find((c) => c.id === s.id)!);
  const body = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => void body.current?.scrollTo({ top: 0 }), [open]); // void: Chrome's scrollTo gives a promise, which React would take for a cleanup
  return (
    <div className="settings">
      <div className="settings-room">
        <nav className="settings-nav" aria-label="Settings categories">
          {SECTIONS.map(({ id: key, label, icon: Icon }) => (
            <button key={key} type="button" className="side-item" aria-current={key === open.id ? "page" : undefined} onClick={() => at.set({ id: key })}>
              <Icon size={16} aria-hidden />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <section ref={body} className="settings-body" aria-labelledby={id}>
          <div className="settings-page">
            <div>
              <h2 id={id}>{open.label}</h2>
              <p>{open.note}</p>
            </div>
            <open.view />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Settings that belong together: a heading, and a box with a row for each. */
function Group({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="settings-group" aria-labelledby={title ? id : undefined}>
      {title ? <h3 id={id}>{title}</h3> : null}
      {note ? <p className="setting-note">{note}</p> : null}
      <div className="settings-box">{children}</div>
    </section>
  );
}

/** A setting that is on or off: the whole row is its switch. */
function Toggle({ title, note, on, set }: { title: string; note: string; on: boolean; set: (on: boolean) => void }) {
  const id = useId();
  return (
    <label className="settings-row voice-row">
      <span>
        <span id={id} className="setting-label">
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

/** The foot of a form: what came of the last save, and the button. */
function Save({ note, bad, label, disabled }: { note: string; bad?: boolean; label: string; disabled?: boolean }) {
  return (
    <div className="settings-save">
      <span className="setting-note" role={bad ? "alert" : "status"} data-bad={bad || undefined}>
        {note}
      </span>
      <button type="submit" className="btn btn-primary" disabled={disabled}>
        {label}
      </button>
    </div>
  );
}

// ------------------------------------------------------------------ preferences

function Preferences() {
  const speak = useStore(voice.state, (s) => !s.off);
  const hide = useStore(graphNames, (s) => s.hide);
  return (
    <Group>
      <Toggle title="Speak replies" note="Paradee reads each answer aloud." on={speak} set={(on) => voice.setEnabled(on)} />
      <Toggle title="Auto-hide file names" note="In the Graph Engine, a file's name shows only when you point at it, find it or open it. Folder names always show." on={hide} set={hideGraphNames} />
    </Group>
  );
}

// ------------------------------------------------------------------ models

const CHOICES: { size: ModelSize; note: string; weight: string }[] = [
  { size: "qwen", note: "Best answers. Runs on your graphics chip, and takes a minute or two to start.", weight: "570 MB" },
  { size: "small", note: "Starts fastest, with the simplest answers.", weight: "180 MB" },
  { size: "large", note: "Better answers than the 135M, but slow.", weight: "390 MB" },
];

function Models() {
  const chosen = useStore(chosenModel, (s) => s.size);
  const phone = useStore(phoneQwen, (s) => s.choice); // asked for on a phone, Qwen3 joins the choices
  const cloud = useStore(cloudSaved, cloudModel);
  // The one writing now, which Qwen3 takes over from once it is ready: either load ending can change it.
  useStore(llm.next, () => llm.size());
  const writer = useStore(llm.state, () => llm.size());
  const ready = cloud ? "Ready, in case the cloud can't answer" : writer === chosen ? "Writes the replies" : `Answers until ${MODELS[chosen].label} is ready`;
  return (
    <>
      <Group title="Language model" note={`It writes the replies on this device. A change takes effect from the next reply.${runsQwen() ? "" : " Qwen3 isn't offered here: it needs a recent graphics chip and a lot of memory."}`}>
        <div role="radiogroup" aria-label="Language model">
          {CHOICES.filter((c) => c.size !== "qwen" || runsQwen()).map(({ size, note, weight }) => (
            <div key={size} className="model" data-on={size === chosen || undefined}>
              <label className="settings-row">
                <input type="radio" name="language-model" checked={size === chosen} onChange={() => setModelSize(size)} />
                <span>
                  <span className="setting-label">{MODELS[size].label}</span>
                  <span className="setting-note">{note}</span>
                </span>
                <span className="model-weight">{weight}</span>
              </label>
              {size === writer ? <ModelState store={llm.state} ready={ready} retry={llmEngine.start} /> : size === chosen ? <ModelState store={llm.next} waits retry={() => setModelSize("qwen")} /> : null}
            </div>
          ))}
        </div>
        {canAskQwen() ? (
          <Toggle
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
        <OtherDownloads />
      </Group>
      <CloudModel />
    </>
  );
}

/** How a model in use is doing, under its name. `ready`: what it does once loaded. `waits`: it loads behind another. */
function ModelState({ store, ready, waits, retry }: { store: Store<LoadState>; ready?: string; waits?: boolean; retry: () => void }) {
  const state = useStore(store);
  if (state.status === "error")
    return (
      <div className="model-state" role="alert" data-bad>
        <span>It didn&apos;t load: {state.error}</span>
        <button type="button" className="btn" onClick={retry}>
          Try again
        </button>
      </div>
    );
  if (state.status === "loading") return <Loading state={state} />;
  const text = state.status === "ready" ? ready : waits ? "Waiting its turn" : "";
  return text ? (
    <div className="model-state" role="status" data-ready={state.status === "ready" || undefined}>
      {text}
    </div>
  ) : null;
}

/** A model on its way: from its server, with how much is here, or from this device into memory. */
function Loading({ state: { loaded, total, downloading }, name }: { state: LoadState; name?: string }) {
  const arriving = downloading && total > 0 && loaded < total;
  return (
    <label className="model-state">
      <span>{arriving ? `Downloading${name ? ` ${name}` : ""} · ${Math.floor((loaded / total) * 100)}% (${Math.round(loaded / 1e6)} of ${Math.round(total / 1e6)} MB)` : `Loading · ${loadingText({ loaded, total })}`}</span>
      {arriving ? <progress max={total} value={loaded} /> : null}
    </label>
  );
}

/** Speech to text, and what sees pictures, on their way to this device. Nothing once they are here. */
function OtherDownloads() {
  const coming = [
    { name: "speech to text", state: useStore(listen.state) },
    { name: "what sees pictures", state: useStore(ahead) },
  ];
  return coming.filter(({ state }) => state.status === "loading" && state.downloading && state.loaded < state.total).map(({ name, state }) => <Loading key={name} state={state} name={name} />);
}

/** Optional: your own cloud model (Claude, ChatGPT, or any OpenAI-compatible service) writes the replies. */
function CloudModel() {
  const writer = useStore(cloudSaved, cloudModel);
  const [saved, setSaved] = useState<Cloud>(cloudSettings);
  const [cloud, setCloud] = useState(saved);
  const set = (patch: Partial<Cloud>) => setCloud((c) => ({ ...c, ...patch }));
  // Back on the provider in use, it is as it was saved, its key included.
  const pick = (provider: Provider) =>
    setCloud(provider === saved.provider ? saved : { provider, model: provider === "anthropic" ? CLAUDE_MODELS[0] : "", base: provider === "openai" ? OPENAI_BASES[0].url : "", key: "" });
  const changed = JSON.stringify(cloud) !== JSON.stringify(saved);
  const off = cloud.provider === "off";
  const save = (event: FormEvent) => {
    event.preventDefault();
    saveCloud(cloud);
    const now = cloudSettings(); // as it was kept: trimmed
    setCloud(now);
    setSaved(now);
  };
  const id = useId();
  return (
    <Group
      title="Cloud model"
      note="Optional: a model of your own writes the replies instead. Your key stays in this browser and goes only to that provider. Everything else stays on this device, and if the cloud can't answer, the model above does."
    >
      <form onSubmit={save}>
        <label className="settings-row">
          <span className="setting-label">Provider</span>
          <select className="field" value={cloud.provider} onChange={(event) => pick(event.target.value as Provider)}>
            <option value="off">Off · on this device only</option>
            <option value="anthropic">Anthropic · Claude</option>
            <option value="openai">OpenAI-compatible · ChatGPT, Gemini, OpenRouter, Groq, Ollama</option>
          </select>
        </label>
        {off ? null : (
          <div className="settings-fields">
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
              <input className="field" placeholder={cloud.provider === "anthropic" ? CLAUDE_MODELS[0] : "As the provider names it"} list={`${id}-models`} value={cloud.model} onChange={(event) => set({ model: event.target.value })} required />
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
          </div>
        )}
        {changed ? (
          <Save note={off ? "Turning it off also removes your key from this browser." : ""} label={off ? "Turn off" : "Save"} />
        ) : writer ? (
          <div className="model-state" role="status" data-ready>
            Replies are written by {writer}
          </div>
        ) : null}
      </form>
    </Group>
  );
}

// ------------------------------------------------------------------ offline

/** Whether Arcanus may use the internet, and what this device holds for when there is none. */
function Offline() {
  const mode = useSyncExternalStore(watchNet, offlineMode, () => false);
  const online = useOnline();
  const app = useStore(appKept);
  const models: [string, LoadState][] = [
    ["Language model", useStore(llm.state)],
    ["Voice", useStore(voice.state)],
    ["Speech to text", useStore(listen.state)],
    ["Seeing pictures", useStore(ahead)],
  ];
  const [space, setSpace] = useState("Reading…");
  const settled = models.map(([, state]) => state.status).join();
  useEffect(() => {
    let live = true;
    const read = async () => {
      const { usage = 0 } = (await navigator.storage?.estimate?.()) ?? {};
      const persisted = await navigator.storage?.persisted?.();
      return `${usage >= 1e9 ? `${(usage / 1e9).toFixed(1)} GB` : `${Math.round(usage / 1e6)} MB`} · ${persisted ? "kept until you clear this site's data" : "the browser may clear it if the disk fills up"}`;
    };
    read().then((text) => live && setSpace(text), () => live && setSpace("The browser doesn't say"));
    return () => void (live = false);
  }, [app.have, settled]);
  const waits = online ? "" : mode ? " · turn Offline mode off once to download it" : " · connect once to download it";
  const said = (state: LoadState) =>
    state.off
      ? "Off"
      : state.status === "ready"
        ? "On this device"
        : state.status === "loading"
          ? state.downloading
            ? `Downloading${state.total ? ` · ${Math.floor((state.loaded / state.total) * 100)}%` : ""}`
            : "Loading"
          : state.status === "error"
            ? `Didn't load${waits}`
            : `Not here yet · waiting its turn${waits}`;
  const itself =
    app.off === "dev"
      ? "Kept only by the built app (npm run build, then npm start)"
      : app.off
        ? "This browser can't keep it"
        : !app.total
          ? "Checking…"
          : app.have === app.total
            ? "On this device · opens with no network"
            : `Saving · ${app.have} of ${app.total} files${online ? "" : " · connect to finish"}`;
  return (
    <>
      <Group>
        <Toggle
          title="Offline mode"
          note="Arcanus stays off the internet, even when there is a network: no web pages, map downloads, cloud model, MCP servers or GitHub. Web pages open in the search engine close."
          on={mode}
          set={setOfflineMode}
        />
      </Group>
      <Group title="On this device" note="With all of these here, Arcanus opens and answers with no internet at all.">
        <Facts rows={[["Arcanus", itself], ...models.map(([name, state]): Row => [name, said(state)]), ["Space used", space]]} />
      </Group>
    </>
  );
}

// ------------------------------------------------------------------ account

/** Who is signed in: the name Arcanus greets, the password, and the device this account lives on. */
function Account() {
  const user = useStore(account, (s) => s.user);
  return (
    <>
      <Group>
        <div className="settings-row">
          <span>
            <span className="setting-label">Signed in as {user?.username}</span>
            <span className="setting-note">This account&apos;s conversations, memory, skills and files are its own, and stay in this browser.</span>
          </span>
          <button type="button" className="btn" onClick={signOut}>
            <LogOut size={16} aria-hidden />
            Sign out
          </button>
        </div>
      </Group>
      <Profile />
      <Password />
      <DeviceDetails />
    </>
  );
}

/** Saving a form of the account: what came of it, and whether it is still at it. `save` says if it was kept. */
function useSave() {
  const [note, setNote] = useState<{ text: string; bad?: boolean }>({ text: "" });
  const [pending, setPending] = useState(false);
  async function save(body: Parameters<typeof saveAccount>[0], done: string) {
    setPending(true);
    const error = await saveAccount(body).catch(() => "This browser could not save the change.");
    setPending(false);
    setNote(error ? { text: error, bad: true } : { text: done });
    return !error;
  }
  return { note, setNote, pending, save };
}

function Profile() {
  const user = useStore(account, (s) => s.user);
  const [name, setName] = useState(user?.name ?? "");
  const [gender, setGender] = useState<Gender>(user?.gender ?? "");
  const { note, setNote, pending, save } = useSave();
  const changed = name.trim() !== user?.name || gender !== user?.gender;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save({ name, gender }, "Saved.");
  };
  return (
    <Group title="Profile">
      <form onSubmit={submit} onChange={() => setNote({ text: "" })}>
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
        <Save note={note.text} bad={note.bad} label="Save" disabled={pending || !changed} />
      </form>
    </Group>
  );
}

function Password() {
  const user = useStore(account, (s) => s.user);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const { note, setNote, pending, save } = useSave();
  async function submit(event: FormEvent) {
    event.preventDefault();
    const bad = passwordError(next);
    if (bad) return setNote({ text: bad, bad: true });
    if (!(await save({ name: user?.name ?? "", current, next }, "Changed. The new password works from now on."))) return;
    setCurrent("");
    setNext("");
  }
  return (
    <Group title="Password">
      <form onSubmit={submit} onChange={() => setNote({ text: "" })}>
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
        <Save note={note.text} bad={note.bad} label="Change password" disabled={pending || !current || !next} />
      </form>
    </Group>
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
    <Group title="This device" note={found && !found.full ? "Arcanus's device service isn't running, so this is only what the browser says." : "This account is kept on this device."}>
      <Facts rows={found?.rows ?? [["Device", "Reading…"]]} busy={!found} />
    </Group>
  );
}

function Facts({ rows, busy }: { rows: Row[]; busy?: boolean }) {
  return (
    <dl className="settings-facts" aria-busy={busy}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ------------------------------------------------------------------ about

const PARTS: Row[] = [
  ["Decides", "Hippocampus, with the built-in ARC 1 model, works out what each message needs."],
  ["Writes", "Qwen3 or SmolLM2, on this device, unless you choose a cloud model."],
  ["Sees", "SmolVLM2 looks at the pictures and videos you attach and says what is in them, and RF-DETR finds, counts and outlines things in them. Both on this device: a picture never leaves it, even with a cloud model."],
  ["Speaks", "Paradee, on this device. The sphere moves with that audio."],
  ["Body", "The sphere, one of its artifacts: a page Arcanus can read, edit and run like the others."],
  ["Thinks", "The Graph Engine shows your files as a 3D graph with its thoughts round them, and the Graph of Thought beside it lists them, live. With the chat open, you can talk to it there."],
  ["Files", "Arcanus keeps its own in .arcanus/: instructions, skills, memory and artifacts."],
  ["Web", "Read when you browse, ask it to look something up, or ask a fact that isn't in your books. It says an answer from the web only when independent sites agree on it, and otherwise says it doesn't know."],
  ["Privacy", "Messages stay on this device, unless a cloud model writes the replies. Models download once and are kept."],
];

function About() {
  return (
    <Group note="Arcanus is a local assistant created by Gianne Bacay. It answers in this browser, speaks the reply, and the sphere moves with the voice.">
      <Facts rows={PARTS} />
    </Group>
  );
}
