// SmolVLM2 (models.ts), off the main thread: pictures and a question in, words out as they are written.
import {
  AutoModelForVision2Seq,
  AutoProcessor,
  env,
  InterruptableStoppingCriteria,
  RawImage,
  TextStreamer,
  type PreTrainedModel,
  type Processor,
  type Tensor,
} from "@huggingface/transformers";
import { keepSmall, keepWeights } from "@/shared/model-store";
import { offlineMode } from "@/shared/net";
import { MODELS_PATH, ORT_PATH } from "@/shared/served";
import { EYES, type Frame } from "./models";

const WHOLE = 512; // pixels a side: the one square the model looks at
const CLOSE = 1024; // cut into two or four such squares, and the whole: for reading small words, at three to five times the wait
const LONG = 1.45; // width to height, or the other way: from here on two squares do. Left alone it is stretched over four
const post = (message: unknown) => self.postMessage(message);
const stopping = new InterruptableStoppingCriteria();

let loading: Promise<{ processor: Processor; model: PreTrainedModel }> | null = null;

function load() {
  loading ??= (async () => {
    const onnx = env.backends.onnx as { wasm?: { numThreads?: number; wasmPaths?: string } };
    if (onnx.wasm) {
      onnx.wasm.wasmPaths = ORT_PATH;
      onnx.wasm.numThreads = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 2)); // two cores stay for the sphere and the voice
    }
    env.allowLocalModels = true;
    env.allowRemoteModels = !offlineMode(); // what this device keeps is read all the same
    env.localModelPath = MODELS_PATH;
    await keepSmall(EYES.repo, EYES.settings);
    await keepWeights(env, EYES.repo, [EYES.weights], (loaded, total) => post({ type: "progress", loaded, total, downloading: true }));
    post({ type: "progress", loaded: 1, total: 1 }); // here: what is left is reading it into memory
    const [processor, model] = await Promise.all([
      AutoProcessor.from_pretrained(EYES.repo),
      AutoModelForVision2Seq.from_pretrained(EYES.repo, { device: "wasm", dtype: { embed_tokens: "int8", vision_encoder: "uint8", decoder_model_merged: "q4" } }),
    ]);
    // Between two words, let messages in, or a "stop" is unread until the answer is complete (as in llm.worker.ts).
    const forward = model.forward.bind(model);
    model.forward = async (inputs) => {
      await new Promise((resolve) => setTimeout(resolve));
      return forward(inputs);
    };
    post({ type: "ready", device: "wasm" });
    return { processor, model };
  })();
  loading.catch((err: unknown) => {
    loading = null;
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  });
  return loading;
}

/** A picture as it is looked at closely. A 3:2 one squeezed into two squares is read as well as over four, in 60% of the time. */
async function closely(image: RawImage) {
  const ratio = image.width / image.height;
  return ratio >= LONG ? image.resize(CLOSE, WHOLE) : ratio <= 1 / LONG ? image.resize(WHOLE, CLOSE) : image;
}

type Ask = { id: number; frames: Frame[]; question: string; /** Look closely, for words. */ close?: boolean; most: number };

async function see({ id, frames, question, close, most }: Ask) {
  stopping.reset(); // here, not once the picture is ready: a "stop" that comes meanwhile is for this one
  const { processor, model } = await load();
  const turns = [{ role: "user", content: [...frames.map(() => ({ type: "image" })), { type: "text", text: question }] }];
  const prompt = processor.apply_chat_template(turns as never, { add_generation_prompt: true });
  const tokenizer = processor.tokenizer!;
  (processor.image_processor as unknown as { size: { longest_edge: number } }).size = { longest_edge: close ? CLOSE : WHOLE };
  const started = performance.now();
  const pictures = await Promise.all(frames.map((f) => new RawImage(f.data, f.width, f.height, 4)).map((image) => (close ? closely(image) : image)));
  const inputs = (await processor(prompt, pictures, { do_image_splitting: Boolean(close) })) as Record<string, Tensor>;
  let tokens = 0, firstAt = 0;
  const out = (await model.generate({
    ...inputs,
    max_new_tokens: most,
    do_sample: false,
    repetition_penalty: 1.1,
    stopping_criteria: stopping,
    streamer: new TextStreamer(tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (text: string) => post({ type: "token", id, text }),
      token_callback_function: () => {
        if (!tokens++) firstAt = performance.now();
      },
    }),
    // The stopping criterion and the streamer are real but missing from the types, as in llm.worker.ts.
  } as never)) as Tensor;
  const [text] = tokenizer.batch_decode(out.slice(null, [inputs.input_ids.dims.at(-1)!, out.dims.at(-1)!]), { skip_special_tokens: true });
  const after = (performance.now() - firstAt) / 1000;
  post({ type: "done", id, text: text.trim(), cut: tokens >= most, tokens, firstMs: (firstAt || performance.now()) - started, perSecond: tokens > 1 ? (tokens - 1) / Math.max(after, 0.001) : 0 });
}

self.onmessage = ({ data }: MessageEvent) => {
  if (data.type === "load") void load();
  else if (data.type === "stop") stopping.interrupt();
  else if (data.type === "ask") see(data).catch((err: unknown) => post({ type: "error", id: data.id, message: err instanceof Error ? err.message : String(err) }));
};
