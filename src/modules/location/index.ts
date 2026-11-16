"use client";

// Public API of the location module: where this device is, live from its GPS (the browser's Geolocation API), and
// the world map artifact (.arcanus/artifacts/world-map.html) shows it, through modules/artifacts' bridge. Arcanus runs on this device, so this is its position and the user's.
// Offline: the GPS keeps working (a phone's satellite fix needs no network; a desktop's Wi-Fi location does), the last
// fix is kept per account so a later visit still knows it, and places are named from public/geo/places.json.
import { scopedKey } from "@/modules/account";
import { Store } from "@/shared/store";
import { closestCalled, distanceKm, greatCircle, nearest, placeLabel, placeLine, steady, wayReply, whereLine, type Direction, type Fix, type Mode, type Near, type Place, type TripAsk } from "./geo";

export { coordinates, placeName, type Fix, type Near } from "./geo";

/** The world map's tab: its file in .arcanus/artifacts/. */
export const MAP = "world-map.html";

/**
 * What the world map shows, last asked. The bridge sends `current` to the map; the chat reads `reply` as context.
 * `kind`: road, the router's way with its turns in `steps` · straight, a great circle where no road goes · place, a pin only.
 */
export type MapWay = {
  kind: "road" | "straight" | "place";
  from: { name: string; lat: number; lon: number } | null;
  to: { name: string; lat: number; lon: number };
  line: [number, number][];
  steps?: Direction[];
  label: string;
  reply: string;
};
export const trip = new Store<{ current: MapWay | null }>({ current: null });
/** One line for the reply's context while the world map is the artifact on screen. */
export const mapContext = () => (trip.state.current ? `On the world map: ${trip.state.current.reply}` : "");

/** off: not asked yet · asking: waiting for the first fix · live: fixes coming in · denied / unavailable: no fix. */
export type GpsStatus = "off" | "asking" | "live" | "denied" | "unavailable";
/** `prompting`: the browser's permission prompt is up, waiting for the user. */
export const gps = new Store<{ fix: Fix | null; status: GpsStatus; error?: string; prompting?: boolean }>({ fix: null, status: "off" });

const KEY = () => scopedKey("location_v1");
let watchId: number | null = null;
let restored = false;

/** The last fix kept on this device, until a live one comes in. */
function restore() {
  if (restored || gps.state.fix) return;
  restored = true;
  try {
    const fix = JSON.parse(localStorage.getItem(KEY()) ?? "null") as Fix | null;
    if (fix && Number.isFinite(fix.lat) && Number.isFinite(fix.lon)) gps.set({ fix });
  } catch {
    /* nothing kept, or storage blocked */
  }
}

const reading = ({ coords, timestamp }: GeolocationPosition): Fix => ({
  lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy, at: timestamp, altitude: coords.altitude, heading: coords.heading, speed: coords.speed,
});

/** Keep a fix: shown, and saved for a later visit. */
function keep(fix: Fix) {
  gps.set({ fix, status: "live", error: undefined, prompting: false });
  try {
    localStorage.setItem(KEY(), JSON.stringify(fix));
  } catch {
    /* storage blocked: the fix lasts this session */
  }
}

/** Follow this device's position live. Asks for permission the first time; safe to call again. */
export function track() {
  restore();
  if (watchId !== null) return;
  if (!("geolocation" in navigator)) return gps.set({ status: "unavailable", error: "This browser has no location access." });
  if (gps.state.status !== "live") gps.set({ status: "asking", error: undefined });
  watchId = navigator.geolocation.watchPosition(
    // A reading that only wobbles inside its accuracy keeps the position where it is (geo steady).
    (pos) => keep(steady(gps.state.fix, reading(pos))),
    (err) => {
      gps.set({ status: err.code === err.PERMISSION_DENIED ? "denied" : "unavailable", error: err.message, prompting: false });
      if (err.code === err.PERMISSION_DENIED && watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
  );
}

/** Follow the position live only if the browser already allows it, so no permission prompt appears at load. */
export async function trackIfAllowed() {
  restore();
  const permission = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  if (permission?.state === "granted") track();
}

/**
 * Ask for this device's location now: the world map does this as it opens, so the browser's permission prompt comes
 * first. Already blocked, it asks nothing and says so. Allowed later in the site settings, it starts following.
 */
export async function askLocation() {
  restore();
  const permission = await navigator.permissions?.query({ name: "geolocation" }).catch(() => null);
  if (permission) permission.onchange = () => permission.state === "granted" && track();
  if (permission?.state === "denied") return gps.set({ status: "denied", prompting: false });
  gps.set({ prompting: permission?.state === "prompt" });
  track();
}

/**
 * Take the position again, from scratch: a fresh reading (none cached), kept as it comes rather than steadied. For when
 * the dot is in the wrong place: a fix that claimed a good accuracy would otherwise hold it there. The watch carries on.
 */
export async function recalibrate(): Promise<Fix | null> {
  await askLocation();
  if (gps.state.status === "denied" || !("geolocation" in navigator)) return null;
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        keep(reading(pos));
        resolve(gps.state.fix);
      },
      (err) => {
        gps.set({ error: err.message, prompting: false });
        resolve(null);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    ),
  );
}

/** The position now: the live fix, else the first one after asking (up to `wait` ms), else the last one kept. */
export function locate(wait = 10_000): Promise<Fix | null> {
  track();
  if (gps.state.status === "live" && gps.state.fix) return Promise.resolve(gps.state.fix);
  return new Promise((resolve) => {
    const done = () => {
      off();
      clearTimeout(timer);
      resolve(gps.state.fix);
    };
    const off = gps.subscribe(() => gps.state.status !== "asking" && done());
    const timer = setTimeout(done, wait);
  });
}

let places: Promise<Place[]> | null = null;
/** Natural Earth's ~7,000 populated places, from this site (kept offline by the service worker). */
function loadPlaces() {
  places ??= fetch("/geo/places.json").then((r) => (r.ok ? (r.json() as Promise<Place[]>) : Promise.reject(new Error(`places.json: ${r.status}`))));
  places.catch(() => (places = null));
  return places;
}

/** The named place closest to a fix, or null when the place list can't be read. */
export const nearPlace = (fix: Fix): Promise<Near | null> => loadPlaces().then((all) => nearest(all, fix.lat, fix.lon), () => null);

/** Arcanus's answer to "where am I" or ("self") "where are you". Null when there is no fix at all. */
export async function whereabouts(self: boolean): Promise<string | null> {
  const fix = await locate();
  if (!fix) return null;
  // Live while the GPS watch runs without error: a device that stays put gets no new readings, and is still live.
  return whereLine(fix, await nearPlace(fix), { self, live: gps.state.status === "live", now: Date.now() });
}

/** Why there is no fix, in words. */
export function noFixReason() {
  const { status, error } = gps.state;
  if (status === "denied") return "I can't see where we are: location access is blocked for this site. Allow it in the browser's site settings, then ask me again.";
  if (status === "unavailable") return `I can't get a position from this device right now${error ? ` (${error})` : ""}.`;
  return "I couldn't get a position from this device in time. Try again in a moment.";
}

type At = { lat: number; lon: number };
/** A place, and when a road was asked for the router's way to it. `why`: why there is no road, when there isn't. */
type Found = {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  also?: string[];
  line?: [number, number][];
  km?: number;
  minutes?: number;
  steps?: Direction[];
  ferry?: boolean;
  road?: boolean;
  why?: string;
};

const named = (place: Place) => [place[1] !== place[0] ? place[1] : "", place[2]].filter(Boolean).join(", ");

/** A place from the cities shipped with Arcanus: the one closest to `at`, else the biggest of that name. No roads offline. */
async function localFound(query: string, at: At | null): Promise<Found | null> {
  const all = await loadPlaces().catch(() => [] as Place[]);
  const hit = closestCalled(all, query, at?.lat, at?.lon);
  if (!hit) return null;
  const [, , , lat, lon] = hit.place;
  return { name: hit.place[0], detail: named(hit.place), lat, lon, road: false, why: "I can't read the roads offline" };
}

/**
 * The place a name means, and when `route` the router's way from `at` to it. Online, /api/way: a place with that very
 * name close to `at`, else the best known in the world (geo choosePlace). Offline, the cities Arcanus ships.
 * `at` null: no start to measure from or search around, only the world.
 */
async function resolvePlace(query: string, at: At | null, route: boolean, mode: Mode): Promise<Found | null> {
  if (navigator.onLine) {
    try {
      const params = new URLSearchParams({ q: query, profile: mode, ...(at ? { lat: String(at.lat), lon: String(at.lon) } : {}), ...(route ? {} : { route: "0" }) });
      const res = await fetch(`/api/way?${params}`, { headers: { "x-arcanus": "way" } });
      if (res.ok) return (await res.json()) as Found;
      if (res.status === 404) return null;
    } catch {
      /* the cities below */
    }
  }
  return localFound(query, at);
}

/** Near the start, the town and its city say which ("Toril, Davao City"); far off, the region and country do. */
const FAR_KM = 300;
const labelOf = (found: Found, at: At | null) => placeLabel(found, !at || distanceKm(at.lat, at.lon, found.lat, found.lon) > FAR_KM);

/**
 * Open the way `ask` describes: this device to a place, or one place to another anywhere in the world. Draws the
 * router's way and its turns on the world map, and returns only the part that was asked. Where no road goes (an
 * ocean between, or offline) it draws the great circle and says the straight-line distance as one, with no time.
 */
export async function showWay(ask: TripAsk): Promise<string> {
  // From you, your position is needed; from a named place, it only helps find that place.
  const fix = ask.from ? gps.state.fix : await locate();
  if (!ask.from && !fix) return noFixReason();
  let from = { name: "you", lat: fix?.lat ?? 0, lon: fix?.lon ?? 0 };
  let start: At | null = fix;
  if (ask.from) {
    const origin = await resolvePlace(ask.from, fix, false, ask.mode);
    if (!origin) {
      trip.set({ current: null });
      return `I couldn't find a place called ${ask.from}${navigator.onLine ? "" : " in the cities I keep offline"}.`;
    }
    from = { name: labelOf(origin, fix), lat: origin.lat, lon: origin.lon };
    start = from;
  }
  const dest = await resolvePlace(ask.to, start, true, ask.mode);
  if (!dest) {
    trip.set({ current: null });
    return `I couldn't find a place called ${ask.to}${navigator.onLine ? "" : " in the cities I keep offline"}.`;
  }
  const to = labelOf(dest, start);
  const straight = distanceKm(from.lat, from.lon, dest.lat, dest.lon);
  const road = !!dest.road && dest.minutes != null && dest.km != null && !!dest.line && dest.line.length > 1;
  const said = wayReply({
    to,
    from: from.name,
    straight,
    km: road ? dest.km : null,
    minutes: road ? dest.minutes : null,
    mode: ask.mode,
    part: ask.part,
    ferry: dest.ferry,
    steps: dest.steps,
    why: dest.why,
    also: dest.also,
  });
  trip.set({
    current: {
      kind: road ? "road" : "straight",
      from,
      to: { name: to, lat: dest.lat, lon: dest.lon },
      line: road ? dest.line! : greatCircle(from, dest),
      steps: road ? dest.steps : undefined,
      label: said.label,
      reply: said.reply,
    },
  });
  return said.reply;
}

/**
 * Where a place in the world is: its region, country and coordinates, and how far it is from you when your position
 * is known (it isn't waited for: the question is about the place). Pins it on the world map. Null when no place has
 * that name, so the question goes to the chat instead.
 */
export async function showPlace(name: string): Promise<string | null> {
  const fix = gps.state.fix;
  const found = await resolvePlace(name, fix, false, "driving");
  if (!found) return null;
  const km = fix ? distanceKm(fix.lat, fix.lon, found.lat, found.lon) : null;
  const reply = placeLine({ ...found, km, also: found.also });
  trip.set({ current: { kind: "place", from: null, to: { name: labelOf(found, null), lat: found.lat, lon: found.lon }, line: [], label: reply, reply } });
  return reply;
}
