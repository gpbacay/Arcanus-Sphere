// The line a flight is drawn on. Airliners rarely fly the shortest one, the great circle: they ride the jet streams or
// keep out of them, and go round airspace that is closed to them. So Hong Kong to Boston goes by Japan and Alaska, not over
// the North Pole. This finds the way that takes the least time through the usual winds and the open airspace. It is the
// usual way, not a day's own: dispatchers plan each flight on that day's weather. Pure functions, checked in
// airway.check.ts against where airliners were on 24 December 2026.
import { greatCircle } from "./geo.ts"; // with its extension, for Node

type At = { lat: number; lon: number };
type LngLat = [number, number];
type Outline = { properties: { name: string }; geometry: { type: string; coordinates: unknown } };

/** Airspace nobody crosses who isn't landing there: closed, or warned off by most countries' regulators (December 2026). */
const CLOSED = ["Ukraine", "North Korea", "Iran", "Iraq", "Yemen", "Sudan", "Libya"];
/** Closed to the airlines of the countries Russia bans, and kept out of by others (Japan's, Korea's) since 2022. */
const RUSSIAN = ["Russia", "Belarus"];
/** Crossed on a few winding airways, most of it being the army's: longer than it looks. */
const WINDING = ["China", "Mongolia"];
/** Russia's airspace over the sea, which the country's outline leaves out: [west, east, south, north]. */
const RUSSIAN_SEAS = [[32, 191, 69, 90], [143, 156, 48, 62]]; // the Arctic to the pole, and the Sea of Okhotsk
/** The airlines that do fly over Russia, by code: China's, the Gulf's, Turkey's, India's, Central Asia's, its own. */
const OVER_RUSSIA = new Set("CA MU CZ HU 3U MF JD GS ZH HO QW SC 9C FM TV CX HX AI EK EY QR FZ G9 SV TK PC JU ET MS KC DV HY C6 T5 OM J2 A9 RM B2 SU S7 U6 UT DP N4 FV 5N WZ R3 HZ".split(" "));

const KEPT = [...CLOSED, ...RUSSIAN, ...WINDING];
/** Whose airspace each half-degree cell of the world is: its place in KEPT, counted from 1. 0, anyone's to cross. NEAR is
 *  added to a cell just outside closed airspace: flights keep off the border too, not only behind it. */
export type Airspace = Uint8Array;
const NEAR = 128;
const CELL = 0.5;
const [ACROSS, DOWN] = [360 / CELL, 180 / CELL];
const cell = (lat: number, lon: number) => {
  const x = Math.floor((((lon + 180) % 360) + 360) % 360 / CELL);
  return Math.min(DOWN - 1, Math.max(0, Math.floor((lat + 90) / CELL))) * ACROSS + Math.min(ACROSS - 1, x);
};

/** The closed airspace, from the country outlines the map draws (public/geo/countries.json). */
export function airspace(outlines: Outline[]): Airspace {
  const country = new Uint8Array(ACROSS * DOWN);
  for (const { properties, geometry } of outlines) {
    const id = KEPT.indexOf(properties.name) + 1;
    if (!id) continue;
    const parts = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates) as LngLat[][][];
    for (const [ring] of parts)
      for (let row = 0; row < DOWN; row++) {
        // Where the middle of the row crosses the outline, in pairs: in, out, in, out.
        const lat = (row + 0.5) * CELL - 90;
        const cuts: number[] = [];
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [[x1, y1], [x2, y2]] = [ring[j], ring[i]];
          if (y1 > lat !== y2 > lat) cuts.push(x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1));
        }
        cuts.sort((a, b) => a - b);
        for (let k = 0; k + 1 < cuts.length; k += 2)
          for (let lon = Math.floor(cuts[k] / CELL) * CELL + CELL / 2; lon < cuts[k + 1]; lon += CELL) if (lon >= cuts[k]) country[cell(lat, lon)] = id;
      }
  }
  const russia = KEPT.indexOf("Russia") + 1;
  for (const [west, east, south, north] of RUSSIAN_SEAS)
    for (let lat = south + CELL / 2; lat < north; lat += CELL) for (let lon = west + CELL / 2; lon < east; lon += CELL) country[cell(lat, lon)] ||= russia;
  const kept = country.slice();
  for (let i = ACROSS; i < country.length - ACROSS; i++) {
    if (country[i] && country[i] <= CLOSED.length + RUSSIAN.length) continue;
    const beside = [i - 1, i + 1, i - ACROSS, i + ACROSS].map((n) => country[n]).find((whose) => whose && whose <= CLOSED.length + RUSSIAN.length);
    if (beside) kept[i] = beside + NEAR;
  }
  return kept;
}

const hill = (x: number, middle: number, width: number) => Math.exp(-(((x - middle) / width) ** 2));
/**
 * The usual wind at cruising height, in km/h towards the east: the jet streams of both hemispheres, strongest off Japan
 * and over the east of North America, and the light easterlies of the tropics. The shape of a winter's average, its strength set by the tracks in
 * airway.check.ts; not a forecast.
 */
function wind(lat: number, lon: number) {
  const off = (from: number) => Math.abs(((lon - from + 540) % 360) - 180);
  return 120 * hill(lat, 40, 18) + 180 * hill(lat, 36, 9) * hill(off(150), 0, 40) + 40 * hill(lat, 42, 10) * hill(off(-65), 0, 35) + 100 * hill(lat, -42, 14) - 15 * hill(lat, 0, 12);
}

const EARTH = 6371;
const AIRSPEED = 900; // km/h
const DETOUR = 12; // how many times as long as it is a stretch of closed airspace counts: it is crossed only when there is no way round
const STEEP = 2.6; // no sharper than about 70° off the great circle
const FAR_NORTH = 78; // degrees: past it few airports to turn to and the fuel gets cold, so it has to be worth it
const POLAR = 1.04;
const WIND_ABOUT = 1.2; // how much longer a stretch of winding airways is
const FEES = 1.05; // Russia charges those who may cross it, dearly

type Vector = [number, number, number];
const vector = ({ lat, lon }: At): Vector => {
  const [a, b] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)];
};
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vector): Vector => {
  const n = Math.hypot(...a) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};

/**
 * The line of a flight from `a` to `b` by airlines with these codes, as [lon, lat] points running on past ±180 as
 * greatCircle's do. It looks to either side of the great circle, stage by stage, for the way that takes the least time:
 * first widely, then closely round what that found.
 */
export function flightLine(a: At, b: At, airlines: string[] = [], sky: Airspace | null = null): LngLat[] {
  const [start, end] = [vector(a), vector(b)];
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(start, end))));
  if (angle * EARTH < 800 || Math.PI - angle < 0.02) return greatCircle(a, b); // too short for the winds to matter, or no one shortest way
  const pole = unit(cross(start, end));
  const ahead = cross(pole, start);
  /** The point `s` of the way along the great circle, and `d` radians to its left. */
  const point = (s: number, d: number): Vector => {
    const [c, n] = [Math.cos(d), Math.sin(d)];
    const [p, q] = [Math.cos(s * angle) * c, Math.sin(s * angle) * c];
    return [start[0] * p + ahead[0] * q + pole[0] * n, start[1] * p + ahead[1] * q + pole[1] * n, start[2] * p + ahead[2] * q + pole[2] * n];
  };
  const overRussia = airlines.length > 0 && airlines.every((code) => OVER_RUSSIA.has(code));
  // A flight to or from a country crosses its airspace, whoever's it is.
  const own = [a, b].map((end) => sky?.[cell(end.lat, end.lon)]);
  /** How many times as long a stretch there counts. */
  const toll = (lat: number, lon: number) => {
    const at = sky?.[cell(lat, lon)] ?? 0;
    const whose = at % NEAR;
    if (!whose || own.includes(whose)) return 1;
    if (whose > CLOSED.length + RUSSIAN.length) return WIND_ABOUT;
    return whose > CLOSED.length && overRussia ? FEES : DETOUR;
  };
  /** Hours from p to q, through the wind there; more through airspace to keep out of. Looked at every `each` km. */
  const hours = (p: Vector, q: Vector, each: number) => {
    const km = Math.acos(Math.min(1, dot(p, q))) * EARTH;
    if (!km) return 0;
    const way = unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
    const pieces = Math.max(1, Math.ceil(km / each));
    let sum = 0;
    for (let i = 0; i < pieces; i++) {
      const t = (i + 0.5) / pieces;
      const [x, y, z] = unit([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
      const [lat, lon] = [(Math.asin(z) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI];
      const flat = Math.hypot(x, y) || 1;
      const east = (way[1] * x - way[0] * y) / flat;
      sum += (km / pieces / (AIRSPEED + wind(lat, lon) * east)) * toll(lat, lon) * (lat > FAR_NORTH ? POLAR : 1);
    }
    return sum;
  };
  /** The best offsets at each stage, looking `reach` either side of `round` in steps of `step` (radians). */
  const search = (stages: number, round: (s: number) => number, reach: number, step: number, each: number) => {
    const side = Math.ceil(reach / step);
    const steepest = Math.ceil(((angle / stages) * STEEP) / step);
    const offset = (i: number, k: number) => (i === 0 || i === stages ? 0 : round(i / stages) + (k - side) * step);
    let cost = new Float64Array(2 * side + 1).fill(Infinity);
    cost[side] = 0;
    const from: Int16Array[] = [];
    let before = Array.from(cost, (_, k) => point(0, offset(0, k)));
    for (let i = 1; i <= stages; i++) {
      const next = new Float64Array(2 * side + 1).fill(Infinity);
      const back = new Int16Array(2 * side + 1);
      const here = Array.from(next, (_, k) => point(i / stages, offset(i, k)));
      const shift = i === 1 || i === stages ? 2 * side : steepest + Math.ceil(Math.abs(round(i / stages) - round((i - 1) / stages)) / step);
      for (let k = i === stages ? side : 0; k <= (i === stages ? side : 2 * side); k++)
        for (let j = Math.max(0, k - shift); j <= Math.min(2 * side, k + shift); j++) {
          if (cost[j] === Infinity || Math.abs(offset(i, k) - offset(i - 1, j)) > (angle / stages) * STEEP) continue;
          const total = cost[j] + hours(before[j], here[k], each);
          if (total < next[k]) [next[k], back[k]] = [total, j];
        }
      [cost, before] = [next, here];
      from.push(back);
    }
    const found = new Array<number>(stages + 1).fill(0);
    for (let i = stages, k = side; i > 0; i--) {
      found[i] = offset(i, k);
      k = from[i - 1][k];
    }
    return found;
  };
  /** Between the stages of what was found. */
  const along = (found: number[]) => (s: number) => {
    const at = Math.min(found.length - 1.000001, s * (found.length - 1));
    const i = Math.floor(at);
    return found[i] + (found[i + 1] - found[i]) * (at - i);
  };
  const deg = Math.PI / 180;
  const stages = Math.max(8, Math.min(30, Math.round(angle / (4 * deg))));
  const wide = search(stages, () => 0, Math.min(50 * deg, angle), 1 * deg, 120);
  const close = search(Math.min(60, stages * 2), along(wide), 2.5 * deg, 0.25 * deg, 50);
  // Turns eased, as a flight's are over hundreds of km, but not across a corner of closed airspace: neither at the point
  // nor halfway to the ones beside it.
  const shut = (s: number, d: number) => {
    const [x, y, z] = point(s, d);
    return toll((Math.asin(z) * 180) / Math.PI, (Math.atan2(y, x) * 180) / Math.PI) === DETOUR;
  };
  let soft = close;
  for (let n = 0; n < 3; n++)
    soft = soft.map((d, i) => {
      if (i === 0 || i === soft.length - 1) return d;
      const eased = (soft[i - 1] + 2 * d + soft[i + 1]) / 4;
      const s = (at: number) => at / (soft.length - 1);
      return shut(s(i), eased) || shut(s(i - 0.5), (soft[i - 1] + eased) / 2) || shut(s(i + 0.5), (soft[i + 1] + eased) / 2) ? d : eased;
    });
  const line: LngLat[] = [];
  const way = along(soft);
  const points = Math.max(32, soft.length * 2);
  for (let i = 0; i <= points; i++) {
    const [x, y, z] = point(i / points, i === 0 || i === points ? 0 : way(i / points));
    const lon = (Math.atan2(y, x) * 180) / Math.PI;
    const last = line.at(-1)?.[0] ?? lon;
    line.push([lon - 360 * Math.round((lon - last) / 360), (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI]);
  }
  return line;
}
