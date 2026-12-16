// Cutting a live microphone into utterances. Each 32 ms frame comes in with a speech score (Loudness); out comes
// "start" when someone is clearly talking, and the clip (with a little sound around it) once they pause. Pure, so
// segment.check.ts runs it in Node.

export const RATE = 16000; // what the speech model expects
export const FRAME = 512; // 32 ms
export const FPS = RATE / FRAME;

const ON = 0.5; // a frame at or above this is speech
const OFF = 0.35; // speech has to drop below this to count as a pause
const START = 6; // frames of speech in a row (~0.2 s) before it counts: a click or a cough never does
// While Arcanus is talking, its own voice can leak into the mic: only clear, sustained speech interrupts it.
// ponytail: fixed thresholds. Tune STRICT_* if Arcanus interrupts itself on your speakers, or ignores you.
const STRICT_ON = 0.8;
const STRICT_START = 12; // ~0.4 s
// A speech model (Silero) scores a click, a cough or a fan as ~0, so the turn can start and end sooner than with plain loudness.
const FAST_START = 4; // ~0.13 s
const FAST_STRICT_START = 8; // ~0.26 s
const PAUSE = Math.round(0.7 * FPS); // this long under OFF ends the utterance
const FAST_PAUSE = Math.round(0.5 * FPS);
const PAD = Math.round(0.3 * FPS); // kept before and after, so the first and last words aren't clipped
const MAX = Math.round(29 * FPS); // the speech model is trained on up to 30 s: a longer turn is cut here and the rest is the next
// With a turn detector (Smart Turn, turn.worker.ts): asked this far into a pause, it says whether the speaker is done.
// Done: the turn ends at PAD, sooner than FAST_PAUSE. Not done: it waits up to LONG for the rest, so "what time is it
// in … Tokyo" is one message, not a reply to half of it. Not answered yet: up to HOLD, then the turn ends anyway.
// ponytail: fixed waits. Lengthen LONG if slow speakers are still cut in two, shorten HOLD if a busy CPU makes turns lag.
const ASK = Math.round(0.2 * FPS);
/**
 * Whether words written from the first `early` samples of an utterance are all of its `whole`. Between the two lies the
 * quiet that ended it. More than that is something said too softly to count as speech again (a trailing "…tomorrow"):
 * those words are only in the whole clip. ponytail: a fixed 0.1 s of murmur let through; breaths are that short.
 */
export const covers = (early: number, whole: number) => whole - early <= (PAD - ASK + Math.round(0.1 * FPS)) * FRAME;
const HOLD = Math.round(0.6 * FPS);
const LONG = Math.round(2 * FPS);

export class Segmenter {
  /** True once the scores come from a speech model rather than from loudness: shorter waits, same thresholds. */
  fast = false;
  private frames: Float32Array[] = []; // before a start: the last few frames; after: the utterance so far
  private run = 0; // speech frames in a row, before a start
  private talking = false;
  private quiet = 0; // frames under OFF in a row, after a start
  /** True while a turn detector answers: each pause then asks it ("ask"), and its answer comes back through verdict(). */
  judge = false;
  private asks = 0;
  private asked = 0; // the question for the pause going on now, 0 when none is waiting
  private wait: number | null = null; // frames of quiet that end this pause, when the detector has a say in it

  /**
   * Add one frame and its speech probability. `strict` while Arcanus is speaking. Besides "start" and the finished
   * clip: "pause" once the quiet is long enough that, if it lasts, clip() now is exactly the clip that will come out
   * (so it can be written down while the pause runs out), and "resume" if speech comes back before it does. With
   * `judge`: "ask" early in a pause, when the turn detector should be handed clip() and `asking` (the question's id).
   */
  push(frame: Float32Array, p: number, strict = false): "start" | "ask" | "pause" | "resume" | Float32Array | null {
    this.frames.push(frame);
    if (!this.talking) {
      this.run = p >= (strict ? STRICT_ON : ON) ? this.run + 1 : 0;
      if (this.run >= (strict ? (this.fast ? FAST_STRICT_START : STRICT_START) : this.fast ? FAST_START : START)) {
        this.talking = true;
        this.quiet = 0;
        this.frames = this.frames.slice(-(PAD + this.run));
        return "start";
      }
      if (this.frames.length > PAD + STRICT_START) this.frames.shift();
      return null;
    }
    // Only clear speech resets the pause: a murmur of room noise between OFF and ON neither ends nor extends the turn.
    const was = this.quiet;
    this.quiet = p < OFF ? this.quiet + 1 : p >= ON ? 0 : this.quiet;
    if (!this.quiet && was) {
      this.asked = 0; // talking again: whatever the detector says about that pause no longer matters
      this.wait = null;
    }
    if (this.quiet < (this.wait ?? this.pause) && this.frames.length < MAX) {
      if (this.judge && this.quiet === ASK && was < ASK) {
        this.asked = ++this.asks;
        this.wait = Math.max(HOLD, this.pause); // never shorter than the plain pause
        return "ask";
      }
      if (this.quiet === PAD && was < PAD) return "pause";
      return was >= PAD && !this.quiet ? "resume" : null;
    }
    return this.end();
  }

  /** The question "ask" posed, while it is still the one that matters. */
  get asking() {
    return this.asked;
  }

  /**
   * The turn detector's answer to question `id`: true, the speaker is done; false, more is coming; null, no answer.
   * Returns the finished clip when that ends the turn at once (the quiet is already long enough), otherwise null.
   */
  verdict(id: number, done: boolean | null): Float32Array | null {
    if (!this.talking || id !== this.asked) return null;
    this.asked = 0;
    this.wait = done === null ? null : done ? PAD : LONG;
    return this.quiet >= (this.wait ?? this.pause) ? this.end() : null;
  }

  private get pause() {
    return this.fast ? FAST_PAUSE : PAUSE;
  }

  private end() {
    const clip = join(this.frames.slice(0, this.frames.length - Math.max(0, this.quiet - PAD)));
    this.reset();
    return clip;
  }

  /** Someone is talking right now: mid-word, not in a pause. */
  get speaking() {
    return this.talking && this.quiet === 0;
  }

  /** How long the utterance is so far, in samples. */
  get samples() {
    return this.frames.length * FRAME;
  }

  /** The utterance so far, while someone is talking. */
  clip() {
    return join(this.frames);
  }

  reset() {
    this.frames = [];
    this.run = 0;
    this.talking = false;
    this.quiet = 0;
    this.asked = 0;
    this.wait = null;
  }
}

/** Silero can take this frame. If one is already in flight, score it by loudness so the mic never waits on the model. */
export const detectorFree = (inFlight: number, ready: boolean) => ready && inFlight < 1;

function join(frames: Float32Array[]) {
  const clip = new Float32Array(frames.length * FRAME);
  frames.forEach((f, i) => clip.set(f, i * FRAME));
  return clip;
}

const SILENT = -90; // dBFS: a muted or just-opened mic sends zeros, which say nothing about the room
const WINDOW = Math.round(5 * FPS); // the noise floor is the quietest moment of the last 5 s

/**
 * A speech score in 0..1 from how loud a frame is over the room's noise: no model to download, nothing to run but a sum.
 * The level is smoothed over ~0.1 s, so a click or a tap never counts. The noise floor is the quietest smoothed level
 * of the last 5 s (minimum statistics): talking never lifts it, since there are always gaps between words, while a
 * room that gets louder (a fan, a TV) becomes the new floor within 5 s, so it can't hold the mic open for good.
 * ponytail: plain loudness, so a voice on a TV counts as talk. Tune the 6 / 15 dB if it misses soft voices or hears noise.
 */
export class Loudness {
  private level: number | null = null; // smoothed dBFS
  private recent: number[] = [];

  score(frame: Float32Array) {
    let sum = 0;
    for (const x of frame) sum += x * x;
    const db = 10 * Math.log10(sum / frame.length + 1e-10);
    if (db < SILENT) return 0;
    this.level = this.level === null ? db : this.level + (db - this.level) * 0.3;
    this.recent.push(this.level);
    if (this.recent.length > WINDOW) this.recent.shift();
    return Math.min(1, Math.max(0, (this.level - Math.min(...this.recent) - 6) / 15));
  }
}
