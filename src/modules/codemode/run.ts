"use client";

// The executor: runs a script once, sealed (sandbox.ts), and returns what it returned, what it logged, and every call
// it made. Errors come back as data, never thrown, so a failed script is something to show, not a crash.
import { SEALED_CSP } from "@/shared/sealed";
import { frameDoc, workerSource } from "./sandbox";
import type { Call, Run } from "./policy";

/** Runs one call the script made, or throws why not (api.ts: the registry and its policy). */
export type Dispatch = (name: string, args: unknown[]) => Promise<unknown>;

// ponytail: fixed limits. 30 s of the script's own time (waiting on Arcanus, or on you to say yes, doesn't count) and
// 500 calls. Raise them if a real script needs more.
const TIMEOUT = 30_000;
const MAX_CALLS = 500;

export function runCode(code: string, dispatch: Dispatch, { timeout = TIMEOUT, maxCalls = MAX_CALLS } = {}): Promise<Run> {
  return new Promise((done) => {
    const started = performance.now();
    const calls: Call[] = [];
    const frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts");
    frame.hidden = true;
    frame.srcdoc = frameDoc(SEALED_CSP);
    const { port1, port2 } = new MessageChannel();

    // The clock runs only while no call is out: a web search or a "may I?" isn't the script's time.
    let used = 0;
    let since = started;
    let out = 0;
    const spent = () => used + (out ? 0 : performance.now() - since);

    let finished = false;
    const finish = (r: { result?: unknown; error?: string; logs?: string[] }) => {
      if (finished) return;
      finished = true;
      clearInterval(clock);
      removeEventListener("message", failed);
      port1.close();
      frame.remove(); // ends the worker with it
      done({ result: r.result, error: r.error, logs: r.logs ?? [], calls, ms: Math.round(performance.now() - started) });
    };
    const clock = setInterval(() => spent() > timeout && finish({ error: `It ran out of time after ${Math.round(timeout / 1000)} s.` }), 200);
    const failed = (e: MessageEvent) => {
      if (e.source === frame.contentWindow && e.data?.codemode === "failed") finish({ error: String(e.data.error) });
    };
    addEventListener("message", failed);

    port1.onmessage = async ({ data }: MessageEvent) => {
      if (finished) return;
      if (data?.type === "done") return finish(data);
      if (data?.type !== "call") return;
      const name = String(data.name);
      const args: unknown[] = Array.isArray(data.args) ? data.args : [];
      const call: Call = { name, args };
      calls.push(call);
      if (calls.length > maxCalls) return finish({ error: `It made more than ${maxCalls} calls, so I stopped it.` });
      if (out++ === 0) used += performance.now() - since;
      try {
        call.result = await dispatch(name, args);
        if (!finished) port1.postMessage({ id: data.id, result: call.result });
      } catch (err) {
        call.error = err instanceof Error ? err.message : String(err);
        if (!finished) port1.postMessage({ id: data.id, error: call.error });
      } finally {
        if (--out === 0) since = performance.now();
      }
    };

    frame.onload = () => frame.contentWindow?.postMessage({ codemode: "run", source: workerSource(code) }, "*", [port2]);
    document.body.append(frame);
  });
}
