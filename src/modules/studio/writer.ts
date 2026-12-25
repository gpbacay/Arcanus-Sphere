// A thing the library hasn't: a language model writes it as a short list of solids, one a line, and those lines are held
// to what the kernel can build (shape.ts). Lines and not JSON: they are fewer tokens, and one cut short loses only itself.
// Pure; studio.check.ts reads a few in Node.
import { partsOf, type Part } from "./shape.ts";

const RULES = `You model objects from simple solids for CAD. Write only lines of solids, no other text.
Units are millimetres, at the object's real size. x is right, y is away from the viewer (the front faces -y), z is up. The object stands on z = 0, centred on x = 0, y = 0.
One solid a line:
box WIDTH DEPTH HEIGHT
rod DIAMETER DIAMETER_AT_TOP HEIGHT
ball WIDTH DEPTH HEIGHT
ring DIAMETER THICKNESS
wedge WIDTH DEPTH HEIGHT
pipe DIAMETER path x,y,z x,y,z x,y,z
slab HEIGHT outline x,y x,y x,y
lathe outline r,z r,z r,z
text LETTER_HEIGHT THICKNESS "WORDS"
After it, any of: at X Y Z (the middle of its foot), turn X Y Z (degrees), color #rrggbb, look matte|gloss|metal|glass, round R, cut (it is taken away from what is above it).
Use 6 to 40 solids. Parts must touch or overlap, so it is one object. Give each part its real colour. Put the parts that make it recognisable first.`;
const STOOL = `rod 340 340 30 at 0 0 430 color #b9865a
rod 34 26 430 at -110 -110 0 color #8a5a3a
rod 34 26 430 at 110 -110 0 color #8a5a3a
rod 34 26 430 at -110 110 0 color #8a5a3a
rod 34 26 430 at 110 110 0 color #8a5a3a
ring 250 18 at 0 0 150 color #aab2bd look metal`;
const LIGHTHOUSE = `rod 9000 9000 800 color #8d949d
rod 6000 4000 16000 at 0 0 800 color #f4f4f1
rod 5200 4900 2600 at 0 0 5000 color #d9432f
rod 4700 4400 2600 at 0 0 10500 color #d9432f
rod 5200 5200 400 at 0 0 16800 color #4a5058
rod 3000 3000 2400 at 0 0 17200 color #a9d6e6 look glass
rod 3600 0 1800 at 0 0 19600 color #d9432f
box 1200 600 2200 at 0 -2900 800 color #8a5a3a`;

export const modelTurns = (what: string): { role: "system" | "user" | "assistant"; content: string }[] => [
  { role: "system", content: RULES },
  { role: "user", content: "a round stool with a metal foot ring" },
  { role: "assistant", content: STOOL },
  { role: "user", content: "a lighthouse" },
  { role: "assistant", content: LIGHTHOUSE },
  { role: "user", content: what },
];

const COUNT: Record<string, number> = { box: 3, rod: 3, ball: 3, ring: 2, wedge: 3, pipe: 1, slab: 1, lathe: 0, text: 2 };
const NUMBER = /^-?\d*\.?\d+$/;

/** The solids in what a model wrote. Lines that aren't one are passed over. */
export function readParts(text: string): Part[] {
  const read = text.split("\n").map((raw): unknown => {
    const words = /"([^"]+)"/.exec(raw)?.[1];
    const word = raw.replace(/"[^"]*"/g, " ").replace(/^[\s\-*•\d.)]*(?=[a-z])/i, "").toLowerCase().split(/[\s;]+/).filter(Boolean);
    const kind = word.shift() ?? "";
    if (!(kind in COUNT)) return null;
    const next = (n: number) => {
      const got: number[] = [];
      while (got.length < n && NUMBER.test(word[0] ?? "")) got.push(Number(word.shift()));
      return got;
    };
    const points = () => {
      const got: number[][] = [];
      while (/^-?[\d.]+(?:,-?[\d.]+)+$/.test(word[0] ?? "")) got.push(word.shift()!.split(",").map(Number));
      return got;
    };
    const part: Record<string, unknown> = { kind, size: next(COUNT[kind]) };
    if (words) part.text = words;
    while (word.length) {
      const key = word.shift()!;
      if (key === "at" || key === "turn") part[key] = [...next(3), 0, 0, 0].slice(0, 3);
      else if (key === "color" || key === "colour") part.color = word.shift();
      else if (key === "look") part.look = word.shift();
      else if (key === "round") part.round = next(1)[0];
      else if (key === "cut") part.op = "cut";
      else if (key === "path") part.path = points().filter((p) => p.length === 3);
      else if (key === "outline") part.outline = [points().filter((p) => p.length === 2)];
    }
    return part;
  });
  return partsOf(read);
}

/** Whether a model wrote a thing of its own, not one of the examples back, or a line or two. */
export function isOwn(parts: Part[], what: string): boolean {
  const same = (example: string) => {
    const lines = new Set(readParts(example).map((p) => JSON.stringify(p)));
    return parts.filter((p) => lines.has(JSON.stringify(p))).length > parts.length * 0.6;
  };
  return parts.filter((p) => p.op !== "cut").length >= 2 && !(same(STOOL) && !/stool/i.test(what)) && !(same(LIGHTHOUSE) && !/lighthouse/i.test(what));
}
