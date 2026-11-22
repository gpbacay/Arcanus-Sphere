// Run: node src/modules/codemode/policy.check.ts   (Node 22.18+ strips the types)
// What a script may call (paths, guardrails, This PC), how its calls are declared, and how a run is shown. The sandbox
// itself needs a browser: scripts/e2e.mjs runs a script there, and proves the network and an endless loop are stopped.
import assert from "node:assert/strict";
import { API, argsType, callLine, check, declarations, formatValue, known, report, sanitize, scriptPath } from "./policy.ts";
import { workerSource } from "./sandbox.ts";

const entry = (name: string) => API.find((e) => e.name === name)!;
const refused = (name: string, args: unknown[]) => {
  const v = check(entry(name), args);
  return v.ok ? null : v.why;
};

// Paths are made whole: "/" between parts, "source/…" is the source, and nothing climbs out.
assert.equal(scriptPath("source\\src//app"), ".arcanus/source/src/app");
assert.equal(scriptPath("/.arcanus/memory/"), ".arcanus/memory");
assert.throws(() => scriptPath(".arcanus/../x"));
assert.deepEqual(check(entry("fs.read"), ["source/package.json"]), { ok: true, args: [".arcanus/source/package.json"] });
assert.deepEqual(check(entry("fs.list"), []), { ok: true, args: [""] }); // the top, when left out

// Reads go anywhere in my files; writes never into the guardrails, and nothing touches This PC.
assert.equal(refused("fs.read", [".arcanus/guardrails/rules.md"]), null);
assert.match(refused("fs.write", [".arcanus/guardrails/rules.md", "x"])!, /guardrails/);
assert.match(refused("fs.rename", [".arcanus/memory/a.md", ".arcanus/guardrails/a.md"])!, /guardrails/);
assert.match(refused("fs.remove", [".arcanus/guardrails"])!, /guardrails/);
assert.match(refused("fs.read", ["This PC/C:/Users/me/secrets.txt"])!, /This PC/);
assert.match(refused("fs.list", ["This PC"])!, /This PC/);
// The roots of me are never deleted or moved, as the terminal guards them.
for (const root of ["", ".arcanus", "source", ".arcanus/source"]) assert.match(refused("fs.remove", [root])!, /part of me/, root);
assert.match(refused("fs.rename", [".arcanus", "elsewhere"])!, /part of me/);
assert.equal(refused("fs.write", [".arcanus/memory/new.md", "hello"]), null);
assert.equal(refused("fs.remove", [".arcanus/memory/old.md"]), null); // allowed by policy; api.ts asks you first
// Arguments are text, where text is asked for.
assert.match(refused("fs.write", [".arcanus/a.md", 42])!, /text/);
assert.match(refused("fs.read", [])!, /text/);
assert.match(refused("memory.remember", [{ note: "x" }])!, /text/);
assert.equal(refused("describe", []), null);

// Every call has an effect, and the ones that reach out or delete are the ones api.ts asks about.
assert.deepEqual(API.filter((e) => e.effect === "outside").map((e) => e.name), ["web.search", "web.read"]);
assert.deepEqual(API.filter((e) => e.effect === "destroy").map((e) => e.name), ["fs.remove"]);
assert.ok(known("fs.read") && known("tools.anything") && !known("fs.exec") && !known("shell"));

// Tools as functions: names a script can call, and their arguments typed from the MCP schema.
assert.equal(sanitize("get-weather"), "get_weather");
assert.equal(sanitize("3d-render"), "_3d_render");
assert.equal(sanitize("delete"), "delete_");
assert.equal(sanitize("ok_name"), "ok_name");
assert.equal(
  argsType({ properties: { city: { type: "string" }, days: { type: "integer" }, unit: { enum: ["c", "f"] }, "dash-key": { type: ["boolean", "null"] } }, required: ["city"] }),
  '{ city: string; days?: number; unit?: "c" | "f"; "dash-key"?: boolean }',
);
const declared = declarations([
  { name: "get-forecast", description: "Get the weather forecast for a city.", schema: { properties: { city: { type: "string" } }, required: ["city"] } },
  { name: "echo", description: "" },
]);
assert.match(declared, /^\/\/ What a script can call\.[^\n]*\ndeclare const arcanus: \{/);
assert.match(declared, / {2}fs: \{\n {4}\/\*\* The files and folders[^\n]*\*\/\n {4}list\(path\?: string\): Promise<\{ name: string; kind: "file" \| "directory" \}\[\]>;/);
assert.match(declared, / {4}write\(path: string, text: string\): Promise<void>;/);
assert.match(declared, / {4}\/\*\* Get the weather forecast for a city\. \*\/\n {4}get_forecast\(args: \{ city: string \}\): Promise<string>;/);
assert.match(declared, / {4}echo\(input\?: string\): Promise<string>;/);
assert.match(declared, /\n {2}describe\(path\?: string\): Promise<string>;\n\};$/);
assert.doesNotMatch(declarations([], "fs"), /memory|tools|describe/);
assert.match(declarations([], "fs.read"), /read\(path: string\)/);
assert.doesNotMatch(declarations([], "fs.read"), /write/);
assert.match(declarations([], "nothing"), /^Nothing is called arcanus\.nothing/);

// Showing a run: the result as a reply says it, then the logs, every call, and the time.
assert.equal(formatValue("hi"), "hi");
assert.equal(formatValue(["a", 2]), "- a\n- 2");
assert.equal(formatValue({ a: 1 }), '{\n  "a": 1\n}');
assert.equal(formatValue(undefined), "");
assert.match(formatValue("x".repeat(50), 10), /^x{10}\n--- TRUNCATED --- 40 more characters$/);
assert.equal(callLine({ name: "fs.read", args: [".arcanus/self.md"], result: "…" }), '✓ fs.read(".arcanus/self.md")');
assert.equal(callLine({ name: "fs.write", args: [".arcanus/guardrails/x", "y"], error: "No." }), '✗ fs.write(".arcanus/guardrails/x", "y") · No.');
assert.equal(report({ result: 2, logs: [], calls: [], ms: 5 }), "2\n\n5 ms");
assert.equal(
  report({ error: "boom", logs: ["hi"], calls: [{ name: "fs.list", args: [""], result: [] }], ms: 9 }),
  'It failed: boom\n\nLogged:\n  hi\n\n1 call:\n  ✓ fs.list("")\n\n9 ms',
);

// The worker's prelude and the script around it are JavaScript that parses.
assert.doesNotThrow(() => new Function(workerSource("return 1 + 1")));
console.log("codemode policy ok");
