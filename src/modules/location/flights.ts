// The way by air: which airport to leave from, which of the airlines' routes to take, where to change. Pure functions, so
// flights.check.ts runs them in Node. The airports are OurAirports' (public domain, public/geo/airports.json); the routes
// are scripts/fetch-routes.mjs's (public/geo/routes.json). Both ship with Arcanus, so a flight is planned offline.
import { flightLine, type Airspace } from "./airway.ts"; // with their extensions, for Node
import { distanceKm, formatSpan, lineKm, type Direction, type Leg, type Stop } from "./geo.ts";

type At = { lat: number; lon: number };
/** An airport with scheduled flights: [IATA code, name, city, lat, lon, size: 3 large, 2 medium, 1 small]. */
export type Airport = [string, string, string, number, number, number];
/** The routes airlines fly, as of `updated`. `from`: for each airport [where to, minutes, the airlines' codes]. */
export type Routes = { updated: string; airlines: Record<string, string>; from: Record<string, [to: string, minutes: number, airlines: string][]> };
/** One flight of a way. `airlines`: who flies it, by name, and `codes` by code; empty when the routes couldn't be read. */
export type Flight = { from: Airport; to: Airport; minutes: number; airlines: string[]; codes: string[] };

/** Below this straight-line distance a flight makes no sense: the road is the way. */
export const FLY_KM = 150;
/** How far off an airport may be, in a straight line, and still be the one to use. */
const REACH_KM = 300;
/** How much closer a bigger airport counts as: it flies to more places. */
const SIZE_KM = [0, 0, 40, 120];

/** The closest airport within `reach` km, where a big one counts as up to 120 km closer than a small one. */
export function airportFor(airports: Airport[], at: At, reach = REACH_KM): Airport | null {
  let best: Airport | null = null;
  let score = Infinity;
  for (const a of airports) {
    const km = distanceKm(at.lat, at.lon, a[3], a[4]);
    if (km <= reach && km - SIZE_KM[a[5]] < score) [best, score] = [a, km - SIZE_KM[a[5]]];
  }
  return best;
}

// What the routes are weighed by, in minutes. They only choose between ways: none is ever said as a time.
const ROAD_KMH = 50; // to an airport, in a straight line
const CHANGE = 120; // a change of planes: two flights have to save this much over one
const OTHER_AIRLINE = 45; // and to an airline that isn't the one you came on: another ticket, your bags again
const MOST_FLIGHTS = 6;

/**
 * The flights to take from `a` to `b`: of every airport near either end and every route flown between them, the way that
 * takes the least time, changes counted. Null when no routes join the two.
 */
export function flightRoute(airports: Airport[], routes: Routes, a: At, b: At): Flight[] | null {
  type Reached = { at: string; cost: number; minutes: number; airlines: string[]; back: Reached | null; start: string };
  const byCode = new Map(airports.map((airport) => [airport[0], airport]));
  const near = (p: At) =>
    airports.flatMap((airport): [string, number][] => {
      const km = distanceKm(p.lat, p.lon, airport[3], airport[4]);
      // A small one counts as farther, as in airportFor: its few flights may be a season's charters.
      return km <= REACH_KM ? [[airport[0], ((km + SIZE_KM[3] - SIZE_KM[airport[5]]) / ROAD_KMH) * 60]] : [];
    });
  const ends = new Map(near(b));
  const best = new Map<string, number>(); // by plane: the least it costs to have landed there
  let front: Reached[] = near(a).map(([at, cost]) => ({ at, cost, minutes: 0, airlines: [], back: null, start: at }));
  let [last, least]: [Reached | null, number] = [null, Infinity];
  // One more flight each round, from wherever the round before got to sooner than any before it.
  for (let flights = 0; flights < MOST_FLIGHTS && front.length; flights++) {
    const next = new Map<string, Reached>();
    for (const here of front)
      for (const [to, minutes, codes] of routes.from[here.at] ?? []) {
        if (!byCode.has(to)) continue;
        const airlines = codes.split(" ");
        const change = here.back ? CHANGE + (airlines.some((code) => here.airlines.includes(code)) ? 0 : OTHER_AIRLINE) : 0;
        const cost = here.cost + change + minutes;
        if (cost >= least || cost >= (best.get(to) ?? Infinity)) continue;
        const reached = { at: to, cost, minutes, airlines, back: here, start: here.start };
        best.set(to, cost);
        next.set(to, reached);
        const total = to === here.start ? Infinity : cost + (ends.get(to) ?? Infinity); // not round and back to where it left
        if (total < least) [last, least] = [reached, total];
      }
    front = [...next.values()];
  }
  const way: Flight[] = [];
  for (let to = last; to?.back; to = to.back)
    way.unshift({ from: byCode.get(to.back.at)!, to: byCode.get(to.at)!, minutes: to.minutes, airlines: to.airlines.map((code) => routes.airlines[code] ?? code), codes: to.airlines });
  return way.length ? way : null;
}

/** Time in the air when no route says it: about 800 km/h at cruise, and half an hour to taxi, climb and land. */
export const flightMinutes = (km: number) => 30 + (km / 800) * 60;

/** With no routes to read: one flight between the airports either end would use. Whether anyone flies it isn't known. */
export function directFlight(airports: Airport[], a: At, b: At): Flight[] | null {
  const [from, to] = [airportFor(airports, a), airportFor(airports, b)];
  if (!from || !to || from[0] === to[0]) return null;
  return [{ from, to, minutes: flightMinutes(distanceKm(from[3], from[4], to[3], to[4])), airlines: [], codes: [] }];
}

/**
 * The way to or from an airport: the drive, or public transport with its own steps and stations. `minutes` null: a
 * straight line, since the router didn't answer.
 */
export type Ground = { legs: Leg[]; km: number; minutes: number | null; steps?: Direction[]; stops?: Stop[] };

/** "Paris (Roissy-en-France, Val-d'Oise)" is Paris, and "Cebu City/Lapu-Lapu City" Cebu City. */
const city = (a: Airport) => a[2].replace(/\s*[(/].*$/, "") || a[1];
const named = (a: Airport) => `${city(a)} (${a[0]})`;
const list = (words: string[], last: string) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`);
/** Who flies it: three names at most, a busy route has a dozen. */
const flownBy = (names: string[]) => (names.length ? ` with ${list(names.length > 3 ? [...names.slice(0, 3), "another airline"] : names, "or")}` : "");
const spot = (a: Airport): Stop => ({ name: a[1], lat: a[3], lon: a[4], kind: "airport", code: a[0] });

/**
 * A way by air: to the airport, each flight on the line airliners usually take (airway.ts, round the airspace closed in
 * `sky`), and on from the last airport. `minutes` is the time
 * spent moving, `air` the part of it in the air: the waits at the airports are nobody's guess. `partial`: the way to or
 * from an airport has no time, so `minutes` is the flights' alone. `path`: the airports in a line a voice can say.
 */
export function flightPlan(flights: Flight[], lead: Ground | null, tail: Ground | null, sky: Airspace | null = null) {
  const [first, last] = [flights[0].from, flights[flights.length - 1].to];
  const changes = flights.slice(1).map((f) => f.from);
  const air = flights.reduce((sum, f) => sum + f.minutes, 0);
  const lines = flights.map((f) => flightLine({ lat: f.from[3], lon: f.from[4] }, { lat: f.to[3], lon: f.to[4] }, f.codes, sky));
  const flown = lines.map(lineKm);
  const partial = [lead, tail].some((g) => g && g.minutes == null);
  /** The ground part in its own steps when it is public transport. No clock times: which bus depends on the flight. */
  const ground = (g: Ground | null, drive: string, to?: string): Direction[] => {
    if (!g) return [];
    if (g.steps) return g.steps.map((s) => ({ ...s, text: s.text.replace(/^At [^,]+, take/, "Take").replace(/^Walk to your destination$/, to ? `Walk to ${to}` : "$&") }));
    return [{ text: `${drive}${g.minutes != null ? `, about ${formatSpan(g.minutes)} by car` : ""}`, km: g.km, turn: "car" }];
  };
  return {
    legs: [
      ...(lead?.legs ?? []),
      ...lines.map((line): Leg => ({ mode: "flight", line })),
      ...(tail?.legs ?? []),
    ],
    steps: [
      ...ground(lead, `Drive to ${first[1]} (${first[0]})`, `${first[1]} (${first[0]})`),
      ...flights.map((f, i): Direction => ({ text: `Fly from ${named(f.from)} to ${named(f.to)}${flownBy(f.airlines)}, about ${formatSpan(f.minutes)}`, km: flown[i], turn: "plane" })),
      ...ground(tail, `From ${last[1]}, drive to your destination`),
    ],
    stops: [...(lead?.stops ?? []), spot(first), ...flights.map((f) => spot(f.to)), ...(tail?.stops ?? [])],
    km: flown.reduce((sum, km) => sum + km, 0) + (lead?.km ?? 0) + (tail?.km ?? 0),
    minutes: air + (partial ? 0 : (lead?.minutes ?? 0) + (tail?.minutes ?? 0)),
    air,
    partial,
    path: `${named(first)}${changes.length ? ` by way of ${list(changes.map(named), "and")}` : ""} to ${named(last)}`,
  };
}
