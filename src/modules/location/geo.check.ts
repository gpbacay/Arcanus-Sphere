import assert from "node:assert/strict";
import {
  tripFollowUp,
  ago,
  choosePlace,
  closestCalled,
  completions,
  decodePolyline,
  directions,
  distanceKm,
  formatSpan,
  greatCircle,
  isCalled,
  nearest,
  placeAsk,
  placeLabel,
  placeLine,
  placeName,
  simplify,
  splitFerries,
  stillMap,
  suggestions,
  terminalAsked,
  wayProgress,
  steady,
  stepsLine,
  transitWay,
  tripAsk,
  wayNote,
  wayReply,
  whereLine,
  withCountry,
  withoutYou,
  type Hit,
  type Place,
  type RouteStep,
} from "./geo.ts";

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
// A spot you pinned on the map is said as that: no accuracy to claim, and nothing live or "last known" about it.
assert.equal(
  whereLine({ ...fix, accuracy: 0, manual: true }, near, { self: false, live: false, now: 1000 + 120_000 }),
  "You're in or near Davao, Davao del Sur, Philippines. That's latitude 7.0731, longitude 125.6128, where you pinned yourself on the world map.",
);

// Deleting your pinned spot: a way drawn from it goes back to the bare pin it led to, with no distance said from you, and
// marked as a dropped pin is, so the map stays where you are looking.
const goal = { name: "Toril", lat: 7.0177, lon: 125.4965 };
const fromPin = { kind: "road", from: { name: "you", lat: 7.0731, lon: 125.6128 }, to: goal, legs: [1], line: [1], reply: "Toril is 14 km from you." };
const bare = "Toril, at latitude 7.0177, longitude 125.4965.";
assert.deepEqual(withoutYou(fromPin), { kind: "place", dropped: true, from: null, to: goal, legs: [], line: [], label: bare, reply: bare });
// A pin on its own was said with its distance from you: that goes too. A way between two other points never had you in it.
assert.equal(withoutYou({ ...fromPin, kind: "place", from: null, dropped: true }).reply, bare);
const elsewhere = { ...fromPin, from: { name: "Davao", lat: 7.07, lon: 125.6 } };
assert.equal(withoutYou(elsewhere), elsewhere);

// The dot holds still through a reading's wobble, and moves when the device does or a sharper reading comes in.
const here = { lat: 7.0731, lon: 125.6128, accuracy: 50, at: 1 };
const wobble = { lat: 7.0733, lon: 125.6126, accuracy: 60, at: 2 }; // ~30 m off, inside the accuracy
assert.deepEqual(steady(here, wobble), { ...here, at: 2 });
const walked = { lat: 7.0761, lon: 125.6128, accuracy: 40, at: 3 }; // ~330 m north
assert.deepEqual(steady(here, walked), walked);
const sharper = { lat: 7.0732, lon: 125.6127, accuracy: 8, at: 4 };
assert.deepEqual(steady(here, sharper), sharper);
assert.deepEqual(steady(null, here), here);
// A real reading replaces a pinned spot outright, however close it is. A rough one (placed by the internet provider) doesn't.
const pinned = { ...here, accuracy: 0, manual: true as const };
assert.deepEqual(steady(pinned, wobble), wobble);
const guess = { lat: 14.5995, lon: 120.9842, accuracy: 25_000, at: 5 }; // Manila, for a device in Davao
assert.deepEqual(steady(pinned, guess), pinned);
// Nor does a rough reading replace a sharp one that it could just as well be.
const vague = { ...guess, lat: 7.12, lon: 125.7 };
assert.deepEqual(steady(here, vague), { ...here, at: 5 });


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
// The way of travel: said beside the place and not part of it; a vehicle word counts only as one ("by bus"), so Metro Manila stays a place.
const subway = { from: null, to: "Shibuya", mode: "transit", part: "way", via: "SUBWAY,METRO" };
assert.deepEqual(tripAsk("take the subway to Shibuya"), subway);
assert.deepEqual(tripAsk("how do I get to Shibuya by subway?"), subway);
assert.deepEqual(tripAsk("directions to Shibuya on the metro"), subway);
assert.deepEqual(tripAsk("trains from Paris to Berlin"), { from: "Paris", to: "Berlin", mode: "transit", part: "way", via: "RAIL" });
assert.deepEqual(tripAsk("how long will it take to get to Toril by public transport"), { from: null, to: "Toril", mode: "transit", part: "long" });
assert.deepEqual(tripAsk("how do I get from Davao to Samal by boat"), { from: "Davao", to: "Samal", mode: "sea", part: "way" });
assert.deepEqual(tripAsk("fly from Davao to Tokyo"), { from: "Davao", to: "Tokyo", mode: "flying", part: "way" });
assert.deepEqual(tripAsk("how long is the flight to Tokyo"), { from: null, to: "Tokyo", mode: "flying", part: "long" });
assert.deepEqual(tripAsk("how far is Metro Manila"), { from: null, to: "Metro Manila", mode: "driving", part: "far" });
assert.deepEqual(tripAsk("directions to Busan"), { from: null, to: "Busan", mode: "driving", part: "way" });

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

// As you type: what the geocoder completes it to, and the shipped cities, which are all there is offline.
const shipped: Place[] = [...places, ["London", "Westminster", "United Kingdom", 51.5, -0.1167, 8567000], ["London", "Ontario", "Canada", 42.97, -81.25, 346765], ["Longyan", "Fujian", "China", 25.18, 117.03, 263304], ["São Paulo", "São Paulo", "Brazil", -23.5587, -46.625, 18845000], ["Paris", "Texas", "United States", 33.6625, -95.5477, 25171], ["Paris", "Île-de-France", "France", 48.8667, 2.3333, 9904000]];
const inDavao = { lat: 7.07, lon: 125.61 };
const offered = (q: string, found: Hit[] = [], answered = false, at: typeof inDavao | null = inDavao) => suggestions(q, shipped, found, at, answered).map((s) => placeLabel(s, true));
assert.deepEqual(offered("dav"), ["Davao, Davao del Sur, Philippines"]);
assert.deepEqual(offered("sao"), ["São Paulo, Brazil"]); // typed without its accent
assert.deepEqual(offered("paris tex"), ["Paris, Texas, United States"]);
assert.deepEqual(offered("ondon"), []); // the start of a word, not its middle
assert.deepEqual(offered(" "), []);
const davao: Hit = { name: "Davao City", lat: 7.0649, lon: 125.6079, kind: "city", detail: "Davao Region, Philippines" };
const river: Hit = { name: "Davao River", lat: 7.39, lon: 125.35, kind: "river", detail: "Davao Region, Philippines" };
assert.deepEqual(offered("davao", [river, davao], true), ["Davao City, Davao Region, Philippines", "Davao River, Davao Region, Philippines"]); // the shipped Davao is that city: once, as the geocoder names it
// The geocoder, asked round Davao, has only shops for "lon": the city everyone knows leads them.
const street: Hit = { name: "London Street", lat: 7.1, lon: 125.6, kind: "residential", detail: "Davao City, Philippines" };
assert.deepEqual(offered("lon", [street, { ...street, lat: 7.101 }], true).slice(0, 2), ["London, Westminster, United Kingdom", "London Street, Davao City, Philippines"]);
assert.equal(offered("lon", [street, { ...street, lat: 7.101 }], true).filter((s) => s.startsWith("London Street")).length, 1); // one street in two pieces
// A small one far off doesn't: the barangay down the road is first.
const isidro: Hit = { name: "San Isidro", lat: 7.2, lon: 125.63, kind: "village", detail: "Davao City, Philippines" };
assert.equal(suggestions("san isi", [["San Isidro", "Ciudad de Buenos Aires", "Argentina", -34.47, -58.53, 45190]], [isidro], inDavao, true)[0].detail, "Davao City, Philippines");
// Its best answer stands though it is spelt otherwise; the shops inside the mall you typed don't.
assert.deepEqual(offered("sm la", [mall, { ...mall, name: "Happy Lemon" }], true), ["SM Lanang, Davao City, Philippines"]);
assert.deepEqual(offered("wien", [{ name: "Vienna", lat: 48.2, lon: 16.37, kind: "city", detail: "Austria" }], true), ["Vienna, Austria"]);
assert.deepEqual(offered("wienx", [{ name: "Vienna", lat: 48.2, lon: 16.37, kind: "city", detail: "Austria" }]), []); // an answer to what you typed before: only while it still fits
assert.deepEqual(offered("davao city"), ["Davao, Davao del Sur, Philippines"]); // however a city is called
assert.deepEqual(offered("davao ci", [{ ...davao, name: "Davao" }]), ["Davao, Davao Region, Philippines"]); // the place search's too, kept as you type on
// What Transitous completes a name to: its areas by how high they are, bus stops left out.
const area = (adminLevel: number, name: string, isDefault = false) => ({ adminLevel, name, default: isDefault });
const ph = [area(2, "Philippines"), area(3, "Davao Region")];
const labels = completions([
  { type: "PLACE", name: "Davao", category: "place_6", lat: 7.06, lon: 125.61, country: "PH", areas: [...ph, area(6, "Davao City"), area(8, "Poblacion District", true)] },
  { type: "PLACE", name: "Davao del Sur", category: "state", lat: 6.7, lon: 125.36, country: "PH", areas: [...ph, area(4, "Davao del Sur"), area(6, "Hagonoy", true)] },
  { type: "PLACE", name: "SM Lanang", category: "shop_other_16", lat: 7.1, lon: 125.63, country: "PH", areas: [...ph, area(6, "Davao City"), area(8, "Agdao District", true)] },
  { type: "ADDRESS", name: "Rue de Rivoli", lat: 48.86, lon: 2.34, country: "FR", areas: [area(2, "France"), area(3, "Metropolitan France"), area(4, "Ile-de-France"), area(6, "Paris"), area(8, "Paris", true)] },
  { type: "STOP", name: "Toril", lat: 40.25, lon: -1.49, country: "ES", areas: [] },
  { type: "PLACE", name: "São Paulo ,  - ", category: "place_6", lat: -23.55, lon: -46.63, country: "BR", areas: [area(2, "Brazil"), area(4, "São Paulo"), area(8, "São Paulo", true)] },
  { type: "PLACE", name: "Japan", category: "country", lat: 36.57, lon: 139.24, country: "JP", areas: [area(2, "Japan"), area(4, "Gunma Prefecture"), area(7, "Kiryu", true)] },
]);
assert.deepEqual(labels.map((h) => placeLabel(h, true)), ["Davao, Davao Region, Philippines", "Davao del Sur, Philippines", "SM Lanang, Davao City, Davao Region, Philippines", "Rue de Rivoli, Paris, Ile-de-France, France", "São Paulo, Brazil", "Japan"]);
assert.equal(labels[0].kind, "city");
assert.equal(suggestions("l", shipped, [], null).length, 3);
assert.equal(suggestions("dav", shipped, [], null)[0].km, null);
assert.ok(suggestions("dav", shipped, [], inDavao)[0].km! < 6);
assert.equal(suggestions("a", Array.from({ length: 20 }, (_, i): Place => [`A${i}`, "", "X", i, i, i]), [], null).length, 6);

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
// Public transport says when to leave; a flight says its time is an estimate; a way not as asked says why.
assert.equal(
  wayReply({ ...toril9, mode: "transit", minutes: 17, leave: "7:35 AM", part: "way" }).label,
  "Toril, Davao City is 8.4 km by public transport from you, 17 minutes by public transport, leaving at 7:35 AM.",
);
assert.equal(
  wayReply({ to: "Tokyo, Japan", from: "you", straight: 3000, km: 3060, minutes: 255, mode: "flying", part: "long", note: "There's no road route between them, so this is by air." }).reply,
  "There's no road route between them, so this is by air. About 4 hours 15 minutes in the air, plus the waits at the airports.",
);
// By air it says the airports to fly through, whatever was asked, and how much of the time is in the air.
const flight = { path: "Davao (DVO) by way of Hong Kong (HKG) to Boston (BOS)", air: 1125, partial: false, routed: true };
const boston = { to: "Boston, Massachusetts, United States", from: "you", straight: 14278, km: 14902, minutes: 1186, mode: "flying" as const, flight };
assert.equal(
  wayReply({ ...boston, part: "far" }).reply,
  "Boston, Massachusetts, United States is 14,902 km by air and road (14,278 km in a straight line) from you. Fly from Davao (DVO) by way of Hong Kong (HKG) to Boston (BOS).",
);
assert.equal(
  wayReply({ ...boston, part: "long" }).reply,
  "About 19 hours 46 minutes on the way, 18 hours 45 minutes of it in the air, plus the waits at the airports. Fly from Davao (DVO) by way of Hong Kong (HKG) to Boston (BOS). Airlines fly these routes, but I don't have their timetables: check the days and times with them.",
);
// The routes couldn't be read: the flight is a guess, and said as one.
assert.match(wayReply({ ...boston, part: "way", flight: { ...flight, routed: false } }).reply, /check that this flight exists\.$/);
assert.equal(wayReply({ ...toril9, mode: "sea", ferry: true, part: "far" }).reply, "Toril, Davao City is 8.4 km by road and sea from you.");

// A polyline (Google's own example) decodes to [lon, lat].
assert.deepEqual(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@"), [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);

// A way that takes a ferry is cut where it boards and lands, so the crossing draws as sea.
const coast: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]];
const crossing: RouteStep[] = [
  { maneuver: { type: "depart", location: [0, 0] }, distance: 1, mode: "driving" },
  { maneuver: { type: "turn", location: [2, 0] }, distance: 1, mode: "ferry" },
  { maneuver: { type: "turn", location: [3, 0] }, distance: 1, mode: "ferry" },
  { maneuver: { type: "turn", location: [4, 0.01] }, distance: 1, mode: "driving" },
  { maneuver: { type: "arrive", location: [5, 0] }, distance: 0, mode: "driving" },
];
assert.deepEqual(splitFerries(coast, crossing, "drive"), [
  { mode: "drive", line: [[0, 0], [1, 0], [2, 0]] },
  { mode: "ferry", line: [[2, 0], [3, 0], [4, 0]] },
  { mode: "drive", line: [[4, 0], [5, 0]] },
]);
// The way in full is its steps' lines end to end, the point two share said once; an arrival's line is one point.
const lined = (...coordinates: [number, number][]): RouteStep => ({ maneuver: { type: "turn" }, distance: 0, geometry: { coordinates } });
assert.deepEqual(stepsLine([lined([0, 0], [1, 0]), lined([1, 0], [2, 1], [3, 1]), lined([3, 1], [3, 1])]), [[0, 0], [1, 0], [2, 1], [3, 1]]);
assert.deepEqual(stepsLine([{ maneuver: { type: "turn" }, distance: 0 }]), []);
assert.deepEqual(splitFerries(coast, crossing.slice(0, 1), "walk"), [{ mode: "walk", line: coast }]); // no ferry: one leg

// Public transport: each walk and ride a leg, the ride in its line's colour and said the way a rider needs it.
const ride = transitWay({
  startTime: "2026-12-05T06:35:00Z",
  endTime: "2026-12-05T06:52:00Z",
  duration: 1020,
  transfers: 0,
  legs: [
    { mode: "WALK", from: { name: "START", tz: "Europe/Paris" }, to: { name: "Hôtel de Ville" }, startTime: "2026-12-05T06:35:00Z", duration: 180, distance: 147, legGeometry: { points: "_p~iF~ps|U_ulLnnqC", precision: 5 } },
    { mode: "SUBWAY", from: { name: "Hôtel de Ville", tz: "Europe/Paris" }, to: { name: "Charles de Gaulle - Étoile" }, startTime: "2026-12-05T06:38:00Z", duration: 660, routeShortName: "1", headsign: "La Défense", routeColor: "ffbe00", intermediateStops: new Array(8), legGeometry: { points: "_ulLnnqC_mqNvxq`@", precision: 5 } },
    { mode: "WALK", from: { name: "Charles de Gaulle - Étoile", tz: "Europe/Paris" }, to: { name: "END" }, startTime: "2026-12-05T06:49:00Z", duration: 180, distance: 80 },
  ],
});
assert.deepEqual(ride.steps.map((s) => s.text), [
  "Walk to Hôtel de Ville",
  "At 7:38 AM, take the subway 1 toward La Défense from Hôtel de Ville; ride 9 stops and get off at Charles de Gaulle - Étoile",
  "Walk to your destination",
]);
assert.deepEqual(ride.legs.map((l) => [l.mode, l.color]), [["walk", undefined], ["subway", "#ffbe00"]]); // the last walk has no line to draw
assert.deepEqual(ride.steps.map((s) => s.turn), ["walk", "subway", "walk"]);
assert.deepEqual(ride.stops, []); // a timetable that doesn't say where its stops are marks none
// Every station boarded, changed at or left is marked, a change inside one station once.
const rail = (mode: string, from: [string, number, number], to: [string, number, number]) => ({ mode, from: { name: from[0], lat: from[1], lon: from[2] }, to: { name: to[0], lat: to[1], lon: to[2] }, startTime: "2026-12-05T06:35:00Z", duration: 60 });
const express = transitWay({ startTime: "2026-12-05T06:35:00Z", endTime: "2026-12-05T16:35:00Z", duration: 36000, transfers: 1, legs: [rail("BUS", ["Châtelet", 48.8583, 2.3472], ["Gare de l'Est", 48.8765, 2.3585]), rail("HIGHSPEED_RAIL", ["Paris Est", 48.8768, 2.3592], ["Karlsruhe Hbf", 48.9935, 8.4021]), rail("HIGHSPEED_RAIL", ["Karlsruhe Hauptbahnhof", 48.9937, 8.4018], ["Berlin Hbf", 52.5251, 13.3694]), rail("BUS", ["Berlin Hbf", 52.5251, 13.3694], ["Alexanderplatz", 52.5219, 13.4132])] });
assert.deepEqual(express.stops.map((s) => [s.name, s.kind]), [["Châtelet", "stop"], ["Paris Est", "station"], ["Karlsruhe Hbf", "station"], ["Berlin Hbf", "station"], ["Alexanderplatz", "stop"]]);
assert.deepEqual(express.steps.map((s) => s.turn), ["bus", "train", "train", "bus"]);
assert.equal(ride.minutes, 17);
assert.equal(ride.leave, "7:35 AM");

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

// A follow-up naming no place is about the trip asked just before: "how long will it take" after "how far is Toril".
const last = tripAsk("how far is Toril")!;
const f = (t: string) => tripFollowUp(t, last);
for (const [t, part, mode] of [
  ["how long will it take", "long", "driving"],
  ["How long would it take?", "long", "driving"],
  ["how long", "long", "driving"],
  ["how long will it take to get there", "long", "driving"],
  ["how long by bus", "long", "transit"],
  ["how long will it take if I walk", "long", "foot"],
  ["and by bike?", "far", "cycling"],
  ["what about walking", "far", "foot"],
  ["show me the way", "way", "driving"],
  ["how far by car", "far", "driving"],
] as const) {
  const got = f(t);
  assert.ok(got, t);
  assert.equal(got.to, "Toril", t);
  assert.equal(got.part, part, t);
  assert.equal(got.mode, mode, t);
}
for (const t of ["how long is the Nile", "how long have you been running", "tell me a joke", "thanks", "how far is it to the moon", "what about my notes"]) assert.equal(f(t), null, t);
assert.equal(tripFollowUp("how long will it take", null), null);

// Turn-by-turn: where you are along the way, and the step coming up. 0.001° of latitude is about 111 m.
const path: [number, number][] = [[125, 7], [125, 7.001], [125, 7.002], [125.001, 7.002]];
const marks = [path[0], path[2], path[3]];
const half = wayProgress(path, marks, [125.0001, 7.001]);
assert.equal(half.next, 1);
assert.equal(Math.round(half.toNext), 111);
assert.equal(Math.round(half.gap), 11);
assert.equal(wayProgress(path, marks, path[3]).next, 2);
assert.equal(wayProgress(path, marks, path[3]).left, 0);
// Out and back on one road: the step last passed says which half you are on.
const back: [number, number][] = [[125, 7], [125, 7.002], [125, 7]];
assert.equal(wayProgress(back, back, [125, 7.001]).next, 1);
assert.equal(wayProgress(back, back, [125, 7.001], 1).next, 2);

// The small map under a reply: a line loses only what doesn't show, and a turn stays whatever its place.
const bend: [number, number][] = [[125, 7], [125.00001, 7.001], [125, 7.002], [125.01, 7.002]];
assert.deepEqual(simplify(bend, 8), [bend[0], bend[2], bend[3]]);
assert.deepEqual(simplify(bend, 8, [bend[1]]), bend);
assert.deepEqual(simplify(bend.slice(0, 2), 8), bend.slice(0, 2));
const box = { width: 360, height: 148, pad: [64, 34] as [number, number], close: 15 };
// One place: in the middle, as close as asked, on the tile OpenStreetMap gives it.
const pin = stillMap([[[125.6128, 7.0731]]], { ...box, close: 11 });
assert.equal(pin.zoom, 11);
assert.deepEqual(pin.lines[0][0].map(Math.round), [180, 74]);
assert.ok(pin.tiles.some((t) => t.x === 1738 && t.y === 983 && t.left <= 180 && t.left + 256 > 180), JSON.stringify(pin.tiles));
// The box is covered whole, and every point is inside the padding, near or far.
for (const line of [bend, greatCircle({ lat: 7.07, lon: 125.61 }, { lat: 35.68, lon: 139.69 }), greatCircle({ lat: 35.68, lon: 139.69 }, { lat: 34.05, lon: -118.24 })]) {
  const still = stillMap([line, [line.at(-1)!]], box);
  for (const [x, y] of still.lines.flat()) assert.ok(x >= 63.9 && x <= 296.1 && y >= 33.9 && y <= 114.1, `${x},${y} at zoom ${still.zoom}`);
  for (const [x, y] of [[0, 0], [359, 0], [0, 147], [359, 147]]) assert.ok(still.tiles.some((t) => t.left <= x && x < t.left + 256 && t.top <= y && y < t.top + 256), `${x},${y} has no tile`);
}
// The drive after a flight over the Pacific starts where it lands, not a world away.
const [flown, driven] = stillMap([greatCircle({ lat: 35.68, lon: 139.69 }, { lat: 34.05, lon: -118.24 }), [[-118.24, 34.05], [-118.2, 34]]], box).lines;
assert.ok(Math.abs(flown.at(-1)![0] - driven[0][0]) < 0.01);
assert.equal(wayNote({ km: 8.4, minutes: 25, mode: "driving" }), "8.4 km · 25 minutes by car");
assert.equal(wayNote({ km: 14902, minutes: 1186, mode: "flying" }), "14,902 km · 19 hours 46 minutes by air, plus waits");
assert.equal(wayNote({}), "In a straight line: no way found");

// A country said with a place, before it or after, however it is called. Abbreviated or after a comma it can only be the country.
for (const [q, name, sure] of [
  ["USA boston", "boston, United States", true],
  ["boston usa", "boston, United States", true],
  ["Boston, U.S.A.", "Boston, United States", true],
  ["London, UK", "London, United Kingdom", true],
  ["Tokyo Japan", "Tokyo, Japan", false],
  ["Davao in the Philippines", "Davao, Philippines", true],
  ["united arab emirates dubai", "dubai, United Arab Emirates", false],
  ["Paris, Texas, USA", "Paris, Texas, United States", true],
  ["Istanbul, Türkiye", "Istanbul, Turkey", true],
  ["USA", "United States", true],
] as const) assert.deepEqual(withCountry(q), { name, sure }, q);
for (const q of ["Boston", "Paris, Texas", "Kyoto", "Mexicali", "New York"]) assert.equal(withCountry(q), null, q);
assert.equal(withCountry("Lebanon, Ohio")?.sure, false); // a town first, and only then a country
// What the search for "USA boston" found was a radio station: not the place named. The city is.
const radio: Hit = { name: "WBIX-AM Nossa Radio Boston", lat: 42.38, lon: -71.09, kind: "studio", detail: "Somerville, Massachusetts, United States" };
const city: Hit = { name: "Boston", lat: 42.3588, lon: -71.0578, kind: "city", detail: "Massachusetts, United States" };
assert.equal(isCalled("USA boston", radio), false);
assert.equal(isCalled("boston, United States", city), true);
assert.equal(isCalled("Davao, Philippines", { name: "Davao City", kind: "city" }), true);
assert.equal(isCalled("Boston", { name: "Boston University", kind: "university" }), false);
const bostons: Hit[] = [{ ...city, lat: 52.97, lon: -0.02, kind: "town", detail: "England, United Kingdom" }, city];
assert.equal(choosePlace("boston, United States", [], bostons)?.hit.detail, city.detail);
assert.equal(choosePlace("Paris, Texas, United States", [], [{ ...city, name: "Paris", detail: "France" }, { ...city, name: "Paris", detail: "Texas, United States" }])?.hit.detail, "Texas, United States");
assert.equal(choosePlace("sao paulo", [], [radio, { ...city, name: "São Paulo", detail: "Brazil" }])?.hit.detail, "Brazil"); // typed without its accent
// "Davao" is Davao City, near it or not, and not the hamlet abroad with exactly that name. Panama stays the country, which is better known than its city.
const davaos: Hit[] = [davao, river, { name: "Davao", lat: 10.0, lon: -83.3, kind: "hamlet", detail: "Limón Province, Costa Rica" }];
assert.equal(choosePlace("Davao", davaos.slice(0, 2), davaos, 6.95, 125.47)?.hit.name, "Davao City");
assert.equal(choosePlace("Davao", [], davaos)?.hit.name, "Davao City");
const panama = choosePlace("Panama", [], [{ ...city, name: "Panama", kind: "country", detail: "" }, { ...city, name: "Panama City", lat: 8.97, detail: "Panamá Province, Panama" }]);
assert.deepEqual([panama?.hit.kind, panama?.also], ["country", []]);
// Offline too, from the cities on this device.
assert.equal(closestCalled(shipped, "Canada London", 51, 0)?.place[1], "Ontario");
assert.equal(closestCalled(shipped, "Paris, Texas", 48, 2)?.place[1], "Texas");
assert.equal(closestCalled(places, "Paris, Texas"), null); // not kept here: said so, and no other Paris in its place
assert.equal(closestCalled(shipped, "davao city")?.place[0], "Davao");
assert.equal(closestCalled(shipped, "USA")?.place[0], "Paris"); // a country: its biggest city of those kept
assert.equal(closestCalled(shipped, "Japan", 48, 2)?.place[0], "Tokyo");
const panamas: Place[] = [["Panama City", "Florida", "United States of America", 30.16, -85.66, 161721], ["Panama City", "Panama", "Panama", 8.97, -79.53, 1281000]];
assert.equal(closestCalled(panamas, "Panama", 42, -71)?.place[2], "Panama");

// A kind of place to travel from, by what it is. A name with those words in it is still a name.
for (const [q, kind] of [["nearest train station", "train station"], ["the closest railway station", "train station"], ["airport", "airport"], ["airport near me", "airport"], ["MRT station", "subway station"], ["nearest bus terminal", "bus station"], ["ferry terminal", "ferry terminal"]] as const)
  assert.equal(terminalAsked(q), kind, q);
for (const q of ["Boston Logan International Airport", "Tokyo Station", "Airport Road", "station"]) assert.equal(terminalAsked(q), null, q);
assert.deepEqual(tripAsk("how far is the nearest airport"), { from: null, to: "nearest airport", mode: "driving", part: "far" });
assert.deepEqual(placeAsk("where is the nearest train station"), { place: "nearest train station" });
// Driving asked for is told from no way named at all: only the second gives way to a flight.
assert.deepEqual(tripAsk("how long to drive to Paris"), { from: null, to: "Paris", mode: "driving", part: "long", byCar: true });
assert.equal(tripFollowUp("how far by car", tripAsk("how far is Paris"))?.byCar, true);
assert.equal(tripFollowUp("how long will it take", tripAsk("how far is Paris"))?.byCar, undefined);

console.log("geo ok");
