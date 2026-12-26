"use client";

// A picture, a video or a sound from the files, as an address the page can show. The file is read as it is shown, never
// kept in memory as text. A PNG, JPEG or WebP can be turned, mirrored and resized, and saved in place.
import { FlipHorizontal2, RotateCcw, RotateCw, Scaling } from "lucide-react";
import { useEffect, useState } from "react";
import { fileKind, mimeOf } from "@/shared/file-kind";
import { errorText } from "@/shared/store";
import { readBlob, writeBytes } from "./fs";

/** `undefined` while the file is read, null when it isn't there. `rev`: read it again when this changes. */
export function useFileUrl(path: string, rev = 0): string | null | undefined {
  const [found, setFound] = useState<{ path: string; url: string | null }>();
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    readBlob(path)
      .catch(() => null)
      .then((blob) => {
        if (!live) return;
        // With the type its name says: an SVG or a sound read from a disk has none, and wouldn't show.
        url = blob && URL.createObjectURL(blob.slice(0, blob.size, mimeOf(path)));
        setFound({ path, url });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, rev]);
  return found?.path === path ? found.url : undefined;
}

/** Draw the picture anew and write it over the file. */
async function redraw(path: string, change: "left" | "right" | "mirror" | number) {
  const blob = await readBlob(path);
  if (!blob) throw new Error("It isn't there any more.");
  const image = await createImageBitmap(blob);
  const turned = change === "left" || change === "right";
  const width = typeof change === "number" ? change : turned ? image.height : image.width;
  const height = typeof change === "number" ? Math.max(1, Math.round((image.height * change) / image.width)) : turned ? image.width : image.height;
  const canvas = new OffscreenCanvas(width, height);
  const ink = canvas.getContext("2d")!;
  ink.translate(width / 2, height / 2);
  if (turned) ink.rotate((change === "left" ? -1 : 1) * (Math.PI / 2));
  if (change === "mirror") ink.scale(-1, 1);
  const [w, h] = turned ? [height, width] : [width, height];
  ink.drawImage(image, -w / 2, -h / 2, w, h);
  image.close();
  await writeBytes(path, await canvas.convertToBlob({ type: mimeOf(path), quality: 0.92 }));
}

/** A picture, a video or a sound opened from the File System, where any other file shows its text. */
export function Picture({ path }: { path: string }) {
  const [rev, setRev] = useState(0);
  const url = useFileUrl(path, rev);
  const [bad, setBad] = useState("");
  const [size, setSize] = useState("");
  const [error, setError] = useState("");
  const name = path.split("/").pop() ?? path;
  const kind = fileKind(path);
  // Only the kinds a canvas writes back: a GIF would lose its movement.
  const editable = /\.(?:png|jpe?g|webp)$/i.test(path);
  const edit = (change: Parameters<typeof redraw>[1]) => () =>
    void redraw(path, change).then(
      () => (setError(""), setRev((n) => n + 1)),
      (err) => setError(errorText(err)),
    );
  function resize() {
    const typed = window.prompt(`New width in pixels (it is ${size.split(" × ")[0]} now). This replaces the picture.`);
    const width = Number(typed);
    if (Number.isInteger(width) && width > 0 && width <= 16384) edit(width)();
    else if (typed) setError("A width is a whole number of pixels, up to 16384.");
  }
  if (url === null || (url && bad === url)) return <p className="pane-note">{url ? "This browser can't show it." : "It isn't there any more."}</p>;
  return (
    <div className="doc-view">
      {editable ? (
        <div className="doc-bar" role="toolbar" aria-label="Picture">
          <span>{size}</span>
          <button type="button" className="icon-btn" aria-label="Rotate left" title="Rotate left and save" onClick={edit("left")}>
            <RotateCcw size={15} />
          </button>
          <button type="button" className="icon-btn" aria-label="Rotate right" title="Rotate right and save" onClick={edit("right")}>
            <RotateCw size={15} />
          </button>
          <button type="button" className="icon-btn" aria-label="Mirror" title="Mirror and save" onClick={edit("mirror")}>
            <FlipHorizontal2 size={15} />
          </button>
          <button type="button" className="icon-btn" aria-label="Resize" title="Resize and save" disabled={!size} onClick={resize}>
            <Scaling size={15} />
          </button>
        </div>
      ) : null}
      {error ? (
        <p className="pane-note" role="alert">
          {error}
        </p>
      ) : null}
      <div className="fs-picture" tabIndex={0} aria-label={name}>
        {!url ? null : kind === "video" ? (
          <video src={url} controls playsInline onError={() => setBad(url)} />
        ) : kind === "audio" ? (
          <audio src={url} controls onError={() => setBad(url)} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a file of yours, at an address only this page has
          <img src={url} alt={name} onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)} onError={() => setBad(url)} />
        )}
      </div>
    </div>
  );
}
