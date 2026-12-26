"use client";

// Arcanus's own source code, reached through /api/source: the project on the computer Arcanus runs from. It is
// there only when Arcanus is opened at localhost on that computer; anywhere else `available` stays false. fs.ts
// mounts it into the file system at .arcanus/source, so nothing else needs to know it is not a browser folder.
import { offlineMode, online, whyOffline } from "@/shared/net";
import { Store } from "@/shared/store";
import type { Entry } from "./fs";

export type Hit = { path: string; line: number; text: string };

export const source = new Store({ available: false, name: "", branch: "" });

async function call<T>(body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/source", {
      method: body ? "POST" : "GET",
      headers: { "x-arcanus": "source", "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("My source isn't reachable: the server I run from isn't answering.");
  }
  const data = await res.json().catch(() => ({ error: `My source answered ${res.status}.` }));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `My source answered ${res.status}.`), { status: res.status });
  return data as T;
}

/** Look for the source. Asked only at localhost: anywhere else the route refuses, and the request would be wasted. */
export async function connectSource() {
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return;
  const found = await call<{ name: string; branch: string }>().catch(() => null);
  if (found) source.set({ available: true, ...found });
}

/** Bytes as base64, which JSON can carry. */
const base64 = (bytes: Uint8Array | Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(bytes instanceof Blob ? bytes : new Blob([new Uint8Array(bytes)]));
  });

/** The same operations fs.ts has for a browser folder, on the source (paths relative to the project), or with
 *  `pc` on This PC (paths start with the drive: "C:/Users"). */
const files = (pc: boolean) => ({
  list: async (path: string) => (await call<{ entries: Entry[] }>({ op: "list", path, pc })).entries,
  read: (path: string) =>
    call<{ text: string }>({ op: "read", path, pc }).then(
      (r) => r.text,
      (err: { status?: number }) => {
        if (err.status === 404) return null;
        throw err;
      },
    ),
  /** A file's bytes, as they are. */
  blob: async (path: string) => {
    const res = await fetch("/api/source", { method: "POST", headers: { "x-arcanus": "source", "content-type": "application/json" }, body: JSON.stringify({ op: "media", path, pc }) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `My source answered ${res.status}.`);
    return res.blob();
  },
  write: (path: string, text: string) => call({ op: "write", path, text, pc }),
  writeBytes: async (path: string, bytes: Uint8Array | Blob) => call({ op: "write", path, base64: await base64(bytes), pc }),
  makeFolder: (path: string) => call({ op: "mkdir", path, pc }),
  remove: (path: string) => call({ op: "remove", path, pc }),
  rename: (path: string, to: string) => call({ op: "rename", path, to, pc }),
  dates: (path: string) => call<{ modified: number; created: number | null }>({ op: "dates", path, pc }),
});
export const sourceFs = files(false);
export const pcFs = files(true);

/** Where this computer keeps your Desktop, Documents and the rest, as This PC names places. */
export const knownFolders = async () => (await call<{ folders: Record<string, string> }>({ op: "places" })).folders;

/** Put copies of files that are only in this browser on this computer's disk, for a program to run there. Resolves to
 *  their folder, as This PC names places: a temporary one, the same until the server I run from starts again. */
export const copyOut = async (files: { name: string; text: string }[]) => (await call<{ path: string }>({ op: "copy", files })).path;

/** Every file of the source that git tracks or would track. */
export const sourceFiles = async () => (await call<{ files: string[] }>({ op: "files" })).files;

/** Where `query` appears in the source: as written and whatever its case, unless the options say otherwise. */
export const searchSource = (query: string, options: { matchCase?: boolean; wholeWord?: boolean; regex?: boolean; limit?: number } = {}) =>
  call<{ hits: Hit[]; more: boolean }>({ op: "search", query, ...options });

/** A call that goes on to GitHub. */
const github: typeof call = (body) => (online() ? call(body) : Promise.reject(new Error(whyOffline())));

export type Repo = { name: string; url: string; page: string; private: boolean };
/** GitHub through this computer's git: who it is signed in as, the source's origin, and the repositories to pick from.
 *  The token is handed over once and kept in git's credential store on this computer; it never comes back. */
export const githubAccount = {
  status: () => github<{ login: string; remote: string; stale?: boolean }>({ op: "github" }),
  connect: (token: string) => github<{ login: string }>({ op: "github-connect", token }),
  disconnect: () => call({ op: "github-disconnect" }),
  repos: async () => (await github<{ repos: Repo[] }>({ op: "github-repos" })).repos,
  create: async (name: string, isPrivate: boolean) => (await github<{ repo: Repo }>({ op: "github-create", name, private: isPrivate })).repo,
};

/** One line in this computer's shell, in `path`: a folder of the source, or of This PC with `pc`. npm i, npm run dev,
 *  python x.py. What it prints goes to `out` as it comes, colours taken off; it resolves when the program ends, or
 *  when `signal` stops it (Ctrl+C). */
export async function runShell(path: string, line: string, out: (text: string) => void, signal: AbortSignal, pc = false) {
  try {
    const res = await fetch("/api/source", { method: "POST", headers: { "x-arcanus": "source", "content-type": "application/json" }, body: JSON.stringify({ op: "run", path, line, pc }), signal });
    if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? `My source answered ${res.status}.`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      out(value.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r\n?/g, "\n"));
    }
  } catch (err) {
    if (!signal.aborted) throw err;
  }
}

/** One git command on the source. `code` is git's exit code: 0 when it worked. */
export async function sourceGit(args: string[]) {
  if (offlineMode() && /^(?:push|pull|fetch|clone|ls-remote)$/.test(args[0])) return { out: whyOffline(), code: 1 };
  const result = await call<{ out: string; code: number }>({ op: "git", args });
  if (/^(?:switch|checkout|pull|merge|reset|stash)$/.test(args[0])) await connectSource(); // the branch may have changed
  return result;
}
