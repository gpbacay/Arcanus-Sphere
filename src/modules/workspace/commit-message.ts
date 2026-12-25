// The commit message Arcanus writes: what the language model reads of the changes, and its reply tidied.
// Pure data, no React and no model, so commit-message.check.ts runs it in Node. write-commit.ts asks the model.

export type Patch = { path: string; text: string };
export type Changed = { code: string; path: string };
type Turn = { role: "system" | "user" | "assistant"; content: string };

const DID: Record<string, string> = { A: "Added", D: "Deleted", R: "Renamed", "?": "Added" };
/** Changed by a tool, not by hand: its name says enough. */
const MADE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|next-env\.d\.ts)$|\.(?:lock|map|tsbuildinfo|snap|svg)$|\.min\.\w+$/i;
/** May hold a key or a password: a cloud model may be the one reading, so only its name is ever told. */
const SECRET = /(?:^|\/)\.env(?!\.example$)[^/]*$|\.(?:pem|key|p12|pfx|jks|keystore)$|(?:^|\/)(?:id_[a-z0-9]+|\.npmrc|\.netrc|[^/]*(?:credential|secret)[^/]*)$/i;
/** Whether what is in the file is shown to the model, beside its name. */
export const telling = (path: string) => !MADE.test(path) && !SECRET.test(path);

/** What `git diff` printed -> the lines each file gained and lost. A file with no text of its own (a picture) is left out. */
export function patches(diff: string): Patch[] {
  return diff
    .split(/^diff --git /m)
    .slice(1)
    .flatMap((part) => {
      const at = part.search(/^@@/m);
      if (at < 0) return [];
      const named = (side: string) => part.slice(0, at).match(new RegExp(`^${side} "?[ab]/(.+?)"?\\s*$`, "m"))?.[1];
      const path = named("\\+\\+\\+") ?? named("---"); // a deleted file has only its old name
      const text = part
        .slice(at)
        .split("\n")
        .filter((line) => /^[+-]\s*\S/.test(line))
        .map((line) => line[0] + line.slice(1).trim())
        .join("\n");
      return path && text ? [{ path, text }] : [];
    });
}

const SHARE = 300; // characters: less of a file than this says nothing

/** The most changed files, as much of each as fits `room` characters together: what a short one leaves, a long one gets. */
function excerpts(all: Patch[], room: number) {
  const picked = all
    .filter((p) => telling(p.path))
    .sort((a, b) => b.text.length - a.text.length)
    .slice(0, Math.max(1, Math.floor(room / SHARE)))
    .reverse();
  let left = room;
  return picked
    .map((p, i) => {
      const text = p.text.slice(0, Math.floor(left / (picked.length - i)));
      left -= text.length;
      return `${p.path}\n${text}`;
    })
    .reverse()
    .join("\n\n");
}

/** The files changed, one a line, up to `room` characters of them. */
function names(changes: Changed[], room: number) {
  const lines: string[] = [];
  let left = room;
  for (const { code, path } of changes) {
    const line = `${DID[code] ?? "Changed"} ${path}`;
    if ((left -= line.length + 1) < 0 && lines.length) return [...lines, `and ${changes.length - lines.length} more files`].join("\n");
    lines.push(line);
  }
  return lines.join("\n");
}

const ONE_LINE =
  "You write git commit messages. Reply with the message only: one line of at most 72 characters that starts with a verb, like Add, Fix or Update, and says what the changes do as a whole. No quotes, no file list, no explanation.";
const WITH_BODY =
  "You write git commit messages. Reply with the message only, no quotes and no code fence. The first line starts with a verb, like Add, Fix or Update, and says what the changes do as a whole, in at most 100 characters. Unless the change is small, leave a blank line after it and write one to five bullets starting with \"- \", each saying what one part of the change does and why, with its main files in backticks. Say only what the changes show.";

/**
 * What the model is asked. `room`: how many characters of the changes it may read. `own`: what you had typed, which it
 * builds on. `body`: a cloud model writes, so bullets under the first line are asked for, and `recent`, your last
 * messages, are there to write like. A small model gets one line right at most, and would copy those.
 */
export function commitTurns({ changes, patches: all, room, own = "", body = false, recent = [] }: { changes: Changed[]; patches: Patch[]; room: number; own?: string; body?: boolean; recent?: string[] }): Turn[] {
  const lines = excerpts(all, (room * 2) / 3);
  const ask = [
    `Files:\n${names(changes, room / 3)}`,
    lines ? `Lines added (+) and removed (-):\n${lines}` : "",
    body && recent.length ? `The last commit messages here, for their style only:\n\n${recent.join("\n\n---\n\n")}` : "",
    own ? `The author's own words for this commit, to build on: ${own}` : "",
    "Write the commit message.",
  ]
    .filter(Boolean)
    .join("\n\n");
  if (body) return [{ role: "system", content: WITH_BODY }, { role: "user", content: ask }];
  return [
    { role: "system", content: ONE_LINE },
    { role: "user", content: "Files:\nChanged src/cart/total.ts\n\nLines added (+) and removed (-):\nsrc/cart/total.ts\n-return sum;\n+return Math.max(0, sum - discount);\n\nWrite the commit message." },
    { role: "assistant", content: "Fix cart total going below zero when a discount is applied" },
    { role: "user", content: ask },
  ];
}

const LONGEST = 120;
const AROUND = /^(?:here(?:'s| is)\b.*|(?:git\s+)?commit(?:\s+message)?|text|plaintext|bash|sure[,!].*):?$/i;

/** The model's reply as a commit message: out of any quotes, code fence or "Commit message:" around it. Its first line
 *  alone, or, with `body`, what follows it too. */
export function tidyMessage(reply: string, body = false) {
  const lines = reply.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, "").split("\n").filter((l) => !/^\s*```/.test(l));
  const bare = (l: string) => l.replace(/^[\s>*#`"'“-]+/, "").replace(/^(?:the\s+)?(?:git\s+)?(?:commit\s+)?message\s*:\s*/i, "").replace(/^["'`“*\s]+|["'`”*\s]+$/g, "");
  const at = lines.findIndex((l) => bare(l) && !AROUND.test(bare(l)));
  if (at < 0) return "";
  const line = bare(lines[at]);
  const rest = lines.slice(at + 1).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (body && rest) return `${line}\n\n${rest}`;
  // A small model may go on: its first sentence, else as many whole words as fit.
  const short = line.length > LONGEST ? (line.match(/^.{15,119}?[.;](?=\s)/)?.[0] ?? line.slice(0, LONGEST).replace(/\s+\S*$/, "")) : line;
  return short.replace(/[.;,:\s]+$/, "");
}
