// Split terminals, as in VS Code: terminals side by side in one group, the group shown as one, and the list down the
// right drawing each group's members joined (┌ ├ └). Pure, so split.check.ts runs it in Node.

type Grouped = { id: number; group: number };

/** The terminals with `fresh` put in `from`'s group, right after that group's last member, so a group stays together. */
export function splitInto<T extends Grouped>(terms: T[], from: number, fresh: T): T[] {
  const group = terms.find((t) => t.id === from)?.group ?? fresh.group;
  const joined = { ...fresh, group };
  const last = terms.findLastIndex((t) => t.group === group);
  return last < 0 ? [...terms, joined] : [...terms.slice(0, last + 1), joined, ...terms.slice(last + 1)];
}

/** How a terminal is drawn in the list: alone, or the first, a middle or the last of a split group. */
export function splitMark(terms: Grouped[], t: Grouped) {
  const group = terms.filter((x) => x.group === t.group);
  if (group.length < 2) return "";
  return t === group[0] ? "┌" : t === group.at(-1) ? "└" : "├";
}
