import assert from "node:assert/strict";
import { ago, closestCalled, distanceKm, nearest, pickHit, placeName, steady, tripAsk, wayReply, whereLine, type Hit, type Place } from "./geo.ts";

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

// "How far from me is Toril" is the way there. "Where is Paris" and "take me to a site" are not.
assert.deepEqual(tripAsk("How far from me is Toril?"), { from: null, to: "Toril", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("how far is Toril from me"), { from: null, to: "Toril", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("how long will it take for me to travel to Toril"), { from: null, to: "Toril", mode: "driving", part: "long" });
assert.deepEqual(tripAsk("how long will it take to walk to Toril"), { from: null, to: "Toril", mode: "foot", part: "long" });
assert.deepEqual(tripAsk("directions from Digos to Toril"), { from: "Digos", to: "Toril", mode: "driving", part: "way" });
assert.deepEqual(tripAsk("how far is Toril from Davao"), { from: "Davao", to: "Toril", mode: "driving", part: "far" });
assert.equal(tripAsk("where is paris"), null);
assert.equal(tripAsk("how far is the moon"), null);
assert.equal(tripAsk("take me to wikipedia"), null);
assert.equal(tripAsk("what time is it in paris"), null);

const torils: Hit[] = [
  { name: "Toril Street", lat: 6.96, lon: 125.47, kind: "residential", detail: "Davao City" },
  { name: "Toril", lat: 7.0188, lon: 125.4974, kind: "town", detail: "Davao City, Philippines" },
  { name: "Toril", lat: 6.1675, lon: 124.8123, kind: "hamlet", detail: "T'Boli, Philippines" },
  { name: "Toril", lat: 7.1317, lon: 125.7182, kind: "village", detail: "Samal, Philippines" },
  { name: "Toril District", lat: 7.0269, lon: 125.4092, kind: "administrative", detail: "Davao City" },
];
// Inawayan. The street is nearest, and loses: a place named Toril wins, and of those the closest.
const chosen = pickHit(torils, "Toril", 6.9551, 125.4723);
assert.equal(chosen?.hit.detail, "Davao City, Philippines");
assert.equal(chosen?.others, 2);

const cities: Place[] = [
  ["Davao", "Davao del Sur", "Philippines", 7.11, 125.63, 1],
  ["Davao", "Davao Oriental", "Philippines", 7.5, 126.2, 1],
];
assert.equal(closestCalled(cities, "Davao", 6.95, 125.47)?.place[1], "Davao del Sur");
assert.equal(closestCalled(cities, "Davao", 6.95, 125.47)?.others, 1);
assert.equal(closestCalled(cities, "Toril", 6.95, 125.47), null);

const said = wayReply({ to: "Toril, Davao City", from: "you", km: 8.36, minutes: 9.2, mode: "driving", part: "far" });
assert.equal(said.reply, "Toril, Davao City is 8.4 km from you.");
assert.equal(wayReply({ to: "Toril, Davao City", from: "you", km: 8.36, minutes: 9.2, mode: "driving", part: "long" }).reply, "9 minutes by road.");
assert.equal(wayReply({ to: "Toril, Davao City", from: "you", km: 8.36, minutes: 9.2, mode: "driving", part: "way" }).reply, "Toril, Davao City is 8.4 km from you, 9 minutes by road.");

console.log("geo ok");
