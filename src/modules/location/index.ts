"use client";

// Public API of the location module: where this device is, live from its GPS (the browser's Geolocation API), and
// the world map artifact (.arcanus/artifacts/world-map.html) shows it, through modules/artifacts' bridge. Arcanus runs on this device, so this is its position and the user's.
// Offline: the GPS keeps working (a phone's satellite fix needs no network; a desktop's Wi-Fi location does), the last
// fix is kept per account so a later visit still knows it, and places are named from public/geo/places.json.
import { scopedKey } from "@/modules/account";
import { openArtifact } from "@/shared/pane";
import { Lru } from "@/shared/lru";
import { Store } from "@/shared/store";
import { airspace, type Airspace } from "./airway";
import { airportFor, directFlight, flightPlan, flightRoute, FLY_KM, type Airport, type Ground, type Routes } from "./flights";
import {
  closestCalled,
  coordinates,
  distanceKm,
  formatKm,
  formatSpan,
  greatCircle,
  nearest,
  placeLabel,
  placeLine,
  ROUGH,
  simplify,
  steady,
  suggestions,
  TERMINAL_KM,
  terminalAsked,
  wayProgress,
  wayReply,
  whereLine,
  withoutYou,
  type Direction,
  type Fix,
  type Hit,
  type Leg,
  type Mode,
  type Near,
  type Place,
  type Stop,
  type TripAsk,
} from "./geo";

export { coordinates, formatKm, placeName, stillMap, wayNote, type Fix, type Leg, type Near } from "./geo";

/** The world map's tab: its file in .arcanus/artifacts/. */
export const MAP = "world-map.html";

/** How a way by air goes, as flights.ts plans it. `routed`: on routes airlines fly, as of `asOf`; otherwise a guess. */
type Flown = { path: string; air: number; partial: boolean; routed: boolean; asOf?: string };
/**
 * What the world map shows, last asked. The bridge sends `current` to the map; the chat reads `reply` as context.
 * `kind`: road, a routed way (road, sea, transit or air) with its turns in `steps` · straight, a great circle where no
 * way is known · place, a pin only. `legs`: the way in stretches, each drawn as what it is (a drive, a walk, a subway
 * line in its colour, a ferry, a flight). `line`: all of them end to end, for a map copy older than legs. `mode`: how it
 * is travelled. `stops`: the stations and airports on the way, where you board, change and get off.
 */
export type MapWay = {
  kind: "road" | "straight" | "place";
  mode?: Mode;
  from: { name: string; lat: number; lon: number } | null;
  to: { name: string; lat: number; lon: number };
  legs: Leg[];
  line: [number, number][];
  steps?: Direction[];
  label: string;
  reply: string;
  stops?: Stop[];
  flight?: Flown;
  /** The routed way's length and time, how it was asked for (`mode` is how it is travelled; none when no way of travel
   *  was named), and why the two differ. */
  km?: number;
  minutes?: number;
  asked?: Mode;
  note?: string;
  leave?: string;
  /** A pin dropped by a press on the map, or left when your pinned spot is deleted: the map stays put. */
  dropped?: boolean;
};
export const trip = new Store<{ current: MapWay | null }>({ current: null });
/** One line for the reply's context while the world map is the artifact on screen. */
export const mapContext = () => (trip.state.current ? `On the world map: ${trip.state.current.reply}` : "");

/**
 * The world map in small, under a reply that used it (chat/MapCard.tsx): the way or the pin it showed, kept with the
 * message, so pressing it later puts that back on the map. `way` null: nothing to point at, the whole world. `you`: the
 * pin is where this device was.
 */
export type MapCard = { way: Omit<MapWay, "line"> | null; you?: boolean };

/** The card for an answer about a way or a place: what it drew, or the whole world when it drew nothing (no such place). */
export function cardFor(reply: string): MapCard {
  const way = trip.state.current;
  if (way?.reply !== reply) return { way: null }; // another conversation's, or the one before
  const { line, ...kept } = way; // `line` is the legs end to end: put back when it is shown
  if (!line.length) return { way: kept };
  // A road's every bend is thousands of points, saved again with each message: 8 m off is nothing on a map.
  const turns = way.steps?.flatMap((s) => (s.at ? [s.at] : []));
  return { way: { ...kept, legs: way.legs.map((leg) => ({ ...leg, line: simplify(leg.line, 8, turns) })) } };
}

/** The card for where this device is, or the whole world when that isn't known: the map is where you can pin it. */
export async function hereCard(): Promise<MapCard> {
  const { fix } = gps.state;
  if (!fix) return { way: null };
  const near = await nearPlace(fix);
  const name = near && near.km < 15 ? placeLabel({ name: near.place[0], detail: named(near.place) }, true) : "Your location";
  const reply = `${name}, at ${coordinates(fix)}.`;
  return { you: true, way: { kind: "place", from: null, to: { name, lat: fix.lat, lon: fix.lon }, legs: [], label: reply, reply } };
}

/** The card for the world map as it is now: its way or its pin, else where this device is. */
export const mapCard = async () => (trip.state.current ? cardFor(trip.state.current.reply) : hereCard());

/** Open the world map on what a card shows. */
export function openCard({ way, you }: MapCard) {
  const now = trip.state.current;
  const fix = gps.state.fix;
  // Where you are, with nothing else on the map: it is centered on you already, and a pin would only cover the dot.
  const there = you && !now && fix && way && distanceKm(fix.lat, fix.lon, way.to.lat, way.to.lon) < 0.1;
  if (way && !there) {
    latest++; // a way still being found gives way to this one
    // Set even when it is the one shown: the map moves back to it.
    trip.set({ current: now?.reply === way.reply ? now : { ...way, line: way.legs.flatMap((leg) => leg.line) } });
  }
  openArtifact(MAP);
}

const isAt = (p: unknown): p is At => Number.isFinite((p as At | null)?.lat) && Number.isFinite((p as At | null)?.lon);
/** A card read back from storage: one from an older version, or edited, that can't be drawn is dropped. */
export function savedCard(value: unknown): MapCard | undefined {
  const card = value as Partial<MapCard> | null | undefined;
  if (!card || typeof card !== "object" || card.way === undefined) return undefined;
  const { way } = card;
  if (!way) return { way: null };
  const drawn =
    isAt(way.to) &&
    [way.to.name, way.reply, way.label].every((s) => typeof s === "string") &&
    (!way.from || isAt(way.from)) &&
    Array.isArray(way.legs) &&
    way.legs.every((leg) => Array.isArray(leg?.line) && leg.line.every((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))) &&
    (way.stops === undefined || (Array.isArray(way.stops) && way.stops.every(isAt)));
  return drawn ? { way, you: card.you === true || undefined } : undefined;
}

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

/**
 * Where you say you are, pinned on the world map when the device's location isn't shared, or is only a rough guess. It
 * stands in as your position, for the map, directions and "where am I", until a real reading comes in (geo steady).
 */
export function setMyLocation(lat: number, lon: number) {
  const fix: Fix = { lat, lon, accuracy: 0, at: Date.now(), manual: true };
  gps.set({ fix });
  try {
    localStorage.setItem(KEY(), JSON.stringify(fix));
  } catch {
    /* storage blocked: the pin lasts this session */
  }
}

/** Delete the pinned spot: the map and the chat go back to not knowing where you are. A real reading is left alone. */
export function forgetMyLocation() {
  if (!gps.state.fix?.manual) return;
  latest++; // a way still being found from the spot is dropped
  gps.set({ fix: null });
  try {
    localStorage.removeItem(KEY());
  } catch {
    /* storage blocked: nothing was kept */
  }
  if (trip.state.current) trip.set({ current: withoutYou(trip.state.current) });
  if (gps.state.status === "live") void recalibrate(); // the device's own reading, rough as it is, was held back by the pin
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
 * the dot is in the wrong place: a fix that claimed a good accuracy would otherwise hold it there. A rough reading is no
 * correction, so it is weighed as any other: asking again never trades a street for a city. The watch carries on.
 */
export async function recalibrate(): Promise<Fix | null> {
  await askLocation();
  if (gps.state.status === "denied" || !("geolocation" in navigator)) return null;
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fresh = reading(pos);
        keep(fresh.accuracy > ROUGH ? steady(gps.state.fix, fresh) : fresh);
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

/** The position now: the live fix or your pinned spot, else the first one after asking (up to `wait` ms), else the last one kept. */
export function locate(wait = 10_000): Promise<Fix | null> {
  track();
  const { fix, status } = gps.state;
  if (fix && (status === "live" || fix.manual)) return Promise.resolve(fix);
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
export const nearPlace = (fix: At): Promise<Near | null> => loadPlaces().then((all) => nearest(all, fix.lat, fix.lon), () => null);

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

let airports: Promise<Airport[]> | null = null;
/** The ~4,000 airports with scheduled flights (OurAirports), from this site, so a flight draws offline too. */
function loadAirports() {
  airports ??= fetch("/geo/airports.json").then((r) => (r.ok ? (r.json() as Promise<Airport[]>) : Promise.reject(new Error(`airports.json: ${r.status}`))));
  airports.catch(() => (airports = null));
  return airports;
}

let routes: Promise<Routes> | null = null;
/** The routes airlines fly between them (scripts/fetch-routes.mjs), from this site too. */
function loadRoutes() {
  routes ??= fetch("/geo/routes.json").then((r) => (r.ok ? (r.json() as Promise<Routes>) : Promise.reject(new Error(`routes.json: ${r.status}`))));
  routes.catch(() => (routes = null));
  return routes;
}

let sky: Promise<Airspace> | null = null;
/** The airspace flights keep out of, from the country outlines the map draws. */
function loadSky() {
  sky ??= fetch("/geo/countries.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error(`countries.json: ${r.status}`)))).then((world: { features: Parameters<typeof airspace>[0] }) => airspace(world.features));
  sky.catch(() => (sky = null));
  return sky;
}

type At = { lat: number; lon: number };
/**
 * A place, and when a way was asked for the router's way to it. `why`: why there is no way, when there isn't. `mode`:
 * how the way found is travelled, when not as asked; `note` says why (no timetable here, so the drive).
 */
type Found = {
  name: string;
  detail: string;
  lat: number;
  lon: number;
  also?: string[];
  legs?: Leg[];
  km?: number;
  minutes?: number;
  steps?: Direction[];
  stops?: Stop[];
  ferry?: boolean;
  road?: boolean;
  why?: string;
  mode?: Mode;
  note?: string;
  leave?: string;
};

const named = (place: Place) => [place[1] !== place[0] ? place[1] : "", place[2]].filter(Boolean).join(", ");

/** A place from the cities shipped with Arcanus: the one closest to `at`, else the biggest of that name. No roads offline. */
async function localFound(query: string, at: At | null): Promise<Found | null> {
  const all = await loadPlaces().catch(() => [] as Place[]);
  const hit = closestCalled(all, query, at?.lat, at?.lon);
  if (!hit) return null;
  const [, , , lat, lon] = hit.place;
  return { name: hit.place[0], detail: named(hit.place), lat, lon, road: false, why: navigator.onLine ? "the route service didn't answer" : "I can't read the roads offline" };
}

/** The nearest airport with scheduled flights, from the ones on this device, and when `route` the way to it. */
async function nearestAirport(at: At, route: boolean, mode: Mode, via?: string): Promise<Found | null> {
  const found = airportFor(await loadAirports().catch(() => [] as Airport[]), at);
  if (!found) return null;
  const airport = { name: `${found[1]} (${found[0]})`, detail: found[2], lat: found[3], lon: found[4] };
  const way = route ? await wayAt(at, airport, airport.name, mode, via) : null;
  return { ...airport, road: false, why: navigator.onLine ? "the route service didn't answer" : "I can't read the roads offline", ...way, detail: airport.detail };
}

/**
 * The place a name means, and when `route` the router's way from `at` to it. Online, /api/way: a place with that very
 * name close to `at`, else the best known in the world (geo choosePlace). Offline, the cities Arcanus ships.
 * `at` null: no start to measure from or search around, only the world. `within`: no way to a place farther than this.
 */
async function resolvePlace(query: string, at: At | null, route: boolean, mode: Mode, via?: string, within?: number): Promise<Found | null> {
  if (at && terminalAsked(query) === "airport") return nearestAirport(at, route, mode, via);
  if (navigator.onLine) {
    try {
      const params = new URLSearchParams({ q: query, profile: mode, ...(via ? { via } : {}), ...(within ? { within: String(within) } : {}), ...(at ? { lat: String(at.lat), lon: String(at.lon) } : {}), ...(route ? {} : { route: "0" }) });
      const res = await fetch(`/api/way?${params}`, { headers: { "x-arcanus": "way" } });
      if (res.ok) return (await res.json()) as Found;
      if (res.status === 404) return null;
    } catch {
      /* the cities below */
    }
  }
  return localFound(query, at);
}

/** That a place wasn't found, said for what was asked: a name, or a kind of place near you. */
const notFound = (query: string) => {
  const kind = terminalAsked(query);
  return kind ? `I found no ${kind} within ${kind === "airport" ? 300 : TERMINAL_KM} km${navigator.onLine ? "" : ", but I'm offline"}.` : `I couldn't find a place called ${query}${navigator.onLine ? "" : " in the cities I keep offline"}.`;
};

const completed = new Lru<string, Hit[]>(60);
let heard: Hit[] = []; // the place search's last answer: while you type on, what still fits stays in the list
/**
 * What the map's search box offers for a name begun (geo suggestions). By itself, at once, from what is on this device:
 * the cities Arcanus ships and the place search's last answer. With `ask`, its answer to these letters, asked once for
 * each. It is told where you are to about a kilometre, to look there first.
 */
export async function suggestPlaces(begun: string, ask: boolean) {
  const at = gps.state.fix;
  const cities = await loadPlaces().catch(() => [] as Place[]);
  let answer: Hit[] | undefined;
  if (ask && navigator.onLine) {
    const params = new URLSearchParams({ suggest: begun, ...(at ? { lat: at.lat.toFixed(2), lon: at.lon.toFixed(2) } : {}) }).toString();
    answer = completed.get(params);
    if (!answer) {
      const res = await fetch(`/api/way?${params}`, { headers: { "x-arcanus": "way" } }).catch(() => null);
      if (res?.ok) completed.set(params, (answer = (await res.json()) as Hit[]));
    }
    if (answer) heard = answer;
  }
  return suggestions(begun, cities, answer ?? heard, at, !!answer);
}

/** The router's answer for the way between two points, found or not (`road`, `why`); null offline or when it fails. */
async function wayAt(a: At, b: At, name: string, mode: Mode, via?: string, daytime = false): Promise<Found | null> {
  if (!navigator.onLine) return null;
  try {
    const params = new URLSearchParams({ to: `${b.lat},${b.lon}`, name, lat: String(a.lat), lon: String(a.lon), profile: mode, ...(via ? { via } : {}), ...(daytime ? { daytime: "1" } : {}) });
    const res = await fetch(`/api/way?${params}`, { headers: { "x-arcanus": "way" } });
    return res.ok ? ((await res.json()) as Found) : null;
  } catch {
    return null;
  }
}

/** The drive from a to b by coordinates (to or from an airport), or null offline or when the router has none. */
async function driveTo(a: At, b: At, name: string): Promise<Found | null> {
  const found = await wayAt(a, b, name, "driving");
  return found?.road ? found : null;
}

/** A point the map shows (a pin, a search result, a pinned start): it needs no place search. */
export type Spot = { name: string; lat: number; lon: number };
let latest = 0; // a newer way, pin or clear wins over one still being found

/** The way between a point and an airport: the router's, else a straight line with no time. None within a km. `by`
 *  transit: the trains and buses there, with their stations, or the drive where no timetable covers it. */
async function ground(a: At, b: At, name: string, by: "driving" | "transit"): Promise<Ground | null> {
  const crow = distanceKm(a.lat, a.lon, b.lat, b.lon);
  if (crow < 1) return null;
  const way = await wayAt(a, b, name, by, undefined, true); // the flight's hour isn't known, but it isn't now
  if (way?.road && way.legs && way.km != null && way.minutes != null) return { legs: way.legs, km: way.km, minutes: way.minutes, ...(way.mode === "transit" ? { steps: way.steps, stops: way.stops } : {}) };
  return { legs: [{ mode: "straight", line: [[a.lon, a.lat], [b.lon, b.lat]] }], km: crow, minutes: null };
}

/** The way by air, on the routes airlines fly, and the way to and from the airports. Null when no flight goes there. */
async function fly(from: At, to: At, by: "driving" | "transit") {
  const [all, flown] = await Promise.all([loadAirports().catch(() => [] as Airport[]), loadRoutes().catch(() => null)]);
  const flights = flown ? flightRoute(all, flown, from, to) : directFlight(all, from, to);
  if (!flights) return null;
  const [a, b] = [flights[0].from, flights[flights.length - 1].to];
  const [lead, tail, open] = await Promise.all([ground(from, { lat: a[3], lon: a[4] }, a[1], by), ground({ lat: b[3], lon: b[4] }, to, b[1], by), loadSky().catch(() => null)]);
  const { path, air, partial, ...way } = flightPlan(flights, lead, tail, open);
  const flight: Flown = { path, air, partial, routed: !!flown, asOf: flown?.updated };
  return { ...way, flight };
}

/** Near the start, the town and its city say which ("Toril, Davao City"); far off, the region and country do. */
const FAR_KM = 300;
/** With no way of travel named: past this, in a straight line, the road isn't even asked for… */
const ROAD_KM = 2500;
/** …and a drive of more minutes than this gives way to a flight. */
const LONG_DRIVE = 12 * 60;
const labelOf = (found: Found, at: At | null) => placeLabel(found, !at || distanceKm(at.lat, at.lon, found.lat, found.lon) > FAR_KM);

/**
 * Open the way `ask` describes: this device to a place, or one place to another anywhere in the world, the way it
 * asks to travel. Draws the way and its turns on the world map, each stretch as what it is, and returns only the part
 * that was asked. Asked to fly, or where no road goes and it's far enough (an ocean between), or where nobody would drive
 * and you didn't say to, the flights airlines have between the two ends. Where there is no way at all, the great circle,
 * and the straight-line distance said as one, with no time.
 *
 * `ends`: points the map already has, in place of names to search. `keep`: draw nothing unless there is a road (a
 * reroute keeps the old way on screen).
 */
export async function showWay(ask: TripAsk, ends: { from?: Spot; to?: Spot } = {}, keep = false): Promise<string> {
  const mine = ++latest;
  const set = (current: MapWay | null) => void (mine === latest && trip.set({ current }));
  // From you, your position is needed; from a named place or a pinned start, it only helps find the other end.
  const elsewhere = !!(ask.from || ends.from);
  const fix = elsewhere ? gps.state.fix : await locate();
  if (!elsewhere && !fix) return noFixReason();
  let from = { name: "you", lat: fix?.lat ?? 0, lon: fix?.lon ?? 0 };
  let start: At | null = fix;
  if (ends.from) start = from = ends.from;
  else if (ask.from) {
    const origin = await resolvePlace(ask.from, fix, false, ask.mode);
    if (!origin) {
      set(null);
      return notFound(ask.from);
    }
    from = { name: labelOf(origin, fix), lat: origin.lat, lon: origin.lon };
    start = from;
  }
  const flying = ask.mode === "flying";
  const open = ask.mode === "driving" && !ask.byCar; // no way of travel named: the one that makes sense
  const spot = ends.to;
  const offered = spot && !flying && !(open && distanceKm(from.lat, from.lon, spot.lat, spot.lon) > ROAD_KM);
  const dest: Found | null = spot
    ? ((offered && (await wayAt(from, spot, spot.name, ask.mode))) || { ...spot, detail: "", road: false, why: !offered ? undefined : navigator.onLine ? "the route service didn't answer" : "I can't read the roads offline" })
    : await resolvePlace(ask.to, start, !flying, ask.mode, ask.via, open ? ROAD_KM : undefined);
  if (!dest) {
    set(null);
    return notFound(ask.to);
  }
  const to = labelOf(dest, start);
  const straight = distanceKm(from.lat, from.lon, dest.lat, dest.lon);
  type Way = { legs: Leg[]; km: number; minutes: number; mode: Mode; steps?: Direction[]; stops?: Stop[]; flight?: Flown; note?: string; ferry?: boolean; leave?: string };
  const routed = (f: Found | null): Way | null =>
    f?.road && f.legs?.length && f.km != null && f.minutes != null ? { legs: f.legs, km: f.km, minutes: f.minutes, steps: f.steps, stops: f.stops, mode: f.mode ?? ask.mode, note: f.note, ferry: f.ferry, leave: f.leave } : null;
  let way = routed(dest);
  let why = open && straight > ROAD_KM ? undefined : dest.why; // so far off the road was never a question
  if (flying && straight < FLY_KM) {
    // Too close to fly: the drive, said so.
    const drive = routed(await driveTo(from, dest, to));
    way = drive && { ...drive, mode: "driving", note: "It's too close to fly: this is the drive." };
    if (!drive) why = "it's too close to fly, and the road router didn't answer";
  } else {
    // A drive of days nobody asked for: in place of the way named, or with none named.
    const drive = way?.mode === "driving" && !ask.byCar && way.minutes > LONG_DRIVE ? way : null;
    if ((!way || drive) && (flying || straight >= FLY_KM)) {
      const air = await fly(from, dest, ask.mode === "transit" ? "transit" : "driving");
      const because = [why, drive && `${why ? "the drive is" : "by road it's"} ${formatSpan(drive.minutes)}${drive.ferry ? " with ferries" : ""}`].filter(Boolean).join(", and ");
      if (air) way = { ...air, mode: "flying", note: flying || !because ? undefined : `${because.charAt(0).toUpperCase()}${because.slice(1)}, so this is by air.` };
      else if (flying) why = "no airline route I know of joins the airports near the two ends";
      else if (!way) why ??= "it's too far to drive, and no airline route I know of goes there";
    }
  }
  const said = wayReply({
    to,
    from: from.name,
    straight,
    km: way?.km ?? null,
    minutes: way?.minutes ?? null,
    mode: way?.mode ?? ask.mode,
    part: ask.part,
    ferry: way?.ferry,
    steps: way?.steps,
    why,
    note: way?.note,
    leave: way?.leave,
    also: dest.also,
    flight: way?.flight,
  });
  if (keep && !way) return said.reply;
  const legs: Leg[] = way ? way.legs : [{ mode: "straight", line: greatCircle(from, dest) }];
  set({
    kind: way ? "road" : "straight",
    mode: way?.mode ?? ask.mode,
    asked: open ? undefined : ask.mode,
    from,
    to: { name: to, lat: dest.lat, lon: dest.lon },
    legs,
    line: legs.flatMap((leg) => leg.line),
    steps: way?.steps,
    stops: way?.stops,
    flight: way?.flight,
    km: way?.km,
    minutes: way?.minutes,
    note: way?.note,
    leave: way?.leave,
    label: said.label,
    reply: said.reply,
  });
  return said.reply;
}

/** The mode a button on the map asks for. None pressed yet: the way that makes sense. Drive pressed: the drive, however long. */
const byButton = (mode?: Mode): Pick<TripAsk, "mode" | "byCar"> => (mode === "driving" ? { mode, byCar: true } : { mode: mode ?? "driving" });
/** The map's Directions button: the way to a point it shows, from this device or a pinned start. Null when it was drawn, else why not. */
export async function mapRoute(to: Spot, mode?: Mode, from?: Spot): Promise<string | null> {
  const before = trip.state.current;
  const said = await showWay({ from: null, to: to.name, part: "way", ...byButton(mode) }, { to, from });
  return trip.state.current === before ? said : null;
}

let rerouted = 0;
/** For a traveller who left the way: a new one from where this device is now, to the same place. */
export async function reroute() {
  const way = trip.state.current;
  if (way?.kind !== "road" || !gps.state.fix || Date.now() - rerouted < 15_000) return; // ponytail: at most one every 15 s, for the free router
  rerouted = Date.now();
  await showWay({ from: null, to: way.to.name, part: "way", ...byButton(way.asked ?? way.mode ?? "driving") }, { to: way.to }, true);
}

/** Turn-by-turn: where this device is along the way shown (geo wayProgress). Null with no way or no fix. */
export function progress(from: number) {
  const way = trip.state.current;
  const fix = gps.state.fix;
  if (way?.kind !== "road" || !way.steps?.length || !fix) return null;
  return wayProgress(way.line, way.steps.map((s) => s.at), [fix.lon, fix.lat], from);
}

/** A pin dropped by a press on the map: named from the places on this device, so it works offline and sends nothing out. */
export async function dropPin(lat: number, lon: number) {
  const mine = ++latest;
  const near = await nearPlace({ lat, lon });
  if (mine !== latest) return;
  const name = near && near.km < 30 ? `Dropped pin near ${near.place[0]}` : "Dropped pin";
  const fix = gps.state.fix;
  const away = fix ? `, ${formatKm(distanceKm(fix.lat, fix.lon, lat, lon))} from you in a straight line` : "";
  const reply = `${name}, at ${coordinates({ lat, lon })}${away}.`;
  trip.set({ current: { kind: "place", dropped: true, from: null, to: { name, lat, lon }, legs: [], line: [], label: reply, reply } });
}

/** Take the pin or the way off the map. */
export function clearWay() {
  latest++;
  trip.set({ current: null });
}

/**
 * Where a place in the world is: its region, country and coordinates, and how far it is from you when your position
 * is known (it isn't waited for: the question is about the place). Pins it on the world map. Null when no place has
 * that name, so the question goes to the chat instead. `known`: the very place, picked from the suggestions. The nearest
 * station or airport is about where you are, so that does wait for your position, and says when there is none.
 */
export async function showPlace(name: string, known?: Spot & { detail: string }): Promise<string | null> {
  const mine = ++latest;
  const nearby = !known && terminalAsked(name);
  const fix = nearby ? await locate() : gps.state.fix;
  if (nearby && !fix) return noFixReason();
  const found: Found | null = known ?? (await resolvePlace(name, fix, false, "driving"));
  if (!found) return nearby ? notFound(name) : null;
  const km = fix ? distanceKm(fix.lat, fix.lon, found.lat, found.lon) : null;
  const reply = placeLine({ ...found, km, also: found.also });
  if (mine === latest) trip.set({ current: { kind: "place", from: null, to: { name: labelOf(found, null), lat: found.lat, lon: found.lon }, legs: [], line: [], label: reply, reply } });
  return reply;
}
