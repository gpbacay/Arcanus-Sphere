// Refreshes the airline routes the world map plans flights on: which airports have a scheduled passenger flight between
// them, how long it takes and which airlines fly it. Not a timetable: no days, times or fares.
// Run: npm run routes     It writes public/geo/routes.json, which is committed, so planning a flight asks nobody anything.
// Run it every few months: airlines open and close routes each season. The file says how old the data is, and so does the map.
//
// The data is github.com/Jonty/airline-route-data, collected from flightsfrom.com. Neither states a licence: read that
// before you publish the file. The only openly licensed list (OpenFlights, ODbL) stopped being updated in June 2014.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const geo = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "geo");
const REPO = "Jonty/airline-route-data";
const FILE = "airline_routes.json";
const headers = { "user-agent": "routes-builder/0.1 (build script)" };

const get = async (url) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
};
const [[commit], data] = await Promise.all([
  get(`https://api.github.com/repos/${REPO}/commits?path=${FILE}&per_page=1`),
  get(`https://raw.githubusercontent.com/${REPO}/main/${FILE}`), // ~23 MB
]);

// Only airports the map knows (OurAirports, with scheduled flights): the source still lists some that have closed.
const known = new Set(JSON.parse(readFileSync(join(geo, "airports.json"), "utf8")).map(([code]) => code));
const airlines = {};
const from = {};
let count = 0;
for (const code of Object.keys(data).sort()) {
  if (!known.has(code)) continue;
  const flown = data[code].routes.filter((r) => known.has(r.iata) && r.iata !== code && r.min > 0 && r.carriers.length);
  if (!flown.length) continue;
  for (const { iata, name } of flown.flatMap((r) => r.carriers)) airlines[iata] = name;
  from[code] = flown.map((r) => [r.iata, r.min, r.carriers.map((c) => c.iata).join(" ")]);
  count += flown.length;
}
// A source that changed its shape must not empty the map's routes.
if (count < 40_000) throw new Error(`Only ${count} routes were read: the source may have changed. Nothing was written.`);

const updated = commit.commit.committer.date.slice(0, 10);
writeFileSync(join(geo, "routes.json"), JSON.stringify({ updated, airlines, from }));
console.log(`${count} routes between ${Object.keys(from).length} airports, ${Object.keys(airlines).length} airlines, as of ${updated}.`);
