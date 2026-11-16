import assert from "node:assert/strict";
import { ago, choosePlace, closestCalled, directions, distanceKm, formatSpan, greatCircle, nearest, placeAsk, placeLabel, placeLine, placeName, steady, tripAsk, wayReply, whereLine, type Hit, type Place, type RouteStep } from "./geo.ts";

// London to Paris is about 344 km.
assert.ok(Math.abs(distanceKm(51.5074, -0.1278, 48.8566, 2.3522) - 344) < 2);
assert.equal(distanceKm(1, 2, 1, 2), 0);

const places: Place[] = [
  ["Manila", "Metropolitan Manila", "Philippines", 14.6042, 120.9822, 11100000],
  ["Davao", "Davao del Sur", "Philippines", 7.11, 125.63, 1402000],
  ["Tokyo", "Tokyo", "Japan", 35.685, 139.7514, 35676000],
];
assert.equal(nearest(places, 7.07, 125.61)?.place[0], "Davao");
assert.equal(nearest([], 0, 0), null);
assert.equal(placeName(nearest(places, 7.07, 125.61)), "in or near Davao, Davao del Sur, Philippines");
assert.match(placeName(nearest(places, 10, 124)), /^about \d+ km from Davao, Philippines$/);
assert.equal(placeName({ place: ["Tokyo", "Tokyo", "Japan", 0, 0, 0], km: 1 }), "in or near Tokyo, Japan"); // region = name: said once

assert.equal(ago(3000), "just now");
assert.equal(ago(45_000), "45 seconds ago");
assert.equal(ago(10 * 60_000), "10 minutes ago");

const fix = { lat: 7.0731, lon: 125.6128, accuracy: 12.4, at: 1000 };
const near = nearest(places, fix.lat, fix.lon);
assert.equal(
  whereLine(fix, near, { self: false, live: true, now: 1000 }),
  "You're in or near Davao, Davao del Sur, Philippines. That's latitude 7.0731, longitude 125.6128, within about 12 metres (live from this device's location).",
);
assert.match(whereLine(fix, near, { self: true, live: false, now: 1000 + 120_000 }), /^I run on this device, so I'm where you are: in or near Davao.*\(last known position, 2 minutes ago\)\.$/);

// The dot holds still through a reading's wobble, and moves when the device does or a sharper reading comes in.
const here = { lat: 7.0731, lon: 125.6128, accuracy: 50, at: 1 };
const wobble = { lat: 7.0733, lon: 125.6126, accuracy: 60, at: 2 }; // ~30 m off, inside the accuracy
assert.deepEqual(steady(here, wobble), { ...here, at: 2 });
const walked = { lat: 7.0761, lon: 125.6128, accuracy: 40, at: 3 }; // ~330 m north
assert.deepEqual(steady(here, walked), walked);
const sharper = { lat: 7.0732, lon: 125.6127, accuracy: 8, at: 4 };
assert.deepEqual(steady(here, sharper), sharper);
assert.deepEqual(steady(null, here), here);


// "How far from me is Toril" is the way there; walking and cycling are their own ways. "Take me to a site" is not one.
assert.deepEqual(tripAsk("How far from me is Toril?"), { from: null, to: "Toril", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("how far is Toril from me"), { from: null, to: "Toril", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("how long will it take for me to travel to Toril"), { from: null, to: "Toril", mode: "driving", part: "long" });
assert.deepEqual(tripAsk("how long will it take to walk to Toril"), { from: null, to: "Toril", mode: "foot", part: "long" });
assert.deepEqual(tripAsk("how long to cycle to Toril")?.mode, "cycling");
assert.deepEqual(tripAsk("directions from Digos to Toril"), { from: "Digos", to: "Toril", mode: "driving", part: "way" });
assert.deepEqual(tripAsk("how far is Toril from Davao"), { from: "Davao", to: "Toril", mode: "driving", part: "far" });
// Anywhere in the world, and a place said with its country.
assert.deepEqual(tripAsk("what's the distance between Paris and Berlin"), { from: "Paris", to: "Berlin", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("how far apart are Tokyo and Osaka"), { from: "Tokyo", to: "Osaka", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("directions from Paris, Texas to Dallas"), { from: "Paris, Texas", to: "Dallas", mode: "driving", part: "way" });
assert.equal(tripAsk("where is paris"), null);
assert.equal(tripAsk("how far is the moon"), null);
assert.equal(tripAsk("take me to wikipedia"), null);
assert.equal(tripAsk("what time is it in paris"), null);
assert.equal(tripAsk("how do I get to my car"), null); // yours, not a place

// "Where is Kyoto" is a place in the world. Where you are, and your own things, are not.
assert.deepEqual(placeAsk("Where is Kyoto?"), { place: "Kyoto" });
assert.deepEqual(placeAsk("where's mount everest located"), { place: "mount everest" });
assert.deepEqual(placeAsk("show me Lagos on the map"), { place: "Lagos" });
assert.deepEqual(placeAsk("what country is Timbuktu in"), { place: "Timbuktu" });
assert.deepEqual(placeAsk("where is Paris, Texas"), { place: "Paris, Texas" });
for (const not of ["where am I", "where are you", "where are you from", "where is my file", "where are my notes kept", "where is the settings button", "where is your source code", "where is it", "where is here"])
  assert.equal(placeAsk(not), null, not);

// Inawayan, Davao. The street is nearest, and loses: a place named Toril wins, and of those within reach the closest.
const torils: Hit[] = [
  { name: "Toril Street", lat: 6.96, lon: 125.47, kind: "residential", detail: "Davao City" },
  { name: "Toril", lat: 7.0188, lon: 125.4974, kind: "town", detail: "Davao City, Philippines" },
  { name: "Toril", lat: 6.1675, lon: 124.8123, kind: "hamlet", detail: "T'Boli, Philippines" },
  { name: "Toril", lat: 7.1317, lon: 125.7182, kind: "village", detail: "Samal, Philippines" },
  { name: "Toril District", lat: 7.0269, lon: 125.4092, kind: "administrative", detail: "Davao City" },
];
const toril = choosePlace("Toril", torils, [], 6.9551, 125.4723);
assert.equal(toril?.hit.detail, "Davao City, Philippines");
assert.deepEqual(toril?.also, []); // found close by: the Torils in Spain or Bohol are not mentioned

// From Davao, "Toledo" is the Spanish city, not the hamlet of that name a province away (what the closest-wins rule picked).
const toledoNear: Hit[] = [
  { name: "Toledo", lat: 39.8567, lon: -4.0244, kind: "city", detail: "Castile-La Mancha, Spain" },
  { name: "Toledo", lat: 6.37, lon: 124.74, kind: "hamlet", detail: "Surallah, South Cotabato, Philippines" },
  { name: "Toledo Street", lat: 7.07, lon: 125.6, kind: "residential", detail: "Davao City, Philippines" },
  { name: "Toledo", lat: 7.0622, lon: 125.6094, kind: "apartments", detail: "Davao City, Davao Region, Philippines" }, // a building, 19 km off: what the live search picked before
];
const toledoWorld: Hit[] = [
  { name: "Toledo", lat: 39.8567, lon: -4.0244, kind: "city", detail: "Castile-La Mancha, Spain" },
  { name: "Toledo", lat: 41.6528, lon: -83.5379, kind: "city", detail: "Ohio, United States" },
];
const toledo = choosePlace("Toledo", toledoNear, toledoWorld, 6.9551, 125.4723);
assert.equal(toledo?.hit.detail, "Castile-La Mancha, Spain");
assert.deepEqual(toledo?.also.map((h) => h.detail), ["Ohio, United States", "Surallah, South Cotabato, Philippines"]);
// Said with its state, the one in that state, wherever it ranks.
assert.equal(choosePlace("Toledo, Ohio", toledoNear, toledoWorld, 6.9551, 125.4723)?.hit.detail, "Ohio, United States");
assert.equal(choosePlace("Toledo in Ohio", toledoNear, toledoWorld)?.hit.detail, "Ohio, United States");
// With no position at all, the world's.
assert.equal(choosePlace("Toledo", [], toledoWorld)?.hit.detail, "Castile-La Mancha, Spain");
// Something near that is not a place wins when no place in the world has the name: the mall down the road.
const mall: Hit = { name: "SM Lanang", lat: 7.0996, lon: 125.6311, kind: "mall", detail: "Davao City, Philippines" };
assert.equal(choosePlace("SM Lanang", [mall], [{ ...mall }], 7.07, 125.61)?.hit.kind, "mall");
// The chosen place is never offered again as another.
const timbuktu: Hit[] = [{ name: "Timbuktu", lat: 16.7719, lon: -3.0087, kind: "city", detail: "Mali" }, { name: "Timbuktu", lat: 18.5, lon: -2, kind: "region", detail: "Mali" }, { name: "Timbuktu", lat: 44.3, lon: -123.0, kind: "hamlet", detail: "Oregon, United States" }];
assert.deepEqual(choosePlace("Timbuktu", [], timbuktu)?.also.map((h) => h.detail), ["Oregon, United States"]);
// No exact name anywhere ("park"): the closest of what was found near the start.
const parks: Hit[] = [
  { name: "People's Park", lat: 7.0711, lon: 125.6098, kind: "park", detail: "Davao City" },
  { name: "Park Avenue", lat: 7.08, lon: 125.62, kind: "residential", detail: "Davao City" },
  { name: "Park Inn", lat: 7.1, lon: 125.63, kind: "hotel", detail: "Davao City" },
];
assert.equal(choosePlace("park", parks, [], 7.07, 125.61)?.hit.name, "People's Park");
assert.equal(choosePlace("park", parks, [{ name: "Park", lat: 37.6, lon: 74.9, kind: "village", detail: "Gilgit-Baltistan, Pakistan" }], 7.07, 125.61)?.hit.name, "People's Park"); // not a village called Park abroad
assert.equal(choosePlace("Atlantis", [], []), null);

assert.equal(placeLabel({ name: "Toril", detail: "Davao City, Philippines" }, false), "Toril, Davao City");
assert.equal(placeLabel({ name: "Toledo", detail: "Castile-La Mancha, Spain" }, true), "Toledo, Castile-La Mancha, Spain");
assert.equal(placeLabel({ name: "Japan", detail: "" }, true), "Japan");

const cities: Place[] = [
  ["Davao", "Davao del Sur", "Philippines", 7.11, 125.63, 1402000],
  ["Davao", "Davao Oriental", "Philippines", 7.5, 126.2, 500],
];
assert.equal(closestCalled(cities, "Davao", 7.5, 126.1)?.place[1], "Davao Oriental"); // the closest
assert.equal(closestCalled(cities, "Davao")?.place[1], "Davao del Sur"); // no position: the biggest
assert.equal(closestCalled(cities, "Davao, Philippines")?.others, 1);
assert.equal(closestCalled(cities, "Toril", 6.95, 125.47), null);

// Directions are the router's own steps, in words: real turns, real road names, real distances.
const steps: RouteStep[] = [
  { maneuver: { type: "depart", bearing_after: 268 }, name: "Davao-Cotabato Highway", ref: "1", distance: 66 },
  { maneuver: { type: "continue", modifier: "uturn" }, name: "Davao-Cotabato Highway", ref: "1", distance: 844 },
  { maneuver: { type: "new name", modifier: "straight" }, name: "MacArthur Highway", ref: "1", distance: 12008 },
  { maneuver: { type: "turn", modifier: "right" }, name: "Davao City Coastal Road", distance: 7430 },
  { maneuver: { type: "rotary", modifier: "slight right", exit: 1 }, name: "Davao City Coastal Road", distance: 55, rotary_name: "Times Beach Rotunda" },
  { maneuver: { type: "exit rotary", modifier: "slight right", exit: 1 }, name: "Davao City Coastal Road", distance: 4062 },
  { maneuver: { type: "turn", modifier: "slight left" }, name: "", distance: 300 },
  { maneuver: { type: "fork", modifier: "slight right" }, name: "Quimpo Boulevard", distance: 500 },
  { maneuver: { type: "turn", modifier: "left" }, name: "Bolton Street", distance: 120, mode: "driving" },
  { maneuver: { type: "turn", modifier: "left" }, name: "Bolton Street", distance: 80 },
  { maneuver: { type: "arrive", modifier: "left" }, name: "Bolton Street", distance: 0 },
];
const said = directions(steps);
assert.deepEqual(
  said.map((d) => d.text),
  [
    "Head west on Davao-Cotabato Highway (1)",
    "Make a U-turn onto Davao-Cotabato Highway (1)",
    "Continue onto MacArthur Highway (1)",
    "Turn right onto Davao City Coastal Road",
    "At Times Beach Rotunda, take the 1st exit onto Davao City Coastal Road",
    "Bear left",
    "Keep right at the fork onto Quimpo Boulevard",
    "Turn left onto Bolton Street",
    "Arrive at your destination, on the left",
  ],
);
assert.equal(Math.round(said[4].km * 1000), 55 + 4062); // the roundabout and its exit are one step
assert.equal(Math.round(said[7].km * 1000), 200); // the same instruction twice in a row is one
assert.equal(directions([{ maneuver: { type: "turn", modifier: "right" }, name: "Pier 1", distance: 9000, mode: "ferry" }])[0].text, "Take the ferry Pier 1");

assert.equal(formatSpan(9.2), "9 minutes");
assert.equal(formatSpan(61), "1 hour 1 minute");
assert.equal(formatSpan(628336 / 60), "7 days 6 hours"); // Davao to Paris, by road and ferry

// The reply: only the part asked, the router's numbers, honest about what it doesn't know.
const toril9 = { to: "Toril, Davao City", from: "you", straight: 7.1, km: 8.36, minutes: 9.2, mode: "driving" as const };
assert.equal(wayReply({ ...toril9, part: "far" }).reply, "Toril, Davao City is 8.4 km by road from you.");
assert.equal(wayReply({ ...toril9, part: "long" }).reply, "9 minutes by car, without traffic.");
assert.equal(wayReply({ ...toril9, mode: "foot", minutes: 110, part: "long" }).reply, "1 hour 50 minutes on foot.");
const way = wayReply({ ...toril9, part: "way", steps: said });
assert.equal(way.label, "Toril, Davao City is 8.4 km by road from you, 9 minutes by car, without traffic.");
assert.match(way.reply, /\n1\. Head west on Davao-Cotabato Highway \(1\), then 66 metres\.\n2\. Make a U-turn/);
assert.match(way.reply, /\n…and 4 more steps on the world map\.$/);
// Across an ocean: the road with its ferries and the straight line both, said as what they are.
assert.equal(
  wayReply({ to: "Paris, Île-de-France, France", from: "you", straight: 10720.4, km: 12909.7, minutes: 10472, mode: "driving", part: "far", ferry: true }).reply,
  "Paris, Île-de-France, France is 12,910 km by road including ferries (10,720 km in a straight line) from you.",
);
// No road at all: the straight line, and no made-up time.
assert.equal(
  wayReply({ to: "Honolulu, Hawaii, United States", from: "you", straight: 8655.2, mode: "driving", part: "long", why: "there's no road route between them" }).reply,
  "Honolulu, Hawaii, United States is 8,655 km in a straight line from you. I can't give a travel time: there's no road route between them.",
);
assert.match(wayReply({ ...toril9, part: "far", also: ["Toril, T'Boli, Philippines"] }).reply, /There's also Toril, T'Boli, Philippines: name it if you meant another\.$/);

assert.equal(
  placeLine({ name: "Kyoto", detail: "Kyoto Prefecture, Japan", lat: 35.0116, lon: 135.7681, km: 3271.4 }),
  "Kyoto is in Kyoto Prefecture, Japan, at 35.0116° N, 135.7681° E. That's 3,271 km from you in a straight line.",
);
assert.equal(placeLine({ name: "Lima", detail: "Peru", lat: -12.0464, lon: -77.0428 }), "Lima is in Peru, at 12.0464° S, 77.0428° W.");

// The great circle: on the globe, ends where asked, and never jumps across the map at the antimeridian.
const arc = greatCircle({ lat: 7.07, lon: 125.61 }, { lat: 21.3, lon: -157.85 });
assert.deepEqual(arc[0].map((x) => +x.toFixed(4)), [125.61, 7.07]);
assert.ok(Math.abs(arc.at(-1)![0] - (360 - 157.85)) < 1e-6 && Math.abs(arc.at(-1)![1] - 21.3) < 1e-6); // past 180 rather than a jump
assert.ok(arc.every((p, i) => i === 0 || Math.abs(p[0] - arc[i - 1][0]) < 10));

console.log("geo ok");
