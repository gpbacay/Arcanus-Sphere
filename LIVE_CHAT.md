# Live chat: full-duplex, dual-channel orchestration

Arcanus's live chat listens while it speaks. Tap the mic once, talk, interrupt it, and tap again to close. This document describes how that is built.

## What the name means here

- **Full duplex:** the microphone stays open while Arcanus thinks and speaks.
- **Dual channel:** two audio paths, input (mic to text) and output (text to speech), run at the same time and are coordinated on the main thread. It does not mean stereo: the mic is captured mono.
- **Orchestration, not one model:** this is a cascade of small models (voice detection, turn detection, speech to text, language model, text to speech). It is not a native speech-to-speech model.

Full duplex applies to the conversation, not to reply generation: a reply is **written and checked in full before any of it is played** (see [Output channel](#output-channel)).

## Overview

```mermaid
flowchart LR
  subgraph IN[Input channel]
    Mic --> WL[AudioWorklet<br/>16 kHz, 32 ms frames]
    WL --> VAD[Silero VAD<br/>or loudness]
    VAD --> SEG[Segmenter]
    SEG <--> ST[Smart Turn]
    SEG --> STT[Moonshine tiny]
  end
  STT -- partial and final words --> ORC[talk&#40;&#41;<br/>orchestrator]
  ORC -- message --> ANS[answer&#40;&#41;<br/>router + language model]
  subgraph OUT[Output channel]
    ANS --> TTS[Paradee-8M] --> AN[Analyser<br/>drives the sphere] --> G[Gain<br/>ducking] --> SPK[Speaker]
  end
  ORC -- duck / cancel / stop --> OUT
  SPK -. echo cancellation .-> Mic
```

Both channels share **one `AudioContext`**, so the browser's echo cancellation knows what Arcanus is playing. `noiseSuppression` and `autoGainControl` are off because they mute the mic during playback, which would make it half duplex.

## Files

| Part | File | Runs on |
|---|---|---|
| Orchestrator: `talk()`, `answer()`, `stop()` | [conversation.ts](src/modules/chat/conversation.ts) | Main thread |
| Mic, scheduling of VAD, turn and transcription | [listen/client.ts](src/modules/listen/client.ts) | Main thread + AudioWorklet |
| Utterance segmentation, loudness fallback | [segment.ts](src/modules/listen/segment.ts) | Main thread (pure) |
| Voice activity detection (Silero v5) | [vad.worker.ts](src/modules/listen/vad.worker.ts) | Worker, WASM, 1 thread |
| End-of-turn detection (Smart Turn v3.2) | [turn.worker.ts](src/modules/listen/turn.worker.ts), [turn.ts](src/modules/listen/turn.ts) | Worker, WebGPU |
| Speech to text (Moonshine tiny, English) | [listen.worker.ts](src/modules/listen/listen.worker.ts) | Worker, WASM, 1 thread |
| Playback, ducking, cancel | [voice/client.ts](src/modules/voice/client.ts) | Main thread, Web Audio |
| Text to speech (Paradee-8M) | [tts.worker.ts](src/modules/voice/tts.worker.ts) | Worker, WASM, 2 threads |
| Echo and "stop" detection, sentence splitting | [voice/text.ts](src/modules/voice/text.ts) | Main thread (pure) |

Listening runs on the device. The reply is written on the device too, unless a cloud model is chosen.

## Input channel

1. **Frames.** An AudioWorklet downsamples the mic to 16 kHz frames of 512 samples (32 ms).
2. **Scoring.** Silero scores each frame. At most one frame is in flight; if Silero is busy or not loaded, loudness over the room's noise floor scores the frame, so the mic never waits on a model.
3. **Segmenting.** `Segmenter.push()` returns `start`, `ask`, `pause`, `resume`, or the finished clip.
4. **Turn detection.** Early in a pause, Smart Turn judges from the sound whether you are done. Verdicts for a pause that has ended are dropped. Without WebGPU the pause length alone decides.
5. **Transcription.** Jobs are serialized, so words arrive in the order they were said. While you talk, the utterance so far is re-transcribed about every 0.5 s (up to 8 s of audio). At a pause it is transcribed ahead of time, so the words are usually ready when the turn ends.

### Timing

Thresholds are constants in [segment.ts](src/modules/listen/segment.ts). "Silero" applies once the model is ready.

| Setting | Silero | Loudness only |
|---|---|---|
| Speech needed to start a turn | ~130 ms | ~190 ms |
| Same, while Arcanus is speaking (score ≥ 0.8) | ~260 ms | ~380 ms |
| Silence that ends a turn | ~0.5 s | ~0.7 s |

| With Smart Turn | Value |
|---|---|
| Ask it this far into a pause | ~0.2 s |
| Verdict "done": turn ends at | ~0.3 s of silence |
| Verdict "more coming": wait up to | ~2 s |
| No verdict: end at | ~0.6 s |

A turn is also cut at 29 s.

## Output channel

- The language model streams, and each finished clause is **synthesized** as it arrives (`voice.warm()`), but not played.
- When the reply is complete it is checked against its sources. It may be replaced.
- `voice.say()` then plays it, from the already-synthesized audio where the text is unchanged.
- Spoken turns are capped at 48 tokens (`VOICE_TOKENS`) for on-device models. A sentence broken by the cap is not said.

The trade-off: Arcanus never says something it then has to take back, at the cost of a later first sound.

## Orchestration rules

All in `talk()`.

### Barge-in

| Event | Action |
|---|---|
| Speech starts while Arcanus is speaking | **Duck** the voice to 8%. Do not stop. |
| Partial words: 2 or more and not an echo, or a "stop" phrase, while speaking or thinking | **Interrupt**: cancel the voice, stop the reply |
| Turn ends with real words | Interrupt (if not already), then send them |
| Turn ends with noise or echo | Ignore it and restore the volume |
| "Stop", "never mind", "be quiet" on their own | Stop, and do not answer. When Arcanus is waiting for a yes or no, it is answered as a no. |

Interrupting calls `stop()`, which ends the model's generation, drops queued audio and keeps any partial reply in the chat with a "…".

### Echo

Echo cancellation is the first defense. The second is `isEcho()`: words heard over playback are discarded if 70% or more of them appear in what Arcanus is saying. Headphones are the most reliable setup.

### Split sentences

If speech resumes within 0.9 s (`RESUME_MS`) of a turn ending, both halves are answered as one message, replacing the reply to the first half.

### Queueing

Typed messages that are waiting in line are held back while the mic is hearing or transcribing, so they do not cut across what you are saying.

## Degradation

| Missing | Behavior |
|---|---|
| Silero | Loudness scoring, longer waits |
| Smart Turn or WebGPU | Turns end by pause length |
| Moonshine fails to load | The mic reports the problem; typing still works |
| Paradee or voice switched off | Replies are text only |
| AudioWorklet or `getUserMedia` | No live chat |

The mic needs HTTPS or localhost.

## Verifying changes

- `npm run check` runs the pure-logic checks, including [segment.check.ts](src/modules/listen/segment.check.ts) and [turn.check.ts](src/modules/listen/turn.check.ts).
- `npm run e2e -- --voice` drives live chat through a fake microphone.
- Performance marks, visible in the DevTools Performance panel: `arcanus:spoke`, `arcanus:turn`, `arcanus:heard`, `arcanus:say`, `arcanus:voice`.

## Known limits

- English only.
- Each partial re-transcribes the utterance from its start.
- Loudness scoring treats a TV voice as speech.
- Turn waits and interrupt thresholds are fixed, not adaptive.
