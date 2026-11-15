// Where a position is, in words: pure functions, so geo.check.ts runs them in Node. The places are Natural Earth's
// populated places (public domain), shipped in public/geo/places.json so naming a place works offline.

/** One reading of this device's position. `at`: when it was taken (ms since epoch). `accuracy`: metres. */
export type Fix = { lat: number; lon: number; accuracy: number; at: number; altitude?: number | null; heading?: number | null; speed?: number | null };
/** A populated place: [name, region, country, lat, lon, population]. */
export type Place = [string, string, string, number, number, number];
export type Near = { place: Place; km: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine). */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number) {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The position to show after a new reading. Readings wobble inside their accuracy circle even when the device is
 * still (a desktop's Wi-Fi fix by hundreds of metres), and the dot wandered with them. So the dot stays put unless the
 * device moved farther than either reading's accuracy (and 10 m), or the new reading is at least twice as sharp. Either
 * way the kept fix carries the new reading's time, so it is still live.
 */
export function steady(prev: Fix | null, next: Fix): Fix {
  if (!prev) return next;
  const moved = distanceKm(prev.lat, prev.lon, next.lat, next.lon) * 1000;
  if (next.accuracy * 2 <= prev.accuracy || moved > Math.max(10, prev.accuracy, next.accuracy)) return next;
  return { ...prev, at: next.at };
}

/** The closest place to a position. ponytail: a linear scan of ~7,000 places, well under a millisecond. */
export function nearest(places: Place[], lat: number, lon: number): Near | null {
  let best: Near | null = null;
  for (const place of places) {
    const km = distanceKm(lat, lon, place[3], place[4]);
    if (!best || km < best.km) best = { place, km };
  }
  return best;
}

/** "Davao, Davao del Sur, Philippines", or "about 40 km from Davao, Philippines" when the closest place is far. */
export function placeName(near: Near | null) {
  if (!near) return "somewhere I can't name";
  const [name, region, country] = near.place;
  const full = [name, region !== name ? region : "", country].filter(Boolean).join(", ");
  return near.km < 15 ? `in or near ${full}` : `about ${Math.round(near.km)} km from ${name}, ${country}`;
}

/** How long ago, in words a voice can say. */
export function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 10 ? "just now" : s < 90 ? `${s} seconds ago` : s < 5400 ? `${Math.round(s / 60)} minutes ago` : `${Math.round(s / 3600)} hours ago`;
}

/** Latitude and longitude, written so they read and speak the same. */
export const coordinates = (fix: Fix) => `latitude ${fix.lat.toFixed(4)}, longitude ${fix.lon.toFixed(4)}`;

// ------------------------------------------------------------------ the way to a place

/** A place a geocoder returned. `kind` is the OSM value (town, village, street). `detail` is the city and country. */
export type Hit = { name: string; lat: number; lon: number; kind: string; detail: string };
/** What "how far from me is Toril" asks for. `from` is null when the start is this device. */
export type TripAsk = { from: string | null; to: string; mode: "driving" | "foot" };

const ME = String.raw`(?:me|here|us)`;
const NOT_PLACE = /^(?:it|that|this|there|moon|sun|earth|sky|too far|far|long|away)$/i;
/** OSM values that are a place, not a road or a shop. A nearer street of the same name loses to one of these. */
const PLACE_KIND = new Set(["city", "town", "village", "suburb", "neighbourhood", "locality", "municipality", "hamlet", "county", "administrative", "state", "district", "quarter", "borough"]);

const asked = (text: string) => text.trim().replace(/[?.!]+$/g, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").replace(/\s+please$/i, "").trim();

/** A place name, or null when the words are not one ("the moon", a number, "from me"). */
function asPlace(raw: string): string | null {
  const name = raw.trim().replace(/[?.!]+$/g, "").replace(/^(?:the|a|an)\s+/i, "").replace(/\s+/g, " ").trim();
  if (!/^[\p{L}][\p{L}\s.'-]{0,80}$/u.test(name) || NOT_PLACE.test(name) || new RegExp(String.raw`^${ME}$`, "i").test(name)) return null;
  return name;
}

const trip = (from: string | null, to: string | null, mode: TripAsk["mode"]): TripAsk | null => (to ? { from, to, mode } : null);

/**
 * A question about the way somewhere, or null. "How far from me is Toril", "how long to get to Toril",
 * "directions from Digos to Toril". "Where is Paris" and "take me to a site" are not this: those already have routes.
 */
export function tripAsk(text: string): TripAsk | null {
  const t = asked(text);
  const mode: TripAsk["mode"] = /\bwalk(?:ing)?\b/i.test(t) ? "foot" : "driving";
  let m = t.match(new RegExp(String.raw`^how far(?: away)? from ${ME}(?: is| to) (.+)$`, "i"));
  if (m) return trip(null, asPlace(m[1]), mode);
  m = t.match(new RegExp(String.raw`^how far(?: away)? is (.+?) from ${ME}$`, "i"));
  if (m) return trip(null, asPlace(m[1]), mode);
  m = t.match(/^how far(?: away)? (?:am i|are we) from (.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode);
  m = t.match(/^how long(?: will it take| does it take| would it take)?(?: for me)? to (?:get to |travel to |drive to |walk to |go to |reach )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode);
  m = t.match(/^(?:show me the way to |(?:show me |get |give me )?directions to |how (?:do i|can i) get to )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode);
  const between = (origin: string, dest: string) => {
    const me = new RegExp(String.raw`^${ME}$`, "i").test(origin.trim());
    const from = me ? null : asPlace(origin);
    return me || from ? trip(from, asPlace(dest), mode) : null;
  };
  m = t.match(/^(?:directions|route) from (.+?) to (.+)$/i);
  if (m) return between(m[1], m[2]);
  m = t.match(new RegExp(String.raw`^how far(?: away)? (?:is it )?from (.+?) to (.+)$`, "i"));
  if (m) return between(m[1], m[2]);
  m = t.match(/^how far(?: away)? is (.+?) from (.+)$/i);
  if (m) return between(m[2], m[1]);
  m = t.match(/^from (.+?) to (.+)$/i);
  if (m) return between(m[1], m[2]);
  m = t.match(/^how far(?: away)? is (.+)$/i);
  if (m && !/\bfrom\b/i.test(m[1])) return trip(null, asPlace(m[1]), mode);
  return null;
}

/** Every populated place whose name is `query`, the closest to a position first. `others` is how many share the name. */
export function closestCalled(places: Place[], query: string, lat: number, lon: number): { place: Place; others: number } | null {
  const q = query.trim().toLowerCase();
  const named = places.filter((p) => p[0].toLowerCase() === q);
  if (!named.length) return null;
  let best = named[0];
  let bestKm = distanceKm(lat, lon, best[3], best[4]);
  for (const place of named.slice(1)) {
    const km = distanceKm(lat, lon, place[3], place[4]);
    if (km < bestKm) {
      best = place;
      bestKm = km;
    }
  }
  return { place: best, others: named.length - 1 };
}

/**
 * The hit to navigate to. An exact name wins over a longer one ("Toril" over "Toril District"), a place wins over a
 * street of that name, and of what remains the closest to `lat`/`lon` wins. `others`: further places with that name.
 * ponytail: the closest of the hits handed in, not a second search. The geocoder is what must return the nearby ones.
 */
export function pickHit(hits: Hit[], query: string, lat: number, lon: number): { hit: Hit; others: number } | null {
  const q = query.trim().toLowerCase();
  const exact = hits.filter((h) => h.name.toLowerCase() === q);
  const pool = exact.length ? exact : hits.filter((h) => h.name.toLowerCase().startsWith(q));
  const use = pool.length ? pool : hits;
  const places = use.filter((h) => PLACE_KIND.has(h.kind));
  const candidates = places.length ? places : use;
  let best: Hit | null = null;
  let bestKm = Infinity;
  for (const hit of candidates) {
    const km = distanceKm(lat, lon, hit.lat, hit.lon);
    if (km < bestKm) {
      best = hit;
      bestKm = km;
    }
  }
  if (!best) return null;
  const same = (exact.length ? exact : candidates).filter((h) => PLACE_KIND.has(h.kind) && h !== best);
  return { hit: best, others: same.length };
}

export const formatKm = (km: number) => (km < 1 ? `${Math.max(1, Math.round(km * 1000))} metres` : km < 10 ? `${Math.round(km * 10) / 10} km` : `${Math.round(km)} km`);

/** A duration a voice can say. */
export function formatSpan(minutes: number) {
  const m = Math.max(1, Math.round(minutes));
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"}`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hours = `${h} hour${h === 1 ? "" : "s"}`;
  return rest ? `${hours} ${rest} minute${rest === 1 ? "" : "s"}` : hours;
}

/** The spoken answer, and the short line the map's card shows. The two are the same numbers. */
export function wayReply(o: { to: string; from: string; km: number; minutes: number; road: boolean; others: number; mode: TripAsk["mode"] }) {
  const called = o.to.split(",")[0];
  const which = o.others > 0 ? ` I chose ${called}, the closest of ${o.others + 1} places named ${called} to ${o.from === "you" ? "you" : o.from}.` : "";
  const dist = formatKm(o.km);
  const time = formatSpan(o.minutes);
  const how = o.mode === "foot" ? "on foot" : "by road";
  const reply = o.road
    ? `${o.to} is ${dist} from ${o.from}, about ${time} ${how}. I opened the world map and drew the way.${which}`
    : `${o.to} is ${dist} from ${o.from} in a straight line, roughly ${time} ${o.mode === "foot" ? "on foot" : "if the road runs that way"}. I couldn't read the roads, so the line on the map is straight.${which}`;
  const label = `${dist} · ${time} ${o.road ? how : "straight line"} · ${o.to}`;
  return { reply, label };
}

/**
 * Arcanus's answer to "where am I" / "where are you". It runs on this device, so its position is the user's.
 * `live`: the fix comes from a running GPS watch; otherwise it is the last one kept.
 */
export function whereLine(fix: Fix, near: Near | null, { self, live, now }: { self: boolean; live: boolean; now: number }) {
  const lead = self ? "I run on this device, so I'm where you are" : "You're";
  const when = live ? "live from this device's location" : `last known position, ${ago(now - fix.at)}`;
  return `${lead}${self ? ": " : " "}${placeName(near)}. That's ${coordinates(fix)}, within about ${Math.round(fix.accuracy)} metres (${when}).`;
}
