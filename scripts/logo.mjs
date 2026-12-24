// Every size of Arcanus's logo, made from the one original, public/arcanus-white-logo.png: the mark in the app and on the
// landing page, the browser tab's icon, and the installed app's. Run it when the logo changes: npm run logo
// Only the original's shape is used (its transparency), filled anew: it has stray colours where it is see-through, which
// would show as dirty edges once it is made small.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp"; // Next brings it

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const at = (...path) => join(root, ...path);
const GROUND = "#0a0f12"; // the app's stage: --surface-container-lowest, and background_color in src/app/manifest.ts

// In two steps: sharp trims before it takes a channel out, whatever order they are written in.
const alone = await sharp(at("public", "arcanus-white-logo.png")).ensureAlpha().extractChannel("alpha").png().toBuffer();
const { data: shape, info } = await sharp(alone).trim({ background: "#000", threshold: 20 }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
/** The mark alone in one colour, `size` px square, filling `fill` of it. */
async function mark(size, fill, color = "#ffffff") {
  const inner = Math.round(size * fill);
  const alpha = await sharp(shape, { raw: { width: info.width, height: info.height, channels: 1 } }).resize(inner, inner, { fit: "contain", background: "#000", kernel: "lanczos3" }).extractChannel(0).raw().toBuffer();
  const flat = await sharp({ create: { width: inner, height: inner, channels: 3, background: color } }).joinChannel(alpha, { raw: { width: inner, height: inner, channels: 1 } }).png().toBuffer();
  const [before, after] = [Math.floor((size - inner) / 2), Math.ceil((size - inner) / 2)];
  return sharp(flat).extend({ top: before, left: before, bottom: after, right: after, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }).toBuffer();
}
/** The mark on the app's ground: a full square, whose corners the system cuts, or `round`ed for a browser tab. */
async function icon(size, fill, round = 0) {
  const ground = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * round}" fill="${GROUND}"/></svg>`);
  return sharp(ground).composite([{ input: await mark(size, fill) }]).ensureAlpha().png({ compressionLevel: 9 }).toBuffer();
}

const files = {
  "public/logo-dark.png": await mark(256, 0.8), // for a dark ground: white
  "public/logo-light.png": await mark(256, 0.8, GROUND), // for a light one
  // 0.62: Android may cut an icon to a circle 80% as wide, and all of the mark stays inside it.
  "public/icon-192.png": await icon(192, 0.62),
  "public/icon-512.png": await icon(512, 0.62),
  "src/app/icon.png": await icon(192, 0.74, 0.22),
};
// favicon.ico: a header, an entry for each size, then the PNGs.
const sizes = [16, 32, 48];
const pngs = await Promise.all(sizes.map((size) => icon(size, 0.76, 0.22)));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
pngs.forEach((png, i) => {
  const entry = 6 + 16 * i;
  head.writeUInt8(sizes[i], entry);
  head.writeUInt8(sizes[i], entry + 1);
  head.writeUInt16LE(1, entry + 4);
  head.writeUInt16LE(32, entry + 6);
  head.writeUInt32LE(png.length, entry + 8);
  head.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});
files["src/app/favicon.ico"] = Buffer.concat([head, ...pngs]);

for (const [file, bytes] of Object.entries(files)) writeFileSync(at(...file.split("/")), bytes);
console.log(`[logo] ${Object.entries(files).map(([file, bytes]) => `${file} ${(bytes.length / 1024).toFixed(1)} KB`).join(", ")}`);
