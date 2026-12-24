// The order of the tabs in a strip (shared/ui/tab-strip.tsx), by their keys: moving one, and for the Artifacts' keeping the
// order you dragged them into. Pure, so tab-order.check.ts runs it in Node.

/** Settings is a tab only while it is open: it takes no place for good. */
const passing = (key: string) => key === "settings";

/** The tabs in your order. One it doesn't know (a new artifact) goes to the end. */
export const arranged = (keys: string[], saved: string[]): string[] => [...saved.filter((k) => keys.includes(k)), ...keys.filter((k) => !saved.includes(k))];

/** `key` moved to just before `before`, or to the end when that is null. The same array comes back when nothing moves. */
export function movedTo(order: string[], key: string, before: string | null): string[] {
  const next = order.filter((k) => k !== key);
  const at = before === null ? next.length : next.indexOf(before);
  if (at < 0 || !order.includes(key)) return order;
  next.splice(at, 0, key);
  return next.every((k, i) => k === order[i]) ? order : next;
}

/** `key` one place to the left (-1) or the right (1). */
export function nudged(order: string[], key: string, step: -1 | 1): string[] {
  const at = order.indexOf(key);
  if (at < 0 || at + step < 0 || at + step >= order.length) return order;
  return movedTo(order, key, step < 0 ? order[at - 1] : (order[at + 2] ?? null));
}

/** What to remember: this order, and an artifact that has no tab now (turned off) still after the one it followed. */
export function kept(order: string[], saved: string[]): string[] {
  const next = [...order];
  saved.forEach((key, i) => {
    if (next.includes(key) || passing(key)) return;
    const after = saved.slice(0, i).findLast((k) => next.includes(k));
    next.splice(after === undefined ? 0 : next.indexOf(after) + 1, 0, key);
  });
  return next;
}

/** The tabs open now: the ones there were, less those that are gone, with the one in use among them. The same array comes
 *  back when nothing changes. */
export function openNow(open: string[], current: string, all: string[]): string[] {
  const next = open.filter((k) => all.includes(k));
  if (current && !next.includes(current)) next.push(current);
  return next.length === open.length && next.every((k, i) => k === open[i]) ? open : next;
}

/** The tab beside `key`, for when it closes: the next one, or the one before the last. */
export function beside(order: string[], key: string): string | undefined {
  const at = order.indexOf(key);
  return order[at + 1] ?? order[at - 1];
}
