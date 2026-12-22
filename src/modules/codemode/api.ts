"use client";

// Each call a script may make (policy.ts), done: Arcanus's files, artifacts, memory, the web, and every harness or
// MCP tool. dispatcher() is the one way in, for scripts (run.ts) and for artifacts (artifacts/bridge.ts) alike: it
// checks the call, asks you when the policy says to, and only then runs it.
import { callTool, listTools, type Tool } from "@/modules/harness";
import { everyTask, parseWhen, planner, plans } from "@/modules/planner";
import { browse, search } from "@/modules/web";
import { artifacts, artifactTitle as titleOf, listFiles, makeFolder, memories, newArtifact, readFile, remember, removeFile, renameFile, searchFiles, writeFile } from "@/modules/workspace";
import { challenge } from "@/shared/html";
import { openArtifact } from "@/shared/pane";
import { API, check, declarations, sanitize, type ApiEntry, type ApiName, type Run } from "./policy";
import { runCode, type Dispatch } from "./run";

/** What a script can call, as TypeScript declarations: all of it, or the part `only` names. */
export const describe = (only = "") => declarations(listTools(), only.trim());

const RUN: Record<ApiName, (...args: never[]) => unknown> = {
  "fs.list": async (path: string) => (await listFiles(path)).map(({ name, kind }) => ({ name, kind })),
  "fs.read": (path: string) => readFile(path),
  "fs.write": (path: string, text: string) => writeFile(path, text),
  "fs.mkdir": (path: string) => makeFolder(path),
  "fs.rename": (from: string, to: string) => renameFile(from, to),
  "fs.remove": (path: string) => removeFile(path),
  "fs.search": async (query: string) => {
    const found = await searchFiles(query);
    if (found.error) throw new Error(found.error);
    return found.files.map((f) => ({ path: f.path, lines: f.lines.map(({ line, text }) => ({ line, text })) }));
  },
  "artifacts.list": async () => (await artifacts(true)).map((a) => ({ name: a.name, title: titleOf(a), off: !!a.off })),
  "artifacts.create": async (title: string) => (await newArtifact(title)).name,
  "artifacts.open": async (name: string) => {
    const want = name.trim().toLowerCase();
    const found = (await artifacts()).find((a) => [a.name, a.name.replace(/\.html?$/i, ""), titleOf(a)].some((n) => n.toLowerCase() === want));
    if (!found) throw new Error(`I have no artifact called ${name}. arcanus.artifacts.list() lists them.`);
    openArtifact(found.name);
  },
  "memory.list": () => memories(),
  "memory.remember": (note: string) => remember(note),
  "plan.tasks": async () => {
    await plans.load();
    return everyTask(planner.state.boards).map(({ board, column, task: { id, title, done, due, priority, place } }) => ({ id, title, board: board.title, column: column.name, done, due, priority, place }));
  },
  "plan.addTask": async (title: string, when?: string, board?: string) => {
    const read = when ? parseWhen(when) : null;
    if (when && !read) throw new Error(`"${when}" isn't a time I can read. Try "friday at 3pm" or "every monday".`);
    await plans.load();
    const on = board && planner.state.boards.find((b) => b.id === board || b.title.toLowerCase() === board.toLowerCase());
    if (board && !on) throw new Error(`I have no board called ${board}.`);
    return (await plans.addTask({ title, ...(read ? plans.timing(read) : {}), ...(on ? { board: on.id } : {}) })).task.id;
  },
  "web.search": async (query: string) => (await search(query)).results.map(({ title, url, snippet }) => ({ title, url, snippet })),
  "web.read": async (url: string) => {
    if (!/^https?:\/\//i.test(url)) throw new Error(`${url} isn't a web address.`);
    const page = await browse(url);
    if (challenge(page)) throw new Error(`${page.url} asked for a person (a CAPTCHA or a bot check), which I don't get around. Ask me to read it in the chat and I'll hand it to you.`);
    return { title: page.title, url: page.url, text: page.text };
  },
  describe: (only?: string) => describe(only),
};

const toolCalled = (id: string) => listTools().find((t) => sanitize(t.name) === id);

/** A tool's argument as the harness takes it: text, or the fields an MCP tool's schema names. */
function runTool(tool: Tool, arg: unknown) {
  if (arg === undefined || typeof arg === "string") return callTool(tool.name, arg ?? "");
  if (typeof arg !== "object" || arg === null || Array.isArray(arg)) throw new Error(`tools.${sanitize(tool.name)} takes text or an object of its fields.`);
  const fields = arg as Record<string, unknown>;
  const first = Object.values(fields)[0];
  return callTool(tool.name, typeof first === "string" ? first : "", fields);
}

/** Who may reach outside this device without asking again, until Arcanus restarts. */
const outsideAllowed = new Set<string>();

/**
 * The calls of one caller: a script's run, or an artifact's frame. `who` is how a question names it ("The
 * workspace-summary script"). `gesture`: anything but a read waits for a press or key in it (artifacts do).
 */
export function dispatcher(who: string, opts: { gesture?: () => boolean } = {}): Dispatch {
  let deletes = false;
  return async (name, args) => {
    const isTool = name.startsWith("tools.");
    const tool = isTool ? toolCalled(name.slice(6)) : undefined;
    if (isTool && !tool) throw new Error(`I have no tool called ${name.slice(6)}. arcanus.describe("tools") lists them.`);
    const entry: Pick<ApiEntry, "name" | "params" | "effect"> | undefined = tool ? { name, params: [], effect: tool.mcp ? "outside" : "read" } : API.find((e) => e.name === name);
    if (!entry) throw new Error(`arcanus.${name} isn't something I can do. arcanus.describe() lists what is.`);
    const verdict = check(entry, args);
    if (!verdict.ok) throw new Error(verdict.why);
    if (entry.effect !== "read" && opts.gesture && !opts.gesture()) throw new Error("That needs a press or a key in the artifact first.");
    if (entry.effect === "destroy" && !deletes) {
      if (!window.confirm(`${who} wants to delete ${verdict.args[0]}. Let it delete files until it finishes?`)) throw new Error("You said no, so nothing was deleted.");
      deletes = true;
    }
    if (entry.effect === "outside" && !outsideAllowed.has(who)) {
      const where = tool?.mcp ? `the ${tool.name} tool on ${new URL(tool.mcp).host}` : entry.name === "web.search" ? "a web search" : "a web page";
      if (!window.confirm(`${who} wants to reach outside this device, starting with ${where}. Allow it until I restart?`)) throw new Error("You said no, so it didn't reach outside this device.");
      outsideAllowed.add(who);
    }
    return tool ? runTool(tool, verdict.args[0]) : (RUN[name as ApiName] as (...a: unknown[]) => unknown)(...verdict.args);
  };
}

/** Run the script in the file at `path`. Never throws for what the script does: that comes back in the run. */
export async function runScript(path: string): Promise<Run> {
  const code = await readFile(path);
  if (code === null) throw new Error(`${path} isn't a file.`);
  const name = (path.split("/").pop() ?? path).replace(/\.js$/i, "");
  return runCode(code, dispatcher(`The ${name} script`));
}
