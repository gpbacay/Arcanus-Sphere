// What the object model (RF-DETR-Seg, detect.worker.ts) found, read: which things, where each is, and its outline.
// Pure functions with no imports, so objects.check.ts runs them in Node.

/** One thing in a picture. `box` is x, y, width, height and `outline` closed loops of x, y, x, y …, all as shares of the
 *  picture (0 to 1), so they fit it at any size and cost little to keep with the message. */
export type Thing = { name: string; score: number; box: [number, number, number, number]; outline: number[][] };

/** What it knows: COCO's 80 everyday things, by the number the model gives each. The gaps are numbers COCO never used. */
const NAMES: Record<number, string> = {};
(
  "person,bicycle,car,motorcycle,airplane,bus,train,truck,boat,traffic light,fire hydrant,,stop sign,parking meter,bench,bird,cat,dog,horse,sheep,cow,elephant,bear,zebra,giraffe,,backpack,umbrella,,,handbag,tie,suitcase,frisbee,skis,snowboard,sports ball,kite,baseball bat,baseball glove,skateboard,surfboard,tennis racket,bottle,,wine glass,cup,fork,knife,spoon,bowl,banana,apple,sandwich,orange,broccoli,carrot,hot dog,pizza,donut,cake,chair,couch,potted plant,bed,,dining table,,,toilet,,tv,laptop,mouse,remote,keyboard,cell phone,microwave,oven,toaster,sink,refrigerator,,book,clock,vase,scissors,teddy bear,hair drier,toothbrush"
)
  .split(",")
  .forEach((name, i) => name && (NAMES[i + 1] = name));
export const KNOWN = Object.values(NAMES);

/** How sure the model must be of a thing before it is said to be there. */
export const SURE = 0.5;
/** Two finds of overlapping boxes this alike are one thing. */
const SAME = 0.85;

const chance = (logit: number) => 1 / (1 + Math.exp(-logit));

function overlap(a: Thing["box"], b: Thing["box"]) {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / (a[2] * a[3] + b[2] * b[3] - w * h);
}

export type Found = { boxes: Float32Array; logits: Float32Array; masks: Float32Array; /** things guessed at, kinds scored, and the masks' size */ queries: number; kinds: number; mw: number; mh: number };

/** The things in one picture, the surest first. */
export function readThings({ boxes, logits, masks, queries, kinds, mw, mh }: Found, sure = SURE): Thing[] {
  const things: Thing[] = [];
  const order: { q: number; name: string; score: number }[] = [];
  for (let q = 0; q < queries; q++) {
    let best = -1;
    for (let k = 0; k < kinds; k++) if (NAMES[k] && (best < 0 || logits[q * kinds + k] > logits[q * kinds + best])) best = k;
    const score = best < 0 ? 0 : chance(logits[q * kinds + best]);
    if (score >= sure) order.push({ q, name: NAMES[best], score });
  }
  for (const { q, name, score } of order.sort((a, b) => b.score - a.score)) {
    const [cx, cy, w, h] = boxes.subarray(q * 4, q * 4 + 4);
    const left = clamp(cx - w / 2), top = clamp(cy - h / 2);
    const box: Thing["box"] = [left, top, clamp(cx + w / 2) - left, clamp(cy + h / 2) - top].map(short) as Thing["box"];
    if (box[2] <= 0 || box[3] <= 0 || things.some((t) => overlap(t.box, box) > SAME)) continue;
    things.push({ name, score: Math.round(score * 100) / 100, box, outline: outline(masks.subarray(q * mw * mh, (q + 1) * mw * mh), mw, mh) });
  }
  return things;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const short = (v: number) => Math.round(v * 1e4) / 1e4;

// ------------------------------------------------------------------ outlines

const LOOPS = 6; // parts of one thing kept (someone behind a post is in two), the largest first
const SPECK = 3; // in mask cells: a smaller loop is noise
const SMOOTH = 0.3; // in mask cells: how far the outline may move when points are left out

/**
 * The outline of a mask (above 0 is inside), as closed loops: marching squares, with each crossing placed between two
 * cells by their values, so a 78 by 78 mask gives a smooth line on a large picture.
 */
export function outline(mask: Float32Array, w: number, h: number): number[][] {
  // Outside the mask is outside the thing, so one that runs off the picture is closed at its edge.
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : mask[y * w + x]);
  const between = (a: number, b: number) => a / (a - b); // where 0 lies from a to b, which are on either side of it
  const points = new Map<string, [number, number]>();
  const next = new Map<string, string>();
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const v = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)]; // the cell's corners, clockwise from the top left
      const inside = v.map((n) => n > 0);
      if (inside.every((i) => i === inside[0])) continue;
      const edges = [`h${x},${y}`, `v${x + 1},${y}`, `h${x},${y + 1}`, `v${x},${y}`];
      const place: (() => [number, number])[] = [
        () => [x + between(v[0], v[1]), y],
        () => [x + 1, y + between(v[1], v[2])],
        () => [x + between(v[3], v[2]), y + 1],
        () => [x, y + between(v[0], v[3])],
      ];
      // Clockwise round the cell, the line leaves by the edge where the thing ends and comes from the last one where it
      // began. The cell across an edge sees it the other way round, so the pieces join into loops by themselves.
      for (let e = 0; e < 4; e++) {
        if (!inside[e] || inside[(e + 1) % 4]) continue;
        let from = e;
        do from = (from + 3) % 4;
        while (inside[from] || !inside[(from + 1) % 4]);
        next.set(edges[e], edges[from]);
        points.set(edges[e], place[e]());
        points.set(edges[from], place[from]());
      }
    }
  }
  const loops: { loop: [number, number][]; size: number }[] = [];
  while (next.size) {
    const loop: [number, number][] = [];
    for (let key = next.keys().next().value as string | undefined; key !== undefined && next.has(key); ) {
      loop.push(points.get(key)!);
      const then: string = next.get(key)!;
      next.delete(key);
      key = then;
    }
    const size = Math.abs(area(loop));
    if (size >= SPECK) loops.push({ loop, size });
  }
  return loops
    .sort((a, b) => b.size - a.size)
    .slice(0, LOOPS)
    .map(({ loop }) => fewer(loop).flatMap(([x, y]) => [short(clamp((x + 0.5) / w)), short(clamp((y + 0.5) / h))]));
}

const area = (loop: [number, number][]) => loop.reduce((sum, [x, y], i) => sum + x * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * y, 0) / 2;

/** The same closed line with fewer points (Douglas–Peucker), split at the point farthest from its first. */
function fewer(loop: [number, number][]): [number, number][] {
  const far = loop.reduce((best, p, i) => (Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]) > Math.hypot(loop[best][0] - loop[0][0], loop[best][1] - loop[0][1]) ? i : best), 0);
  const line = (from: number, to: number): [number, number][] => {
    const a = loop[from], b = loop[to % loop.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let worst = 0, split = 0;
    for (let i = from + 1; i < to; i++) {
      const off = Math.abs((loop[i][0] - a[0]) * (b[1] - a[1]) - (loop[i][1] - a[1]) * (b[0] - a[0])) / length;
      if (off > worst) [worst, split] = [off, i];
    }
    return worst <= SMOOTH ? [a] : [...line(from, split), ...line(split, to)];
  };
  return [...line(0, far), ...line(far, loop.length)];
}

// ------------------------------------------------------------------ in words

const PLURALS: Record<string, string> = { person: "people", knife: "knives", mouse: "mice", sheep: "sheep", skis: "skis", scissors: "scissors", bus: "buses", couch: "couches", bench: "benches", sandwich: "sandwiches", "wine glass": "wine glasses", toothbrush: "toothbrushes" };
export const plural = (name: string) => PLURALS[name] ?? `${name}s`;
const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
export const several = (n: number, name: string) => `${NUMBERS[n] ?? n} ${n === 1 ? name : plural(name)}`;
export const listed = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** How many of each thing, the most first: [["cat", 2], ["remote", 2], ["couch", 1]]. */
export function tally(things: Thing[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const { name } of things) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** "two cats, two remotes and one couch". Empty with nothing there. */
export const inWords = (things: Thing[], most = 8) => {
  const all = tally(things);
  const said = all.slice(0, most).map(([name, n]) => several(n, name));
  return listed(all.length > most ? [...said, "more"] : said);
};

/** What people call the things the model knows by another name. A group stands for every kind in it. */
const CALLED: Record<string, string[]> = {
  person: ["people", "persons", "human", "humans", "man", "men", "woman", "women", "boy", "boys", "girl", "girls", "kid", "kids", "child", "children", "guy", "guys", "someone", "anyone", "somebody", "anybody"],
  bicycle: ["bike", "bikes"],
  motorcycle: ["motorbike", "motorbikes"],
  airplane: ["plane", "planes", "aeroplane", "aeroplanes"],
  "sports ball": ["ball", "balls"],
  "cell phone": ["phone", "phones", "smartphone", "smartphones", "cellphone", "cellphones"],
  "potted plant": ["plant", "plants"],
  "dining table": ["table", "tables"],
  couch: ["sofa", "sofas"],
  tv: ["television", "televisions", "tvs"],
  refrigerator: ["fridge", "fridges"],
  donut: ["doughnut", "doughnuts"],
  remote: ["remote control", "remote controls"],
  "hair drier": ["hair dryer", "hairdryer"],
};
const GROUPS: [RegExp, string[]][] = [
  [/\banimals?\b/, ["bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe"]],
  [/\bvehicles?\b/, ["bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat"]],
  [/\b(?:foods?|fruits?)\b/, ["banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake"]],
  [/\bbags?\b/, ["backpack", "handbag", "suitcase"]],
];
const WORDS = KNOWN.map((name) => ({ name, words: [name, plural(name), ...(CALLED[name] ?? [])] }))
  .flatMap(({ name, words }) => words.map((word) => ({ name, word })))
  .sort((a, b) => b.word.length - a.word.length); // "hot dog" is read before "dog", "teddy bear" before "bear"

/** The kinds of thing `text` names, of those the model knows: "the dogs and the red car" is dog and car. `left` is the text
 *  in small letters with each of them read out of it: " the . and the red . ". */
export function namesIn(text: string): { names: string[]; left: string } {
  let left = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  const names = new Set<string>();
  for (const { name, word } of WORDS) {
    if (!left.includes(` ${word} `)) continue;
    names.add(name);
    left = left.replaceAll(` ${word} `, " . "); // read: "dog" isn't found again inside "hot dog"
  }
  for (const [group, kinds] of GROUPS) {
    if (!group.test(left)) continue;
    kinds.forEach((kind) => names.add(kind));
    left = left.replace(group, ".");
  }
  return { names: [...names], left };
}
export const namedIn = (text: string) => namesIn(text).names;
