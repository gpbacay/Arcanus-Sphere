// What a reply keeps of the pictures it looked at: a card under it draws the outlines over them (chat/SeenCard.tsx). Pure,
// so ask.check.ts runs it in Node.
import { mediaKind, type MediaKind } from "../../shared/media-kind.ts"; // eslint-disable-line no-restricted-imports -- Node runs this file and can't resolve "@/"
import type { Moment } from "./ask.ts";
import type { Thing } from "./objects.ts";

export type Shown = { path: string; kind: MediaKind; width: number; height: number; /** Where something was found: one for a picture. */ moments: Moment[] };

const MOST = { shown: 6, moments: 12, things: 40, loops: 8, points: 600 };

const share = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 1;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

function savedThing(value: unknown): Thing[] {
  const v = value as Partial<Thing> | null;
  if (!v || typeof v.name !== "string" || !share(v.score) || !Array.isArray(v.box) || v.box.length !== 4 || !v.box.every(share)) return [];
  const outline = list(v.outline).filter((loop): loop is number[] => Array.isArray(loop) && loop.length >= 6 && loop.length % 2 === 0 && loop.length <= MOST.points && loop.every(share));
  return [{ name: v.name.slice(0, 40), score: v.score, box: v.box, outline: outline.slice(0, MOST.loops) }];
}

/** What was kept with a message, checked field by field: it may be from an older version, or edited. */
export function savedShown(value: unknown): Shown[] | undefined {
  const all = list(value).flatMap((item): Shown[] => {
    const v = item as Partial<Shown> | null;
    const kind = typeof v?.path === "string" ? mediaKind(v.path) : null;
    if (!v || !kind || !(Number(v.width) > 0) || !(Number(v.height) > 0)) return [];
    const moments = list(v.moments).flatMap((m): Moment[] => {
      const { at, things } = (m ?? {}) as Partial<Moment>;
      return typeof at === "number" && at >= 0 && Number.isFinite(at) ? [{ at, things: list(things).flatMap(savedThing).slice(0, MOST.things) }] : [];
    });
    return [{ path: v.path!, kind, width: Number(v.width), height: Number(v.height), moments: moments.slice(0, MOST.moments) }];
  });
  return all.length ? all.slice(0, MOST.shown) : undefined;
}
