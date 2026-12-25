"use client";

// A picture or a video from the files, as an address the page can show. The file is read as it is shown, never kept in
// memory as text.
import { useEffect, useState } from "react";
import { mediaKind } from "@/shared/media-kind";
import { readBlob } from "./fs";

/** `undefined` while the file is read, null when it isn't there. */
export function useFileUrl(path: string): string | null | undefined {
  const [found, setFound] = useState<{ path: string; url: string | null }>();
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    readBlob(path)
      .catch(() => null)
      .then((blob) => {
        if (!live) return;
        url = blob && URL.createObjectURL(blob);
        setFound({ path, url });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return found?.path === path ? found.url : undefined;
}

/** A picture or a video opened from the File System, where any other file shows its text. */
export function Picture({ path }: { path: string }) {
  const url = useFileUrl(path);
  const [bad, setBad] = useState("");
  const name = path.split("/").pop() ?? path;
  if (url === null || bad === url) return <p className="pane-note">{url ? "This browser can't show it." : "It isn't there any more."}</p>;
  return (
    <div className="fs-picture" tabIndex={0} aria-label={name}>
      {!url ? null : mediaKind(path) === "video" ? (
        <video src={url} controls playsInline onError={() => setBad(url)} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a file of yours, at an address only this page has
        <img src={url} alt={name} onError={() => setBad(url)} />
      )}
    </div>
  );
}
