import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { airspace, flightLine } from "./airway.ts";
import { distanceKm, greatCircle, lineKm } from "./geo.ts";
import type { Airport } from "./flights.ts";

type LngLat = [number, number];
const read = <T,>(name: string) => JSON.parse(readFileSync(new URL(`../../../public/geo/${name}.json`, import.meta.url), "utf8")) as T;
const airports = new Map(read<Airport[]>("airports").map((a) => [a[0], { lat: a[3], lon: a[4] }]));
const sky = airspace(read<{ features: Parameters<typeof airspace>[0] }>("countries").features);
const line = (from: string, to: string, airline: string) => flightLine(airports.get(from)!, airports.get(to)!, [airline], sky);
/** How far a point is from a line, in km. */
const off = (way: LngLat[], [lat, lon]: readonly [number, number]) => {
  let least = Infinity;
  for (let i = 1; i < way.length; i++)
    for (let t = 0; t <= 1; t += 0.1) least = Math.min(least, distanceKm(lat, lon, way[i - 1][1] + (way[i][1] - way[i - 1][1]) * t, way[i - 1][0] + (way[i][0] - way[i - 1][0]) * t));
  return least;
};
const north = (way: LngLat[]) => Math.max(...way.map(([, lat]) => lat));

// Where airliners were on 24 December 2026, [lat, lon] to the degree (OpenSky Network's receivers). Each line passes near
// all of them. The great circle misses by thousands of km: it goes over Siberia, the pole or Iran, and they didn't.
for (const [flight, from, to, airline, seen, near] of [
  ["CPA844", "HKG", "JFK", "CX", [[24, 121], [34, 139], [36, 144], [56, -131], [55, -123]], 350],
  ["CPA828", "HKG", "YYZ", "CX", [[23, 120], [26, 123], [34, 136]], 350],
  ["KAL091", "ICN", "BOS", "KE", [[38, 139], [38, 141], [57, -171], [57, -166]], 650],
  ["BAW8", "HND", "LHR", "BA", [[37, 143], [64, -167], [66, -163]], 450],
  ["SAS984", "HND", "CPH", "SK", [[37, 143], [65, -168], [66, -167]], 350],
  ["SIA21", "EWR", "SIN", "SQ", [[52, -15], [49, 13], [43, 30], [40, 47], [31, 72], [27, 81], [20, 92]], 450],
  ["SIA22", "SIN", "EWR", "SQ", [[14, 120], [16, 122], [48, -124], [48, -120]], 750],
] as const) {
  const way = line(from, to, airline);
  const [worst, straight] = [way, greatCircle(airports.get(from)!, airports.get(to)!)].map((l) => Math.max(...seen.map((p) => off(l, p))));
  assert.ok(worst < near, `${flight} ${from}-${to}: ${Math.round(worst)} km off`);
  assert.ok(straight > 2.5 * worst, `${flight}: the great circle is only ${Math.round(straight)} km off`);
}

// To America from Hong Kong: over the Pacific and Alaska with the wind, nowhere near the pole. Back against it: the far north.
assert.ok(north(line("HKG", "BOS", "CX")) < 65);
assert.ok(north(line("BOS", "HKG", "CX")) > 72);
// One that can, does: Air China over Siberia, where Korean Air goes round.
assert.ok(lineKm(line("PEK", "JFK", "CA")) < 1.03 * lineKm(greatCircle(airports.get("PEK")!, airports.get("JFK")!)));

// Whose airspace it is: the cell at a place, and none over the open sea.
const whose = (lat: number, lon: number) => sky[Math.floor((lat + 90) * 2) * 720 + Math.floor((lon + 180) * 2)];
assert.ok(whose(55.75, 37.6) && whose(35.7, 51.4) && whose(80, 100)); // Moscow, Tehran, the Arctic off Siberia
assert.deepEqual([whose(35.7, 139.7), whose(45, 170), whose(48.9, 2.3)], [0, 0, 0]); // Tokyo, the Pacific, Paris
// No line crosses closed airspace, but a flight to a country does cross its own.
for (const [from, to, airline] of [["DOH", "CDG", "QR"], ["SIN", "FRA", "SQ"], ["EWR", "SIN", "SQ"], ["ICN", "LHR", "KE"], ["LHR", "HND", "BA"], ["HND", "LHR", "BA"], ["ICN", "JFK", "KE"]]) {
  const crossed = line(from, to, airline).filter(([lon, lat]) => [1, 2, 3, 4, 5, 6, 7, 8, 9].includes(whose(lat, ((lon + 540) % 360) - 180)));
  assert.deepEqual(crossed, [], `${from}-${to}`);
}

// The ends are the airports, the points run on over the date line, and a hop is the great circle.
const pacific = line("HKG", "BOS", "CX");
assert.ok(distanceKm(pacific[0][1], pacific[0][0], airports.get("HKG")!.lat, airports.get("HKG")!.lon) < 1);
assert.ok(distanceKm(pacific.at(-1)![1], pacific.at(-1)![0], airports.get("BOS")!.lat, airports.get("BOS")!.lon) < 1);
assert.ok(pacific.every((p, i) => !i || Math.abs(p[0] - pacific[i - 1][0]) < 20));
assert.deepEqual(line("MNL", "CEB", "5J"), greatCircle(airports.get("MNL")!, airports.get("CEB")!));
assert.ok(flightLine(airports.get("HKG")!, airports.get("BOS")!).length > 2); // with no outlines to read, the winds alone

console.log("airway ok");
