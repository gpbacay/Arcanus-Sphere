// Smart Turn v3.2 (pipecat-ai, BSD-2): from the sound alone, whether the speaker has finished or only paused
// mid-thought ("what time is it in … Tokyo"). A Whisper tiny encoder with a one-number head, asked once a pause starts.
// On the GPU, because the CPU is where everything else runs: measured in Chrome on Gianne's laptop (Intel UHD), 8 s of
// audio took ~70 ms on an idle GPU (110 to 340 ms in the app, features included, beside the other models) against
// ~250 ms on one idle WASM thread (2 or 4 threads: no faster), and 0.9 to 1.1 s on that thread while Moonshine and
// SmolLM2 were working, too late for the pause it was asked about. So no WebGPU, no
// Smart Turn: the pause decides by its length, as before. The GPU build (fp32, 32 MB) is the one WebGPU runs: the
// int8 CPU build fails there. Its own worker, so Silero keeps scoring frames and Moonshine keeps writing meanwhile.
// ponytail: GPU only. A CPU fallback would pay off on a fast desktop CPU; add it behind a measured warm-up time.
import * as ort from "onnxruntime-web/webgpu";
import { fetchOut } from "@/shared/net";
import { MODELS_PATH, ORT_PATH } from "@/shared/served";
import { features, FRAMES, MELS, SAMPLES } from "./turn";

ort.env.wasm.wasmPaths = ORT_PATH;
ort.env.wasm.numThreads = 1;

const REPO = "pipecat-ai/smart-turn-v3";
const FILE = "smart-turn-v3.2-gpu.onnx";
const REMOTE = `https://huggingface.co/${REPO}/resolve/f766f81d3cfdf7737ac64aad813d91bbfd56bf93/${FILE}`; // pinned: v3.2
const post = (message: unknown) => self.postMessage(message);

async function judge(session: ort.InferenceSession, clip: Float32Array) {
  const input = features(clip);
  const out = await session.run({ input_features: new ort.Tensor("float32", input, [1, MELS, FRAMES]) });
  return (out.logits.data as Float32Array)[0];
}

/** The model, from this worker's Cache Storage after the first time (so it works offline), else from Arcanus's own
 *  server when `npm run models` put it there, else from Hugging Face. */
async function model() {
  const cache = await caches.open("smart-turn-v3.2");
  let response = await cache.match(REMOTE);
  if (!response) {
    response = await fetch(`${MODELS_PATH}${REPO}/${FILE}`).catch(() => undefined);
    if (!response?.ok) response = await fetchOut(REMOTE);
    if (!response.ok) throw new Error(`The turn detector didn't load (HTTP ${response.status}).`);
    await cache.put(REMOTE, response.clone());
  }
  return new Uint8Array(await response.arrayBuffer());
}

let loading: Promise<ort.InferenceSession> | null = null;
function load() {
  loading ??= (async () => {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    if (!(await gpu?.requestAdapter())) throw new Error("No WebGPU here: turns end by the pause alone.");
    const session = await ort.InferenceSession.create(await model(), { executionProviders: ["webgpu"] });
    // The first run compiles the GPU's shaders (2 to 12 s measured): do it now, not on the first thing said.
    const warm = Float32Array.from({ length: SAMPLES }, (_, i) => 0.1 * Math.sin(i / 7)); // 8 s: every loop warmed
    for (let i = 0; i < 2; i++) await judge(session, warm);
    return session;
  })();
  loading.catch(() => (loading = null));
  return loading;
}

let queue: Promise<unknown> = Promise.resolve();
let latest = 0; // only the newest question is worth answering: an older pause has already ended or been talked over

self.onmessage = ({ data }: MessageEvent<{ type: string; sid?: number; id?: number; samples?: Float32Array }>) => {
  if (data.type === "load") {
    queue = queue.then(() => load()).then(() => post({ type: "ready" }), (e: unknown) => post({ type: "error", message: e instanceof Error ? e.message : String(e) }));
  } else if (data.type === "judge" && data.samples) {
    const { sid, id = 0, samples } = data;
    latest = id;
    queue = queue.then(async () => {
      if (id !== latest) return;
      const began = performance.now();
      try {
        post({ type: "p", sid, id, p: await judge(await load(), samples), ms: Math.round(performance.now() - began) });
      } catch {
        post({ type: "p", sid, id, p: -1 }); // no verdict: the pause decides by its length, as before
      }
    });
  }
};
