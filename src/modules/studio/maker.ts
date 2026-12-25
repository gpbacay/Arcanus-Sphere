// The way to the solid modeller's worker: a job in, its answer out. It starts with the first thing that needs it, and a
// crash (a shape past the memory it has) fails the jobs it held and starts afresh with the next one.
import type { Jobs } from "./kernel.worker";

export type { Source } from "./kernel.worker";

let worker: Worker | null = null;
let last = 0;
const waiting = new Map<number, { done: (answer: never) => void; failed: (err: Error) => void }>();

function started(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module", name: "ar-modeller" });
  worker.onmessage = ({ data }: MessageEvent<{ id: number; answer?: never; error?: string }>) => {
    const job = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error !== undefined) job?.failed(new Error(data.error));
    else job?.done(data.answer as never);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    worker?.terminate();
    worker = null;
    const all = [...waiting.values()];
    waiting.clear();
    for (const job of all) job.failed(new Error(`The 3D modeller stopped${event.message ? `: ${event.message}` : ""}. Try again.`));
  };
  return worker;
}

export function modeller<K extends keyof Jobs>(job: K, ask: Jobs[K]["ask"]): Promise<Jobs[K]["answer"]> {
  return new Promise((done, failed) => {
    waiting.set(++last, { done, failed });
    started().postMessage({ id: last, job, ask });
  });
}
