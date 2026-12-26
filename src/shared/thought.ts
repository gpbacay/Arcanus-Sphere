// The data of a Chain of Thought and the small pure rules about it (what a step was, how long, what the heading says),
// kept out of the component so thought.check.ts can run them in Node. No imports: Node strips types, not the `@/` alias.

export type ThoughtStatus = "complete" | "active" | "pending" | "failed";
export type ThoughtKind = "think" | "search" | "read" | "tool" | "write";

/** One step as data, for a trace you stored or streamed. `steps` are its sub-steps. */
export type ThoughtStep = {
  label: string;
  description?: string;
  status?: ThoughtStatus;
  results?: string[];
  steps?: ThoughtStep[];
  /** What the step was, for its icon and the heading's count. Guessed from the label when absent (kindOf). */
  kind?: ThoughtKind;
  /** How long it took, shown when a second or more. */
  ms?: number;
  /** What came back, verbatim: a tool's result, what the sites said. Drawn in a card, in monospace. */
  output?: string;
};

/** "1s", "17s", "2m 5s". Never under a second. */
export function span(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  return total < 60 ? `${total}s` : `${Math.floor(total / 60)}m ${total % 60}s`;
}

// ponytail: labels, not a field every producer sets. Chats saved before `kind` existed have only labels, so this is
// needed either way; set `kind` at a producer when its label is guessed wrong.
const GUESSES: [ThoughtKind, RegExp][] = [
  ["think", /^hippocampus|^read the message|\barc 1\b|^personality|^context$/i],
  ["write", /\b(?:wrote|writing|spoke|said|smollm2|qwen3|claude|paradee)\b/i],
  ["search", /\bsearch|^checked the web|^looked (?:for|through)|\bsites? agree/i],
  ["read", /\b(?:read|recalled|books?|notes?|memory|lore|page|files?|instructions|almanac)\b/i],
];

export function kindOf(step: ThoughtStep): ThoughtKind {
  if (step.kind) return step.kind;
  return GUESSES.find(([, pattern]) => pattern.test(step.label))?.[0] ?? "tool";
}

/** A step that failed: said so, or a boot step whose first result is "failed" (saved boot logs). */
export function failed(step: ThoughtStep): boolean {
  return step.status === "failed" || step.results?.[0] === "failed";
}

/** What a step holds: how many steps, and how many of them, or of theirs, failed. One that failed counts once, not again for what failed in it. */
export function within(step: ThoughtStep): { steps: number; failures: number } {
  const steps = step.steps ?? [];
  return { steps: steps.length, failures: steps.reduce((sum, s) => sum + (failed(s) ? 1 : within(s).failures), 0) };
}

const NOUNS: [ThoughtKind, string, string][] = [["search", "search", "searches"], ["read", "read", "reads"], ["tool", "tool", "tools"]];

/** "1 search, 2 reads, 1 tool": the top-level steps that searched, read or ran something. "" when none did. */
export function summary(steps: ThoughtStep[]): string {
  const kinds = steps.map(kindOf);
  return NOUNS.map(([kind, one, many]) => [kinds.filter((k) => k === kind).length, one, many] as const)
    .filter(([count]) => count > 0)
    .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`)
    .join(", ");
}

/** The heading's words: "Thought" when it only thought and wrote, "Worked for" when it searched, read or ran something. */
export function heading(steps: ThoughtStep[], ms?: number): { verb: "Thought" | "Worked for"; time: string; summary: string } {
  const said = summary(steps);
  return { verb: said ? "Worked for" : "Thought", time: ms === undefined ? "" : span(ms), summary: said };
}

/** What a live heading says: the newest step in progress, in its own words, else "Thinking". */
export function doing(steps: ThoughtStep[]): string {
  const now = steps.findLast((step) => step.status === "active");
  return now ? now.description || now.label : "Thinking";
}

/** Each step's `ms` from when it first showed: times[i] to times[i + 1], the last to `end`. Under a second, or already set: left alone. */
export function timed(steps: ThoughtStep[], times: number[], end: number): ThoughtStep[] {
  return steps.map((step, index) => {
    const from = times[index];
    if (step.ms !== undefined || from === undefined) return step;
    const ms = (times[index + 1] ?? end) - from;
    return ms >= 1000 ? { ...step, ms } : step;
  });
}
