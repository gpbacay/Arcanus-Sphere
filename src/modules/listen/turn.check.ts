// Run: node src/modules/listen/turn.check.ts   (Node 22.18+ strips the types)
// Smart Turn's input as turn.ts computes it (its own FFT, only the frames that reach the speech) must equal
// Transformers' WhisperFeatureExtractor over the whole 8 s window, which matched the reference Python
// (pipecat-ai/smart-turn's inference.py) to the same scores on real speech.
import assert from "node:assert/strict";
import { WhisperFeatureExtractor } from "@huggingface/transformers";
import { features, FRAMES, MELS, SAMPLES, window } from "./turn.ts";
import { RATE } from "./segment.ts";

const whisper = new WhisperFeatureExtractor({ feature_size: MELS, sampling_rate: RATE, hop_length: 160, n_fft: 400, n_samples: SAMPLES, nb_max_frames: FRAMES });

// Speech-like: a few harmonics, rising and falling in loudness, with a little noise. Seeded, so every run is the same.
let seed = 7;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.02;
const voice = (seconds: number) =>
  Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => {
    const t = i / RATE;
    return 0.3 * Math.sin(2 * Math.PI * 3 * t) ** 2 * (Math.sin(2 * Math.PI * 140 * t) + 0.5 * Math.sin(2 * Math.PI * 280 * t) + 0.25 * Math.sin(2 * Math.PI * 1100 * t)) + noise();
  });

for (const seconds of [0.4, 1.7, 5, 7.99, 8, 11]) {
  const clip = voice(seconds);
  const { input_features } = await whisper(window(clip).samples);
  const want = input_features.data as Float32Array;
  const got = features(clip);
  assert.equal(got.length, want.length);
  let worst = 0;
  for (let i = 0; i < got.length; i++) worst = Math.max(worst, Math.abs(got[i] - want[i]));
  assert.ok(worst < 1e-4, `${seconds} s: off Whisper's own features by ${worst}`);
}

// The window keeps the end of a long turn, and puts a short one at the end with the padding before it.
const ramp = Float32Array.from({ length: 9 * RATE }, (_, i) => i);
const long = window(ramp).samples;
assert.ok(long[0] < long[SAMPLES - 1] && long[1] > long[0], "a long turn keeps its last 8 s, in order");
const short = window(Float32Array.from({ length: RATE }, () => 0.5)).samples;
assert.equal(short[0], short[SAMPLES - RATE - 1], "padding is one value");
assert.notEqual(short[0], short[SAMPLES - 1], "the speech is at the end");
console.log("turn ok");
