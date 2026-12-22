// What a script may call, and what it may not. Pure (no browser, no imports), so policy.check.ts runs it in Node.
// api.ts gives each call here its implementation; run.ts runs the script that makes them.
//
// A script reaches Arcanus only through `arcanus`, and every call goes through check() first:
//   read     runs.
//   write    runs inside Arcanus's files, never in its guardrails or on This PC.
//   destroy  asks you first, once per run.
//   outside  (the web, MCP tools) asks you first, once per script per session.
// No shell, no git, no control of this computer's apps: a script runs while you aren't watching each step.

export type Effect = "read" | "write" | "destroy" | "outside";
/** One argument: a path in Arcanus's files, or any text. "?" when it can be left out. */
type Param = [name: string, kind: "path" | "path?" | "text" | "text?"];
export type ApiEntry = { name: string; params: readonly Param[]; returns: string; description: string; effect: Effect };

/** A call a script made: what it asked, and what came back or why it didn't. */
export type Call = { name: string; args: unknown[]; result?: unknown; error?: string };
/** A run: what the script returned or why it failed, what it logged, every call it made, and how long it took. */
export type Run = { result?: unknown; error?: string; logs: string[]; calls: Call[]; ms: number };

const ENTRY = `{ name: string; kind: "file" | "directory" }`;

export const API = [
  { name: "fs.list", params: [["path", "path?"]], returns: `${ENTRY}[]`, description: 'The files and folders in a folder of my files. "" is the top; "source/…" is my source code.', effect: "read" },
  { name: "fs.read", params: [["path", "path"]], returns: "string | null", description: "A file's text, or null when it isn't there.", effect: "read" },
  { name: "fs.write", params: [["path", "path"], ["text", "text"]], returns: "void", description: "Write a file, replacing what was there. Folders are made as needed.", effect: "write" },
  { name: "fs.mkdir", params: [["path", "path"]], returns: "void", description: "Make a folder.", effect: "write" },
  { name: "fs.rename", params: [["from", "path"], ["to", "path"]], returns: "void", description: "Rename or move a file.", effect: "write" },
  { name: "fs.remove", params: [["path", "path"]], returns: "void", description: "Delete a file or folder. Asks first, once per run.", effect: "destroy" },
  { name: "fs.search", params: [["query", "text"]], returns: "{ path: string; lines: { line: number; text: string }[] }[]", description: "Find words or a file name in my files, notes and source.", effect: "read" },
  { name: "artifacts.list", params: [], returns: "{ name: string; title: string; off: boolean }[]", description: "My artifacts: the pages my Artifacts pane runs.", effect: "read" },
  { name: "artifacts.create", params: [["title", "text"]], returns: "string", description: "Make a new artifact from the starter page. Returns its file name.", effect: "write" },
  { name: "artifacts.open", params: [["name", "text"]], returns: "void", description: "Show an artifact in my Artifacts pane.", effect: "read" },
  { name: "memory.list", params: [], returns: "{ id: string; text: string }[]", description: "Every note I remember, without its comments. Ids start with the date they were kept.", effect: "read" },
  { name: "memory.remember", params: [["note", "text"]], returns: "string", description: "Keep a note. Returns its path.", effect: "write" },
  { name: "plan.tasks", params: [], returns: "{ id: string; title: string; board: string; column: string; done: boolean; due?: string; priority?: string; place?: string }[]", description: 'Every task and appointment on my planner. "due" is a day ("2026-12-25") or a time ("2026-12-25T15:00").', effect: "read" },
  { name: "plan.addTask", params: [["title", "text"], ["when", "text?"], ["board", "text?"]], returns: "string", description: 'Put a task on my planner. "when" is in words ("friday at 3pm"). Returns its id.', effect: "write" },
  { name: "web.search", params: [["query", "text"]], returns: "{ title: string; url: string; snippet: string }[]", description: "Search the web. Asks first.", effect: "outside" },
  { name: "web.read", params: [["url", "text"]], returns: "{ title: string; url: string; text: string }", description: "Read a web page as text. Asks first.", effect: "outside" },
  { name: "describe", params: [["path", "text?"]], returns: "string", description: 'What a script can call, as TypeScript declarations: all of it, or one part ("fs", "tools.get_forecast").', effect: "read" },
] as const satisfies readonly ApiEntry[];

export type ApiName = (typeof API)[number]["name"];

/** A call `name` that a script may make: one of API, or a harness or MCP tool under tools. */
export const known = (name: string) => name.startsWith("tools.") || API.some((e) => e.name === name);

// ------------------------------------------------------------------ paths

const HOME = ".arcanus";
/** Places a script never removes or renames, as the terminal guards them. "" is the top of the files. */
const ROOTS = ["", HOME, `${HOME}/source`, `${HOME}/guardrails`];
const GUARDRAILS = `${HOME}/guardrails`;
const PC = "This PC";
const under = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);

/** A path as Arcanus's files take it: "/" between parts, "source/…" for its source. Throws on one that climbs out. */
export function scriptPath(raw: string): string {
  const parts = raw.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.some((p) => p === "." || p === "..")) throw new Error(`${raw} climbs out of my files.`);
  return parts.join("/").replace(/^source(?=\/|$)/, `${HOME}/source`);
}

export type Verdict = { ok: true; args: unknown[] } | { ok: false; why: string };

/**
 * Whether a call may run, and its arguments as it runs with (paths made whole). A refusal says why, in words the
 * script's author can act on: it comes back to the script as the call's error.
 */
export function check(entry: Pick<ApiEntry, "name" | "params" | "effect">, args: unknown[]): Verdict {
  const out = [...args];
  for (const [i, [param, kind]] of entry.params.entries()) {
    const value = args[i];
    if (value === undefined && kind.endsWith("?")) {
      if (kind === "path?") out[i] = "";
      continue;
    }
    if (typeof value !== "string") return { ok: false, why: `arcanus.${entry.name} needs ${param} as text (argument ${i + 1}).` };
    if (!kind.startsWith("path")) continue;
    let path: string;
    try {
      path = scriptPath(value);
    } catch (err) {
      return { ok: false, why: (err as Error).message };
    }
    if (under(path, PC)) return { ok: false, why: "A script works on my files, not on this computer's disks (This PC)." };
    if (entry.effect === "write" || entry.effect === "destroy") {
      if (under(path, GUARDRAILS)) return { ok: false, why: "My guardrails are changed by you, in my editor, never by a script." };
      if (ROOTS.includes(path)) return { ok: false, why: `${path || "The top of my files"} is part of me. A script can't ${entry.effect === "destroy" ? "delete" : "replace or move"} it.` };
    }
    out[i] = path;
  }
  return { ok: true, args: out };
}

// ------------------------------------------------------------------ tools as functions

const RESERVED = new Set("break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await".split(" "));

/** A tool's name as a script calls it: "get-weather" -> "get_weather", "3d-render" -> "_3d_render", "delete" -> "delete_". */
export function sanitize(name: string): string {
  const id = name.replace(/[^\w$]/g, "_").replace(/^(?=\d)/, "_") || "_";
  return RESERVED.has(id) ? `${id}_` : id;
}

type Property = { type?: unknown; enum?: unknown };
export type ToolDecl = { name: string; description: string; schema?: { properties?: Record<string, unknown>; required?: unknown } };

function tsType(raw: unknown): string {
  const p = (raw ?? {}) as Property;
  if (Array.isArray(p.enum) && p.enum.length) return p.enum.map((v) => JSON.stringify(v)).join(" | ");
  const t = Array.isArray(p.type) ? p.type.find((x) => x !== "null") : p.type;
  return t === "string" ? "string" : t === "number" || t === "integer" ? "number" : t === "boolean" ? "boolean" : t === "array" ? "unknown[]" : t === "object" ? "Record<string, unknown>" : "unknown";
}

/** An MCP tool's JSON Schema as the TypeScript type of its argument: { city: string; days?: number }. */
export function argsType(schema: ToolDecl["schema"]): string {
  const required = Array.isArray(schema?.required) ? schema.required.map(String) : [];
  const fields = Object.entries(schema?.properties ?? {}).map(([key, p]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key)}${required.includes(key) ? "" : "?"}: ${tsType(p)}`);
  return fields.length ? `{ ${fields.join("; ")} }` : "Record<string, unknown>";
}

const doc = (text: string, indent: string) => (text.trim() ? `${indent}/** ${text.trim().replace(/\*\//g, "* /").replace(/\s+/g, " ")} */\n` : "");

/**
 * What a script can call, as TypeScript declarations, read by you or a model writing a script. `only` narrows it to
 * one part: "fs", "fs.read", "tools", "tools.get_forecast".
 */
export function declarations(tools: ToolDecl[] = [], only = ""): string {
  const wants = (name: string) => !only || name === only || name.startsWith(`${only}.`);
  const groups = new Map<string, string[]>();
  for (const e of API) {
    if (!wants(e.name)) continue;
    const [group, method] = e.name.includes(".") ? e.name.split(".") : ["", e.name];
    const indent = group ? "    " : "  ";
    const params = e.params.map(([n, k]) => `${n}${k.endsWith("?") ? "?" : ""}: string`).join(", ");
    (groups.get(group) ?? groups.set(group, []).get(group)!).push(`${doc(e.description, indent)}${indent}${method}(${params}): Promise<${e.returns}>;`);
  }
  for (const t of tools) {
    const id = sanitize(t.name);
    if (!wants(`tools.${id}`)) continue;
    const arg = t.schema?.properties && Object.keys(t.schema.properties).length ? `args: ${argsType(t.schema)}` : "input?: string";
    (groups.get("tools") ?? groups.set("tools", []).get("tools")!).push(`${doc(t.description, "    ")}    ${id}(${arg}): Promise<string>;`);
  }
  if (!groups.size) return `Nothing is called arcanus.${only}. arcanus.describe() lists everything.`;
  const body = [...groups].sort(([a], [b]) => Number(!a) - Number(!b)).flatMap(([group, lines]) => (group ? [`  ${group}: {`, ...lines, "  };"] : lines)); // describe() last
  return `// What a script can call. Every call returns a promise: await it.\ndeclare const arcanus: {\n${body.join("\n")}\n};`;
}

// ------------------------------------------------------------------ showing a run

// ponytail: 4000 characters of a result. Raise it if a script's answers come back cut.
const MAX_SHOWN = 4000;

const cut = (text: string, max = MAX_SHOWN) => (text.length > max ? `${text.slice(0, max)}\n--- TRUNCATED --- ${text.length - max} more characters` : text);

/** A result as a reply says it: text as it is, a list as lines, anything else as JSON. "" for nothing. */
export function formatValue(value: unknown, max = MAX_SHOWN): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return cut(value, max);
  if (typeof value !== "object") return String(value);
  if (Array.isArray(value) && value.every((v) => typeof v !== "object" || v === null)) return cut(value.map((v) => `- ${v}`).join("\n"), max);
  return cut(JSON.stringify(value, null, 2), max);
}

const brief = (v: unknown) => {
  const text = typeof v === "string" ? JSON.stringify(v) : (JSON.stringify(v) ?? String(v));
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
};

/** One call as the audit trail shows it: ✓ fs.read(".arcanus/self.md"), or ✗ and why it didn't run. */
export const callLine = (c: Call) => `${c.error ? "✗" : "✓"} ${c.name}(${c.args.map(brief).join(", ")})${c.error ? ` · ${c.error}` : ""}`;

/** A whole run as the terminal and /script show it: the result, the logs, every call, and how it ended. */
export function report(run: Run): string {
  const parts = [run.error ? `It failed: ${run.error}` : formatValue(run.result) || "Done. It returned nothing."];
  if (run.logs.length) parts.push(`Logged:\n${run.logs.map((l) => `  ${l}`).join("\n")}`);
  if (run.calls.length) parts.push(`${run.calls.length} ${run.calls.length === 1 ? "call" : "calls"}:\n${run.calls.slice(0, 40).map((c) => `  ${callLine(c)}`).join("\n")}${run.calls.length > 40 ? `\n  … and ${run.calls.length - 40} more` : ""}`);
  parts.push(`${run.ms} ms`);
  return parts.join("\n\n");
}
