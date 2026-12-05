// Smart Turn's input (pipecat-ai/smart-turn v3.2, BSD-2): the last 8 s of what was said, silence before it, normalised
// over the whole window as it was trained (Whisper's do_normalize), as an 80 x 800 Whisper log-mel. Computed here
// rather than by Transformers' WhisperFeatureExtractor, which took ~0.3 ms a frame in Chrome (144 ms for a 5 s turn,
// half of the whole answer): a 400-point FFT in five passes and filters that skip their zeros take a fraction of that.
// The padding is one column repeated, so only the frames that reach the speech are computed. Pure, so turn.check.ts
// runs it in Node against Transformers' own extractor, which matched the reference Python to the same scores.

import { RATE } from "./segment.ts";

export const SAMPLES = 8 * RATE;
export const MELS = 80;
const N_FFT = 400;
const HOP = 160;
const BINS = N_FFT / 2 + 1; // 201
export const FRAMES = SAMPLES / HOP; // 800
const HALF = N_FFT / 2; // a frame reaches this far either side of its centre

/** At or above this, the turn is over (Smart Turn's own cut). */
export const COMPLETE = 0.5;

/** The 8 s window, and the first sample worth a spectrogram: frames centred before it see only padding. */
export function window(clip: Float32Array) {
  const audio = clip.length > SAMPLES ? clip.subarray(clip.length - SAMPLES) : clip;
  const start = SAMPLES - audio.length;
  let sum = 0, squares = 0;
  for (const x of audio) {
    sum += x;
    squares += x * x;
  }
  const mean = sum / SAMPLES; // the padding is zeros: it counts in the mean and spread but adds nothing to the sums
  const scale = 1 / Math.sqrt(squares / SAMPLES - mean * mean + 1e-7);
  const samples = new Float32Array(SAMPLES).fill(-mean * scale);
  for (let i = 0; i < audio.length; i++) samples[start + i] = (audio[i] - mean) * scale;
  // The first frame computed must hold padding only, so it (and its reflection) is the padding's column.
  const from = Math.max(0, Math.floor((start - HALF - 1) / HOP) * HOP);
  return { samples, from };
}

// ------------------------------------------------------------------ Whisper's log-mel

const HANN = Float64Array.from({ length: N_FFT }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N_FFT)); // periodic
const WR = Float64Array.from({ length: N_FFT }, (_, j) => Math.cos((2 * Math.PI * j) / N_FFT));
const WI = Float64Array.from({ length: N_FFT }, (_, j) => -Math.sin((2 * Math.PI * j) / N_FFT));
const FACTORS = [5, 5, 2, 2, 2, 2]; // 400
const tmpR = FACTORS.map(() => new Float64Array(N_FFT));
const tmpI = FACTORS.map(() => new Float64Array(N_FFT));

/** Mixed-radix FFT of x[start + j*stride], j < n (real input), into y[at .. at+n). */
function fft(x: Float64Array, start: number, stride: number, n: number, depth: number, yr: Float64Array, yi: Float64Array, at: number) {
  if (n === 1) {
    yr[at] = x[start];
    yi[at] = 0;
    return;
  }
  const p = FACTORS[depth], m = n / p, tr = tmpR[depth], ti = tmpI[depth], step = N_FFT / n;
  for (let r = 0; r < p; r++) fft(x, start + r * stride, stride * p, m, depth + 1, tr, ti, r * m);
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0;
    for (let r = 0; r < p; r++) {
      const e = ((r * k) % n) * step, ar = tr[r * m + (k % m)], ai = ti[r * m + (k % m)];
      sr += ar * WR[e] - ai * WI[e];
      si += ar * WI[e] + ai * WR[e];
    }
    yr[at + k] = sr;
    yi[at + k] = si;
  }
}

// Slaney-style mel filters from 0 to 8 kHz, as Whisper's (each one's nonzero bins only).
const toMel = (hz: number) => (hz < 1000 ? (3 * hz) / 200 : 15 + Math.log(hz / 1000) * (27 / Math.log(6.4)));
const toHz = (mel: number) => (mel < 15 ? (200 * mel) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (mel - 15)));
const FILTERS = (() => {
  const edges = Array.from({ length: MELS + 2 }, (_, i) => toHz((toMel(8000) * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) => {
    const weights: number[] = [];
    let lo = -1;
    for (let k = 0; k < BINS; k++) {
      const hz = (k * RATE) / N_FFT;
      const w = Math.max(0, Math.min((hz - edges[m]) / (edges[m + 1] - edges[m]), (edges[m + 2] - hz) / (edges[m + 2] - edges[m + 1])));
      if (w > 0) {
        if (lo < 0) lo = k;
        weights[k - lo] = (w * 2) / (edges[m + 2] - edges[m]);
      }
    }
    return { lo, weights: Float64Array.from(weights, (w) => w ?? 0) };
  });
})();

/** Smart Turn's 80 x 800 input for a turn: the last 8 s, normalised, as Whisper's log-mel (log10, top 8 dB down, scaled). */
export function features(clip: Float32Array) {
  const { samples, from } = window(clip);
  const out = new Float32Array(MELS * FRAMES);
  const frame = new Float64Array(N_FFT), re = new Float64Array(N_FFT), im = new Float64Array(N_FFT), power = new Float64Array(BINS);
  const first = from / HOP;
  let top = -Infinity;
  for (let t = first; t < FRAMES; t++) {
    for (let n = 0; n < N_FFT; n++) {
      let i = t * HOP - HALF + n; // centred, with the edges reflected
      if (i < 0) i = -i;
      else if (i >= SAMPLES) i = 2 * SAMPLES - 2 - i;
      frame[n] = samples[i] * HANN[n];
    }
    fft(frame, 0, 1, N_FFT, 0, re, im, 0);
    for (let k = 0; k < BINS; k++) power[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MELS; m++) {
      const { lo, weights } = FILTERS[m];
      let e = 0;
      for (let j = 0; j < weights.length; j++) e += weights[j] * power[lo + j];
      const v = Math.log10(Math.max(e, 1e-10));
      out[m * FRAMES + t] = v;
      if (v > top) top = v;
    }
  }
  for (let m = 0; m < MELS; m++) {
    const row = m * FRAMES;
    out.fill(out[row + first], row, row + first); // the padding's columns, all alike
    for (let t = 0; t < FRAMES; t++) out[row + t] = (Math.max(out[row + t], top - 8) + 4) / 4;
  }
  return out;
}
