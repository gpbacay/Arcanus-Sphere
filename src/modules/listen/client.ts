"use client";

// Speech to text, hands-free and full duplex, all on the device. Tap once and the microphone stays open while
// Arcanus speaks: both share one AudioContext, so echo cancellation hears the voice and the mic is not muted by it.
// Frames (an AudioWorklet, 16 kHz) are scored by Silero when it is keeping up, otherwise by loudness, in the same
// order, so a slow score never stalls the mic. The segmenter cuts out each thing you say when you pause, and Moonshine
// writes it down while the mic keeps listening. It also writes what you have said so far every half second while you
// are still talking (onPartial): that is what shows your words as you say them, and what lets real words stop Arcanus
// mid-sentence instead of after you finish. Early in each pause Smart Turn (turn.worker.ts) hears whether you are done:
// done, and the turn ends sooner than the pause alone would end it; not done, and it waits for the rest.
import { afterGpu } from "@/shared/boot";
import { tellWorker } from "@/shared/net";
import { Store, IDLE, errorText, startWorker, type Engine, type LoadState } from "@/shared/store";
import { voice } from "@/modules/voice";
import { covers, detectorFree, FPS, FRAME, Loudness, RATE, Segmenter } from "./segment";
import { COMPLETE } from "./turn";

// Words so far, while you talk. The whole utterance is written again each time, so the cost grows with its length:
// past PARTIAL_MOST nothing more is written until you pause, or the last words would wait behind it.
// ponytail: re-reads the utterance from its start. A streaming encoder would only read the new audio.
const PARTIAL_FIRST = Math.round(0.3 * FPS); // after you start: early, so talking over Arcanus stops it soon
const PARTIAL_EVERY = Math.round(0.5 * FPS);
const PARTIAL_MOST = 8 * RATE; // samples
// Speaking again this soon after a pause ended your turn: you hadn't finished. With the pause itself, about 1.3 s of
// silence. ponytail: a fixed gap. Shorten it if two separate questions get joined, lengthen it if a slow speaker is cut in two.
const RESUME_MS = 900;

export type Talk = {
  /** Someone started speaking. `cut`: it happened over Arcanus and the speech model is sure. `resumed`: it began
   *  right after the last thing they said ended, so it carries that sentence on. */
  onSpeech: (cut: boolean, resumed: boolean) => void;
  /** What they have said so far, while they are still talking. Never empty. */
  onPartial?: (text: string) => void;
  /** What they said, once they paused, and how many seconds of sound it was. Empty when it was noise or couldn't be written down. */
  onText: (text: string, seconds: number) => void;
  /** True while Arcanus is speaking, so its own voice leaking into the mic needs more to count as speech. */
  strict: () => boolean;
};

type Pending = { resolve: (text: string) => void; reject: (e: Error) => void };
type Held = { id: number; sid: number; samples: Float32Array; loud: number };

// Runs in the audio thread: turns the mic's native rate into 16 kHz frames of FRAME samples, by averaging.
const WORKLET = `
class Frames extends AudioWorkletProcessor {
  constructor() { super(); this.out = new Float32Array(${FRAME}); this.n = 0; this.acc = 0; this.cnt = 0; this.phase = 0; this.step = sampleRate / ${RATE}; }
  process(inputs) {
    const ch = inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]; this.cnt++; this.phase++;
      if (this.phase >= this.step) {
        this.phase -= this.step;
        this.out[this.n++] = this.acc / this.cnt; this.acc = 0; this.cnt = 0;
        if (this.n === ${FRAME}) { this.port.postMessage(this.out, [this.out.buffer]); this.out = new Float32Array(${FRAME}); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("arcanus-frames", Frames);
`;

type Session = {
  sid: number;
  stream: MediaStream;
  node: AudioWorkletNode;
  src: MediaStreamAudioSourceNode;
  mute: GainNode;
  seg: Segmenter;
  loud: Loudness;
  talk: Talk;
  /** Words for the pause going on now, written while it runs out, and how many samples they were written from. */
  guess: { text: Promise<string>; from: number } | null;
  /** Counts the things said, so words written for an earlier one are not taken for this one's. */
  utterance: number;
  /** Frames since the words so far were last written. */
  since: number;
  /** When the last thing said was cut out of the stream. */
  cutAt: number;
  /** When the last frame of speech came in: where the wait for an answer starts. */
  spokeAt: number;
  /** What Smart Turn said about the pause that ended (or is ending) the utterance, for the Graph of Thought. */
  turn: string;
};

class Listen {
  state = new Store<LoadState & { on: boolean; hearing: boolean; writing: boolean; problem: string; partial: string; turn: boolean }>({
    ...IDLE,
    on: false,
    hearing: false,
    writing: false,
    problem: "",
    partial: "", // what is being said right now, as far as it has been written
    turn: false, // Smart Turn is ready: pauses end when you are done, not after a fixed wait
  });
  private worker: Promise<Worker> | null = null;
  private pending = new Map<number, Pending>();
  private seq = 0;
  private sid = 0; // bumped by every open and close, so frames and words from an ended session are dropped
  private session: Session | null = null;
  private queue: Promise<unknown> = Promise.resolve(); // one transcription at a time, in the order things were said
  private queued = 0; // transcriptions waiting or running
  /** How long the last thing took to write down, ms: the Graph of Thought shows it beside what was heard. */
  took = 0;
  /** What Smart Turn said about the pause that ended it, or "" without Smart Turn: shown beside it too. */
  ended = "";
  private jobs = 0;
  private vad: Worker | null = null;
  private vadReady = false;
  private turn: Worker | null = null;
  private turnReady = false;
  private turnTried = false;
  private worklet = false;
  /** The one frame waiting on Silero. Flushed with loudness if the next frame arrives first, so the mic never queues. */
  private held: Held | null = null;
  private inFlight = false;
  private missed = false; // a frame Silero didn't see: the next one it does see resets its state
  private frame = 0;

  /** Load Moonshine. Safe to call again; the way to retry after an error. */
  start(): Promise<unknown> {
    return this.speech();
  }

  private speech() {
    this.worker ??= afterGpu(() => startWorker(this.state, () => new Worker(new URL("./listen.worker.ts", import.meta.url), { type: "module" }), (data) => {
      const job = this.pending.get(data.id as number);
      if (!job) return;
      this.pending.delete(data.id as number);
      if (data.type === "text") job.resolve(data.text as string);
      else if (data.type === "error") job.reject(new Error(String(data.message)));
    }));
    this.worker.catch(() => (this.worker = null));
    return this.worker;
  }

  /** Load the voice and turn detectors ahead of the mic: Smart Turn's GPU compile takes seconds, and the first thing
   *  said after a tap should already be heard by it. Moonshine too, or the first answer waits for it to load (51 MB,
   *  on the CPU). Called once SmolLM2 has loaded, so neither holds the boot. */
  prepare() {
    if (!Listen.supported()) return;
    this.detector();
    void this.start().catch(() => undefined); // its pill says why, and the mic tries again
  }

  /** Whether this browser can record at all. */
  static supported() {
    return typeof AudioWorklet !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
  }

  /** Open the microphone and keep it open until cancel(). Call from a click: the browser asks for the microphone. */
  async converse(talk: Talk) {
    if (this.state.state.on) return;
    const sid = ++this.sid;
    this.held = null;
    this.inFlight = false;
    this.missed = false;
    this.state.set({ on: true, hearing: false, problem: "", partial: "" });
    void this.start().catch(() => undefined);
    this.detector();
    let stream: MediaStream | null = null;
    let node: AudioWorkletNode | null = null;
    let src: MediaStreamAudioSourceNode | null = null;
    try {
      const ctx = voice.audio();
      if (!ctx) throw new Error("This browser can't play audio.");
      await ctx.resume();
      stream = await navigator.mediaDevices.getUserMedia({
        // One context with the voice, so echo cancellation hears it. Noise suppression and auto gain mute the mic
        // while that voice plays: that is the half-duplex. Leave them off.
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: false },
      });
      if (!this.worklet) {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
        await ctx.audioWorklet.addModule(url).then(
          () => (this.worklet = true),
          (error: unknown) => {
            if (!/already/i.test(error instanceof Error ? error.message : "")) throw error;
            this.worklet = true;
          },
        ).finally(() => URL.revokeObjectURL(url));
      }
      if (sid !== this.sid) throw new Error("cancelled"); // while the mic was opening: the catch closes it quietly
      node = new AudioWorkletNode(ctx, "arcanus-frames");
      node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => this.scored(sid, data);
      const mute = ctx.createGain(); // a worklet only runs while it is connected to the output; silence it
      mute.gain.value = 0;
      src = ctx.createMediaStreamSource(stream);
      src.connect(node).connect(mute).connect(ctx.destination);
      this.session = { sid, stream, node, src, mute, seg: new Segmenter(), loud: new Loudness(), talk, guess: null, utterance: 0, since: 0, cutAt: -Infinity, spokeAt: 0, turn: "" };
      this.session.seg.fast = this.vadReady;
      this.session.seg.judge = this.turnReady;
    } catch (error) {
      node?.disconnect();
      src?.disconnect();
      stream?.getTracks().forEach((track) => track.stop());
      if (sid !== this.sid) return;
      this.state.set({
        on: false,
        problem:
          error instanceof Error && error.name !== "NotAllowedError" && error.name !== "NotFoundError"
            ? errorText(error)
            : "Arcanus can't use the microphone. Allow it in the browser's site settings.",
      });
    }
  }

  /** Start the voice detector (Silero VAD) if it isn't running. Until it says ready, frames are scored by loudness. */
  private detector() {
    if (this.vad || typeof Worker === "undefined") return;
    const worker = new Worker(new URL("./vad.worker.ts", import.meta.url), { type: "module" });
    this.vad = worker;
    const drop = () => {
      worker.terminate(); // no detector: loudness it is, and the next open tries again
      this.vad = null;
      this.vadReady = false;
      this.inFlight = false;
      if (this.session) this.session.seg.fast = false;
    };
    worker.onerror = drop;
    worker.onmessage = ({ data }: MessageEvent<{ type: string; sid?: number; id?: number; p?: number }>) => {
      if (data.type === "ready") {
        this.vadReady = true;
        if (this.session) this.session.seg.fast = true;
      } else if (data.type === "error") drop();
      else if (data.type === "p") this.scoredBack(data.sid ?? -1, data.id ?? -1, data.p ?? -1);
    };
    worker.postMessage({ type: "load" });
    this.turnDetector();
  }

  /** Start the turn detector (Smart Turn) once. Until it says ready, and for good if it can't (no WebGPU), pauses end
   *  by their length alone. Its GPU compile waits its turn behind any other (afterGpu). */
  private turnDetector() {
    if (this.turn || this.turnTried) return;
    this.turnTried = true;
    const worker = new Worker(new URL("./turn.worker.ts", import.meta.url), { type: "module" });
    this.turn = worker;
    const untell = tellWorker(worker);
    let settle = () => {};
    const drop = () => {
      settle();
      untell();
      worker.terminate();
      this.turn = null;
      this.turnReady = false;
      this.state.set({ turn: false });
      if (this.session) this.session.seg.judge = false;
    };
    worker.onerror = drop;
    worker.onmessage = ({ data }: MessageEvent<{ type: string; sid?: number; id?: number; p?: number; ms?: number }>) => {
      if (data.type === "ready") {
        settle();
        this.turnReady = true;
        this.state.set({ turn: true });
        if (this.session) this.session.seg.judge = true;
      } else if (data.type === "error") drop();
      else if (data.type === "p") this.judged(data.sid ?? -1, data.id ?? -1, data.p ?? -1, data.ms ?? 0);
    };
    void afterGpu(() => new Promise<void>((done) => ((settle = done), worker.postMessage({ type: "load" }))));
  }

  /** Smart Turn's answer about a pause: it may end the turn now, or let it wait for more. */
  private judged(sid: number, id: number, p: number, ms: number) {
    const s = this.session;
    if (!s || s.sid !== sid || id !== s.seg.asking) return; // its pause is over: talked over, or ended without it
    s.turn = p < 0 ? "Smart Turn failed, the pause decided" : `Smart Turn: ${p >= COMPLETE ? "done" : "more coming"} (${p.toFixed(2)}) in ${ms} ms`;
    const clip = s.seg.verdict(id, p < 0 ? null : p >= COMPLETE);
    if (clip) this.finish(s, clip);
  }

  /** One frame came in. Hear it now if Silero is busy or absent; otherwise hold it for the one frame Silero needs. */
  private scored(sid: number, samples: Float32Array) {
    const s = this.session;
    if (!s || s.sid !== sid) return;
    const loud = s.loud.score(samples);
    if (this.held) {
      this.heard(s, this.held.samples, this.held.loud, false);
      this.held = null;
      this.missed = true;
      if (this.session !== s) return;
    }
    if (detectorFree(this.inFlight ? 1 : 0, this.vadReady)) {
      const id = ++this.frame;
      this.held = { id, sid, samples, loud };
      this.inFlight = true;
      const copy = samples.slice();
      this.vad!.postMessage({ type: "frame", sid, id, gap: this.missed, samples: copy }, [copy.buffer]);
      this.missed = false;
      return;
    }
    this.missed = true;
    this.heard(s, samples, loud, false);
  }

  /** Silero's score for one frame. A frame already flushed (the next one arrived first) is left as loudness scored it. */
  private scoredBack(sid: number, id: number, p: number) {
    const s = this.session;
    if (!s || s.sid !== sid) return;
    this.inFlight = false;
    const held = this.held;
    if (!held || held.id !== id) return;
    this.held = null;
    this.heard(s, held.samples, p >= 0 ? p : held.loud, p >= 0);
  }

  /** A frame and its speech score: feed the segmenter, and act on a start or a finished utterance. */
  private heard(s: Session, samples: Float32Array, p: number, sure: boolean) {
    const strict = s.talk.strict();
    const out = s.seg.push(samples, p, strict);
    if (s.seg.speaking) {
      s.spokeAt = performance.now();
      s.guess = null; // talking on: what was written at the last pause isn't all of it
    }
    if (out === "start") {
      s.utterance++;
      s.since = PARTIAL_EVERY - PARTIAL_FIRST;
      this.state.set({ hearing: true, partial: "" });
      s.talk.onSpeech(sure && strict, performance.now() - s.cutAt < RESUME_MS);
    } else if (out === "ask") {
      // Early in the pause: is that the end of what they're saying? The answer comes back through judged().
      const clip = s.seg.clip();
      this.guess(s, clip.slice()); // written now, so the words are there when the verdict is
      s.turn = "Smart Turn: no answer in time";
      this.turn?.postMessage({ type: "judge", sid: s.sid, id: s.seg.asking, samples: clip }, [clip.buffer]);
    } else if (out === "pause") {
      // The pause is already the finished clip. It is written while the pause runs out, so the words are ready when you stop.
      if (!s.guess || !covers(s.guess.from, s.seg.samples)) this.guess(s, s.seg.clip());
    } else if (out instanceof Float32Array) {
      this.finish(s, out);
    } else if (s.seg.speaking && ++s.since >= Math.max(PARTIAL_EVERY, strict ? 0 : (2 * this.took * FPS) / 1000) && !this.queued && s.seg.samples <= PARTIAL_MOST) {
      // Mid-word and nothing else being written: write the words so far. In a pause it waits, so the last words never do.
      // At most half the time, so a long sentence's end seldom waits behind its middle; over Arcanus, as fast as it can.
      this.sofar(s, s.seg.clip());
    }
  }

  /** The utterance is over: write it down (it may already be written, from its pause) and hand its words on. */
  private finish(s: Session, clip: Float32Array) {
    this.state.set({ hearing: false });
    s.cutAt = performance.now();
    // Timeline marks (DevTools' Performance panel, and `npm run e2e -- --voice`): spoke, turn, heard, then voice (voice/client.ts).
    performance.mark("arcanus:spoke", { startTime: s.spokeAt });
    performance.mark("arcanus:turn");
    this.ended = s.turn;
    s.turn = "";
    this.write(s, s.guess && covers(s.guess.from, clip.length) ? s.guess.text : this.later(clip), clip.length / RATE);
    s.guess = null;
  }

  /** Write down a pause's words ahead of its end: they are the answer if nothing more is said. */
  private guess(s: Session, clip: Float32Array) {
    const from = clip.length; // before it is handed to the worker, which empties it
    s.guess = { text: this.sofar(s, clip), from };
  }

  /** Write the utterance so far, and hand its words on as soon as they are written, unless it was the one before. */
  private sofar(s: Session, clip: Float32Array) {
    const utterance = s.utterance;
    s.since = 0;
    const text = this.later(clip);
    void text.then(
      (words) => {
        if (this.session !== s || s.utterance !== utterance || !words) return;
        this.state.set({ partial: words });
        s.talk.onPartial?.(words);
      },
      () => undefined,
    );
    return text;
  }

  /** Transcribe after whatever is already being written, so words come back in the order they were said. */
  private later(clip: Float32Array) {
    this.queued++;
    const text = this.queue.then(() => this.transcribe(clip));
    this.queue = text.then(() => undefined, () => undefined).then(() => void this.queued--);
    return text;
  }

  /** Hand an utterance's words to the caller once written, while the mic keeps listening. */
  private write(s: Session, text: Promise<string>, seconds: number) {
    this.state.set({ writing: ++this.jobs > 0 });
    void text
      .then(
        (text) => {
          performance.mark("arcanus:heard", { detail: text });
          if (this.session === s) s.talk.onText(text, seconds);
        },
        (error: unknown) => {
          this.state.set({ problem: errorText(error) });
          if (this.session === s) s.talk.onText("", seconds);
        },
      )
      .finally(() => this.state.set({ writing: --this.jobs > 0 }));
  }

  /** Close the microphone. Anything still being written down is dropped. The shared audio context stays; the voice uses it. */
  cancel() {
    this.sid++;
    const s = this.session;
    this.session = null;
    this.held = null;
    this.inFlight = false;
    if (s) {
      s.node.port.onmessage = null;
      s.node.disconnect();
      s.src.disconnect();
      s.mute.disconnect();
      s.stream.getTracks().forEach((track) => track.stop());
    }
    this.state.set({ on: false, hearing: false, partial: "" });
  }

  private async transcribe(samples: Float32Array) {
    let worker: Worker;
    try {
      worker = await this.speech();
    } catch {
      throw new Error("The speech model couldn't load. Check the Speech pill, then try again.");
    }
    const id = ++this.seq;
    const began = performance.now();
    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { resolve: (text) => ((this.took = Math.round(performance.now() - began)), resolve(text)), reject });
      worker.postMessage({ type: "transcribe", id, samples }, [samples.buffer]);
    });
  }
}

export const listen = new Listen();
export const canListen = Listen.supported;

export const listenEngine: Engine = {
  name: "Speech",
  detail: "Moonshine tiny · on the CPU (~51 MB)",
  state: listen.state,
  later: true, // loads when the mic opens. On the CPU, so it never compiles next to SmolLM2.
  start: () => void listen.start().catch(() => undefined),
};
