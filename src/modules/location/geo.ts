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

// ------------------------------------------------------------------ places in the world, and the way to them

/** A place a geocoder returned. `kind` is the OSM value (town, village, street). `detail` is the city, region and country. */
export type Hit = { name: string; lat: number; lon: number; kind: string; detail: string };
/** How the way is travelled: each has its own router, so a walk is timed as a walk. */
export type Mode = "driving" | "foot" | "cycling";
/** What "how far from me is Toril" asks for. `from` is null when the start is this device.
 *  `part`: far is the distance only, long is the time only, way is both and the turns. */
export type TripAsk = { from: string | null; to: string; mode: Mode; part: "far" | "long" | "way" };

const ME = String.raw`(?:me|here|us)`;
const NOT_PLACE = /^(?:it|that|this|there|moon|sun|earth|sky|too far|far|long|away)$/i;
/** Words a question about your own things starts with: "where is my file" is not a place. */
const MINE = /^(?:my|your|our|his|her|their|its|i|you|we|they|he|she|me|us|him|them)\b/i;
/** Things on this device, not in the world: "where is the settings button". */
const THING = /\b(?:files?|folders?|notes?|settings?|buttons?|menus?|code|source|artifacts?|chats?|conversations?|tabs?|pages?|terminal|editor|graph|skills?|memory|passwords?|keys?|options?|features?|apps?|documents?|downloads?|logs?|errors?|bugs?|functions?|commands?|history|cursor)\b/i;
/** OSM values that are a place, not a road or a shop. A nearer street of the same name loses to one of these. */
const PLACE_KIND = new Set(["city", "town", "village", "suburb", "neighbourhood", "locality", "municipality", "hamlet", "county", "administrative", "state", "district", "quarter", "borough", "country", "province", "region", "island"]);
/** A place this close to the start, with the very name asked, is the one meant: Toril ten minutes away, not one abroad. */
const NEAR_KM = 50;

const asked = (text: string) => text.trim().replace(/[?.!]+$/g, "").replace(/^(?:please|can you|could you|would you)\s+/i, "").replace(/\s+please$/i, "").trim();

/** A place name, or null when the words are not one ("the moon", a number, "from me", "my car"). "Paris, Texas" keeps its comma. */
function asPlace(raw: string): string | null {
  const name = raw.trim().replace(/[?.!]+$/g, "").replace(/^(?:the|a|an)\s+/i, "").replace(/\s+/g, " ").trim();
  if (!/^[\p{L}][\p{L}\s.,'-]{0,80}$/u.test(name) || NOT_PLACE.test(name) || MINE.test(name) || new RegExp(String.raw`^${ME}$`, "i").test(name)) return null;
  return name.replace(/,$/, "");
}

const trip = (from: string | null, to: string | null, mode: Mode, part: TripAsk["part"]): TripAsk | null => (to ? { from, to, mode, part } : null);

/**
 * A question about the way somewhere, or null. "How far from me is Toril", "how long to walk to Toril",
 * "directions from Digos to Toril", "distance between Paris and Berlin". "Where is Paris" is placeAsk's.
 */
export function tripAsk(text: string): TripAsk | null {
  const t = asked(text);
  const mode: Mode = /\bwalk(?:ing)?\b|\bon foot\b/i.test(t) ? "foot" : /\b(?:bike|biking|bicycle|cycl(?:e|ing))\b/i.test(t) ? "cycling" : "driving";
  const part: TripAsk["part"] = /^how far\b|\bdistance\b|\bfar apart\b/i.test(t) ? "far" : /^how long\b/i.test(t) ? "long" : "way";
  let m = t.match(new RegExp(String.raw`^how far(?: away)? from ${ME}(?: is| to) (.+)$`, "i"));
  if (m) return trip(null, asPlace(m[1]), mode, part);
  m = t.match(new RegExp(String.raw`^how far(?: away)? is (.+?) from ${ME}$`, "i"));
  if (m) return trip(null, asPlace(m[1]), mode, part);
  m = t.match(/^how far(?: away)? (?:am i|are we) from (.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode, part);
  m = t.match(/^how long(?: will it take| does it take| would it take)?(?: for me)? to (?:get to |travel to |drive to |walk to |cycle to |bike to |go to |reach )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode, part);
  m = t.match(/^(?:show me the way to |(?:show me |get |give me )?directions to |how (?:do i|can i) get to )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]), mode, part);
  const between = (origin: string, dest: string) => {
    const me = new RegExp(String.raw`^${ME}$`, "i").test(origin.trim());
    const from = me ? null : asPlace(origin);
    return me || from ? trip(from, asPlace(dest), mode, part) : null;
  };
  m = t.match(/^(?:what(?:'s| is) the )?distance (?:from|between) (.+?) (?:to|and) (.+)$/i) ?? t.match(/^how far apart are (.+?) and (.+)$/i) ?? t.match(/^how far is it between (.+?) and (.+)$/i);
  if (m) return between(m[1], m[2]);
  m = t.match(/^(?:directions|route) from (.+?) to (.+)$/i);
  if (m) return between(m[1], m[2]);
  m = t.match(new RegExp(String.raw`^how far(?: away)? (?:is it )?from (.+?) to (.+)$`, "i"));
  if (m) return between(m[1], m[2]);
  m = t.match(/^how far(?: away)? is (.+?) from (.+)$/i);
  if (m) return between(m[2], m[1]);
  m = t.match(/^from (.+?) to (.+)$/i);
  if (m) return between(m[1], m[2]);
  m = t.match(/^how far(?: away)? is (.+)$/i);
  if (m && !/\bfrom\b/i.test(m[1])) return trip(null, asPlace(m[1]), mode, part);
  return null;
}

/**
 * A question about where a place in the world is, or null: "where is Kyoto", "where's Mount Everest located",
 * "show me Lagos on the map", "what country is Timbuktu in". Not "where am I" (whereabouts) and not your own things.
 */
export function placeAsk(text: string): { place: string } | null {
  const t = asked(text);
  const m =
    t.match(/^where(?: in the world)?(?:'s| is| are)\s+(.+?)(?:\s+(?:located|situated|found|on (?:the|a) (?:world )?map))?$/i) ??
    t.match(/^(?:show|find|locate|point to|pin)(?: me)?\s+(.+?)\s+on (?:the|a) (?:world )?map$/i) ??
    t.match(/^(?:what|which) country is\s+(.+?)\s+in$/i) ??
    t.match(/^locate\s+(.+)$/i);
  const place = m ? asPlace(m[1]) : null;
  return place && !THING.test(place) ? { place } : null;
}

/** Every populated place whose name is `query`: the closest to a position first, else the most populous. `others` is how many share the name. */
export function closestCalled(places: Place[], query: string, lat?: number, lon?: number): { place: Place; others: number } | null {
  const q = query.split(",")[0].trim().toLowerCase();
  const named = places.filter((p) => p[0].toLowerCase() === q);
  if (!named.length) return null;
  const score = (p: Place) => (lat === undefined || lon === undefined ? -p[5] : distanceKm(lat, lon, p[3], p[4]));
  const best = named.reduce((a, b) => (score(b) < score(a) ? b : a));
  return { place: best, others: named.length - 1 };
}

/**
 * The place a name means. `near` is what the geocoder found around the start, `world` what it found with no start,
 * best known first. A place with exactly that name within NEAR_KM of the start wins (the Toril ten minutes away);
 * otherwise the best known in the world (Toledo is the Spanish city, not a hamlet of that name in the next province).
 * Something near that is not a place (a building, a shop) wins only when no place in the world has the name: the
 * mall down the road, yes; the "Toledo" apartments in Davao over Toledo, Spain, no.
 * "Paris, Texas" or "Paris in Texas" keeps only the ones in Texas. With no exact name anywhere ("the park"), the
 * closest of that kind of place ("park"), else of what was found near the start. `also`: other places with the name.
 */
export function choosePlace(query: string, near: Hit[], world: Hit[], lat?: number, lon?: number): { hit: Hit; also: Hit[] } | null {
  const [name, ...rest] = query.split(/\s*,\s*|\s+in\s+/i);
  const want = name.trim().toLowerCase();
  const within = rest.join(" ").trim().toLowerCase();
  const fits = (h: Hit) => !within || `${h.detail}`.toLowerCase().includes(within);
  const exact = (h: Hit) => h.name.toLowerCase() === want && fits(h);
  const km = (h: Hit) => (lat === undefined || lon === undefined ? Infinity : distanceKm(lat, lon, h.lat, h.lon));
  const street = (h: Hit) => (PLACE_KIND.has(h.kind) ? 0 : 1);
  const known = world.filter(exact);
  const placeAbroad = known.some((h) => PLACE_KIND.has(h.kind));
  const here = near.filter((h) => exact(h) && km(h) <= NEAR_KM && (!street(h) || !placeAbroad)).sort((a, b) => street(a) - street(b) || km(a) - km(b));
  const loose = near.filter((h) => fits(h) && h.name.toLowerCase().startsWith(want)).sort((a, b) => street(a) - street(b) || km(a) - km(b));
  // "The park", "a hospital": the name is a kind of place, so the closest of that kind.
  const kind = near.filter((h) => h.kind === want.replace(/s$/, "")).sort((a, b) => km(a) - km(b));
  const hit = here[0] ?? kind[0] ?? known[0] ?? near.filter(exact)[0] ?? loose[0] ?? world.filter(fits)[0] ?? near.filter(fits).sort((a, b) => km(a) - km(b))[0] ?? null;
  if (!hit) return null;
  const also: Hit[] = [];
  // Found close by, the name meant that place: others far off are noise. Chosen from the world, they say which it took.
  if (hit === here[0] || hit === kind[0]) return { hit, also };
  for (const h of [...known, ...near.filter(exact)]) {
    if (!PLACE_KIND.has(h.kind) || distanceKm(h.lat, h.lon, hit.lat, hit.lon) < 5 || [hit, ...also].some((a) => a.detail === h.detail)) continue;
    also.push(h);
  }
  return { hit, also: also.slice(0, 2) };
}

/** "Toril, Davao City" for a place near the start; "Toledo, Castile-La Mancha, Spain" for one far off, where the region and country say which. */
export function placeLabel(hit: Pick<Hit, "name" | "detail">, far: boolean) {
  const parts = hit.detail.split(",").map((p) => p.trim()).filter((p) => p && p.toLowerCase() !== hit.name.toLowerCase());
  return [hit.name, ...(far ? parts : parts.slice(0, 1))].join(", ");
}

/** A step of an OSRM route, as much of it as the directions read. */
export type RouteStep = {
  maneuver: { type: string; modifier?: string; exit?: number; bearing_after?: number };
  name?: string;
  ref?: string;
  distance: number;
  mode?: string;
  rotary_name?: string;
};
/** One instruction and the distance driven (or walked) after it, in km. */
export type Direction = { text: string; km: number };

const COMPASS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
const nth = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const side = (modifier = "") => modifier.replace(/^(?:slight|sharp) /, "");
const verb = (modifier = "") =>
  modifier === "uturn" ? "make a U-turn" : modifier === "straight" ? "go straight" : modifier.startsWith("slight ") ? `bear ${side(modifier)}` : `turn ${modifier}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The turn-by-turn directions, written from the route's own steps: every turn, road name and distance is the
 * router's, none is guessed. A roundabout and the exit from it are one instruction; two that say the same thing in a
 * row ("continue on MacArthur Highway") are one, their distances added.
 */
export function directions(steps: RouteStep[]): Direction[] {
  const out: Direction[] = [];
  const road = (s: RouteStep) => (s.name && s.ref ? `${s.name} (${s.ref})` : s.name || s.ref || "");
  const onto = (s: RouteStep, what: string) => (road(s) ? `${what} onto ${road(s)}` : what);
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const { type, modifier, exit } = s.maneuver;
    let km = s.distance / 1000;
    let text: string;
    if (s.mode === "ferry" && steps[i - 1]?.mode !== "ferry") text = road(s) ? `Take the ferry ${road(s)}` : "Take the ferry";
    else if (type === "depart") text = `Head ${COMPASS[Math.round((s.maneuver.bearing_after ?? 0) / 45) % 8]}${road(s) ? ` on ${road(s)}` : ""}`;
    else if (type === "arrive") text = `Arrive at your destination${modifier === "left" || modifier === "right" ? `, on the ${modifier}` : ""}`;
    else if (type === "roundabout" || type === "rotary") {
      const next = steps[i + 1];
      const leaving = next && /^exit (?:roundabout|rotary)$/.test(next.maneuver.type) ? next : null;
      if (leaving) {
        km += leaving.distance / 1000;
        i++;
      }
      text = onto(leaving ?? s, `At ${s.rotary_name ?? "the roundabout"}, take the ${nth(exit ?? 1)} exit`);
    } else if (type === "turn") text = onto(s, cap(verb(modifier)));
    else if (type === "end of road") text = onto(s, `At the end of the road, ${verb(modifier)}`);
    else if (type === "new name") text = road(s) ? `Continue onto ${road(s)}` : "Continue";
    else if (type === "continue") text = modifier === "uturn" ? onto(s, "Make a U-turn") : road(s) ? `Continue on ${road(s)}` : "Continue";
    else if (type === "merge") text = onto(s, `Merge${modifier ? ` ${side(modifier)}` : ""}`);
    else if (type === "on ramp") text = onto(s, `Take the ramp${modifier ? ` on the ${side(modifier)}` : ""}`);
    else if (type === "off ramp") text = onto(s, `Take the exit${modifier ? ` on the ${side(modifier)}` : ""}`);
    else if (type === "fork") text = onto(s, `Keep ${side(modifier) || "straight"} at the fork`);
    else if (type === "roundabout turn") text = onto(s, `At the roundabout, ${verb(modifier)}`);
    else text = road(s) ? `Continue on ${road(s)}` : "Continue";
    const last = out.at(-1);
    if (last && last.text === text) last.km += km;
    else out.push({ text, km });
  }
  return out;
}

export const formatKm = (km: number) =>
  km < 1 ? `${Math.max(1, Math.round(km * 1000))} metres` : km < 10 ? `${Math.round(km * 10) / 10} km` : `${Math.round(km).toLocaleString("en-US")} km`;

/** A duration a voice can say. */
export function formatSpan(minutes: number) {
  const m = Math.max(1, Math.round(minutes));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (m < 60) return unit(m, "minute");
  const [d, h, rest] = [Math.floor(m / 1440), Math.floor((m % 1440) / 60), m % 60];
  if (d) return [unit(d, "day"), h ? unit(h, "hour") : ""].filter(Boolean).join(" "); // days away, the minutes are noise
  return [unit(h, "hour"), rest ? unit(rest, "minute") : ""].filter(Boolean).join(" ");
}

const HOW: Record<Mode, string> = { driving: "by car", foot: "on foot", cycling: "by bike" };
/** Past this, a straight line is said beside the road: across a sea the two differ by thousands of km. */
const CROW_TOO = 500;
/** How many turns the reply reads out; the world map lists them all. */
export const SAID_STEPS = 5;

/**
 * The answer: only the part that was asked, from the router's numbers. A road route says its length and its time
 * (without traffic, which no router here knows); with no road route, the straight-line distance, said as one, and no
 * made-up time. `why` says why there is no road. `also`: other places with that name.
 */
export function wayReply(o: {
  to: string;
  from: string;
  straight: number;
  km?: number | null;
  minutes?: number | null;
  mode: Mode;
  part: TripAsk["part"];
  ferry?: boolean;
  steps?: Direction[];
  why?: string;
  also?: string[];
}) {
  const crow = `${formatKm(o.straight)} in a straight line`;
  const road = o.km != null && o.minutes != null;
  const length = road ? `${formatKm(o.km!)} ${o.mode === "driving" ? "by road" : HOW[o.mode]}${o.ferry ? " including ferries" : ""}${o.straight >= CROW_TOO ? ` (${crow})` : ""}` : crow;
  const time = road ? `${formatSpan(o.minutes!)} ${HOW[o.mode]}${o.mode === "driving" ? ", without traffic" : ""}` : "";
  const noTime = `I can't give a travel time${o.why ? `: ${o.why}` : ""}.`;
  let label: string;
  if (o.part === "long") label = road ? `${cap(time)}.` : `${o.to} is ${crow} from ${o.from}. ${noTime}`;
  else if (o.part === "far") label = `${o.to} is ${length} from ${o.from}.`;
  else label = road ? `${o.to} is ${length} from ${o.from}, ${time}.` : `${o.to} is ${crow} from ${o.from}. ${noTime}`;
  const also = o.also?.length ? ` There's also ${o.also.join(" and ")}: name it if you meant another.` : "";
  const turns = o.part === "way" && road && o.steps?.length ? o.steps : [];
  const list = turns
    .slice(0, SAID_STEPS)
    .map((s, i) => `${i + 1}. ${s.text}${s.km > 0 ? `, then ${formatKm(s.km)}` : ""}.`)
    .join("\n");
  const more = turns.length > SAID_STEPS ? `\n…and ${turns.length - SAID_STEPS} more steps on the world map.` : "";
  return { reply: `${label}${also}${list ? `\n${list}${more}` : ""}`, label };
}

const degrees = (lat: number, lon: number) => `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;

/** Where a place is: its region and country, its coordinates, and how far it is from you when that is known. */
export function placeLine(o: { name: string; detail: string; lat: number; lon: number; km?: number | null; also?: string[] }) {
  const where = placeLabel(o, true).slice(o.name.length + 2);
  const away = o.km == null ? "" : ` That's ${formatKm(o.km)} from you in a straight line.`;
  const also = o.also?.length ? ` There's also ${o.also.join(" and ")}: name it if you meant another.` : "";
  return `${o.name} is ${where ? `in ${where}, ` : ""}at ${degrees(o.lat, o.lon)}.${away}${also}`;
}

/**
 * The great circle from a to b as [lon, lat] points, for a way with no road: the shortest line over the globe, not a
 * straight line on a flat map. Longitudes run on past ±180 rather than jump, so the line never crosses the whole map.
 */
export function greatCircle(a: { lat: number; lon: number }, b: { lat: number; lon: number }, segments = 64): [number, number][] {
  const v = (p: { lat: number; lon: number }) => [Math.cos(rad(p.lat)) * Math.cos(rad(p.lon)), Math.cos(rad(p.lat)) * Math.sin(rad(p.lon)), Math.sin(rad(p.lat))];
  const [p, q] = [v(a), v(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (angle < 1e-9 || Math.sin(angle) < 1e-9) return [[a.lon, a.lat], [b.lon, b.lat]];
  const out: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const [wa, wb] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const [x, y, z] = [0, 1, 2].map((k) => p[k] * wa + q[k] * wb);
    let lon = (Math.atan2(y, x) * 180) / Math.PI;
    const prev = out.at(-1);
    if (prev) while (lon - prev[0] > 180) lon -= 360;
    if (prev) while (lon - prev[0] < -180) lon += 360;
    out.push([lon, (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI]);
  }
  return out;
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
