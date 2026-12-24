// A place in the world, and the way to it. A page can't ask the geocoder or the router itself (they don't all allow
// it), so this asks for the page.
//   GET /api/way?q=Toril&lat=6.95&lon=125.47                  the place, and the way from that point to it
//   GET /api/way?q=Digos&lat=6.95&lon=125.47&route=0          the place only, so a second call can start the way there
//   GET /api/way?q=Kyoto&route=0                              anywhere in the world, with no point to start from
//   GET /api/way?to=7.12,125.64&name=DVO&lat=…&lon=…          the way to a point (an airport), no place search
//   GET /api/way?suggest=dav&lat=7.07&lon=125.61              what a name begun may be, best first
//   GET /api/way?q=nearest train station&lat=…&lon=…          a kind of place to travel from: the closest one there is
//   &profile=driving|foot|cycling|sea|transit                 how it is travelled; &via=SUBWAY,METRO the transit kind
//   &daytime=1                                                public transport tomorrow at 10, not now: to or from a flight
//   &within=2500                                              no way to a place farther than that, in km: only the place
// Photon is asked twice: around the point and with no point (Nominatim when Photon doesn't answer). A place with that
// very name close to the point wins, otherwise the best known in the world (geo choosePlace); one said with its country
// ("USA boston") is asked for in that country (geo withCountry). The nearest station is the closest of Transitous's stops. The road and its turns are OSRM's, on the FOSSGIS servers
// (routing.openstreetmap.de), which keep a car, a foot and a bike profile on OpenStreetMap's roads, paths and ferry
// routes; the OSRM demo server has only the car, and timed walks as drives. sea is the car's, with the ferries drawn
// as sea. Public transport is Transitous's (api.transitous.org, MOTIS on OpenStreetMap and the world's GTFS
// timetables), leaving now; where it has no timetable, the drive, said so. Flights are the browser's own (airports.json and
// routes.json, location/flights.ts).
// Same gate as the web relay: only Arcanus's own page, via the x-arcanus header.
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { choosePlace, completions, directions, distanceKm, isCalled, placeLabel, simplify, splitFerries, stepsLine, TERMINAL_KM, terminalAsked, transitWay, VIA_WORD, withCountry, type Hit, type Itinerary, type RouteStep, type Terminal } from "@/modules/location/geo";

export const dynamic = "force-dynamic";

const UA = { "user-agent": "Arcanus/0.1 (local assistant)", accept: "application/json" };
const ROUTER = { driving: "routed-car", sea: "routed-car", foot: "routed-foot", cycling: "routed-bike" } as const;
const DRAWN = { driving: "drive", sea: "drive", foot: "walk", cycling: "bike" } as const;
type Profile = keyof typeof ROUTER | "transit";
type At = { lat: number; lon: number };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

type Feature = { properties?: { name?: string; osm_value?: string; city?: string; county?: string; state?: string; country?: string }; geometry?: { coordinates?: number[] } };

function hits(body: { features?: Feature[] }): Hit[] {
  return (body.features ?? []).flatMap((f) => {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const name = f.properties?.name?.trim() ?? "";
    if (!name || lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const parts = [f.properties?.city, f.properties?.state, f.properties?.country].filter((part): part is string => !!part && part !== name);
    return [{ name, lat, lon, kind: f.properties?.osm_value ?? "", detail: [...new Set(parts)].join(", ") }];
  });
}

async function photon(q: string, at: { lat: number; lon: number } | null): Promise<Hit[]> {
  const near = at ? `&lat=${at.lat}&lon=${at.lon}` : "";
  const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}${near}&limit=10&lang=en`, { headers: UA, signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error("The place search failed.");
  return hits(await res.json());
}

/**
 * What a name half typed may be, the places round `at` first: Transitous's search, which is made for it. Not Photon's,
 * which shuts out a computer that asks every second (the pin search needs it), nor Nominatim's, whose policy forbids it.
 */
async function complete(begun: string, at: At | null): Promise<Hit[]> {
  const near = at ? `&place=${at.lat},${at.lon}&placeBias=1` : "";
  const res = await fetch(`https://api.transitous.org/api/v1/geocode?text=${encodeURIComponent(begun)}&language=en&numResults=20${near}`, { headers: UA, signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error("The place search failed.");
  return completions(await res.json());
}

type Found = { name?: string; display_name?: string; lat: string; lon: string; addresstype?: string; type?: string; address?: Record<string, string> };

/** OpenStreetMap's own geocoder, best known first, for when Photon doesn't answer (it times out for minutes at a time). */
async function nominatim(q: string): Promise<Hit[]> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&limit=10&addressdetails=1&accept-language=en`, {
    headers: UA,
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error("The place search failed.");
  return ((await res.json()) as Found[]).flatMap((r) => {
    const [lat, lon] = [Number(r.lat), Number(r.lon)];
    const name = (r.name || r.display_name?.split(",")[0] || "").trim();
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const a = r.address ?? {};
    const parts = [a.city ?? a.town ?? a.village ?? a.municipality, a.state ?? a.province ?? a.region, a.country].filter((p): p is string => !!p && p !== name);
    return [{ name, lat, lon, kind: r.addresstype ?? r.type ?? "", detail: [...new Set(parts)].join(", ") }];
  });
}

/**
 * What a name finds, around the start and in the world. Photon, both at once; when it doesn't answer, Nominatim once,
 * by importance, for both (its policy allows a request a second, so not two at once).
 * ponytail: Nominatim's one list has only the best-known places of the name; a small one near you may be missing from it.
 */
async function search(q: string, at: { lat: number; lon: number } | null): Promise<{ near: Hit[]; world: Hit[] }> {
  const [near, world] = await Promise.allSettled([at ? photon(q, at) : Promise.resolve([]), photon(q, null)]);
  if (world.status === "fulfilled") return { near: near.status === "fulfilled" ? near.value : [], world: world.value };
  const found = await nominatim(q);
  return { near: found, world: found };
}

/** The place a name means (geo choosePlace), in the country it is said with, if any. */
async function find(q: string, at: At | null) {
  const look = async (name: string) => {
    const { near, world } = await search(name, at);
    return choosePlace(name, near, world, at?.lat, at?.lon);
  };
  const country = withCountry(q);
  if (country?.sure) return look(country.name);
  const asSaid = await look(q);
  if (!country || (asSaid && isCalled(q, asSaid.hit))) return asSaid; // "Mexico City" is a name, not City in Mexico
  const there = await look(country.name);
  return there && isCalled(country.name, there.hit) ? there : (asSaid ?? there);
}

/** Each kind of terminal: the modes that stop there, in Transitous's timetables, and how OpenStreetMap tags it. Every bus
 *  stop has buses, so a bus station is told by its tag alone. */
const TERMINAL: Record<Exclude<Terminal, "airport">, { modes?: RegExp; tag: string }> = {
  "train station": { modes: /RAIL|LONG_DISTANCE|SUBURBAN/, tag: "railway:station" },
  "subway station": { modes: /SUBWAY|METRO/, tag: "railway:station" },
  "bus station": { tag: "amenity:bus_station" },
  "ferry terminal": { modes: /FERRY/, tag: "amenity:ferry_terminal" },
};

/**
 * The closest terminal of a kind, or null when there is none in TERMINAL_KM. Transitous's stops first: they say what
 * stops there, so a metro stop is no train station. Where it has no timetables, Photon's, which can't tell the two.
 */
async function nearestTerminal(kind: Exclude<Terminal, "airport">, at: At): Promise<Hit | null> {
  const { modes, tag } = TERMINAL[kind];
  type StopFound = { name: string; lat: number; lon: number; modes?: string[] };
  for (const km of modes ? [10, TERMINAL_KM] : []) {
    const [up, across] = [km / 111, km / (111 * Math.max(0.1, Math.cos((at.lat * Math.PI) / 180)))];
    const box = `min=${at.lat - up},${at.lon - across}&max=${at.lat + up},${at.lon + across}`;
    const res = await fetch(`https://api.transitous.org/api/v1/map/stops?${box}&grouped=true`, { headers: UA, signal: AbortSignal.timeout(8_000) }).catch(() => null);
    if (!res?.ok) break;
    const away = (s: StopFound) => distanceKm(at.lat, at.lon, s.lat, s.lon);
    const found = ((await res.json()) as StopFound[]).filter((s) => s.modes?.some((m) => modes!.test(m)) && away(s) <= km);
    if (found.length) {
      const { name, lat, lon } = found.reduce((a, b) => (away(b) < away(a) ? b : a));
      return { name, lat, lon, kind: "station", detail: "" };
    }
  }
  const res = await fetch(`https://photon.komoot.io/reverse?lat=${at.lat}&lon=${at.lon}&radius=${TERMINAL_KM}&limit=1&lang=en&osm_tag=${tag}`, { headers: UA, signal: AbortSignal.timeout(5_000) });
  if (!res.ok) throw new Error("The station search failed.");
  return hits(await res.json())[0] ?? null;
}

/** Tomorrow at ten in the morning by the sun there, which is close enough to its clocks: when buses run. */
function daytime(at: At) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 10) - (at.lon / 15) * 3_600_000).toISOString();
}

/** Transitous's best itinerary, leaving now or at `time`: the soonest to arrive, then the fewest changes. Walking alone is no transit. */
async function plan(a: At, b: At, modes?: string, time?: string): Promise<Itinerary | null> {
  const res = await fetch(`https://api.transitous.org/api/v5/plan?fromPlace=${a.lat},${a.lon}&toPlace=${b.lat},${b.lon}${modes ? `&transitModes=${modes}` : ""}${time ? `&time=${time}` : ""}`, {
    headers: UA,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const found = ((await res.json()).itineraries ?? []) as Itinerary[];
  return found.filter((it) => it.legs?.some((l) => l.mode !== "WALK")).sort((x, y) => Date.parse(x.endTime) - Date.parse(y.endTime) || x.transfers - y.transfers)[0] ?? null;
}

/** The public-transport way, or why there is none. A kind asked for ("by subway") that doesn't go there: any other, said so. */
async function transit(a: At, b: At, via: string | null, time?: string) {
  try {
    const kind = via && VIA_WORD[via] ? via : null;
    const only = kind ? await plan(a, b, kind, time) : null;
    const it = only ?? (await plan(a, b, undefined, time));
    if (!it) return { why: "no public transport timetable I can read covers this trip" };
    const note = kind && !only ? `No ${VIA_WORD[kind]} goes this way, so this takes other public transport.` : undefined;
    return { ...transitWay(it), note, road: true, mode: "transit" };
  } catch {
    return { why: "the public transport planner didn't answer" };
  }
}

/** How far from a place, in metres, a road may start or end and still be the way to it: a pin on a mountain or a lake. */
const OFF_ROAD = 20_000;

/** OSRM's way from a to b, cut into legs where it takes a ferry, or why there is none. */
async function road(a: At, b: At, profile: keyof typeof ROUTER) {
  try {
    const res = await fetch(`https://routing.openstreetmap.de/${ROUTER[profile]}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=false&geometries=geojson&steps=true`, {
      headers: UA,
      signal: AbortSignal.timeout(15_000),
    });
    const body = res.ok || res.status === 400 ? await res.json() : null;
    // Asked for a place no road reaches, OSRM goes to the closest one some road does: for Boston from Paris, that's Lisbon.
    const reaches = ((body?.waypoints ?? []) as { distance?: number }[]).every((end) => (end.distance ?? 0) <= OFF_ROAD);
    const path = body?.code === "Ok" && reaches ? body.routes?.[0] : null;
    const steps: RouteStep[] = path?.legs?.flatMap((leg: { steps?: RouteStep[] }) => leg.steps ?? []) ?? [];
    const full = stepsLine(steps);
    if (full.length > 1 && Number.isFinite(path.distance) && Number.isFinite(path.duration)) {
      // A long way's every bend is megabytes. Within 3 m it is a tenth of that and still on the road, up close too:
      // turn-by-turn follows it. The router's own outline was up to 6 km off.
      const line = distanceKm(a.lat, a.lon, b.lat, b.lon) > 300 ? simplify(full, 3, steps.flatMap((s) => (s.maneuver.location ? [s.maneuver.location] : []))) : full;
      const ferry = steps.some((s) => s.mode === "ferry");
      // By sea with no sea on the way: it's a drive, and said so.
      const mode = profile === "sea" && !ferry ? "driving" : profile;
      const note = profile === "sea" && !ferry ? "There's no sea crossing on this way: it's all by road." : undefined;
      return { legs: splitFerries(line, steps, DRAWN[profile]), km: path.distance / 1000, minutes: path.duration / 60, steps: directions(steps), ferry, road: true, mode, note };
    }
    // The router answered, and there is no way (an ocean between): said so, not guessed.
    if (body?.code) return { road: false, why: `there's no ${profile === "foot" ? "walking" : profile === "cycling" ? "cycling" : profile === "sea" ? "road or ferry" : "road"} route between them` };
  } catch {
    /* the router didn't answer: below */
  }
  return { road: false, why: "the route service didn't answer" };
}

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || request.headers.get("x-arcanus") !== "way") return reply({ error: "Not available to other sites." }, 403);
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 80) ?? "";
  const number = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? NaN : Number(v));
  const point = (lat: number, lon: number) => (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null);
  const at = point(number(params.get("lat")), number(params.get("lon")));
  const [toLat, toLon] = (params.get("to") ?? "").split(",");
  const to = point(number(toLat), number(toLon));
  const asked = params.get("profile");
  const profile: Profile = asked === "foot" || asked === "cycling" || asked === "sea" || asked === "transit" ? asked : "driving";
  const route = params.get("route") !== "0" && !!at;
  const within = number(params.get("within")) || Infinity;
  const begun = params.get("suggest")?.trim().slice(0, 80);
  if (begun) return complete(begun, at).then((found) => reply(found), () => reply({ error: "The place search didn't answer." }, 502));
  if (!q && !to) return reply({ error: "Pass q, or to=lat,lon." }, 400);
  try {
    let place: { name: string; detail: string; kind: string; lat: number; lon: number; also: string[] };
    if (to) place = { name: params.get("name")?.slice(0, 80) ?? "", detail: "", kind: "", ...to, also: [] };
    else {
      const kind = terminalAsked(q);
      const closest = at && kind && kind !== "airport" ? { hit: await nearestTerminal(kind, at), also: [] } : null; // airports are the browser's own
      const picked = closest ?? (await find(q, at));
      if (!picked?.hit) return reply({ error: `No place named ${q}.` }, 404);
      const { hit, also } = picked;
      place = { name: hit.name, detail: hit.detail, kind: hit.kind, lat: hit.lat, lon: hit.lon, also: also.map((h) => placeLabel(h, true)) };
    }
    if (!route || !at) return reply(place);
    if (distanceKm(at.lat, at.lon, place.lat, place.lon) > within) return reply({ ...place, road: false });
    if (profile === "transit") {
      const ride = await transit(at, place, params.get("via"), params.get("daytime") === "1" ? daytime(at) : undefined);
      if ("legs" in ride) return reply({ ...place, ...ride });
      // No timetable for it (most of the world outside Europe and North America): the drive, and why.
      const drive = await road(at, place, "driving");
      return reply({ ...place, ...drive, note: drive.road ? `${ride.why.charAt(0).toUpperCase()}${ride.why.slice(1)}, so this is the drive.` : undefined, why: ride.why });
    }
    return reply({ ...place, ...(await road(at, place, profile)) });
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : "The place search failed." }, 502);
  }
}
