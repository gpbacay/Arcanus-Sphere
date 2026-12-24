"use client";

// Optional: a cloud model of your own writes the replies instead of SmolLM2. Off unless chosen in Settings.
// Your key is kept in this browser (per account) and sent only to the provider you chose, straight from this page:
// no server of Arcanus's sees it. Everything else (routing, skills, memory, the voice) stays on this device, and when
// the cloud can't answer (offline, a bad key, a limit) SmolLM2 writes the reply as before (client.ts).
// - Anthropic: Claude, through the official SDK, loaded only when it is used.
// - OpenAI-compatible: ChatGPT, and any service speaking the same Chat Completions API (Gemini, OpenRouter, Groq,
//   Ollama on this computer), by its base URL.
import { scopedKey } from "@/modules/account";
import { isLocal, online } from "@/shared/net";
import { Store } from "@/shared/store";
import type { Turn, Written } from "./client";

export type Provider = "off" | "anthropic" | "openai";
export type Cloud = { provider: Provider; model: string; key: string; base: string };
const OFF: Cloud = { provider: "off", model: "", key: "", base: "" };

export const CLAUDE_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"];
export const OPENAI_BASES = [
  { label: "OpenAI (ChatGPT)", url: "https://api.openai.com/v1" },
  { label: "Google Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai" },
  { label: "OpenRouter", url: "https://openrouter.ai/api/v1" },
  { label: "Groq", url: "https://api.groq.com/openai/v1" },
  { label: "Ollama on this computer", url: "http://localhost:11434/v1" },
];

const KEY = () => scopedKey("cloud_model_v1");

/** The cloud model chosen in Settings, or provider "off". */
export function cloudSettings(): Cloud {
  try {
    return { ...OFF, ...(JSON.parse(localStorage.getItem(KEY()) ?? "{}") as Partial<Cloud>) };
  } catch {
    return OFF; // storage blocked, or no browser yet
  }
}

/** Told of every save, so what names the writer (the composer, the status bar, Settings) shows a change at once: useStore(cloudSaved, cloudModel). */
export const cloudSaved = new Store({ times: 0 });

export function saveCloud(c: Cloud) {
  if (c.provider === "off") localStorage.removeItem(KEY()); // the key goes with it
  else localStorage.setItem(KEY(), JSON.stringify({ ...c, model: c.model.trim(), key: c.key.trim(), base: c.base.trim() }));
  cloudSaved.set({ times: cloudSaved.state.times + 1 });
}

/** A cloud model is chosen, has what it needs (a key for Claude, a base URL for the rest: Ollama takes no key) and can be
 *  reached: offline, the model on this device writes at once, unless yours runs on this computer or its network. */
export function cloudOn(c = cloudSettings()) {
  return c.provider !== "off" && Boolean(c.model) && (c.provider === "anthropic" ? Boolean(c.key) && online() : Boolean(c.base) && (online() || isLocal(c.base)));
}

/** The cloud model that writes the replies, or "" when the one on this device does. */
export const cloudModel = () => (cloudOn() ? cloudSettings().model : "");

/** Server-side fallback when Claude declines: these models take `fallbacks: "default"` (Haiku has none). */
const FALLBACK = /^claude-(?:opus-5|sonnet-5-5|fable-5)/;
/** Models that take `output_config.effort`. */
const EFFORT = /^claude-(?:opus|sonnet|haiku|fable|mythos)-5/;

/** The model's system text, and the conversation as user and assistant turns, starting with the user. */
function split(turns: Turn[]) {
  const system = turns.filter((t) => t.role === "system").map((t) => t.content).join("\n\n");
  const talk = turns.filter((t): t is Turn & { role: "user" | "assistant" } => t.role !== "system");
  while (talk[0]?.role === "assistant") talk.shift();
  return { system, talk };
}

/**
 * Write a reply with the cloud model, streaming each piece to `onToken`. `short`: a spoken reply, so the model thinks
 * least and answers fast. Throws when the provider can't answer; `signal` stops it, keeping what was written.
 */
export async function cloudWrite(turns: Turn[], onToken: (text: string) => void, opts: { signal: AbortSignal; short?: boolean }): Promise<Written> {
  const c = cloudSettings();
  const began = performance.now();
  let first = 0;
  let text = "";
  const take = (piece: string) => {
    if (!piece) return;
    first ||= performance.now();
    text += piece;
    onToken(piece);
  };
  const { system, talk } = split(turns);
  try {
    if (c.provider === "anthropic") {
      const { default: Anthropic } = await import("@anthropic-ai/sdk");
      // Your own key, in your own browser, sent only to Anthropic: what the SDK's browser switch is for.
      const client = new Anthropic({ apiKey: c.key, dangerouslyAllowBrowser: true });
      const stream = client.beta.messages.stream(
        {
          model: c.model,
          max_tokens: 64000,
          ...(system ? { system } : {}),
          messages: talk.map((t) => ({ role: t.role, content: t.content })),
          ...(opts.short && EFFORT.test(c.model) ? { output_config: { effort: "low" as const } } : {}),
          ...(FALLBACK.test(c.model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        },
        { signal: opts.signal },
      );
      stream.on("text", take);
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal" && !text) throw new Error("Claude declined to answer that.");
    } else {
      const base = c.base.replace(/\/+$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        signal: opts.signal,
        headers: { "Content-Type": "application/json", ...(c.key ? { Authorization: `Bearer ${c.key}` } : {}) },
        body: JSON.stringify({ model: c.model, messages: [...(system ? [{ role: "system", content: system }] : []), ...talk], stream: true }),
      });
      if (!res.ok || !res.body) throw new Error(`${new URL(base).host} answered HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const data = line.replace(/^data:\s*/, "").trim();
          if (!line.startsWith("data:") || !data || data === "[DONE]") continue;
          try {
            take((JSON.parse(data) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta?.content ?? "");
          } catch {
            /* a keep-alive or a partial line: skip it */
          }
        }
      }
    }
  } catch (err) {
    if (!opts.signal.aborted) throw err; // stopped: what was written stands, as with SmolLM2
  }
  const ms = performance.now() - began;
  const tokens = Math.round(text.length / 4); // ponytail: estimated, the providers count differently
  return { text, tokens, firstMs: (first || performance.now()) - began, perSecond: tokens / Math.max(0.001, ms / 1000), cloud: c.model };
}
