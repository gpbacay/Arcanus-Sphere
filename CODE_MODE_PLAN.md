# Code Mode for Arcanus: plan

Status: implemented, phases 1 to 5, with the recommendations in section 6 taken. Where the build differs from this plan:

- The command is `/script` in the chat and `script` in the terminal. `/run` already switches Arcanus on.
- The executor's spike passed in headless Chrome: a blob worker starts inside the opaque-origin frame; `fetch`, `eval` and IndexedDB are blocked in it; a syntax error is reported; removing the frame stops `while (true) {}`. No `data:` fallback was needed.
- The 30 s limit counts only the script's own time. Time spent waiting on Arcanus (a web search, a question to you) doesn't count.
- A script's header can carry `// ask: a | b` lines, phrasings taught to the router beside its description. The parser is `parseScript` in the harness.
- Routing guard (`aboutScript` in `brain/routes.ts`): a message the vote sends to a script must share a subject word with that script's phrasings, and not ask "where" or "why". Without it, "how many legs does a spider have" and "list the planets" were answered with a count of notes.
- `/script` alone lists the scripts and prints the declarations, instead of a separate API file.
- Scripts may not touch This PC at all, even to read. The guardrail text in `harness/index.ts` says so.
- The policy and the API table live in `codemode/policy.ts`, which is pure and checked by `policy.check.ts`. `codemode/api.ts` holds the implementations. Only the sandbox needs the browser (`scripts/e2e.mjs`).

Source analyzed: Cloudflare Agents, `docs/codemode/index.md`, plus its sibling pages (`agents/codemode.md`, `runtime.md`, `connectors.md`, `approvals.md`, `snippets.md`).

## 1. What Cloudflare's Code Mode is

Instead of giving the model many tools and letting it call them one at a time, the model gets **one** tool, `codemode({ code })`. It writes a small async JavaScript function. That function runs in a sandbox where every tool is an ordinary typed function, so one program can loop, filter, join and retry across many tools without a model turn between each call.

The moving parts:

| Part | What it does |
| --- | --- |
| Typed API | Tools (MCP, OpenAPI, plain functions) are turned into TypeScript declarations the model reads. |
| Executor | Runs one block of code once in an isolated sandbox: a throwaway Worker on Cloudflare, or a sandboxed iframe in a browser. No network, a timeout. |
| Dispatch | Inside the sandbox a `Proxy` turns `codemode.someTool(args)` into a message to the host, which runs the real tool and sends the result back. Credentials never enter the sandbox. |
| Result | `{ result, error?, logs?, calls? }`. Errors come back as data, `console.log` is captured, and every tool call is logged. |
| Runtime (newer API) | Durable state: approval-gated calls pause the run, a call log allows rollback, and a finished run can be saved as a named **snippet** and run again. |
| Discovery (newer API) | `codemode.search()` and `codemode.describe()` run inside the sandbox, so tool types are fetched on demand instead of filling the prompt. |

The docs describe two API generations (`createCodeTool` and the newer `createCodemodeRuntime`) and do not say which is current. The ideas above are common to both.

## 2. Does Arcanus have this?

No. It has most of the parts, but nothing joins them.

| Code Mode part | What Arcanus has today | What is missing |
| --- | --- | --- |
| Sandbox | Artifacts run sealed: `sandbox="allow-scripts"`, no origin, a CSP with no network ([seal.ts](src/modules/artifacts/seal.ts), [Artifacts.tsx:163](src/modules/artifacts/Artifacts.tsx#L163)). | It only runs pages you look at. Nothing runs a piece of code once and returns its result. |
| Dispatch | The bridge: `arcanus.call(name, ...args)` over `postMessage`, answered from a fixed `CALLS` table ([bridge.ts:97](src/modules/artifacts/bridge.ts#L97)). | `CALLS` drives the UI (search box, live browser, map). It cannot read or write files and cannot reach harness or MCP tools. |
| Tools | A registry with local and MCP tools ([harness/index.ts:181-310](src/modules/harness/index.ts#L181-L310)). | `callTool` is only reached from the chat router, one tool per message. |
| File operations | `list`, `read`, `write`, `rename`, `remove` on OPFS, an opened folder, the source and This PC ([fs.ts](src/modules/workspace/fs.ts)), and a cmd-style terminal ([terminal.ts](src/modules/workspace/terminal.ts)). | The terminal runs one line at a time. There is no way to script them. |
| Typed API | MCP tools keep their JSON Schema. | Nothing turns the tools into declarations a program (or model) can read. |
| Approvals | `window.confirm` before deletes and before the first use of each MCP tool ([skills.ts:388](src/modules/brain/skills.ts#L388)). | No call log, and no policy for a program that makes many calls. |
| Snippets | Skills (`.arcanus/skills/<name>/SKILL.md`) are saved *instructions*. | No saved *programs*. |

Two things in Arcanus work against a straight copy:

1. **The model cannot write code.** SmolLM2-135M and 360M are the only models, and [terminal.ts:6](src/modules/workspace/terminal.ts#L6) says so outright. Cloudflare's design assumes a model that writes working TypeScript.
2. **A guardrail forbids chaining.** "I never chain actions on my own. Each file command, git command or action on the computer is one you asked for" ([harness/index.ts:398](src/modules/harness/index.ts#L398)). Code Mode is chaining.

## 3. Arcanus's version

Keep Cloudflare's mechanism (sandboxed code, tools as functions, host-side dispatch, logged calls). Change where the code comes from.

**The code is written by you, or picked by the router. Not generated.** A script is a `.js` file in `.arcanus/scripts/`. You run it by name, or Hippocampus routes a message to it the same way it routes to a tool. That is Cloudflare's "snippets" feature made the main path, and it works with a 135M model because the model never writes code. When a model that can code is on board, it plugs into the same executor and reads the same generated types; nothing else changes.

**The guardrail stays true by redefinition, not removal.** Running a script is the one action you asked for. Its calls are logged and shown. Anything that reaches outside the device asks first.

### 3.1 The API a script sees

One global, `arcanus`, grouped by area. Names below are the intended shape and are settled in phase 2 against the real exports.

```ts
declare const arcanus: {
  fs: {
    list(path?: string): Promise<{ name: string; kind: "file" | "directory" }[]>;
    read(path: string): Promise<string | null>;
    write(path: string, text: string): Promise<void>;
    mkdir(path: string): Promise<void>;
    rename(from: string, to: string): Promise<void>;
    remove(path: string): Promise<void>;
  };
  artifacts: {
    list(): Promise<{ name: string; title: string; off?: boolean }[]>;
    create(title: string): Promise<string>;
    open(name: string): Promise<void>;
  };
  memory: { remember(note: string): Promise<void>; list(): Promise<{ id: string; text: string }[]> };
  search: { files(query: string): Promise<unknown>; web(query: string): Promise<unknown> };
  web: { read(url: string): Promise<string> };
  /** Every harness and MCP tool, by sanitized name. */
  tools: Record<string, (args: Record<string, unknown>) => Promise<string>>;
  /** The declarations above as text, for one path or all of them. */
  describe(path?: string): Promise<string>;
};
```

A script is the body of an async function. What it returns is the result:

```js
// .arcanus/scripts/stale-notes.js
// List memory notes that no other note links to.
const notes = await arcanus.fs.list(".arcanus/memory");
const texts = await Promise.all(notes.map((n) => arcanus.fs.read(`.arcanus/memory/${n.name}`)));
return notes.filter((n, i) => !texts.some((t, j) => j !== i && t.includes(n.name.replace(".md", "")))).map((n) => n.name);
```

### 3.2 The executor

`runCode(code, { timeout }) → { result, error?, logs, calls }`.

- A hidden iframe, `sandbox="allow-scripts"`, with the same no-network CSP the artifacts use. This gives the opaque origin: no OPFS, no storage, no cookies, and no way to send Arcanus's own header to the localhost device service.
- **Inside the iframe, the code runs in a Worker** built from a blob. The iframe only relays messages. This is the one place the plan goes past Cloudflare's browser executor, whose docs admit it cannot stop `while (true) {}`. A worker can be terminated; a loop in the iframe itself could freeze the whole Arcanus tab.
- The code is written into the worker's source text. The CSP has no `'unsafe-eval'` and does not need it.
- In the worker, `arcanus` is a `Proxy`: any `arcanus.a.b(args)` posts `{ call, id, name: "a.b", args }` and awaits the reply. `console.*` is captured into `logs`.
- On the host, each call is looked up in the registry, checked against the policy (3.3), run, appended to `calls`, and answered.
- Timeout (default 30 s): the host removes the iframe, which kills the worker. The result is `{ error: "Timed out after 30 s", logs, calls }`.
- Results over a size cap are cut with a marker, as Cloudflare does.

### 3.3 Policy: what a script may do

Each registry entry carries an `effect`.

| Effect | Examples | Rule |
| --- | --- | --- |
| `read` | `fs.list`, `fs.read`, `search.files`, `memory.list` | Runs. Logged. |
| `write` | `fs.write`, `fs.mkdir`, `fs.rename`, `artifacts.create`, `memory.remember` | Runs inside the workspace. `.arcanus`, `source`, `guardrails` and drives are refused as roots, the same list the terminal protects ([terminal.ts:200](src/modules/workspace/terminal.ts#L200)). Logged. |
| `destroy` | `fs.remove` | Asks once per run, naming the script. |
| `outside` | `search.web`, `web.read`, MCP tools | Asks once per script per session, like `allowedTools` does for MCP today. |

Not exposed in v1: the shell, git, and control of the computer's apps. A script that could run `npm` or `git push` unattended is a different risk class and nobody has asked for it.

The call log is the audit trail: the terminal prints it, and the chat shows it as the step's results.

### 3.4 Where scripts run from

1. **Terminal:** `run <file.js>`, added to `PROGRAMS`. Output is the result, then the logs, then the calls.
2. **Chat:** `/run <path>`, added to `FILE_COMMANDS`.
3. **By asking:** each script in `.arcanus/scripts/` has a first-line comment describing it. Those descriptions are taught to Hippocampus the way tool phrasings already are ([brain.ts:60](src/modules/brain/brain.ts#L60), `toolPhrasings`), so "which notes are stale?" routes to `stale-notes.js`. The seeds are left out of saved memory, as tool seeds are.
4. **Artifacts (phase 5):** the bridge answers the same registry, so a page can call `arcanus.call("fs.read", path)`. This widens what a sealed artifact can touch, so it is granted per artifact on first use and is the last phase.

### 3.5 What is deliberately left out

| Cloudflare feature | Why Arcanus skips it |
| --- | --- |
| Durable runtime, pause and resume, replay determinism, `codemode.step` | Approvals here are a synchronous `window.confirm`; the script simply awaits it. Nothing to replay. Add if runs must survive a page reload. |
| Rollback and `revert` | Source edits are in git; workspace writes are small. Add if scripts start doing bulk writes. |
| OpenAPI connector | No OpenAPI services in Arcanus. MCP covers remote tools. |
| `zod-to-ts` and the TypeScript compiler | A 40-line function turns JSON Schema properties into declaration text. Simple types only, like `schemaParameters` already does. |
| TypeScript in scripts, AST normalization | Scripts are plain JS. |
| Weighted search ranking for `search()` | `describe()` on a small API is enough. Hippocampus already ranks if it is ever needed. |
| Model-written code | No model here can write it. The executor and `describe()` are what such a model would need, so this is a later plug-in, not a redesign. |

## 4. Phases

Each phase ends with something that runs and a check that fails if it breaks.

**Phase 1: executor.** New `src/modules/codemode/run.ts`. Starts with a spike to confirm two browser behaviours the design rests on: a blob Worker starts inside an opaque-origin sandboxed iframe, and the iframe's CSP blocks `fetch` inside that worker. If the blob worker is refused, fall back to a `data:` URL worker. Export the CSP string from [seal.ts](src/modules/artifacts/seal.ts) instead of copying it.
Check (in [scripts/e2e.mjs](scripts/e2e.mjs), it needs a browser): `return 1 + 1` gives `2`; `fetch("https://example.com")` fails; `while (true) {}` returns a timeout error and the page stays responsive; a thrown error comes back as `error`, not an exception.

**Phase 2: registry and types.** New `src/modules/codemode/api.ts`: the table of `name → { description, params, effect, run }`, built from the fs functions, artifacts, memory, search and `listTools()`; the policy function; `describe()`; tool-name sanitizing (`get-weather` → `get_weather`). The policy and `describe()` are pure.
Check (`api.check.ts`, Node): `describe()` output for a known MCP schema; a write to `.arcanus/guardrails` is refused; an `outside` call reports that it must ask; sanitized names.

**Phase 3: run it.** `run` in the terminal, `/run` in the chat, the result and call log printed. Add "run scripts that use my tools" to `abilities` and rewrite the "never chain" line in `BUILT_IN_GUARDRAILS` to say what a script may do.
Check: extend `workspace/command.check.ts` for the new command; one e2e that runs a script which reads a file and writes another.

**Phase 4: scripts by asking.** `.arcanus/scripts/`, a `scripts()` reader in [fs.ts](src/modules/workspace/fs.ts) beside `artifacts()`, a `script` route in [routes.ts](src/modules/brain/routes.ts) with its runner in [skills.ts](src/modules/brain/skills.ts), descriptions taught to Hippocampus at start. Ship one or two example scripts.
Check: extend `brain/routing.check.ts`: a message matching a script's description routes to it, and an unrelated message does not.

**Phase 5: artifacts.** The bridge falls through to the registry for names it does not own, behind a per-artifact grant. Document the new calls in the header of [bridge.ts](src/modules/artifacts/bridge.ts).
Check: e2e, an artifact without a grant is refused `fs.read`; with one it reads.

**Later, not planned in detail:** a code-capable model writes the script from `describe()` output; expose `runCode` as an MCP tool so an outside agent can drive Arcanus.

## 5. Files

| File | Change |
| --- | --- |
| `src/modules/codemode/run.ts` | New. The executor. |
| `src/modules/codemode/api.ts` | New. Registry, policy, `describe()`. |
| `src/modules/codemode/api.check.ts` | New. |
| `src/modules/codemode/index.ts` | New. Exports. |
| `src/modules/artifacts/seal.ts` | Export the CSP string. |
| `src/modules/workspace/terminal.ts` | `run` and `/run`. |
| `src/modules/workspace/fs.ts` | `scripts()`. |
| `src/modules/brain/routes.ts`, `skills.ts`, `brain.ts` | The `script` route and its seeds. |
| `src/modules/harness/index.ts` | `abilities`, guardrail text. |
| `src/modules/artifacts/bridge.ts` | Phase 5 only. |
| `scripts/e2e.mjs` | Sandbox checks. |

No new dependencies.

## 6. Decisions to make before building

1. **Should artifacts get file access at all (phase 5)?** Today a sealed artifact has "no files of its own" by design. Recommendation: yes, but per-artifact and granted on first use, and build it last so phases 1 to 4 can ship without it.
2. **Should scripts ever reach the shell or git?** Recommendation: no in v1. Revisit only with a concrete script that needs it.
3. **Is routing a plain-language message to a script acceptable under the "one action you asked for" rule?** Recommendation: yes, since the reply names the script it ran and shows its calls; `outside` and `destroy` still ask.
