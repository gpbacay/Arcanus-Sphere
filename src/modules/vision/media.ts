"use client";

// Pictures and videos as the models take them: decoded by the browser, made small, and for a video a few moments of it.
import { mediaKind, type MediaKind } from "@/shared/media-kind";
import type { Frame } from "./models";

const MOST = 1024; // pixels on the longest side: what is read closely (see.worker.ts). More is never looked at
const SLOW = 15_000; // ms a video may take to open, or to go to a moment

export type Opened = {
  kind: MediaKind;
  width: number;
  height: number;
  /** Seconds; 0 for a picture. */
  length: number;
  /** The picture, or the video at each of these seconds. */
  frames: (at?: number[]) => Promise<Frame[]>;
  close: () => void;
};

/** Pixels of what can be drawn, no side longer than MOST. */
function pixels(from: CanvasImageSource, width: number, height: number): Frame {
  const scale = Math.min(1, MOST / Math.max(width, height));
  const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const draw = canvas.getContext("2d", { willReadFrequently: true })!;
  // A see-through picture is seen on white, as on a page: its empty parts are black otherwise.
  draw.fillStyle = "#fff";
  draw.fillRect(0, 0, w, h);
  draw.imageSmoothingQuality = "high";
  draw.drawImage(from, 0, 0, w, h);
  return { data: draw.getImageData(0, 0, w, h).data as Frame["data"], width: w, height: h };
}

/** Wait for an event of a video, or for it to fail or take too long. */
const until = (video: HTMLVideoElement, event: string, act?: () => void) =>
  new Promise<void>((resolve, reject) => {
    const off = new AbortController();
    const end = (done: () => void) => () => {
      off.abort();
      clearTimeout(late);
      done();
    };
    const late = setTimeout(end(() => reject(new Error("The video took too long to open."))), SLOW);
    video.addEventListener(event, end(resolve), { signal: off.signal });
    video.addEventListener("error", end(() => reject(new Error("This browser can't play that video. MP4 (H.264) and WebM work best."))), { signal: off.signal });
    act?.();
  });

async function openVideo(blob: Blob): Promise<Opened> {
  const video = document.createElement("video");
  const url = URL.createObjectURL(blob);
  const close = () => {
    video.removeAttribute("src");
    video.load(); // lets go of the decoder at once
    URL.revokeObjectURL(url);
  };
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    await until(video, "loadeddata", () => (video.src = url));
    // A recording made in a browser doesn't say how long it is until it has been read to its end.
    if (!Number.isFinite(video.duration)) await until(video, "seeked", () => (video.currentTime = 1e7));
    if (!video.videoWidth) throw new Error("There is only sound in that file, no picture.");
    const length = Number.isFinite(video.duration) ? video.duration : video.currentTime;
    return {
      kind: "video",
      width: video.videoWidth,
      height: video.videoHeight,
      length,
      close,
      frames: async (at = [length / 2]) => {
        const frames: Frame[] = [];
        for (const time of at) {
          const to = Math.min(time, Math.max(0, length - 0.05)); // at the very end some show nothing
          if (Math.abs(video.currentTime - to) > 0.001) await until(video, "seeked", () => (video.currentTime = to));
          frames.push(pixels(video, video.videoWidth, video.videoHeight));
        }
        return frames;
      },
    };
  } catch (err) {
    close();
    throw err;
  }
}

async function openPicture(blob: Blob): Promise<Opened> {
  // Turned the way it was taken: a phone keeps that beside the picture.
  const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" }).catch(() => {
    throw new Error("This browser can't open that picture. JPEG, PNG and WebP work everywhere.");
  });
  return { kind: "picture", width: bitmap.width, height: bitmap.height, length: 0, frames: async () => [pixels(bitmap, bitmap.width, bitmap.height)], close: () => bitmap.close() };
}

/** Open a picture or a video, `name` saying which. Close it when it has been looked at. */
export const open = (blob: Blob, name: string) => (mediaKind(name) === "video" ? openVideo(blob) : openPicture(blob));

/** `n` moments spread evenly over a video, none at its ends, where it often fades. */
export const spread = (length: number, n: number) => Array.from({ length: n }, (_, i) => ((i + 0.5) / n) * length);

/** Four moments on one sheet, in reading order: seen in one look, where four pictures take four. */
export function sheet(frames: Frame[]): Frame {
  const side = 256; // a quarter of the 512 the model looks at
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side * 2;
  const draw = canvas.getContext("2d", { willReadFrequently: true })!;
  draw.imageSmoothingQuality = "high";
  frames.slice(0, 4).forEach((frame, i) => {
    const one = document.createElement("canvas");
    one.width = frame.width;
    one.height = frame.height;
    one.getContext("2d")!.putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    draw.drawImage(one, (i % 2) * side, (i >> 1) * side, side, side);
  });
  return { data: draw.getImageData(0, 0, side * 2, side * 2).data as Frame["data"], width: side * 2, height: side * 2 };
}
