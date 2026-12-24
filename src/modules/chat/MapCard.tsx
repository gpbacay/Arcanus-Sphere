"use client";

// The world map in small, under a reply that used it: the place or the way it showed, on the same OpenStreetMap tiles.
// Pressed, it opens the world map on that. A picture, not a second map: MapLibre and its worker stay in the artifact.
import { Maximize2 } from "lucide-react";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { openCard, stillMap, wayNote, type Leg, type MapCard as Card } from "@/modules/location";
import { useOnline } from "@/modules/offline";
import { mapTile } from "@/shared/net";

// Drawn at one size and centered: a narrower card shows its middle, where the padding keeps every point.
const BOX = { width: 420, height: 148, pad: [94, 36] as [number, number] };
const WORLD: [number, number][][] = [[[10, 25]]];

/** Each stretch as the world map draws it: a flight, a walk and a line with no way known are broken, the rest solid. */
const BROKEN: Record<string, { stroke: string; strokeDasharray: string }> = {
  walk: { stroke: "#8ab8ff", strokeDasharray: "0.1 6" },
  flight: { stroke: "#f4f7fa", strokeDasharray: "6 5" },
  straight: { stroke: "#8ab8ff", strokeDasharray: "6 5" },
};
const SOLID: Record<string, string> = { ferry: "#0e7490", bike: "#15803d" };

function Way({ leg, points }: { leg: Leg; points: [number, number][] }) {
  const line = { points: points.map((p) => p.map((n) => n.toFixed(1)).join()).join(" "), fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  if (BROKEN[leg.mode]) return <polyline {...line} {...BROKEN[leg.mode]} strokeWidth={3} />;
  return (
    <>
      <polyline {...line} stroke="#fff" strokeOpacity={0.9} strokeWidth={7} />
      <polyline {...line} stroke={leg.color ?? SOLID[leg.mode] ?? "#2f7bf6"} strokeWidth={4} />
    </>
  );
}

/** What the card says: a place with its region under it, a way with its length and time. */
function words({ way, you }: Card): [title: string, note: string] {
  if (!way) return ["World map", "Open the map"];
  if (way.kind !== "place") return [way.to.name, wayNote(way)];
  const [name, ...region] = way.to.name.split(", ");
  const where = region.join(", ") || `${way.to.lat.toFixed(4)}, ${way.to.lon.toFixed(4)}`;
  return [name, you && name !== "Your location" ? `Your location · ${where}` : where];
}

/** One square of the still map. Offline, the copy kept when that place was last looked at, or nothing: the way is drawn
 *  over the plain card then. */
function Tile({ url, style }: { url: string; style: CSSProperties }) {
  const online = useOnline();
  const [kept, setKept] = useState("");
  useEffect(() => {
    if (online) return;
    let made = "", live = true;
    void mapTile(url)
      .then((res) => res.blob())
      .then((blob) => live && setKept((made = URL.createObjectURL(blob))), () => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
      setKept("");
    };
  }, [online, url]);
  const src = online ? url : kept;
  // With CORS, so the service worker can keep it. Keyed, so one that failed is tried anew.
  // eslint-disable-next-line @next/next/no-img-element
  return src ? <img key={src} src={src} alt="" crossOrigin="anonymous" loading="lazy" draggable={false} style={style} onError={(e) => (e.currentTarget.hidden = true)} /> : null;
}

export function MapCard({ card }: { card: Card }) {
  const { way, you } = card;
  const { tiles, lines } = useMemo(() => {
    if (!way) return stillMap(WORLD, { ...BOX, close: 1 });
    const drawn = way.legs.map((leg) => leg.line);
    return stillMap(drawn.flat().length ? drawn : [[[way.to.lon, way.to.lat]]], { ...BOX, close: way.kind === "place" ? 11 : 15 });
  }, [way]);
  const points = lines.flat();
  const [start, end] = [points[0], points[points.length - 1]];
  const [title, note] = words(card);
  return (
    <button type="button" className="chat-card" aria-label={`Open the world map: ${title}, ${note}`} onClick={() => openCard(card)}>
      <span className="chat-card-view" aria-hidden>
        <span className="map-card-still" style={{ width: BOX.width, height: BOX.height }}>
          {tiles.map((t) => (
            <Tile key={`${t.left},${t.top}`} url={`https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`} style={{ left: t.left, top: t.top }} />
          ))}
          {way ? (
            <svg width={BOX.width} height={BOX.height}>
              {way.legs.map((leg, i) => (
                <Way key={i} leg={leg} points={lines[i] ?? []} />
              ))}
              {/* The airports: where each flight leaves from and lands. */}
              {way.legs.flatMap((leg, i) => (leg.mode === "flight" && lines[i]?.length ? [lines[i][0], lines[i][lines[i].length - 1]].map(([x, y], end) => <circle key={`${i}-${end}`} cx={x} cy={y} r={3.5} fill="#fff" stroke="#2f7bf6" strokeWidth={2} />) : []))}
              {way.from ? <circle cx={start[0]} cy={start[1]} r={5} fill="#fff" stroke="#2f7bf6" strokeWidth={3} /> : null}
              {you ? (
                <>
                  <circle cx={end[0]} cy={end[1]} r={15} className="map-card-near" />
                  <circle cx={end[0]} cy={end[1]} r={7} className="map-card-me" />
                </>
              ) : (
                <g transform={`translate(${end[0] - 10.8} ${end[1] - 28}) scale(0.9)`}>
                  <path d="M12 1C6.2 1 1.5 5.6 1.5 11.4 1.5 19.2 12 31 12 31s10.5-11.8 10.5-19.6C22.5 5.6 17.8 1 12 1z" fill="#ea4335" stroke="#fff" strokeWidth={1.5} />
                  <circle cx={12} cy={11.5} r={4} fill="#fff" />
                </g>
              )}
            </svg>
          ) : null}
        </span>
        <span className="map-card-credit">© OpenStreetMap</span>
      </span>
      <span className="chat-card-foot">
        <span className="chat-card-words">
          <span className="chat-card-title">{title}</span>
          <span className="chat-card-note">{note}</span>
        </span>
        <Maximize2 size={16} aria-hidden />
      </span>
    </button>
  );
}
