// The Graph of Thought laid out as processes: one per root (a wake, a message, a command), each a tree drawn with
// rails. A thought hangs under its first parent; the other thoughts it came from (an aggregate, a refine) are its
// `joins`. The ones right before it on its rail stand on a lane beside the rail that forks off and merges back into it
// (`into`: the recalls gathered into one context); any other is only named on its row, not drawn: lines that only ever
// run down a rail or the one lane beside it can't cross or cover each other. What grows from the last thought on a rail stays on that rail (retrieve, then generate, then
// refine), so a long train reads top to bottom without marching off to the right. Pure, so layout.check.ts runs it in Node.
import type { Thought } from "./mind";

/** A thought on its rail. `joins`: its parents besides the one it hangs under. `branches`: the thoughts that fork off it.
 *  `into`: the thought just below on the rail that it was joined into, so it stands on the lane that merges there. */
export type Step = { t: Thought; joins: string[]; branches: Step[]; into: string | null };
/** One root and everything that grew from it. `init`: a boot (its root is a wake), kept apart from the conversation. */
export type Process = { root: Thought; steps: Step[]; count: number; active: number; failed: number; init: boolean };

export function processes(thoughts: Thought[]): Process[] {
  const kids = new Map<string, Thought[]>(thoughts.map((t) => [t.id, []]));
  const roots: Thought[] = [];
  // Thoughts arrive in order, so a thought's parents are already known. A parent may have fallen off the end of the log.
  const under = (t: Thought) => t.parents.find((p) => kids.has(p));
  for (const t of thoughts) {
    const parent = under(t);
    if (parent) kids.get(parent)!.push(t);
    else roots.push(t);
  }
  /** Which later sibling each of `own` was joined into. Only an unbroken run right before that sibling counts, so a lane
   *  never passes a thought that isn't on it. */
  const lanes = (own: Thought[]) => {
    const into = new Map<string, string>();
    for (let i = own.length - 1; i > 0; i--) {
      const joined = own[i];
      while (i > 0 && joined.parents.includes(own[i - 1].id)) into.set(own[--i].id, joined.id);
    }
    return into;
  };
  /** The rail under `t`: its children, then on down the same rail whatever grew from the last of them. Only a child
   *  with later siblings forks: its own children branch off it. */
  const rail = (t: Thought): Step[] => {
    const own = kids.get(t.id)!;
    const last = own.at(-1);
    const into = lanes(own);
    const steps = own.map((k): Step => ({ t: k, joins: k.parents.filter((p) => p !== under(k) && kids.has(p)), branches: k === last ? [] : rail(k), into: into.get(k.id) ?? null }));
    return last ? [...steps, ...rail(last)] : steps;
  };
  return roots.map((root) => {
    const steps = rail(root);
    const all = [root, ...flat(steps)];
    return {
      root,
      steps,
      count: all.length,
      active: all.filter((t) => t.status === "active").length,
      failed: all.filter((t) => t.status === "failed").length,
      init: root.operation === "wake",
    };
  });
}

const flat = (steps: Step[]): Thought[] => steps.flatMap((s) => [s.t, ...flat(s.branches)]);
