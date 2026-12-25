"use client";

// The language model (SmolLM2 or Qwen3) runs in its own Web Worker (llm.worker.ts). This is the main-thread side: load state, streaming, stop,
// and a cache of finished replies.
import { Lru } from "@/shared/lru";
import { afterGpu } from "@/shared/boot";
import { Store, IDLE, loadingText, startWorker, type Engine, type LoadState } from "@/shared/store";
import { cloudOn, cloudSettings, cloudWrite } from "./cloud";

export type Turn = { role: "system" | "user" | "assistant"; content: string };
/** `prompted`: the prompt's length in tokens; `reused`: how many of them came from the last reply's KV cache. */
export type Written = { text: string; /** The model on this device that wrote it. */ local?: ModelSize; tokens: number; firstMs: number; perSecond: number; prompted?: number; reused?: number; cached?: boolean; /** The cloud model that wrote it. */ cloud?: string; /** Why the cloud model didn't, so SmolLM2 did. */ fellBack?: string; /** Why SmolLM2 wrote though Qwen3 is chosen. */ standIn?: string };
type Pending = { onToken: (text: string) => void; resolve: (r: Written) => void; reject: (e: Error) => void };

// The two sizes of SmolLM2. Scored by `npm run eval` on the same 26 messages: 135M passed 19 and 360M passed 24,
// the difference being the user's own files (ARCANUS.md, a book's passage) and follow-up questions, which 135M
// gets wrong. In the browser on the dev laptop (i5-1240P) 135M wrote about 5 tokens a second and 360M 1.3, and 360M
// is twice the download. Qwen3-0.6B passed 26 of 27, and on the dev laptop's Intel iGPU (WebGPU) writes about as fast
// as 135M (first word 1-5 s, 4-6 tok/s), so it is the default wherever there is WebGPU. Its cost: it boots in
// 1.5-2 min against ~17 s, and a first visit downloads ~570 MB. Without WebGPU, 135M. So that wait is never the user's,
// 135M answers from ~17 s while Qwen3 gets ready behind it, and Qwen3 takes over between two replies (Llm.upgrade).
export const MODELS = {
  small: { id: "HuggingFaceTB/SmolLM2-135M-Instruct", label: "SmolLM2-135M", detail: "135M Q4 · on the CPU (~180 MB)" },
  large: { id: "HuggingFaceTB/SmolLM2-360M-Instruct", label: "SmolLM2-360M", detail: "360M Q4 · on the CPU (~390 MB)" },
  qwen: { id: "onnx-community/Qwen3-0.6B-ONNX", label: "Qwen3-0.6B", detail: "0.6B Q4F16 · on the GPU (~570 MB)" },
};
export type ModelSize = keyof typeof MODELS;
const MODEL_KEY = "arcanus_model_v1";
const CHOSE_ANOTHER = new Error("Another model was chosen");
const STOPPED = new Error("Stopped before it was written");

const PHONE_KEY = "arcanus_qwen_phone_v1"; // "on": Qwen3 asked for on a phone · "crashed": it ended the page
const TRYING_KEY = "arcanus_qwen_trying"; // there while a phone works with Qwen3: still there next visit, the page was ended
const SETTLE = 60_000; // ms Qwen3 stays on trial after a load or a reply: what loads beside it can still end the page

const hasGpu = () => typeof navigator !== "undefined" && "gpu" in navigator;

/** A phone or a tablet. */
const onPhone = () =>
  typeof navigator !== "undefined" &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent ?? "") ||
    // A phone asking for the desktop site, or an iPad: they name themselves a computer, but are only ever touched.
    Boolean(globalThis.matchMedia?.("(pointer: coarse) and (hover: none)").matches));

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked, or no browser yet
  }
};

// The last visit was ended while Qwen3 was at work: it is switched off, or the page would go down on every visit.
if (read(TRYING_KEY)) {
  localStorage.removeItem(TRYING_KEY);
  localStorage.setItem(PHONE_KEY, "crashed");
}

/** Whether a phone has asked for Qwen3 anyway, as a store for Settings. */
export const phoneQwen = new Store<{ choice: "off" | "on" | "crashed" }>({ choice: (read(PHONE_KEY) as "on" | "crashed" | null) ?? "off" });

/** This is a phone with WebGPU, where Qwen3 is only loaded when asked for. */
export const canAskQwen = () => hasGpu() && onPhone();

/** Qwen3 can run here: WebGPU, and a computer. Loading it takes gigabytes, and a phone's browser may end a tab that
 *  asks for that, so there it runs only when asked for. */
export const runsQwen = () => hasGpu() && (!onPhone() || phoneQwen.state.choice === "on");

// A page closed or put aside is not a crash: the mark goes with it, and comes back if the work is still on.
let atWork = 0;
const mark = () => {
  if (atWork && globalThis.document?.visibilityState !== "hidden") localStorage.setItem(TRYING_KEY, "1");
  else localStorage.removeItem(TRYING_KEY);
};
globalThis.document?.addEventListener("visibilitychange", mark);
globalThis.addEventListener?.("pagehide", () => localStorage.removeItem(TRYING_KEY));

/** Run a load or a reply of `size`, marked while a phone does it with Qwen3. */
function onTrial<T>(size: ModelSize, task: Promise<T>): Promise<T> {
  if (size !== "qwen" || !onPhone()) return task;
  atWork++;
  mark();
  const over = () => void setTimeout(() => (atWork--, mark()), SETTLE);
  task.then(over, over);
  return task;
}

/** "Load Qwen3 anyway" in Settings. */
export function setPhoneQwen(on: boolean) {
  const was = modelSize();
  localStorage.setItem(PHONE_KEY, on ? "on" : "off");
  if (!on) localStorage.removeItem(TRYING_KEY);
  phoneQwen.set({ choice: on ? "on" : "off" });
  llm.use(on ? "qwen" : "small", was);
}

/** The model chosen in Settings, a choice for this device like the voice; Qwen3 unless another was chosen. */
export function modelSize(): ModelSize {
  let chosen: string | null = null;
  try {
    chosen = localStorage.getItem(MODEL_KEY);
  } catch {
    // storage blocked, or no browser yet: the default
  }
  if (chosen === "small" || chosen === "large") return chosen;
  return runsQwen() ? "qwen" : "small";
}

/** The model chosen, as a store, so the composer's picker and Settings show a change at once. */
export const chosenModel = new Store<{ size: ModelSize }>({ size: modelSize() });

/** Choose the model that writes replies, now, without reloading (Llm.use). ARC 1 is built in and is not one of them. */
export const setModelSize = (size: ModelSize) => llm.use(size);

type Options = {
  maxNewTokens?: number;
  fresh?: boolean;
  sample?: boolean;
  prefix?: string;
  /** Qwen3 thinks before it answers (llm.worker.ts). */
  reason?: boolean;
  /** Only a cloud model writes this: it is too long, or too hard, for the one on this device. It rejects when that fails. */
  cloudOnly?: boolean;
  /** Aborting it stops this reply alone: one still waiting its turn is never started. */
  signal?: AbortSignal;
};

class Llm {
  state = new Store<LoadState>(IDLE);
  private worker: Promise<Worker> | null = null;
  /** Ends `worker` at once, loaded or not: a load let go would go on downloading, over the new one's progress. */
  private drop = () => {};
  private pending = new Map<number, Pending>();
  private seq = 0;
  /** Replies the model on this device is writing or has waiting. */
  private jobs = 0;
  // Decoding is greedy (do_sample: false), so the same prompt always writes the same reply. A text prompt seen before
  // (a retry, an edit resent unchanged) is answered from here at once instead of running the model again.
  private replies = new Lru<string, Written>(32);
  // The worker writes one thing at a time: a reply asked for while the boot greeting is written waits for it.
  private turn: Promise<unknown> = Promise.resolve();
  private upgraded = false;
  private upgrading = false;
  /** The model in `worker`. */
  private running: ModelSize | null = null;
  /** Qwen3's own load, behind SmolLM2: its progress, or why it failed. */
  next = new Store<LoadState>(IDLE);

  /** The model writing replies now: the one chosen, except that SmolLM2-135M writes for Qwen3 until Qwen3 is ready.
   *  Not on a phone: two models at once is memory it doesn't have, so there Qwen3 loads alone and replies wait. */
  size(): ModelSize {
    const chosen = modelSize();
    return chosen === "qwen" && !this.upgraded && !onPhone() ? "small" : chosen;
  }

  /** Why SmolLM2-135M is writing though Qwen3 is chosen; "" when the chosen model writes. */
  standIn(): string {
    if (!this.worker || this.size() === modelSize()) return "";
    const { status, error } = this.next.state;
    if (status === "error") return `${MODELS.qwen.label} didn't load (${error}). Pick it again to retry`;
    return `${MODELS.qwen.label} is loading · ${status === "loading" ? loadingText(this.next.state) : "waiting its turn"}`;
  }

  private spawn(size: ModelSize, state: Store<LoadState>, made?: (worker: Worker) => void) {
    const make = () => {
      const worker = new Worker(new URL("./llm.worker.ts", import.meta.url), { type: "module", name: MODELS[size].id });
      made?.(worker);
      return worker;
    };
    return startWorker(state, make, (data) => {
      const job = this.pending.get(data.id as number);
      if (!job) return;
      if (data.type === "token") job.onToken(data.text as string);
      else if (data.type === "done") job.resolve(data as never);
      else if (data.type === "error") job.reject(new Error(String(data.message)));
      if (data.type !== "token") this.pending.delete(data.id as number);
    });
  }

  start() {
    // Its own worker, started with the sphere, not after it. The render loop never waits on this download.
    if (!this.worker) {
      const size = this.size();
      const worker = (this.worker = new Promise<Worker>((resolve, reject) => {
        let made: Worker | undefined;
        this.drop = () => {
          made?.terminate();
          reject(CHOSE_ANOTHER);
        };
        onTrial(size, this.spawn(size, this.state, (w) => (made = w))).then(resolve, reject);
      }));
      this.running = size;
      worker.catch(() => this.worker === worker && (this.worker = null));
      if (size !== modelSize()) worker.then(() => this.upgrade(), () => undefined);
    }
    return this.worker;
  }

  /** Load Qwen3 in a worker of its own while SmolLM2 answers, then hand it the next reply. */
  private upgrade() {
    if (this.upgrading) return;
    this.upgrading = true;
    // Let go if another model is the choice by the time it has loaded.
    const unwanted = (qwen: Worker) => {
      if (modelSize() === "qwen") return false;
      this.upgrading = false;
      qwen.terminate();
      return true;
    };
    // Behind Moonshine and Smart Turn (afterGpu): the voice is ready first, and two GPU compiles at once kill the tab.
    afterGpu(() => this.spawn("qwen", this.next)).then(
      (qwen) => {
        // In the line of replies, so the one being written finishes on SmolLM2 and the next is Qwen3's.
        // ponytail: a Qwen3 chosen away from mid-download still finishes loading before it is let go.
        if (unwanted(qwen)) return;
        this.turn = this.turn.then(() => {
          if (unwanted(qwen)) return;
          this.upgrading = false;
          this.drop(); // SmolLM2: its memory back
          this.drop = () => qwen.terminate();
          this.worker = Promise.resolve(qwen);
          this.upgraded = true;
          this.running = "qwen";
          this.replies.clear(); // SmolLM2's words, not Qwen3's
          this.state.set({ status: "ready", device: "webgpu" });
        });
      },
      (err: unknown) => {
        console.warn("Qwen3 didn't load; SmolLM2 keeps writing.", err);
        this.upgrading = false; // picking it again tries again
      },
    );
  }

  /**
   * Write with another model from the next reply on, without reloading. The reply being written finishes on the old
   * one (the switch waits its turn in the line). Qwen3 is handed over as at boot: SmolLM2-135M writes until it is ready.
   */
  use(size: ModelSize, was = modelSize()) {
    // Picking Qwen3 again after it failed to load is a retry.
    if (size === was && this.next.state.status !== "error") return;
    localStorage.setItem(MODEL_KEY, size);
    chosenModel.set({ size });
    this.upgraded = false;
    if (this.next.state.status === "error") this.next.set({ ...IDLE, error: undefined });
    if (!this.worker) {
      // Not started yet: start() loads the one chosen. The last one didn't load: this one does now, or its error would stay.
      if (this.state.state.status === "error") void this.start().catch(() => undefined);
      return;
    }
    this.turn = this.turn.then(() => {
      this.replies.clear(); // another model's words
      if (this.running !== this.size()) {
        this.drop();
        this.worker = null;
        void this.start().catch(() => undefined);
      } else if (this.size() !== modelSize()) this.upgrade(); // SmolLM2-135M already writes: Qwen3 loads behind it
    });
  }

  /** Whether the model on this device is busy, so the next reply waits for it: one worker writes one at a time. */
  get occupied() {
    return this.jobs > 0;
  }

  /** Write a reply, streaming each piece to `onToken`. Rejects when the model can't load: callers degrade from there. */
  async generate(
    turns: Turn[],
    onToken: (text: string) => void,
    opts?: Options,
  ): Promise<Written> {
    // A cloud model of your own, when one is chosen (cloud.ts). It failing before a word: SmolLM2 writes instead.
    let fellBack: string | undefined;
    if (cloudOn()) {
      const abort = new AbortController();
      const halt = () => abort.abort();
      opts?.signal?.addEventListener("abort", halt);
      if (opts?.signal?.aborted) halt();
      let wrote = false;
      try {
        return await cloudWrite(turns, (piece) => ((wrote = true), onToken(piece)), { signal: abort.signal, short: opts?.maxNewTokens !== undefined });
      } catch (err) {
        fellBack = `${cloudSettings().model}: ${err instanceof Error ? err.message : String(err)}`;
        if (wrote || opts?.cloudOnly) throw err; // half a reply is out: SmolLM2 starting over would say it twice
      } finally {
        opts?.signal?.removeEventListener("abort", halt);
      }
    }
    const local = await this.writeHere(turns, onToken, opts);
    return fellBack ? { ...local, fellBack } : local;
  }

  private async writeHere(turns: Turn[], onToken: (text: string) => void, opts?: Options): Promise<Written> {
    const key = opts?.fresh || opts?.sample || opts?.reason ? null : JSON.stringify(turns);
    const hit = key ? this.replies.get(key) : undefined;
    if (hit) {
      onToken(hit.text);
      return { ...hit, cached: true };
    }
    // Another model picked while this one loads: the reply waits for that one, in the line below.
    await this.start().catch((err: unknown) => {
      if (err !== CHOSE_ANOTHER) throw err;
    });
    const signal = opts?.signal;
    this.jobs++;
    const job = this.turn.then(async () => {
      if (signal?.aborted) throw STOPPED; // stopped while it waited its turn
      // Read here, in the line, not before it: Qwen3 may have taken over from SmolLM2 meanwhile.
      const local = this.size();
      const standIn = this.standIn();
      const worker = await this.start();
      if (signal?.aborted) throw STOPPED;
      // The worker writes one thing at a time, so its "stop" is this reply's: listened for only while it is written.
      const halt = () => worker.postMessage({ type: "stop" });
      try {
        const written = await onTrial(local, new Promise<Written>((resolve, reject) => {
          const id = ++this.seq;
          this.pending.set(id, { onToken, resolve, reject });
          worker.postMessage({ type: "generate", id, turns, maxNewTokens: opts?.maxNewTokens, sample: opts?.sample, prefix: opts?.prefix, reason: opts?.reason });
          signal?.addEventListener("abort", halt);
        }));
        return { ...written, local, standIn };
      } finally {
        signal?.removeEventListener("abort", halt);
      }
    });
    this.turn = job.catch(() => undefined);
    const written = await job.finally(() => this.jobs--);
    // A stopped reply is cut short: keep only replies that ran to the end.
    if (key && !signal?.aborted && written.text) this.replies.set(key, written);
    return written;
  }
}

export const llm = new Llm();

/** The model that writes replies now: the cloud model chosen in Settings, or the one on this device. */
export const writerLabel = () => (cloudOn() ? cloudSettings().model : MODELS[llm.size()].label);

export const llmEngine: Engine = {
  get name() {
    return MODELS[llm.size()].label;
  },
  get detail() {
    return [MODELS[llm.size()].detail, llm.standIn()].filter(Boolean).join(" · ");
  },
  state: llm.state,
  start: () => void llm.start().catch(() => undefined),
};
