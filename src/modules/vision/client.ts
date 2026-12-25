"use client";

// The page's side of the two models that see (models.ts). Each has a worker of its own, started by the first picture that
// needs it and let go a few minutes after the last, so a chat without pictures costs no memory. Their files are put on the
// device ahead of that (prepare), for use with no network.
import { isKept } from "@/shared/model-store";
import { online } from "@/shared/net";
import { IDLE, loadingText, startWorker, Store, type Engine, type LoadState } from "@/shared/store";
import { EYES, FINDER, type Frame } from "./models";
import type { Thing } from "./objects";

const REST = 3 * 60_000; // ms with nothing to look at, after which a model's memory is given back: it loads again in 1.5 s

type Job = { resolve: (data: never) => void; reject: (err: Error) => void; onToken?: (text: string) => void };

/** One model in one worker: asked one thing at a time, in turn. */
class Seer {
  state = new Store<LoadState>(IDLE);
  private worker: Promise<Worker> | null = null;
  private jobs = new Map<number, Job>();
  private last = 0;
  private turn: Promise<unknown> = Promise.resolve();
  private resting: ReturnType<typeof setTimeout> | undefined;

  constructor(private make: () => Worker) {
    // It crashed after it had loaded (out of memory): what it was looking at fails, and the next picture starts it again.
    this.state.subscribe(() => this.state.state.status === "error" && this.drop(new Error(this.state.state.error)));
  }

  start() {
    this.worker ??= startWorker(this.state, this.make, (data) => {
      const job = this.jobs.get(data.id as number);
      if (!job) return;
      if (data.type === "token") return job.onToken?.(data.text as string);
      this.jobs.delete(data.id as number);
      if (data.type === "error") job.reject(new Error(String(data.message)));
      else job.resolve(data as never);
    });
    return this.worker;
  }

  private drop(err: Error) {
    this.worker = null;
    const waiting = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of waiting) job.reject(err);
  }

  private async rest() {
    const worker = await this.worker?.catch(() => null);
    if (!worker || this.jobs.size) return;
    this.worker = null;
    worker.terminate();
    this.state.set(IDLE);
  }

  /** Ask it, after what it was asked before. Stopped, it answers with what it had until then. */
  ask<T>(message: object, { signal, onToken }: { signal?: AbortSignal; onToken?: (text: string) => void } = {}): Promise<T> {
    const run = this.turn.then(async () => {
      signal?.throwIfAborted();
      clearTimeout(this.resting);
      const worker = await this.start();
      signal?.throwIfAborted();
      const id = ++this.last;
      const stop = () => worker.postMessage({ type: "stop" });
      signal?.addEventListener("abort", stop, { once: true });
      try {
        return await new Promise<T>((resolve, reject) => {
          this.jobs.set(id, { resolve: resolve as Job["resolve"], reject, onToken });
          worker.postMessage({ ...message, type: "ask", id });
        });
      } finally {
        signal?.removeEventListener("abort", stop);
        this.resting = setTimeout(() => void this.rest(), REST);
      }
    });
    this.turn = run.catch(() => undefined);
    return run;
  }
}

const eyes = new Seer(() => new Worker(new URL("./see.worker.ts", import.meta.url), { type: "module" }));
const finder = new Seer(() => new Worker(new URL("./find.worker.ts", import.meta.url), { type: "module" }));

export type Told = { text: string; /** it had more to say than it was given room for */ cut: boolean; tokens: number; firstMs: number; perSecond: number };
/** Ask SmolVLM2 about pictures, together. `close`: look closely at them, to read small words. */
export const tell = (frames: Frame[], question: string, o: { close?: boolean; most: number; signal?: AbortSignal; onToken?: (text: string) => void }) =>
  eyes.ask<Told>({ frames, question, close: o.close, most: o.most }, o);
/** Find the things in a picture, each with its outline. */
export const find = (frame: Frame, signal?: AbortSignal) => finder.ask<{ things: Thing[]; ms: number }>({ frame }, { signal });

const ON_SHOWING = "when you show me something";
export const eyesEngine: Engine = {
  name: "SmolVLM2",
  detail: "256M · sees pictures and videos · on the CPU (~210 MB)",
  state: eyes.state,
  later: true,
  waits: ON_SHOWING,
  start: () => void eyes.start().catch(() => undefined),
};
export const finderEngine: Engine = {
  name: "RF-DETR",
  detail: "Seg Nano · finds and outlines things · on the CPU (~62 MB)",
  state: finder.state,
  later: true,
  waits: ON_SHOWING,
  start: () => void finder.start().catch(() => undefined),
};

/** The models' files on their way to this device, ahead of the first picture. "ready": all here. */
export const ahead = new Store<LoadState>(IDLE);

/** On mobile data, or asked to save it: 270 MB wait until a picture is shown. */
const spared = () => {
  const network = (navigator as Navigator & { connection?: { saveData?: boolean; type?: string } }).connection;
  return Boolean(network?.saveData) || network?.type === "cellular";
};

let asking = false;
/** Put the models that see on this device now, so they work with no network later. Safe to call again: what is here isn't
 *  downloaded twice, and a download cut short goes on from there. */
export async function prepare() {
  if (asking || ahead.state.status === "loading" || ahead.state.status === "ready") return;
  if (typeof caches === "undefined" || !navigator.locks) return; // nowhere to keep them (not a secure page)
  asking = true;
  const here = await Promise.all([isKept(FINDER.repo, FINDER.weights), isKept(EYES.repo, [...EYES.settings, ...EYES.weights])]).catch(() => [false]);
  asking = false;
  if (here.every(Boolean)) return ahead.set({ status: "ready" });
  if (!online() || spared()) return;
  startWorker(ahead, () => new Worker(new URL("./keep.worker.ts", import.meta.url), { type: "module" }), () => undefined).then(
    (worker) => worker.terminate(),
    () => undefined, // the first picture tries again, and says why it can't
  );
}

/** What a model asked for now is waiting on, in words: "downloading 43%". "" once it is ready. */
export function waitingOn(engine: Engine) {
  const s = engine.state.state;
  if (s.status === "ready") return "";
  // The same files, already on their way: one download, whoever asked first.
  return loadingText(ahead.state.status === "loading" && !s.total ? ahead.state : s);
}

