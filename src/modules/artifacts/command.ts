// The pure part of Arcanus's hold on its artifacts: which messages ask it to list, open, make, edit, rename, turn off,
// turn on, delete or restore one, and which artifact a name means. No browser, so command.check.ts runs it in Node and
// the router (brain/routes.ts) imports it.

export type ArtifactCommand =
  | { kind: "list" }
  | { kind: "new"; name: string }
  | { kind: "open" | "edit" | "delete" | "disable" | "enable" | "restore"; name: string }
  | { kind: "rename"; name: string; to: string };

/** The shipped artifacts by what people call them, so "open the world map" needs no "artifact". */
const KNOWN: Record<string, string> = {
  sphere: "sphere.html",
  "ar engine": "sphere.html",
  "view in ar": "sphere.html",
  orb: "sphere.html",
  "3d viewer": "sphere.html",
  "graph of thought": "graph-of-thought.html",
  "graph of thoughts": "graph-of-thought.html",
  "thought graph": "graph-of-thought.html",
  "search engine": "search-engine.html",
  "world map": "world-map.html",
  "map engine": "world-map.html",
  map: "world-map.html",
  "planner engine": "planner-engine.html",
  planner: "planner-engine.html",
  "graph engine": "knowledge-graph",
  "knowledge graph": "knowledge-graph",
  "code editor": "editor",
};
/** The two that are pages built into Arcanus, not files: opened, but not edited, renamed or removed. */
export const builtInPage = (name: string) => {
  const id = KNOWN[name.trim().toLowerCase()];
  return id === "knowledge-graph" ? { id, title: "Graph Engine" } : id === "editor" ? { id, title: "Code editor" } : null;
};

const VERBS: [RegExp, ArtifactCommand["kind"]][] = [
  [/^(?:open|show(?: me)?|run|launch|start|switch to|go to)$/i, "open"],
  [/^(?:edit|change|modify|rewrite)(?: the code (?:of|for))?$/i, "edit"],
  [/^(?:delete|remove|uninstall)$/i, "delete"],
  [/^(?:disable|hide|turn off|switch off)$/i, "disable"],
  [/^(?:enable|unhide|turn on|switch on|bring back)$/i, "enable"],
  [/^(?:restore|reset)$/i, "restore"],
];
const VERB = /^(open|show(?: me)?|run|launch|start|switch to|go to|(?:edit|change|modify|rewrite)(?: the code (?:of|for))?|delete|remove|uninstall|disable|hide|turn off|switch off|enable|unhide|turn on|switch on|bring back|restore|reset)\s+(.+)$/i;
const LIST = /^(?:(?:list|show(?: me)?|open)\s+(?:all\s+(?:of\s+)?)?(?:(?:the|my|your)\s+)?artifacts(?: pane)?|(?:what|which) artifacts (?:do (?:you|i|we) have|are there|are (?:on|off|installed)))$/i;
const NEW = /^(?:make|create|build|add|start|write)\s+(?:me\s+)?(?:a|an)\s+(?:new\s+)?artifact(?:\s+page)?(?:\s+(?:called|named|for))?\s+(.+)$|^new artifact\s+(.+)$/i;
/** "make a timer artifact", "build me a todo list artifact": the name before "artifact". */
const NEW_NAMED = /^(?:make|create|build|add|write)\s+(?:me\s+)?(?:a|an)\s+(?:new\s+)?(.+?)\s+artifact(?:\s+page)?$/i;
const RENAME = /^rename\s+(.+?)\s+to\s+(.+)$/i;

const unquote = (s: string) => s.trim().replace(/^["“']|["”']$/g, "").trim();

/**
 * The artifact a phrase names, as said: "the timer artifact" -> "timer", "the world map" -> "world map". Only a phrase
 * that says "artifact", names an .html file, or is a shipped artifact's name counts: "open github" and "remove the
 * stain" are not about artifacts.
 */
function named(phrase: string): string | null {
  const p = unquote(phrase.replace(/^(?:the|my|your|this|that)\s+/i, ""));
  const m = p.match(/^(.+?)\s+artifact(?:\s+page)?$/i) ?? p.match(/^artifact(?:\s+page)?\s+(?:called|named)\s+(.+)$/i);
  if (m) return unquote(m[1]) || null;
  if (/^[\w.-]+\.html?$/i.test(p)) return p;
  return Object.hasOwn(KNOWN, p.toLowerCase()) ? p : null;
}

/** What a message asks Arcanus to do with its artifacts, or null when it asks nothing of the kind. */
export function artifactCommand(input: string): ArtifactCommand | null {
  const text = input.trim().replace(/[.!?]+$/, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").replace(/\s+please$/i, "").trim();
  if (LIST.test(text)) return { kind: "list" };
  let m = text.match(NEW) ?? text.match(NEW_NAMED);
  if (m) {
    const name = unquote(m[1] ?? m[2]);
    return name ? { kind: "new", name } : null;
  }
  m = text.match(RENAME);
  if (m) {
    const name = named(m[1]);
    const to = unquote(m[2]);
    return name && to ? { kind: "rename", name, to } : null;
  }
  m = text.match(VERB);
  if (!m) return null;
  const kind = VERBS.find(([re]) => re.test(m[1]))![1] as Exclude<ArtifactCommand["kind"], "list" | "new" | "rename">;
  const name = named(m[2]);
  return name ? { kind, name } : null;
}

const norm = (s: string) => s.toLowerCase().replace(/\.html?(?:\.off)?$/, "").replace(/[-_\s]+/g, " ").trim();

/** The artifact `said` means among `items` (by file name, by <title>, or by a shipped artifact's common name). */
export function matchArtifact<T extends { name: string; title: string }>(said: string, items: T[]): T | undefined {
  const want = norm(said);
  const shipped = KNOWN[want];
  return items.find((a) => norm(a.name) === want || norm(a.title) === want || a.name === shipped);
}
