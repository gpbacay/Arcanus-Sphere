import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { airportFor, directFlight, flightMinutes, flightPlan, flightRoute, type Airport, type Routes } from "./flights.ts";
import { distanceKm } from "./geo.ts";

// The airport each end would use: a big one counts as closer.
const fields: Airport[] = [
  ["DVO", "Francisco Bangoy International Airport", "Davao", 7.1255, 125.646, 3],
  ["XXX", "Small Strip", "Glan", 5.6, 125.2, 1],
  ["MNL", "Ninoy Aquino International Airport", "Manila (Pasay)", 14.5086, 121.02, 3],
  ["HKG", "Hong Kong International Airport", "Hong Kong", 22.3089, 113.9146, 3],
  ["NRT", "Narita International Airport", "Narita", 35.7686, 140.3887, 3],
  ["BOS", "Boston Logan International Airport", "Boston", 42.362, -71.0079, 3],
];
assert.equal(airportFor(fields, { lat: 5.6, lon: 125.21 })?.[0], "XXX"); // next to the strip, the big airport 180 km off loses…
assert.equal(airportFor(fields, { lat: 6.6, lon: 125.5 })?.[0], "DVO"); // …but 60 km from it and 115 km from the strip, it wins
assert.equal(airportFor(fields, { lat: 0, lon: 0 }), null); // none within reach

// The way is made of routes that are flown. Nobody flies Davao to Boston: it changes, once rather than twice.
const davao = { lat: 6.9513, lon: 125.4705 };
const boston = { lat: 42.3588, lon: -71.0578 };
const routes: Routes = {
  updated: "2026-09-25",
  airlines: { "5J": "Cebu Pacific", PR: "Philippine Airlines", CX: "Cathay Pacific", JL: "JAL", ZZ: "Another" },
  from: {
    DVO: [["MNL", 120, "5J PR"], ["HKG", 210, "5J"]],
    MNL: [["DVO", 120, "5J PR"], ["HKG", 135, "CX PR"], ["NRT", 250, "PR JL"], ["LHR", 800, "PR"]], // LHR: not an airport known here
    HKG: [["BOS", 915, "CX"], ["MNL", 135, "CX PR"]],
    NRT: [["BOS", 765, "JL"]],
    BOS: [["HKG", 960, "CX"]],
  },
};
const codes = (flights: ReturnType<typeof flightRoute>) => flights?.map((f) => `${f.from[0]}-${f.to[0]}`);
const way = flightRoute(fields, routes, davao, boston)!;
assert.deepEqual(codes(way), ["DVO-HKG", "HKG-BOS"]);
assert.deepEqual(way.map((f) => f.airlines), [["Cebu Pacific"], ["Cathay Pacific"]]);
assert.deepEqual(codes(flightRoute(fields, routes, davao, { lat: 14.6, lon: 120.98 })), ["DVO-MNL"]); // direct where someone flies it
assert.equal(flightRoute(fields, routes, boston, { lat: 5.6, lon: 125.21 })?.at(-1)?.to[0], "DVO"); // nothing flies to the strip: the closest airport something does
assert.equal(flightRoute(fields, { ...routes, from: {} }, davao, boston), null);
assert.equal(flightRoute(fields, routes, davao, { lat: 7.2, lon: 125.7 }), null); // both ends use one airport: not out and back to it
assert.equal(flightRoute(fields, routes, davao, { lat: 0, lon: 0 }), null); // no airport near the end

// On your own airline all the way beats a little time saved on another's.
const loyal: Routes = { ...routes, from: { DVO: [["MNL", 120, "PR"], ["HKG", 120, "ZZ"]], MNL: [["NRT", 250, "PR"]], HKG: [["NRT", 230, "JL"]] } };
assert.deepEqual(codes(flightRoute(fields, loyal, davao, { lat: 35.68, lon: 139.76 })), ["DVO-MNL", "MNL-NRT"]);

// The plan: the drive there, each flight and who flies it, every airport marked, the time on the way and in the air.
const lead = { legs: [{ mode: "drive", line: [[125.47, 6.95], [125.646, 7.1255]] as [number, number][] }], km: 34.9, minutes: 49 };
const plan = flightPlan(way, lead, null);
assert.equal(plan.path, "Davao (DVO) by way of Hong Kong (HKG) to Boston (BOS)");
assert.deepEqual(plan.steps.map((s) => s.text), [
  "Drive to Francisco Bangoy International Airport (DVO), about 49 minutes by car",
  "Fly from Davao (DVO) to Hong Kong (HKG) with Cebu Pacific, about 3 hours 30 minutes",
  "Fly from Hong Kong (HKG) to Boston (BOS) with Cathay Pacific, about 15 hours 15 minutes",
]);
assert.deepEqual(plan.steps.map((s) => s.turn), ["car", "plane", "plane"]);
assert.deepEqual(plan.legs.map((l) => l.mode), ["drive", "flight", "flight"]);
assert.deepEqual(plan.stops.map((s) => s.code), ["DVO", "HKG", "BOS"]);
assert.ok(plan.km > 34.9 + 2105 + 12806); // the line flown, longer than the shortest one
assert.deepEqual([plan.air, plan.minutes, plan.partial], [1125, 1174, false]); // the drive counts: it isn't only the time in the air
// The router didn't answer for the drive: the time is the flights' alone, and marked so.
const unknown = flightPlan(way, { ...lead, minutes: null }, lead);
assert.deepEqual([unknown.minutes, unknown.partial], [1125, true]);
assert.equal(unknown.steps[0].text, "Drive to Francisco Bangoy International Airport (DVO)");
// By train to the airport: its own steps and stations, with no clock times, since the flight's isn't known.
const train = { ...lead, steps: [{ text: "At 7:38 AM, take the train RE1 from Paris Est; ride 2 stops and get off at Airport", km: 20, turn: "train" }, { text: "Walk to your destination", km: 0.2, turn: "walk" }], stops: [{ name: "Paris Est", lat: 48.87, lon: 2.36, kind: "station" as const }] };
assert.deepEqual(flightPlan(way, train, null).steps.slice(0, 2).map((s) => s.text), ["Take the train RE1 from Paris Est; ride 2 stops and get off at Airport", "Walk to Francisco Bangoy International Airport (DVO)"]);
assert.equal(flightPlan(way, null, train).steps.at(-1)?.text, "Walk to your destination"); // from the last airport, it is
assert.deepEqual(flightPlan(way, train, null).stops.map((s) => s.kind), ["station", "airport", "airport", "airport"]);
// A busy route names three airlines, not a dozen.
assert.match(flightPlan([{ ...way[0], airlines: ["A", "B", "C", "D"] }], null, null).steps[0].text, / with A, B, C or another airline, about /);

// With no routes to read: one flight between the nearest airports, its time by its length, and nobody said to fly it.
const guess = directFlight(fields, davao, { lat: 35.68, lon: 139.76 })!;
assert.deepEqual(codes(guess), ["DVO-NRT"]);
assert.equal(Math.round(guess[0].minutes), Math.round(flightMinutes(distanceKm(7.1255, 125.646, 35.7686, 140.3887))));
assert.equal(flightPlan(guess, null, null).steps[0].text, "Fly from Davao (DVO) to Narita (NRT), about 4 hours 54 minutes"); // scheduled: about 4 h 50 min
assert.equal(directFlight(fields, davao, davao), null);

// The data Arcanus ships: every route joins two airports it ships, by airlines it can name, and the world is joined up.
const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`../../../public/geo/${name}.json`, import.meta.url), "utf8")) as T;
const [airports, flown] = [read<Airport[]>("airports"), read<Routes>("routes")];
const known = new Set(airports.map((a) => a[0]));
for (const [from, to] of Object.entries(flown.from)) {
  assert.ok(known.has(from), from);
  for (const [code, minutes, airlines] of to) assert.ok(known.has(code) && minutes > 0 && airlines.split(" ").every((a) => flown.airlines[a]), `${from}-${code}`);
}
const flies = (from: string, to: string) => flown.from[from].some(([code]) => code === to);
assert.equal(flies("DVO", "BOS"), false); // the flight the map used to make up
for (const [name, to, most] of [["Boston", boston, 3], ["Paris", { lat: 48.8566, lon: 2.3522 }, 3], ["Nuuk", { lat: 64.18, lon: -51.72 }, 4], ["Ushuaia", { lat: -54.8, lon: -68.3 }, 5]] as const) {
  const found = flightRoute(airports, flown, davao, to);
  assert.ok(found && found.length <= most && found.every((f, i) => flies(f.from[0], f.to[0]) && (!i || f.from[0] === found[i - 1].to[0])), `${name}: ${codes(found)}`);
}

// A country is a point in its middle: its main airport, not the beach one closer by that charters fly to.
assert.equal(flightRoute(airports, flown, davao, { lat: 8.56, lon: -81.13 })?.at(-1)?.to[0], "PTY");

console.log("flights ok");
