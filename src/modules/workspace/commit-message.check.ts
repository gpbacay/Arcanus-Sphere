// Run: node src/modules/workspace/commit-message.check.ts
// The commit message Arcanus writes: what the model reads of a diff, and what is kept of its reply.
import assert from "node:assert/strict";
import { commitTurns, patches, telling, tidyMessage } from "./commit-message.ts";

const DIFF = `warning: LF will be replaced by CRLF
diff --git a/src/a.ts b/src/a.ts
index 1..2 100644
--- a/src/a.ts
+++ b/src/a.ts
@@ -1 +1,2 @@ export function a() {
-  return 1;\r
+  return 2;\r
+
+  // --- not a header
diff --git a/old.md b/old.md
deleted file mode 100644
--- a/old.md
+++ /dev/null
@@ -1 +0,0 @@
-Gone
diff --git a/pic.png b/pic.png
Binary files a/pic.png and b/pic.png differ
`;
const read = patches(DIFF);
assert.deepEqual(read, [
  { path: "src/a.ts", text: "-return 1;\n+return 2;\n+// --- not a header" },
  { path: "old.md", text: "-Gone" },
]);

// What may hold a secret, or was made by a tool, is named and never quoted.
assert.deepEqual(["src/a.ts", ".env.example", ".env.local", "certs/site.pem", "config/credentials.json", "package-lock.json"].map(telling), [true, true, false, false, false, false]);
const last = (o: Parameters<typeof commitTurns>[0]) => commitTurns(o).at(-1)!.content;
const secret = last({ changes: [{ code: "M", path: ".env.local" }], patches: [{ path: ".env.local", text: "+KEY=hunter2" }], room: 2400 });
assert.match(secret, /Changed \.env\.local/);
assert.doesNotMatch(secret, /hunter2/);

// Many changes are cut to the room there is, a little of each of the biggest, and the names left out are counted.
const many = Array.from({ length: 200 }, (_, i) => ({ path: `src/file-${i}.ts`, text: `+${"x".repeat(100 * (i + 1))}` }));
const big = last({ changes: many.map(({ path }) => ({ code: "M", path })), patches: many, room: 2400 });
assert.ok(big.length < 3000, `asked with ${big.length} characters`);
assert.match(big, /and \d+ more files/);
assert.match(big, /src\/file-199\.ts\n\+x{100}/);

// Your last messages are only for a model that writes a body.
assert.doesNotMatch(last({ changes: [], patches: [], room: 100, recent: ["Fix the orb"] }), /Fix the orb/);
assert.match(last({ changes: [], patches: [], room: 100, recent: ["Fix the orb"], body: true, own: "sign in" }), /Fix the orb[\s\S]*sign in/);

for (const [reply, message] of [
  ["Add a sign-in page", "Add a sign-in page"],
  ['"Add a sign-in page."', "Add a sign-in page"],
  ["Commit message: **Fix the orb**\n\nThis fixes it.", "Fix the orb"],
  ["Here is the commit message:\n```\nfix: keep the orb lit\n```", "fix: keep the orb lit"],
  ["<think>\nhm\n</think>\n\nUpdate the map", "Update the map"],
  ["<think>\nstill thinking", ""],
  ["Here's", ""], // as it streams
  [`Update the map so that it loads. ${"It is better now. ".repeat(20)}`, "Update the map so that it loads"],
]) assert.equal(tidyMessage(reply), message);
assert.ok(tidyMessage("word ".repeat(80)).length <= 120);
assert.equal(tidyMessage("```\nAdd it\n\n\n- One (`a.ts`).\n- Two.\n```", true), "Add it\n\n- One (`a.ts`).\n- Two.");

console.log("commit message ok");
