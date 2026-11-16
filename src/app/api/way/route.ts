// A place in the world, and the way to it. A page can't ask the geocoder or the router itself (they don't all allow
// it), so this asks for the page.
//   GET /api/way?q=Toril&lat=6.95&lon=125.47                  the place, and the road from that point to it
//   GET /api/way?q=Digos&lat=6.95&lon=125.47&route=0          the place only, so a second call can start the road there
//   GET /api/way?q=Kyoto&route=0                              anywhere in the world, with no point to start from
//   &profile=driving|foot|cycling                             each its own router, so a walk is timed as a walk
// Photon is asked twice: around the point and with no point (Nominatim when Photon doesn't answer). A place with that
// very name close to the point wins, otherwise the best known in the world (geo choosePlace). The road and its turns are OSRM's, on the FOSSGIS servers
// (routing.openstreetmap.de), which keep a car, a foot and a bike profile; the OSRM demo server has only the car, and
// timed walks as drives. Same gate as the web relay: only Arcanus's own page, via the x-arcanus header.
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { choosePlace, directions, distanceKm, placeLabel, type Hit, type RouteStep } from "@/modules/location/geo";

export const dynamic = "force-dynamic";

const UA = { "user-agent": "Arcanus/0.1 (local assistant)", accept: "application/json" };
const ROUTER = { driving: "routed-car", foot: "routed-foot", cycling: "routed-bike" } as const;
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

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || request.headers.get("x-arcanus") !== "way") return reply({ error: "Not available to other sites." }, 403);
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 80) ?? "";
  const [lat, lon] = [params.get("lat"), params.get("lon")].map((v) => (v === null || v === "" ? NaN : Number(v)));
  const at = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
  const profile = params.get("profile") === "foot" ? "foot" : params.get("profile") === "cycling" ? "cycling" : "driving";
  const route = params.get("route") !== "0" && !!at;
  if (!q) return reply({ error: "Pass q." }, 400);
  try {
    const { near, world } = await search(q, at);
    const picked = choosePlace(q, near, world, at?.lat, at?.lon);
    if (!picked) return reply({ error: `No place named ${q}.` }, 404);
    const { hit, also } = picked;
    const place = { name: hit.name, detail: hit.detail, kind: hit.kind, lat: hit.lat, lon: hit.lon, also: also.map((h) => placeLabel(h, true)) };
    if (!route || !at) return reply(place);
    const straight = distanceKm(at.lat, at.lon, hit.lat, hit.lon);
    try {
      // A long way's every bend is megabytes the map can't show anyway: its outline is enough past a few hundred km.
      const overview = straight > 300 ? "simplified" : "full";
      const road = await fetch(`https://routing.openstreetmap.de/${ROUTER[profile]}/route/v1/driving/${at.lon},${at.lat};${hit.lon},${hit.lat}?overview=${overview}&geometries=geojson&steps=true`, {
        headers: UA,
        signal: AbortSignal.timeout(15_000),
      });
      const body = road.ok || road.status === 400 ? await road.json() : null;
      const path = body?.code === "Ok" ? body.routes?.[0] : null;
      if (path?.geometry?.coordinates?.length > 1 && Number.isFinite(path.distance) && Number.isFinite(path.duration)) {
        const steps: RouteStep[] = path.legs?.flatMap((leg: { steps?: RouteStep[] }) => leg.steps ?? []) ?? [];
        return reply({ ...place, line: path.geometry.coordinates, km: path.distance / 1000, minutes: path.duration / 60, steps: directions(steps), ferry: steps.some((s) => s.mode === "ferry"), road: true });
      }
      // The router answered, and there is no way by road (an ocean between): said so, not guessed.
      if (body?.code) return reply({ ...place, road: false, why: `there's no ${profile === "driving" ? "road" : profile === "foot" ? "walking" : "cycling"} route between them` });
    } catch {
      /* the router didn't answer: below */
    }
    return reply({ ...place, road: false, why: "the route service didn't answer" });
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : "The place search failed." }, 502);
  }
}
