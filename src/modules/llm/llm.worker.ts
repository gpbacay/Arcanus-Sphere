// The language model (Hugging Face, Apache-2.0) on ONNX Runtime Web, off the main thread so the sphere keeps its
// frame rate. Text only. SmolLM2-Instruct q4 on the CPU: 135M (~180 MB), or 360M (~390 MB); or Qwen3-0.6B q4f16 on
// the GPU (~570 MB), chosen in Settings. client.ts names the one to load as this worker's name. q4, not int8: int8
// wrote at about half the speed. Qwen3 runs only on WebGPU: on the CPU it is too slow to talk to.
import {
  AutoModelForCausalLM,
  AutoTokenizer,
  env,
  InterruptableStoppingCriteria,
  TextStreamer,
  type PreTrainedModel,
  type PreTrainedTokenizer,
  type Tensor,
} from "@huggingface/transformers";
import { keepWeights } from "@/shared/model-store";
import { offlineMode } from "@/shared/net";
import { MODELS_PATH, ORT_PATH } from "@/shared/served";
import { crop, earlier, onCpu, ReplyPenalty, shared, type Past } from "./kv";

const post = (message: unknown) => self.postMessage(message);
const stopping = new InterruptableStoppingCriteria();

// The last prompt and reply, and the model's KV cache for them. The next prompt starts the same way (the system
// prompt, then the conversation so far), so the model reads only from where it differs: the first word comes sooner.
let memory: { ids: BigInt64Array; past: Past } | null = null;
const MIN_REUSE = 16; // tokens; under this, cropping costs about what it saves

let loading: Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }> | null = null;

function load() {
  loading ??= (async () => {
    const cores = navigator.hardwareConcurrency || 2;
    // This worker loads and runs the model on several threads at once. Two cores stay out of that pool: one for the
    // sphere's render loop, one for the voice worker, so those keep going while the weights come in.
    // The runtime and, when `npm run models` fetched them, the model files come from Arcanus's own server.
    const onnx = env.backends.onnx as { wasm?: { numThreads?: number; wasmPaths?: string } };
    if (onnx.wasm) onnx.wasm.wasmPaths = ORT_PATH;
    env.allowLocalModels = true;
    env.allowRemoteModels = !offlineMode(); // what this device keeps is read all the same
    env.localModelPath = MODELS_PATH;
    const name = self.name || "HuggingFaceTB/SmolLM2-135M-Instruct";
    const gpu = name.includes("Qwen3");
    // On WebGPU the CPU threads sit idle: one, so SmolLM2 (writing meanwhile) and the voice keep the cores.
    if (onnx.wasm) onnx.wasm.numThreads = gpu ? 1 : Math.max(1, Math.min(4, cores - 2));
    const device = gpu ? ("webgpu" as const) : ("wasm" as const);
    if (gpu && !(await (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu?.requestAdapter()))
      throw new Error("No WebGPU here, which Qwen3 needs: choose SmolLM2 in Settings.");
    const files = new Map<string, { loaded: number; total: number }>();
    let downloading = false; // or reading what is already on this device: the chat says which
    const progress_callback = (p: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file) return;
      files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 });
      let loaded = 0, total = 0;
      for (const f of files.values()) {
        loaded += f.loaded;
        total += f.total;
      }
      post({ type: "progress", loaded, total, downloading });
    };
    const tokenizer = await AutoTokenizer.from_pretrained(name, { progress_callback });
    const options = { device, dtype: gpu ? ("q4f16" as const) : ("q4" as const), progress_callback };
    // Qwen3's weights in a file of their own (onnx-ext/, made by `npm run models`): the runtime sends them to the GPU
    // without first copying all 570 MB into its WebAssembly memory, which never shrinks. Half the memory (1.3 GB, not
    // 2.5) and half the load time. Hugging Face has no such copy: where it is missing, the single file loads as before.
    // The weights are put on this device first, once (shared/model-store): a copy already here is used as it is, so it
    // loads even when this server can't be reached.
    files.clear();
    downloading = true;
    const split = ["onnx-ext/model_q4f16.onnx", "onnx-ext/model_q4f16.onnx_data"];
    const weights = await keepWeights(env, name, gpu ? [split, ["onnx/model_q4f16.onnx"]] : [["onnx/model_q4.onnx"]], (loaded, total) =>
      progress_callback({ status: "progress", file: "weights", loaded, total }),
    );
    files.clear();
    downloading = false;
    const whole = () => AutoModelForCausalLM.from_pretrained(name, options);
    const apart = () => AutoModelForCausalLM.from_pretrained(name, { ...options, subfolder: "onnx-ext", use_external_data_format: true });
    // With no store to ask (null), the old way: try the split copy, then the single file.
    const model = !gpu ? await whole() : !weights ? await apart().catch(whole) : weights[0] === split[0] ? await apart() : await whole();
    // Between two tokens, let messages in. The writing loop only ever awaits finished work, so without this a "stop" sat
    // unread until the reply was complete: an interrupted reply went on for up to 9 s in silence, and the next waited for it.
    const forward = model.forward.bind(model);
    model.forward = async (inputs) => {
      await new Promise((resolve) => setTimeout(resolve));
      return forward(inputs);
    };
    // Warms the runtime now, not on the first reply. On WebGPU this compiles the shaders: about a minute for Qwen3 on
    // the dev laptop's Intel iGPU, at every start. Replies after it: first word in 1-5 s, about 6 tok/s.
    await model.generate({ ...tokenizer("Hi"), max_new_tokens: 1 });
    post({ type: "ready", device });
    return { tokenizer, model };
  })();
  loading.catch((err: unknown) => {
    loading = null;
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  });
  return loading;
}

type Turn = { role: "system" | "user" | "assistant"; content: string };

/** `prefix`: the reply starts with these words already written, and the model only finishes it (the boot greeting
 *  starts "Good morning, I'm Arcanus", so a small model can't forget its own name). Not part of the returned text. */
// Qwen3's reasoning: at most this many tokens, then the answer is forced (see generate). ~100 s at 6 tok/s.
const THINK_TOKENS = 640;
const ANSWER_AFTER_THINKING = 160;

/** `reason`: Qwen3 thinks first (its <think> block, never sent on) and then answers, for a riddle or a word problem.
 *  Sampled as Qwen advises (greedy loops in thinking) and without ReplyPenalty (which would punish the repeated
 *  letters and digits a count is made of). SmolLM2 has no thinking mode: it answers as always. */
async function generate(id: number, turns: Turn[], maxNewTokens?: number, sample?: boolean, prefix?: string, reason?: boolean) {
  const { tokenizer, model } = await load();
  const thinks = Boolean(reason) && !prefix && self.name.includes("Qwen3");
  // enable_thinking: Qwen3 otherwise writes a hidden <think> block before every answer. SmolLM2's template ignores it.
  const chat = { add_generation_prompt: true, enable_thinking: thinks } as never;
  const inputs = (
    prefix
      ? tokenizer(tokenizer.apply_chat_template(turns, { ...(chat as object), tokenize: false }) + prefix, { add_special_tokens: false })
      : tokenizer.apply_chat_template(turns, { ...(chat as object), return_dict: true })
  ) as Record<string, Tensor>;
  let tokens = 0;
  let firstAt = 0;
  const started = performance.now();
  // What is written so far, while thinking: nothing is sent until </think>, then only what follows it.
  let raw = "";
  let sent = 0;
  const send = (text: string) => {
    if (!thinks) return post({ type: "token", id, text });
    raw += text;
    const end = raw.indexOf("</think>");
    if (end < 0) return;
    const from = Math.max(sent, end + 8 + raw.slice(end + 8).match(/^\s*/)![0].length);
    if (from < raw.length) post({ type: "token", id, text: raw.slice(from) });
    sent = raw.length;
  };
  const streamer = new TextStreamer(tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: send,
    token_callback_function: () => {
      if (!tokens++) firstAt = performance.now();
    },
  });
  stopping.reset();
  const ids = inputs.input_ids.data as BigInt64Array;
  const reuse = memory ? shared(memory.ids, ids) : 0;
  const past = memory && reuse >= MIN_REUSE ? crop(memory.past, reuse) : undefined;
  memory = null;
  const output = (await model.generate({
    ...inputs,
    past_key_values: past,
    return_dict_in_generate: true,
    max_new_tokens: thinks ? THINK_TOKENS : maxNewTokens || 384,
    do_sample: Boolean(sample) || thinks,
    // ponytail: sampling is only for the boot greeting and for thinking. Chat stays greedy, so retries stay cacheable.
    ...(thinks ? { temperature: 0.6, top_p: 0.95, top_k: 20 } : sample ? { temperature: 0.5, top_k: 20 } : {}),
    logits_processor: thinks ? [] : [new ReplyPenalty(1.15, ids.length, earlier(turns, (text) => tokenizer.encode(text, { add_special_tokens: false })))],
    streamer,
    stopping_criteria: stopping,
    // The generation options (one stopping criterion, the cache) are real but missing from the types.
  } as never)) as { sequences: Tensor; past_key_values: Past };
  const { sequences } = output;
  const kept = await onCpu(output.past_key_values);
  const cached = Object.values(kept)[0]?.dims.at(-2) ?? 0;
  memory = { ids: (sequences.data as BigInt64Array).slice(0, cached), past: kept };
  const prompted = inputs.input_ids.dims.at(-1)!;
  let [text] = tokenizer.batch_decode(sequences.slice(null, [prompted, sequences.dims.at(-1)!]), { skip_special_tokens: true });
  if (thinks) {
    const closed = text.includes("</think>");
    // Thinking ran out of tokens before it ended (or looped): close it for the model and let it answer from what it has.
    if (!closed && !stopping.interrupted) {
      const forced = tokenizer(tokenizer.apply_chat_template(turns, { ...(chat as object), tokenize: false }) + `${text.trimEnd()}\n</think>\n\n`, { add_special_tokens: false }) as Record<string, Tensor>;
      const out = (await model.generate({
        ...forced,
        max_new_tokens: ANSWER_AFTER_THINKING,
        do_sample: false,
        streamer: new TextStreamer(tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: (piece: string) => post({ type: "token", id, text: piece }) }),
        stopping_criteria: stopping,
      } as never)) as Tensor;
      [text] = tokenizer.batch_decode(out.slice(null, [forced.input_ids.dims.at(-1)!, out.dims.at(-1)!]), { skip_special_tokens: true });
    } else text = closed ? text.slice(text.indexOf("</think>") + 8) : "";
  }
  // Speed after the first token; the wait before it (reading the prompt) is reported on its own.
  const after = (performance.now() - firstAt) / 1000;
  post({
    type: "done",
    id,
    text: text.trim(),
    tokens,
    firstMs: (firstAt || performance.now()) - started,
    reused: past ? reuse : 0,
    prompted,
    perSecond: tokens > 1 ? (tokens - 1) / Math.max(after, 0.001) : 0,
  });
}

self.onmessage = ({ data }: MessageEvent) => {
  if (data.type === "load") void load();
  else if (data.type === "stop") stopping.interrupt();
  else if (data.type === "generate")
    generate(data.id, data.turns, data.maxNewTokens, data.sample, data.prefix, data.reason).catch((err: unknown) =>
      post({ type: "error", id: data.id, message: err instanceof Error ? err.message : String(err) })
    );
};
