// The tabs of Arcanus's browser, without the browser: their order, which one is shown after one closes, and what each is
// called. Pure (no imports), so tabs.check.ts runs it in Node. client.ts keeps the tabs; src/pages/api/browser.ts keeps
// their pages.

/** What the tab strip draws for a tab. */
export type Strip = {
  id: string;
  title: string;
  /** Its address, for its tooltip. */
  url: string;
  loading: boolean;
  /** Its page is in the live browser, not the reader. */
  live: boolean;
  /** Nothing is open in it: a new tab. */
  blank: boolean;
};

// ponytail: 12 tabs, the same as the live browser's own limit (src/pages/api/browser.ts). Each live tab is a page in a
// browser process on this computer.
export const MAX_TABS = 12;

/** Where a new tab goes: after `after` (the tab that opened it), or at the end. */
export function opened(order: string[], id: string, after?: string): string[] {
  const at = after ? order.indexOf(after) : -1;
  return at < 0 ? [...order, id] : [...order.slice(0, at + 1), id, ...order.slice(at + 1)];
}

/** The tabs left after `id` closes, and the one shown: the same if it wasn't `id`, else the one that was to its right,
 *  else to its left, as Chrome does. "" when none is left. */
export function afterClose(order: string[], id: string, active: string): { order: string[]; active: string } {
  const at = order.indexOf(id);
  if (at < 0) return { order, active };
  const left = order.filter((t) => t !== id);
  return { order: left, active: active === id ? (left[at] ?? left[at - 1] ?? "") : active };
}

/** What a loading address is called: the words searched for, or the site. */
function named(target: string): string {
  return target.startsWith("search:") ? target.slice(7).trim() : target.replace(/^[a-z][a-z0-9+.-]*:\/\/(?:www\.)?/i, "").replace(/[/?#].*$/, "");
}

/**
 * A tab's name. While it loads, what is loading (a site, or the words searched for); then the page's own title, from the
 * live browser (which follows the page as it changes it) or the reader; then the words of a results page; else "New tab".
 */
export function tabTitle(t: { loading?: string; live?: string; page?: string; query?: string }): string {
  return (t.loading ? named(t.loading) : "") || t.live?.trim() || t.page?.trim() || t.query?.trim() || "New tab";
}
