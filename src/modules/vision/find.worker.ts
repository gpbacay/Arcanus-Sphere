// RF-DETR-Seg Nano (models.ts), off the main thread: a picture in, the things it knows in it out, each with its outline.
import * as ort from "onnxruntime-web/wasm";
import { modelFile } from "@/shared/model-store";
import { ORT_PATH } from "@/shared/served";
import { FINDER, type Frame } from "./models";
import { readThings } from "./objects";

ort.env.wasm.wasmPaths = ORT_PATH;
ort.env.wasm.numThreads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 2)); // more made it no faster

const SIDE = 312; // the picture, squeezed to this square, is what it was trained to read
const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];
const post = (message: unknown) => self.postMessage(message);

let loading: Promise<ort.InferenceSession> | null = null;
function load() {
  loading ??= (async () => {
    const bytes = await modelFile(FINDER.repo, FINDER.weights[0], (loaded, total) => post({ type: "progress", loaded, total, downloading: true }));
    post({ type: "progress", loaded: 1, total: 1 });
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], logSeverityLevel: 3 });
    post({ type: "ready", device: "wasm" });
    return session;
  })();
  loading.catch((err: unknown) => {
    loading = null;
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  });
  return loading;
}

/** The picture as the model takes it: a square, one colour after another, each about 0. */
function pixels({ data, width, height }: Frame) {
  const whole = new OffscreenCanvas(width, height);
  whole.getContext("2d")!.putImageData(new ImageData(data, width, height), 0, 0);
  const square = new OffscreenCanvas(SIDE, SIDE).getContext("2d", { willReadFrequently: true })!;
  square.imageSmoothingQuality = "high";
  square.drawImage(whole, 0, 0, SIDE, SIDE);
  const from = square.getImageData(0, 0, SIDE, SIDE).data;
  const to = new Float32Array(3 * SIDE * SIDE);
  for (let i = 0; i < SIDE * SIDE; i++) for (let c = 0; c < 3; c++) to[c * SIDE * SIDE + i] = (from[i * 4 + c] / 255 - MEAN[c]) / SPREAD[c];
  return new ort.Tensor("float32", to, [1, 3, SIDE, SIDE]);
}

let queue: Promise<unknown> = Promise.resolve(); // a session runs one picture at a time

self.onmessage = ({ data }: MessageEvent<{ type: string; id: number; frame: Frame }>) => {
  if (data.type === "load") void load();
  else if (data.type === "ask")
    queue = queue.then(async () => {
      try {
        const session = await load();
        const started = performance.now();
        const { logits, pred_boxes, pred_masks } = await session.run({ pixel_values: pixels(data.frame) });
        const [, queries, kinds] = logits.dims;
        const [mh, mw] = pred_masks.dims.slice(-2);
        const things = readThings({ boxes: pred_boxes.data as Float32Array, logits: logits.data as Float32Array, masks: pred_masks.data as Float32Array, queries, kinds, mw, mh });
        post({ type: "done", id: data.id, things, ms: performance.now() - started });
      } catch (err) {
        post({ type: "error", id: data.id, message: err instanceof Error ? err.message : String(err) });
      }
    });
};
