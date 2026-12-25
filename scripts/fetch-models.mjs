// Downloads Arcanus's models from Hugging Face into public/models, so the app serves them itself: a first visit then
// loads them from this server (at once on localhost) and needs no outside service. Without this step Arcanus still
// works; each browser downloads the models from Hugging Face on its first visit instead. Run: npm run models
// Also what `npm run eval` reads SmolLM2 from. The folder is git-ignored (~1.1 GB). Safe to run again: finished files are skipped.
import { spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

// [repo, revision, files]. Keep in step with llm.worker.ts, listen.worker.ts, turn.worker.ts, tts.worker.ts and vision's models.ts.
const MODELS = [
  ["HuggingFaceTB/SmolLM2-135M-Instruct", "main", ["config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_q4.onnx"]],
  ["onnx-community/moonshine-tiny-ONNX", "main", ["config.json", "generation_config.json", "preprocessor_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/encoder_model.onnx", "onnx/decoder_model_merged_quantized.onnx"]],
  ["sahilmahendrakar/Paradee-8M-v1.2", "v1.2", ["config.json", "onnx/paradee_int8.onnx"]],
  ["pipecat-ai/smart-turn-v3", "f766f81d3cfdf7737ac64aad813d91bbfd56bf93", ["smart-turn-v3.2-gpu.onnx"]], // 32 MB, WebGPU
  ["HuggingFaceTB/SmolVLM2-256M-Video-Instruct", "9cda5c165b28c68a52e9bb542d2b89f0f6963709", ["config.json", "generation_config.json", "preprocessor_config.json", "processor_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/embed_tokens_int8.onnx", "onnx/vision_encoder_uint8.onnx", "onnx/decoder_model_merged_q4.onnx"]], // 210 MB, what looks at pictures
  ["Younicorn/rf-detr-seg-nano-ONNX", "ca884e906b9efdcad02547547202cdad3dd50af7", ["config.json", "preprocessor_config.json", "onnx/model_fp16.onnx"]], // 62 MB, what finds and outlines the things in them
];
// The larger SmolLM2 (Settings, "Language model"): `npm run models -- --large` fetches it as well (~390 MB more).
const LARGE = ["HuggingFaceTB/SmolLM2-360M-Instruct", "main", MODELS[0][2]]; // SmolLM2-135M's file list
// Qwen3-0.6B, the default wherever there is WebGPU (~570 MB; q4f16 is the GPU build). Once downloaded,
// scripts/last-logit.py makes it score the last position only (needs Python and `pip install onnx`): first words come
// seconds sooner. Without it the model still works, from Hugging Face's file as it is.
const QWEN = ["onnx-community/Qwen3-0.6B-ONNX", "main", ["config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_q4f16.onnx"]];
MODELS.unshift(QWEN);
const wanted = [...MODELS, ...(process.argv.includes("--large") ? [LARGE] : [])];
const dest = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "models");

let failed = 0;
for (const [name, revision, list] of wanted) {
  for (const file of list) {
    const path = join(dest, name, file);
    if (existsSync(path)) continue;
    const url = `https://huggingface.co/${name}/resolve/${revision}/${file}`;
    try {
      const res = await fetch(url);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      mkdirSync(dirname(path), { recursive: true });
      // Written beside it and renamed when whole, so a download cut short is never taken for the file.
      await pipeline(Readable.fromWeb(res.body), createWriteStream(`${path}.part`));
      renameSync(`${path}.part`, path);
      console.log(`[models] ${name}/${file} · ${(statSync(path).size / 1e6).toFixed(1)} MB`);
    } catch (err) {
      failed++;
      console.warn(`[models] ${name}/${file} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
}
// Qwen3, made to score the last position only and copied with its weights apart (onnx-ext/: half the memory and the
// boot time in the browser), by scripts/last-logit.py. Also for a model fetched before that copy existed.
const qwen = join(dest, QWEN[0], "onnx", "model_q4f16.onnx");
if (existsSync(qwen) && !existsSync(join(dest, QWEN[0], "onnx-ext", "model_q4f16.onnx")) && spawnSync("python", [join(dirname(fileURLToPath(import.meta.url)), "last-logit.py"), qwen], { stdio: "inherit" }).status !== 0)
  console.warn("[models] Qwen3 kept as downloaded: Python with onnx (pip install onnx) makes it start faster, in half the memory, and write its first words sooner.");
console.log(failed ? `[models] ${failed} files failed. Run it again to retry them.` : "[models] Everything is in public/models.");
process.exit(failed ? 1 : 0);
