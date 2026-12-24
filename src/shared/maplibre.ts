// MapLibre's files on this site (scripts/copy-maplibre.mjs puts them there): its code, its worker and its stylesheet. The
// bridge hands them to the world map, and modules/offline keeps them, so the map opens offline before it was ever opened.
import pkg from "maplibre-gl/package.json";

export const MAPLIBRE = ["maplibre-gl.mjs", "maplibre-gl-worker.mjs", "maplibre-gl.css"].map((file) => `/maplibre/${pkg.version}/${file}`);
