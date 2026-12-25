// The two models that see, and the files each is made of. Both are Apache-2.0 and run on the CPU, so they work where
// there is no WebGPU and never share Qwen3's graphics chip. Measured in Chrome on the dev PC (8 cores):
//
// SmolVLM2-256M-Video-Instruct (Hugging Face, ~210 MB) answers questions about a picture in words: ready in 1.5 s, first
// word after 1.6 s, then about 12 a second; half as fast with a browser and a dev server busy beside it. On WebGPU it
// wrote gibberish there. The 8-bit image encoder is 30 MB more than the 4-bit one and reads a picture in half the time,
// with the same answers.
//
// RF-DETR-Seg Nano (Roboflow, 62 MB) finds 80 kinds of everyday thing and outlines each: ready in 1.3 s, a picture a
// second. The 8-bit build is half the size and doesn't run on this runtime (no ConvInteger).
//
// Keep both in step with scripts/fetch-models.mjs and the commits in shared/model-store.ts.
export const EYES = {
  repo: "HuggingFaceTB/SmolVLM2-256M-Video-Instruct",
  weights: ["onnx/embed_tokens_int8.onnx", "onnx/vision_encoder_uint8.onnx", "onnx/decoder_model_merged_q4.onnx"],
  /** Small, and asked for one by one as it loads: kept with the weights, so that it loads with no network too. */
  settings: ["config.json", "generation_config.json", "preprocessor_config.json", "processor_config.json", "tokenizer.json", "tokenizer_config.json"],
};
export const FINDER = { repo: "Younicorn/rf-detr-seg-nano-ONNX", weights: ["onnx/model_fp16.onnx"] };

/** A picture as the models take it: its pixels, red, green, blue and opacity in turn. */
export type Frame = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };
