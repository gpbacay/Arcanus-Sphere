"use client";

// The search engine's other half: this computer's own files, by name (glob) and by line (grep). The server Arcanus runs
// from walks the drives (disk.ts, through /api/source) and streams what fits, so the first finds show at once. Like
// This PC in the File System, it is there only in Arcanus opened at localhost on that computer.
import { PC } from "./command";
import { rankedPc, type FindOptions, type PcHit } from "./find";
import { connectSource, source } from "./source";

/** How a search of this computer ended: how much it looked at, and what cut it short, if anything did. */
export type PcEnd = { looked: number; ms: number; cut?: "time" | "limit" };
export type PcFind = {
  query: string;
  options?: FindOptions;
  /** The folder to look in, as This PC names it ("This PC/C:/Users/me/Downloads"); none is the whole computer. */
  base?: string;
  kind?: PcHit["kind"];
  by?: "name" | "lines" | "both";
  /** Where programs are comes first. */
  programs?: boolean;
  newest?: boolean;
};

/** Whether this page can reach this computer's drives. Asked once more if the source wasn't there at first. */
export async function pcReachable() {
  if (!source.state.available) await connectSource();
  return source.state.available;
}

/** Search this computer. `onSome` gets what is found so far, best first, a few times a second. Paths are This PC's. */
export async function findOnPc(ask: PcFind, onSome?: (hits: PcHit[]) => void, signal?: AbortSignal): Promise<{ hits: PcHit[]; end: PcEnd }> {
  if (!(await pcReachable())) throw new Error("I can search this computer only when I'm opened at localhost on it.");
  const { base, newest, ...rest } = ask;
  const res = await fetch("/api/source", {
    method: "POST",
    headers: { "x-arcanus": "source", "content-type": "application/json" },
    body: JSON.stringify({ op: "find", ...rest, path: base ? base.slice(PC.length + 1) : "" }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? `This computer's search answered ${res.status}.`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const hits: PcHit[] = [];
  let end: PcEnd | null = null;
  let left = "";
  let told = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const lines = (left + value).split("\n");
    left = lines.pop() ?? "";
    for (const line of lines) {
      const said = JSON.parse(line) as { hit?: PcHit; end?: PcEnd };
      if (said.hit) hits.push({ ...said.hit, path: `${PC}/${said.hit.path}` });
      if (said.end) end = said.end;
    }
    if (onSome && hits.length && !end && Date.now() - told > 200) {
      told = Date.now();
      onSome(rankedPc(hits, newest));
    }
  }
  if (!end) throw new Error("This computer's search stopped before its end.");
  return { hits: rankedPc(hits, newest), end };
}
