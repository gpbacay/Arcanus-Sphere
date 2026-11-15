// The way to a place. A page can't ask the geocoder or the router itself (they don't all allow it), so this asks
// for the page and hands back the closest match and, unless route=0, the road from the point you give.
//   GET /api/way?q=Toril&lat=6.95&lon=125.47            the road from that point to the nearest Toril
//   GET /api/way?q=Digos&lat=6.95&lon=125.47&route=0    that place only, so a second call can start the road there
// Photon ranks by the point. Of what comes back, the closest place with that name wins (geo pickHit). The road is
// OSRM's. Same gate as the web relay: only Arcanus's own page, via the x-arcanus header.
// eslint-disable-next-line no-restricted-imports -- the public API also carries the browser client; the server needs only this pure part
import { pickHit, type Hit } from "@/modules/location/geo";

export const dynamic = "force-dynamic";

const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "cache-control": "no-store" } });

function hits(body: { features?: { properties?: { name?: string; osm_value?: string; city?: string; state?: string; country?: string }; geometry?: { coordinates?: number[] } }[] }): Hit[] {
  return (body.features ?? []).flatMap((f) => {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    const name = f.properties?.name?.trim() ?? "";
    if (!name || lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const detail = [f.properties?.city, f.properties?.state, f.properties?.country].filter((part) => part && part !== name).join(", ");
    return [{ name, lat, lon, kind: f.properties?.osm_value ?? "", detail }];
  });
}

export async function GET(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if ((site && site !== "same-origin") || request.headers.get("x-arcanus") !== "way") return reply({ error: "Not available to other sites." }, 403);
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim().slice(0, 80) ?? "";
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  const profile = params.get("profile") === "foot" ? "foot" : "driving";
  const route = params.get("route") !== "0";
  if (!q || !Number.isFinite(lat) || !Number.isFinite(lon)) return reply({ error: "Pass q, lat and lon." }, 400);
  try {
    const found = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${lat}&lon=${lon}&limit=8&lang=en`, {
      headers: { "user-agent": "Arcanus/0.1 (local assistant)", accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!found.ok) return reply({ error: "The place search failed." }, 502);
    const picked = pickHit(hits(await found.json()), q, lat, lon);
    if (!picked) return reply({ error: `No place named ${q}.` }, 404);
    const { hit, others } = picked;
    const place = { name: hit.name, detail: hit.detail, lat: hit.lat, lon: hit.lon, others };
    if (!route) return reply(place);
    try {
      const road = await fetch(`https://router.project-osrm.org/route/v1/${profile}/${lon},${lat};${hit.lon},${hit.lat}?overview=full&geometries=geojson&steps=false`, {
        signal: AbortSignal.timeout(8_000),
      });
      const path = road.ok ? (await road.json()).routes?.[0] : null;
      if (path?.geometry?.coordinates?.length > 1 && Number.isFinite(path.distance) && Number.isFinite(path.duration)) {
        return reply({ ...place, line: path.geometry.coordinates, km: path.distance / 1000, minutes: path.duration / 60, road: true });
      }
    } catch {
      /* a straight line, drawn by the caller */
    }
    return reply({ ...place, road: false });
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : "The place search failed." }, 502);
  }
}
