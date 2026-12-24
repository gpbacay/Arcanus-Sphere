// Where a position is, in words: pure functions, so geo.check.ts runs them in Node. The places are Natural Earth's
// populated places (public domain), shipped in public/geo/places.json so naming a place works offline.

/**
 * One reading of this device's position. `at`: when it was taken (ms since epoch). `accuracy`: metres. `manual`: no
 * reading at all but a spot you pinned on the world map, for when the device's location isn't shared.
 */
export type Fix = { lat: number; lon: number; accuracy: number; at: number; altitude?: number | null; heading?: number | null; speed?: number | null; manual?: true };
/** A populated place: [name, region, country, lat, lon, population]. */
export type Place = [string, string, string, number, number, number];
export type Near = { place: Place; km: number };

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres (haversine). */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number) {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLon - aLon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Metres. A reading vaguer than this names a town, not a street: a computer with no GPS and no Wi-Fi is placed by its
 *  internet provider, often in another city. */
export const ROUGH = 1000;

/**
 * The position to show after a new reading. Readings wobble inside their accuracy circle even when the device is
 * still (a desktop's Wi-Fi fix by hundreds of metres), and the dot wandered with them. So the dot stays put unless the
 * device moved farther than either reading's accuracy (and 10 m), or the new reading is at least twice as sharp. Either
 * way the kept fix carries the new reading's time, so it is still live. A spot you pinned gives way to a real position,
 * not to a rough one: that guess, a city away, is often why you pinned it.
 */
export function steady(prev: Fix | null, next: Fix): Fix {
  if (!prev) return next;
  if (prev.manual) return next.accuracy > ROUGH ? prev : next;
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
export const coordinates = (fix: { lat: number; lon: number }) => `latitude ${fix.lat.toFixed(4)}, longitude ${fix.lon.toFixed(4)}`;

// ------------------------------------------------------------------ places in the world, and the way to them

/** A place a geocoder returned. `kind` is the OSM value (town, village, street). `detail` is the city, region and country. */
export type Hit = { name: string; lat: number; lon: number; kind: string; detail: string };
/**
 * How the way is travelled. driving, foot, cycling: OSRM's router for each, so a walk is timed as a walk. sea: the car
 * router, whose ways take OpenStreetMap's ferry routes. transit: Transitous's timetables (bus, subway, rail, tram,
 * ferry), walking between stops on OpenStreetMap's paths. flying: airport to airport, with the drive to each.
 */
export type Mode = "driving" | "foot" | "cycling" | "sea" | "transit" | "flying";
/** What "how far from me is Toril" asks for. `from` is null when the start is this device.
 *  `part`: far is the distance only, long is the time only, way is both and the turns.
 *  `via`: for transit, the kind named ("by subway"), as Transitous's transitModes. `byCar`: driving was asked for, not
 *  only what's left when no way of travel was named, so a drive of days is still the answer. */
export type TripAsk = { from: string | null; to: string; mode: Mode; part: "far" | "long" | "way"; via?: string; byCar?: true };

/** What each `via` is called, for "no subway goes there". */
export const VIA_WORD: Record<string, string> = { "SUBWAY,METRO": "subway", RAIL: "train", TRAM: "tram", "BUS,COACH": "bus" };
const VEHICLE = String.raw`car|road|foot|bike|bicycle|subway|metro|underground|tube|mrt|lrt|trains?|rail|railway|tram|streetcar|bus|buses|coach|jeepney|public transport(?:ation)?|transit|plane|air|airplane|aeroplane|flight|boat|ship|ferry|sea`;
/** "by subway", "on the bus": said beside the place, and not part of its name. */
const BY_VEHICLE = new RegExp(String.raw`\s+(?:by|via|on|using|taking)\s+(?:the\s+|a\s+|an\s+)?(?:${VEHICLE})\b`, "gi");

/** The way of travel a question names. Vehicle words count only as one ("by bus", "take the train", "trains to"), so
 *  Metro Manila and Busan stay places. Nothing named: driving. */
function modeOf(t: string): Pick<TripAsk, "mode" | "via" | "byCar"> {
  const by = (words: string) => new RegExp(String.raw`(?:^|\b(?:by|via|on|using|take|taking|ride|riding|catch|board)\s+(?:the\s+|a\s+|an\s+)?)(?:${words})\b`, "i").test(t);
  if (/\b(?:fly|flying|flights?)\b/i.test(t) || by("plane|airplane|aeroplane|air")) return { mode: "flying" };
  if (/\b(?:sail|sailing)\b/i.test(t) || by("boat|ship|ferry|ferries|sea")) return { mode: "sea" };
  if (by("subway|metro|underground|tube|mrt|lrt")) return { mode: "transit", via: "SUBWAY,METRO" };
  if (by("trains?|rail|railway")) return { mode: "transit", via: "RAIL" };
  if (by("tram|streetcar")) return { mode: "transit", via: "TRAM" };
  if (by("bus|buses|coach")) return { mode: "transit", via: "BUS,COACH" };
  if (/\b(?:public transport(?:ation)?|transit|commut(?:e|ing))\b/i.test(t) || by("jeepney")) return { mode: "transit" };
  if (/\bwalk(?:ing)?\b|\bon foot\b/i.test(t)) return { mode: "foot" };
  if (/\b(?:bike|biking|bicycle|cycl(?:e|ing))\b/i.test(t)) return { mode: "cycling" };
  return { mode: "driving", ...(/\b(?:drive|driving)\b/i.test(t) || by("car|road") ? { byCar: true as const } : {}) };
}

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

/**
 * A question about the way somewhere, or null. "How far from me is Toril", "how long to walk to Toril",
 * "directions from Digos to Toril", "distance between Paris and Berlin", "take the subway to Shibuya",
 * "fly from Davao to Tokyo". "Where is Paris" is placeAsk's.
 */
export function tripAsk(text: string): TripAsk | null {
  const said = asked(text);
  const kind = modeOf(said);
  const t = said.replace(BY_VEHICLE, "").trim();
  const part: TripAsk["part"] = /^how far\b|\bdistance\b|\bfar apart\b/i.test(t) ? "far" : /^how long\b/i.test(t) ? "long" : "way";
  const trip = (from: string | null, to: string | null): TripAsk | null => (to ? { from, to, part, ...kind } : null);
  let m = t.match(new RegExp(String.raw`^how far(?: away)? from ${ME}(?: is| to) (.+)$`, "i"));
  if (m) return trip(null, asPlace(m[1]));
  m = t.match(new RegExp(String.raw`^how far(?: away)? is (.+?) from ${ME}$`, "i"));
  if (m) return trip(null, asPlace(m[1]));
  m = t.match(/^how far(?: away)? (?:am i|are we) from (.+)$/i);
  if (m) return trip(null, asPlace(m[1]));
  m = t.match(/^how long(?: will it take| does it take| would it take)?(?: for me)? to (?:get to |travel to |drive to |walk to |cycle to |bike to |go to |fly to |sail to |commute to |ride to |take (?:the|a) \w+ to |reach )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]));
  m = t.match(/^(?:show me the way to |(?:show me |get |give me )?directions to |how (?:do i|can i) get to )(.+)$/i);
  if (m) return trip(null, asPlace(m[1]));
  const between = (origin: string, dest: string) => {
    const me = new RegExp(String.raw`^${ME}$`, "i").test(origin.trim());
    const from = me ? null : asPlace(origin);
    return me || from ? trip(from, asPlace(dest)) : null;
  };
  // "Take the subway to Shibuya", "fly from Davao to Tokyo", "trains to Osaka", "how long is the flight to Tokyo".
  m =
    t.match(/^(?:take|ride|catch|board) (?:the|a) \w+(?: ride)?(?: from (.+?))? to (.+)$/i) ??
    t.match(/^(?:fly|sail|commute)(?: from (.+?))? to (.+)$/i) ??
    t.match(/^(?:flights?|trains?|buses|bus|ferr(?:y|ies)|boats?)(?: from (.+?))? to (.+)$/i) ??
    t.match(/^how long is (?:the|a) \w+(?: ride)?(?: from (.+?))? to (.+)$/i);
  if (m) return m[1] ? between(m[1], m[2]) : trip(null, asPlace(m[2]));
  m = t.match(/^how (?:do i|can i|would i|should i|do we|can we) get from (.+?) to (.+)$/i);
  if (m) return between(m[1], m[2]);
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
  if (m && !/\bfrom\b/i.test(m[1])) return trip(null, asPlace(m[1]));
  return null;
}

/** Ways of travel said as a verb or on their own: "walking", "what if I drive". */
const MODE_WORD = /\b(?:on foot|walk(?:ing)?|driv(?:e|ing)|cycl(?:e|ing)|bik(?:e|ing)|fly(?:ing)?|sail(?:ing)?|commut(?:e|ing)|by (?:car|road))\b/gi;
/** What is left of a follow-up once its way of travel and fillers are taken out. */
const FOLLOW_UP = /^(?:how (?:long|far|many (?:hours|minutes))(?: (?:will|would|does|did|is|was|could) (?:it|that|this))?(?: (?:take|be|last))?(?: to (?:get|go|travel|reach))?(?: if (?:i|we))?|(?:show|give|get)? ?(?:the )?(?:way|directions|route)|)$/i;

/**
 * A follow-up that names no place, about the trip asked just before: "how long will it take", "how far",
 * "by bus?", "what about walking", "show me the way". The same ends; the way of travel only if one is named.
 */
export function tripFollowUp(text: string, last: TripAsk | null): TripAsk | null {
  if (!last) return null;
  const said = asked(text);
  const named = said.replace(BY_VEHICLE, "") !== said || said.replace(MODE_WORD, "") !== said;
  const t = said
    .replace(BY_VEHICLE, "")
    .replace(MODE_WORD, "")
    .replace(/\b(?:there|from here|for (?:me|us)|me|us|instead|then)\b/gi, "")
    .replace(/^\s*(?:and|so|ok(?:ay)?|but|what about|how about|what if (?:i|we)|if (?:i|we))\b/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!FOLLOW_UP.test(t) || (!t && !named)) return null;
  const part: TripAsk["part"] = /^how far\b/i.test(t) ? "far" : /^how (?:long|many)\b/i.test(t) ? "long" : t ? "way" : last.part;
  return named ? { from: last.from, to: last.to, part, ...modeOf(said) } : { ...last, part };
}

/** The trip asked last, for a follow-up; forgotten once the talk moves on (brain.ts). */
let lastTrip: TripAsk | null = null;
export const rememberTrip = (ask: TripAsk | null) => void (lastTrip = ask);
/** A trip asked outright, or a follow-up on the last one. */
export const tripIn = (text: string) => tripAsk(text) ?? tripFollowUp(text, lastTrip);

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
  const called = (text: string) => {
    const [q, ...within] = text.split(",").map(plain);
    // "Davao City" is Davao here, and "Panama" Panama City. A region that doesn't fit is another place: not Paris, France for "Paris, Texas".
    return places.filter((p) => [plain(p[0]), `${plain(p[0])} city`].some((name) => name === q || name === `${q} city`) && within.every((area) => plain(`${p[1]}, ${p[2]}`).includes(area)));
  };
  const country = withCountry(query)?.name;
  // A country on its own is its biggest city, which is what the answer then names: Panama is not Panama City, Florida.
  const land = country && !country.includes(",") ? plain(country) : null;
  const cities = land ? places.filter((p) => plain(p[2]) === land || plain(p[2]).startsWith(`${land} `)) : [];
  if (cities.length) return { place: cities.reduce((a, b) => (b[5] > a[5] ? b : a)), others: 0 };
  const named = [query, ...(country ? [country] : [])].map(called).find((found) => found.length);
  if (!named) return null;
  const score = (p: Place) => (lat === undefined || lon === undefined ? -p[5] : distanceKm(lat, lon, p[3], p[4]));
  const best = named.reduce((a, b) => (score(b) < score(a) ? b : a));
  return { place: best, others: named.length - 1 };
}

/** A name as it is compared: no accents, dots or capitals ("U.S.A." is usa, "São Paulo" is sao paulo). */
const plain = (name: string) => name.normalize("NFD").replace(/[\p{M}.]/gu, "").replace(/’/g, "'").toLowerCase().trim();

/** What people call a country, where OpenStreetMap calls it something else. */
const CALLED: Record<string, string> = {
  usa: "United States", us: "United States", america: "United States", "united states of america": "United States",
  uk: "United Kingdom", britain: "United Kingdom", "great britain": "United Kingdom", uae: "United Arab Emirates", emirates: "United Arab Emirates",
  ph: "Philippines", korea: "South Korea", turkiye: "Turkey", holland: "Netherlands", "czech republic": "Czechia", burma: "Myanmar",
  "ivory coast": "Côte d'Ivoire", drc: "Democratic Republic of the Congo", "dr congo": "Democratic Republic of the Congo",
};
/** An abbreviation is the country wherever it is said, and no part of a place's own name. */
const SHORT = /^(?:usa?|uk|uae|ph)$/;
let countries: Map<string, string> | null = null;
/** Every country by the names it goes by, from the platform's own list of regions (so none is kept here). */
function countryCalled(name: string) {
  if (!countries) {
    countries = new Map();
    const regions = new Intl.DisplayNames(["en"], { type: "region", fallback: "none" });
    for (let i = 0; i < 26 * 26; i++) {
      const known = regions.of(String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)))?.replace(/\s*\(.*|\s+SAR China$/g, "").replace(/’/g, "'");
      if (known && !/^(?:Unknown|Pseudo|Congo -)/.test(known)) countries.set(plain(known), known);
    }
    for (const [called, known] of Object.entries(CALLED)) countries.set(called, known);
  }
  return countries.get(plain(name).replace(/^the /, ""));
}

/**
 * A name said with its country, put the way a geocoder reads it: "USA boston", "boston usa" and "Boston, USA" are all
 * "Boston, United States". Asked as they are, they find a petrol station called USA. `sure`: it can mean nothing else (the
 * country is abbreviated, after a comma or an "in", or is all there is). Otherwise the words may be the very name ("Mexico City"), so
 * they are looked up as they are first. Null when no country is named.
 */
export function withCountry(query: string): { name: string; sure: boolean } | null {
  const text = query.trim();
  const whole = countryCalled(text);
  if (whole) return { name: whole, sure: true };
  const words = [...text.matchAll(/[^\s,]+/g)];
  for (let n = Math.min(4, words.length - 1); n > 0; n--) {
    const at = words[words.length - n].index;
    const after = countryCalled(text.slice(at));
    const place = text.slice(0, at).replace(/[\s,]+$/, "").replace(/\s+in$/i, "");
    if (after && place) return { name: `${place}, ${after}`, sure: /(?:,|\sin)\s*$/i.test(text.slice(0, at)) || SHORT.test(plain(text.slice(at))) };
  }
  for (let n = Math.min(4, words.length - 1); n > 0; n--) {
    const end = words[n].index;
    const said = text.slice(0, end).replace(/[\s,]+$/, "");
    const before = countryCalled(said);
    if (before) return { name: `${text.slice(end)}, ${before}`, sure: SHORT.test(plain(said)) };
  }
  return null;
}

/** Whether a place found is the one named, and not only something with those words in it. "Davao" is Davao City too. */
export function isCalled(query: string, hit: Pick<Hit, "name" | "kind">) {
  const [want, name] = [plain(query.split(/\s*,\s*|\s+in\s+/i)[0]), plain(hit.name)];
  return name === want || (PLACE_KIND.has(hit.kind) && name.startsWith(`${want} `));
}

/** A kind of place to travel from, asked for by what it is and not by a name: "the nearest train station". */
export type Terminal = "airport" | "train station" | "subway station" | "bus station" | "ferry terminal";
const TERMINALS: [RegExp, Terminal][] = [
  [/^airports?$/, "airport"],
  [/^(?:train|railway|rail) stations?$/, "train station"],
  [/^(?:subway|metro|underground|tube|mrt|lrt) stations?$/, "subway station"],
  [/^(?:bus|coach) (?:stations?|terminals?)$/, "bus station"],
  [/^(?:ferry|boat) (?:terminals?|ports?|piers?)$/, "ferry terminal"],
];
export function terminalAsked(query: string): Terminal | null {
  const kind = plain(query).replace(/^(?:the |an? )?(?:(?:nearest|closest|nearby) )?/, "").replace(/ (?:near(?:est)?|close(?:st)?)(?: (?:to )?(?:me|here|us))?$/, "");
  return TERMINALS.find(([said]) => said.test(kind))?.[1] ?? null;
}
/** How far off one is still looked for, in km. */
export const TERMINAL_KM = 100;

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
  const want = plain(name);
  const within = rest.map(plain).filter(Boolean); // "Paris, Texas, United States": in both
  const fits = (h: Hit) => within.every((area) => plain(h.detail).includes(area));
  // Davao is Davao City on the map, and better known than the hamlet in Costa Rica called just that.
  const isCity = (h: Hit) => PLACE_KIND.has(h.kind) && plain(h.name) === `${want} city`;
  const exact = (h: Hit) => (plain(h.name) === want || isCity(h)) && fits(h);
  const km = (h: Hit) => (lat === undefined || lon === undefined ? Infinity : distanceKm(lat, lon, h.lat, h.lon));
  const street = (h: Hit) => (PLACE_KIND.has(h.kind) ? 0 : 1);
  const known = world.filter(exact);
  const placeAbroad = known.some((h) => PLACE_KIND.has(h.kind));
  const here = near.filter((h) => exact(h) && km(h) <= NEAR_KM && (!street(h) || !placeAbroad)).sort((a, b) => street(a) - street(b) || km(a) - km(b));
  const loose = near.filter((h) => fits(h) && plain(h.name).startsWith(want)).sort((a, b) => street(a) - street(b) || km(a) - km(b));
  // "The park", "a hospital": the name is a kind of place, so the closest of that kind.
  const kind = near.filter((h) => h.kind === want.replace(/s$/, "")).sort((a, b) => km(a) - km(b));
  const hit = here[0] ?? kind[0] ?? known[0] ?? near.filter(exact)[0] ?? loose[0] ?? world.filter(fits)[0] ?? near.filter(fits).sort((a, b) => km(a) - km(b))[0] ?? null;
  if (!hit) return null;
  const also: Hit[] = [];
  // Found close by, the name meant that place: others far off are noise. Chosen from the world, they say which it took.
  if (hit === here[0] || hit === kind[0]) return { hit, also };
  for (const h of [...known, ...near.filter(exact)]) {
    if (!PLACE_KIND.has(h.kind) || isCity(h) || distanceKm(h.lat, h.lon, hit.lat, hit.lon) < 5 || [hit, ...also].some((a) => a.detail === h.detail)) continue;
    also.push(h);
  }
  return { hit, also: also.slice(0, 2) };
}

/** A place as Transitous's search gives it: `areas`, all it lies in, the country at level 2 and smaller ones above. */
export type Match = { type: string; name: string; category?: string; lat: number; lon: number; country?: string; areas?: { name: string; adminLevel: number; default?: boolean }[] };

/** What Transitous completes a name to. Its stops are left out: nearly all are a bus's. */
export function completions(matches: Match[]): Hit[] {
  return matches.flatMap((m) => {
    const name = m.name.replace(/\s*,\s*-\s*$/, "").trim(); // "São Paulo ,  - "
    if (m.type === "STOP" || !name || !Number.isFinite(m.lat) || !Number.isFinite(m.lon)) return [];
    const level = (n: number) => m.areas?.find((a) => a.adminLevel === n)?.name;
    const icon = (m.category ?? "street").replace(/_\d+$/, "");
    const kind = icon === "place" ? "city" : icon === "place_capital" ? "town" : icon;
    // A town is level 8 in most countries. In the Philippines that is a city's district, and the city is level 6.
    const town = (m.country === "PH" && level(6)) || m.areas?.find((a) => a.default)?.name;
    const parts = kind === "country" ? [] : [["city", "state"].includes(kind) ? "" : town, level(4) ?? level(3), level(2)];
    return [{ name, lat: m.lat, lon: m.lon, kind, detail: [...new Set(parts)].filter((p) => p && p !== name).join(", ") }];
  });
}

/** A place offered while you type its name. `km`: from where you are, when that is known. */
export type Suggestion = Hit & { km: number | null };
const OFFERED = 6;
const BIG = 500_000; // people: a city everyone may mean, wherever they are
const wordsOf = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * What the map's search box offers for the letters typed so far. `found` is what the geocoder completes them to, asked
 * round where you are (`answered`: to these very letters, not to fewer of them); `cities` the places Arcanus ships,
 * which answer at once and offline. A place fits when every word typed starts one of its own, the first of them in its
 * name. The big city of that name leads, since round you the geocoder may know only shops called after it; then the
 * geocoder's, in its order; then the other cities.
 */
export function suggestions(query: string, cities: Place[], found: Hit[], at: { lat: number; lon: number } | null, answered = false): Suggestion[] {
  const typed = wordsOf(query);
  if (!typed.length) return [];
  const fits = (h: Hit) => {
    const own = wordsOf(h.name);
    if (!own.some((w) => w.startsWith(typed[0]))) return false; // nearly every city, at every key: no more work for it
    const all = [...own, ...wordsOf(h.detail), ...(h.kind === "city" ? ["city"] : [])]; // "davao city" is Davao
    return typed.every((t) => all.some((w) => w.startsWith(t)));
  };
  const km = (p: { lat: number; lon: number }) => (at ? distanceKm(at.lat, at.lon, p.lat, p.lon) : null);
  const known = cities
    .flatMap(([name, region, country, lat, lon, people]) => {
      const hit = { name, lat, lon, kind: "city", detail: [region !== name ? region : "", country].filter(Boolean).join(", ") };
      return fits(hit) ? [{ hit, people, weight: people / ((km(hit) ?? 0) + 100) }] : [];
    })
    .sort((a, b) => b.weight - a.weight);
  // Its first answer stands even when it is spelt otherwise ("wien", Vienna). The rest must fit: for "sm la" it adds every shop in the mall.
  const heard = found.filter((h, i) => (answered && i === 0) || fits(h));
  const same = (a: Hit, b: Hit) => {
    const apart = distanceKm(a.lat, a.lon, b.lat, b.lon);
    if (a.name === b.name && a.detail === b.detail) return apart < 2;
    const [p, q] = [a.name.toLowerCase(), b.name.toLowerCase()];
    return PLACE_KIND.has(a.kind) && PLACE_KIND.has(b.kind) && apart < 25 && (p.startsWith(q) || q.startsWith(p)); // Davao, Davao City
  };
  const lead = known.slice(0, 1).filter((c) => c.people >= BIG).map(({ hit }) => heard.find((h) => same(h, hit)) ?? hit);
  const offered: Hit[] = [];
  for (const h of [...lead, ...heard, ...known.map((c) => c.hit)]) if (offered.length < OFFERED && !offered.some((o) => same(o, h))) offered.push(h);
  return offered.map((h) => ({ ...h, km: km(h) }));
}

/** "Toril, Davao City" for a place near the start; "Toledo, Castile-La Mancha, Spain" for one far off, where the region and country say which. */
export function placeLabel(hit: Pick<Hit, "name" | "detail">, far: boolean) {
  const parts = hit.detail.split(",").map((p) => p.trim()).filter((p) => p && p.toLowerCase() !== hit.name.toLowerCase());
  return [hit.name, ...(far ? parts : parts.slice(0, 1))].join(", ");
}

/** A step of an OSRM route, as much of it as the directions read. */
export type RouteStep = {
  maneuver: { type: string; modifier?: string; exit?: number; bearing_after?: number; location?: [number, number] };
  name?: string;
  ref?: string;
  distance: number;
  mode?: string;
  rotary_name?: string;
  geometry?: { coordinates?: [number, number][] };
};
/** One instruction and the distance driven (or walked) after it, in km. `at`: where it is given, [lon, lat], for
 *  turn-by-turn; a timetable's steps and a flight have none. `turn`: which way it goes, or what it is ridden on (car, walk,
 *  train, subway, plane…), for the map's icons. */
export type Direction = { text: string; km: number; at?: [number, number]; turn?: string };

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
    const turn = type === "arrive" ? "arrive" : /^(?:roundabout|rotary)/.test(type) ? "roundabout" : (modifier ?? "straight");
    const last = out.at(-1);
    if (last && last.text === text) last.km += km;
    else out.push({ text, km, at: s.maneuver.location, turn });
  }
  return out;
}

/**
 * A stretch of a way, drawn in its own style. `mode`: drive, walk, bike, ferry, flight, straight (no road known), or
 * the vehicle of a transit ride (subway, bus, rail…). `color`: the transit line's own colour, from its timetable.
 */
export type Leg = { mode: string; line: [number, number][]; color?: string };
/** Where a ride or a flight is boarded, changed or left, marked on the map. `code`: an airport's, as on a ticket. */
export type Stop = { name: string; lat: number; lon: number; kind: "airport" | "station" | "port" | "stop"; code?: string };
type LngLat = [number, number];

/** The router's way in full, from its steps' own lines: its one-line outline of a long way is kilometres off the road. */
export const stepsLine = (steps: RouteStep[]): LngLat[] =>
  steps.flatMap((s) => s.geometry?.coordinates ?? []).filter((p, i, all) => !i || String(p) !== String(all[i - 1]));

/** Length of a [lon, lat] line, in km. */
export const lineKm = (line: LngLat[]) => line.reduce((sum, p, i) => (i ? sum + distanceKm(line[i - 1][1], line[i - 1][0], p[1], p[0]) : 0), 0);

/** The index of the point of `line` closest to `p`, from `start` on. Flat degrees: enough to tell which is nearest. */
function closestIndex(line: LngLat[], p: LngLat, start: number) {
  let best = start;
  for (let i = start, d = Infinity; i < line.length; i++) {
    const e = (line[i][0] - p[0]) ** 2 + (line[i][1] - p[1]) ** 2;
    if (e < d) [d, best] = [e, i];
  }
  return best;
}

/**
 * A router's way, cut where it boards and leaves a ferry, so the sea crossings draw as sea. The cuts are the points of
 * the way's line closest to where each ferry step starts and the next step starts (the line holds those points:
 * stepsLine). `base`: what the rest is (drive, walk, bike).
 */
export function splitFerries(line: LngLat[], steps: RouteStep[], base: string): Leg[] {
  const legs: Leg[] = [];
  let from = 0;
  for (let i = 0; i < steps.length; i++) {
    const boards = steps[i].maneuver.location;
    if (steps[i].mode !== "ferry" || steps[i - 1]?.mode === "ferry" || !boards) continue;
    let j = i;
    while (steps[j + 1]?.mode === "ferry") j++;
    const a = closestIndex(line, boards, from);
    const b = closestIndex(line, steps[j + 1]?.maneuver.location ?? line.at(-1)!, a);
    if (a > from) legs.push({ mode: base, line: line.slice(from, a + 1) });
    if (b > a) legs.push({ mode: "ferry", line: line.slice(a, b + 1) });
    from = Math.max(a, b);
    i = j;
  }
  if (from < line.length - 1) legs.push({ mode: base, line: line.slice(from) });
  return legs;
}

/**
 * Where `p` is along a way, for turn-by-turn: the step coming up, the metres to it, the metres left, and how far off
 * the way `p` is. `marks`: where each step is given. `from`: the step last passed, so a way that doubles back on
 * itself can't send the traveller back to its first half.
 */
export function wayProgress(line: LngLat[], marks: (LngLat | undefined)[], p: LngLat, from = 0) {
  const metres = [0]; // along the line, to each of its points
  for (let i = 1; i < line.length; i++) metres.push(metres[i - 1] + distanceKm(line[i - 1][1], line[i - 1][0], line[i][1], line[i][0]) * 1000);
  let seek = 0; // each step's point of the line, in order
  const points = marks.map((mark) => (seek = mark ? closestIndex(line, mark, seek) : seek));
  const scale = Math.cos(rad(p[1]));
  let along = metres[points[from] ?? 0];
  let gap = Infinity;
  for (let i = points[from] ?? 0; i < line.length - 1; i++) {
    const [ax, ay] = [(line[i][0] - p[0]) * scale, line[i][1] - p[1]];
    const [dx, dy] = [(line[i + 1][0] - line[i][0]) * scale, line[i + 1][1] - line[i][1]];
    const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(ax + t * dx, ay + t * dy) * 111_195;
    if (off < gap) [gap, along] = [off, metres[i] + t * (metres[i + 1] - metres[i])];
  }
  const coming = points.findIndex((i) => metres[i] > along + 5);
  const next = coming < 0 ? marks.length - 1 : coming;
  return { next, toNext: Math.max(0, metres[points[next]] - along), left: Math.max(0, metres[metres.length - 1] - along), gap };
}

/** An encoded polyline (Google's format, which Transitous uses with 6 digits) as [lon, lat] points. Arithmetic, not
 *  bit operations: 7 digits overflow 32 bits. */
export function decodePolyline(text: string, precision = 5): LngLat[] {
  const out: LngLat[] = [];
  const scale = 10 ** precision;
  let [i, lat, lon] = [0, 0, 0];
  const next = () => {
    let [result, factor, b] = [0, 1, 0];
    do {
      b = text.charCodeAt(i++) - 63;
      result += (b & 0x1f) * factor;
      factor *= 32;
    } while (b >= 0x20 && i < text.length);
    return result % 2 ? -(result + 1) / 2 : result / 2;
  };
  while (i < text.length) {
    lat += next();
    lon += next();
    out.push([lon / scale, lat / scale]);
  }
  return out;
}

/** One leg of a Transitous (MOTIS) itinerary, as much as the directions read. */
export type TransitLeg = {
  mode: string;
  from: { name: string; tz?: string; lat?: number; lon?: number };
  to: { name: string; lat?: number; lon?: number };
  startTime: string;
  duration: number;
  distance?: number;
  headsign?: string;
  routeShortName?: string;
  displayName?: string;
  routeColor?: string;
  intermediateStops?: unknown[];
  legGeometry?: { points: string; precision?: number };
};
export type Itinerary = { startTime: string; endTime: string; duration: number; transfers: number; legs: TransitLeg[] };

const RIDE: Record<string, string> = { SUBWAY: "subway", METRO: "metro", BUS: "bus", COACH: "coach", TRAM: "tram", FERRY: "ferry", AIRPLANE: "flight", CABLE_CAR: "cable car", AERIAL_LIFT: "cable car", FUNICULAR: "funicular", ODM: "on-demand ride" };
/** What a transit mode is called: every kind of rail (HIGHSPEED_RAIL, REGIONAL_RAIL, SUBURBAN…) is a train. */
const ride = (mode: string) => RIDE[mode] ?? (/RAIL|SUBURBAN|LONG_DISTANCE/.test(mode) ? "train" : mode.toLowerCase().replace(/_/g, " "));

/** The icon of each that is neither a train nor a kind of metro. */
const VEHICLE_ICON: Record<string, string> = { BUS: "bus", COACH: "bus", ODM: "bus", FERRY: "ferry", AIRPLANE: "plane" };

/** "7:38 AM" in the stop's own time zone, or "" when it can't be read. */
function clock(iso: string, tz?: string) {
  try {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  } catch {
    return "";
  }
}

/**
 * A public-transport way, from the planner's chosen itinerary: each walk and ride as a leg on the map, in the line's own
 * colour, and as a step said the way a rider needs it (when, which line, toward where, how many stops, where to get off).
 */
export function transitWay(it: Itinerary): { legs: Leg[]; steps: Direction[]; stops: Stop[]; km: number; minutes: number; leave: string } {
  const legs: Leg[] = [];
  const steps: Direction[] = [];
  const stops: Stop[] = [];
  const ranks: number[] = []; // what each is known for: a train's station over a metro's, over a bus stop
  const mark = ({ name, lat, lon }: TransitLeg["to"], mode: string) => {
    if (lat === undefined || lon === undefined) return;
    const kind = mode === "AIRPLANE" ? "airport" : mode === "FERRY" ? "port" : ["BUS", "COACH", "ODM"].includes(mode) ? "stop" : "station";
    // Changing inside one station is one mark, whatever each operator calls it: the train's name, not that of the bus stop outside.
    const rank = ride(mode) === "train" ? 2 : kind === "stop" ? 0 : 1;
    const same = stops.findIndex((s) => distanceKm(s.lat, s.lon, lat, lon) < 0.25);
    const at = same < 0 ? stops.length : same;
    if (same < 0 || rank > ranks[same]) [ranks[at], stops[at]] = [rank, { name, lat, lon, kind }];
  };
  for (const leg of it.legs) {
    const line = leg.legGeometry ? decodePolyline(leg.legGeometry.points, leg.legGeometry.precision ?? 6) : [];
    const km = leg.distance != null ? leg.distance / 1000 : lineKm(line);
    const walk = leg.mode === "WALK";
    if (line.length > 1) legs.push({ mode: walk ? "walk" : ride(leg.mode).replace(/ /g, "-"), line, ...(leg.routeColor ? { color: `#${leg.routeColor}` } : {}) });
    if (walk) {
      steps.push({ text: leg.to.name === "END" ? "Walk to your destination" : `Walk to ${leg.to.name}`, km, turn: "walk" });
      continue;
    }
    const name = leg.routeShortName || leg.displayName || "";
    const rides = (leg.intermediateStops?.length ?? 0) + 1;
    const at = clock(leg.startTime, leg.from.tz);
    const take = `${at ? `At ${at}, take` : "Take"} the ${ride(leg.mode)}${name ? ` ${name}` : ""}${leg.headsign ? ` toward ${leg.headsign}` : ""} from ${leg.from.name}`;
    mark(leg.from, leg.mode);
    mark(leg.to, leg.mode);
    steps.push({ text: `${take}; ride ${rides} ${rides === 1 ? "stop" : "stops"} and get off at ${leg.to.name}`, km, turn: VEHICLE_ICON[leg.mode] ?? (ride(leg.mode) === "train" ? "train" : "subway") });
  }
  return { legs, steps, stops, km: steps.reduce((sum, s) => sum + s.km, 0), minutes: it.duration / 60, leave: clock(it.startTime, it.legs[0]?.from.tz) };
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

const HOW: Record<Mode, string> = { driving: "by car", foot: "on foot", cycling: "by bike", sea: "by road and sea", transit: "by public transport", flying: "by air" };
/** How the length is gone, said after it: "8.4 km by road". */
const ALONG: Record<Mode, string> = { ...HOW, driving: "by road", flying: "by air and road" };
/** What the time leaves out. */
const WITHOUT: Partial<Record<Mode, string>> = { driving: ", without traffic", sea: ", without traffic or the wait for the ferry" };
/** Past this, a straight line is said beside the road: across a sea the two differ by thousands of km. */
const CROW_TOO = 500;
/** How many turns the reply reads out; the world map lists them all. */
export const SAID_STEPS = 5;

/**
 * The answer: only the part that was asked, from the router's numbers. A road route says its length and its time
 * (without traffic, which no router here knows); by public transport, when to leave; by air, which airports to fly
 * through (`flight`, from flights.ts), the time on the way and how much of it is in the air. With no route, the straight-line distance, said as one, and no made-up time. `why` says why
 * there is no route; `note`, why the way is not the one asked for (no subway there, so the bus). `also`: other places
 * with that name.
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
  note?: string;
  leave?: string;
  also?: string[];
  flight?: { path: string; air: number; partial: boolean; routed: boolean };
}) {
  const crow = `${formatKm(o.straight)} in a straight line`;
  const road = o.km != null && o.minutes != null;
  const length = road ? `${formatKm(o.km!)} ${ALONG[o.mode]}${o.ferry && o.mode !== "sea" ? " including ferries" : ""}${o.straight >= CROW_TOO ? ` (${crow})` : ""}` : crow;
  const time = !road
    ? ""
    : o.mode === "flying"
      ? `about ${formatSpan(o.minutes!)} ${o.flight && !o.flight.partial && o.minutes! - o.flight.air >= 1 ? `on the way, ${formatSpan(o.flight.air)} of it in the air` : "in the air"}, plus the waits at the airports`
      : `${formatSpan(o.minutes!)} ${HOW[o.mode]}${WITHOUT[o.mode] ?? ""}${o.leave ? `, leaving at ${o.leave}` : ""}`;
  const noTime = `I can't give a travel time${o.why ? `: ${o.why}` : ""}.`;
  const note = o.note ? `${o.note} ` : "";
  let label: string;
  if (o.part === "long") label = road ? `${note}${cap(time)}.` : `${note}${o.to} is ${crow} from ${o.from}. ${noTime}`;
  else if (o.part === "far") label = `${note}${o.to} is ${length} from ${o.from}.`;
  else label = road ? `${note}${o.to} is ${length} from ${o.from}, ${time}.` : `${note}${o.to} is ${crow} from ${o.from}. ${noTime}`;
  if (road && o.flight) label += ` Fly from ${o.flight.path}.${o.part === "far" ? "" : o.flight.routed ? " Airlines fly these routes, but I don't have their timetables: check the days and times with them." : " I couldn't read the airlines' routes, so check that this flight exists."}`;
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
  const where = `${lead}${self ? ": " : " "}${placeName(near)}. That's ${coordinates(fix)}`;
  if (fix.manual) return `${where}, where you pinned yourself on the world map.`;
  const when = live ? "live from this device's location" : `last known position, ${ago(now - fix.at)}`;
  return `${where}, within about ${Math.round(fix.accuracy)} metres (${when}).`;
}

/**
 * A line with the points it doesn't need taken out: none left out is over `metres` from the line kept (Douglas-Peucker).
 * `keep`: points that stay whatever their place (a way's turns, which turn-by-turn looks for on the line).
 */
export function simplify(line: LngLat[], metres: number, keep: LngLat[] = []): LngLat[] {
  if (line.length < 3) return line;
  const held = new Set(keep.map(String));
  const kept = new Set([0, line.length - 1]);
  line.forEach((p, i) => held.has(String(p)) && kept.add(i));
  const fixed = [...kept].sort((a, b) => a - b);
  const spans = fixed.slice(1).map((end, i): [number, number] => [fixed[i], end]);
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [a, b] = span;
    const scale = Math.cos(rad(line[a][1]));
    const [dx, dy] = [(line[b][0] - line[a][0]) * scale, line[b][1] - line[a][1]];
    let [far, at] = [metres, 0];
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [(line[i][0] - line[a][0]) * scale, line[i][1] - line[a][1]];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const off = Math.hypot(px - t * dx, py - t * dy) * 111_195;
      if (off > far) [far, at] = [off, i];
    }
    if (!at) continue;
    kept.add(at);
    spans.push([a, at], [at, b]);
  }
  return line.filter((_, i) => kept.has(i));
}

const TILE = 256;
/** Where a point is in the world as map tiles draw it (Web Mercator), 0 to 1 from its top left corner. */
const mercator = ([lon, lat]: LngLat): [number, number] => {
  const y = rad(Math.max(-85.05, Math.min(85.05, lat)));
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(y)) / Math.PI) / 2];
};

/**
 * A still map: the tiles under a box of `width` x `height` px, and `lines` in that box's own px. It is as close as holds
 * every point inside `pad` ([across, down] px), and no closer than `close`. Lines run on from one another: each point is
 * the copy of it nearest the one before, so a flight over the Pacific is not drawn back across the whole world.
 */
export function stillMap(lines: LngLat[][], { width, height, pad, close }: { width: number; height: number; pad: [number, number]; close: number }) {
  let last: number | null = null;
  const world = lines.map((line) => line.map(([lon, lat]) => mercator([(last = last === null ? lon : lon + 360 * Math.round((last - lon) / 360)), lat])));
  const at = world.flat();
  const span = (axis: 0 | 1) => at.reduce(([lo, hi], p) => [Math.min(lo, p[axis]), Math.max(hi, p[axis])], [Infinity, -Infinity]);
  const [[left, right], [top, bottom]] = [span(0), span(1)];
  let zoom = close;
  while (zoom > 0 && ((right - left) * TILE * 2 ** zoom > width - 2 * pad[0] || (bottom - top) * TILE * 2 ** zoom > height - 2 * pad[1])) zoom--;
  const count = 2 ** zoom;
  const size = TILE * count;
  const x0 = ((left + right) / 2) * size - width / 2;
  const y0 = Math.max(0, Math.min(Math.max(0, size - height), ((top + bottom) / 2) * size - height / 2)); // nothing is drawn past the poles
  const tiles: { z: number; x: number; y: number; left: number; top: number }[] = [];
  for (let y = Math.floor(y0 / TILE); y < count && y * TILE < y0 + height; y++)
    for (let x = Math.floor(x0 / TILE); x * TILE < x0 + width; x++) tiles.push({ z: zoom, x: ((x % count) + count) % count, y, left: x * TILE - x0, top: y * TILE - y0 });
  return { zoom, tiles, lines: world.map((line) => line.map(([x, y]): [number, number] => [x * size - x0, y * size - y0])) };
}

/** A way's length and time in a line, for the card under a reply: "8.4 km · 25 minutes by car". */
export const wayNote = (way: { km?: number; minutes?: number; mode?: Mode }) =>
  way.km == null || way.minutes == null ? "In a straight line: no way found" : `${formatKm(way.km)} · ${formatSpan(way.minutes)} ${HOW[way.mode ?? "driving"]}${way.mode === "flying" ? ", plus waits" : ""}`;

type End = { name: string; lat: number; lon: number };
/**
 * What stays on the map once your pinned spot is deleted. A way drawn from it, or a distance said from it, goes back to
 * the bare pin at the other end, marked dropped so the map stays where you are looking; a way between two other points
 * never had you in it.
 */
export function withoutYou<W extends { from: End | { name: string } | null; to: End }>(way: W) {
  if (way.from && way.from.name !== "you") return way;
  const reply = `${way.to.name}, at ${coordinates(way.to)}.`;
  return { kind: "place" as const, dropped: true, from: null, to: way.to, legs: [], line: [], label: reply, reply };
}
