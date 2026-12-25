"use client";

import { Box, ScanLine, View } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useState } from "react";
import { imageMime, MAX_IMAGE_BYTES, onThisDevice, WORLD_ID } from "@/modules/sphere";
import { useIsMobile } from "@/shared/hooks/use-mobile";
import { errorText, useStore } from "@/shared/store";
import { alwaysLive, isLive, publish, unpublish } from "./publish";
import type { Project, Track } from "./shape";
import { openProject, setTarget, setTrack, studio, studioReady, targetOf } from "./store";

const TRACKS: { track: Track; title: string; detail: string }[] = [
  { track: "world", title: "In your room", detail: "Tap a surface to put it there, at its own size." },
  { track: "image", title: "On a picture", detail: "It stands on a printed picture and moves with it." },
];

/** Keep the host the user typed (a tunnel, the computer's address) and point the path at this project. */
function retarget(current: string, id: string) {
  const write = (url: URL) => {
    url.pathname = "/ar";
    url.search = "";
    url.hash = "";
    if (id !== WORLD_ID) url.searchParams.set("e", id);
    return url.toString();
  };
  try {
    return write(new URL(current));
  } catch {
    const base = process.env.NEXT_PUBLIC_APP_URL ?? location.origin;
    return write(new URL("/ar", base.endsWith("/") ? base : `${base}/`));
  }
}

// The pane is glass (backdrop-filter). Chrome will not open a file dialog for an input inside that,
// so the input is made on document.body, in this click, and thrown away after.
function pickImage(use: (file: File) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/jpeg,image/png,image/webp";
  input.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;opacity:0";
  document.body.appendChild(input);
  const done = () => input.remove();
  input.addEventListener("cancel", done);
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    done();
    if (file) use(file);
  });
  input.click();
}

/** The picture a project is tracked by, as a URL this page can show. Null: none is chosen. */
function useTarget(project: Project) {
  const [url, setUrl] = useState<string | null>(null);
  const { target, id } = project;
  useEffect(() => {
    let live = true;
    let made = "";
    setUrl(null);
    if (target)
      void targetOf({ id, target } as Project).then((bytes) => {
        if (live && bytes) setUrl((made = URL.createObjectURL(new Blob([bytes.slice()], { type: imageMime(bytes) ?? "image/jpeg" }))));
      }, () => undefined);
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id, target]);
  return url;
}

/** View in AR: the project that is open in the AR Engine, on your phone. */
export default function ArLink() {
  const mobile = useIsMobile();
  const ready = useStore(studio, (s) => s.ready);
  const projects = useStore(studio, (s) => s.projects);
  const open = useStore(studio, (s) => s.open);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- openProject reads the store: these two are what it reads
  const project = useMemo(() => openProject(), [projects, open]);
  const [link, setLink] = useState(() => retarget(process.env.NEXT_PUBLIC_APP_URL ?? location.origin, WORLD_ID));
  const [qr, setQr] = useState("");
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState("");
  const target = useTarget(project);

  const live = isLive(project);
  const own = alwaysLive(project);
  const path = own ? WORLD_ID : project.id;
  const shown = project.things.filter((t) => !t.hidden);

  useEffect(() => void studioReady().catch(() => undefined), []);
  useEffect(() => {
    setFailed("");
    setLink((current) => retarget(current, path));
  }, [path]);
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(link, { width: 240, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0b1018", light: "#ffffff" } })
      .then((data) => current && setQr(data))
      .catch(() => current && setQr(""));
    return () => {
      current = false;
    };
  }, [link]);

  let local = false;
  try {
    local = /^(localhost|127\.|\[::1\])/.test(new URL(link).hostname);
  } catch {
    // still typing
  }

  const run = (what: string, job: () => Promise<unknown>) => {
    setBusy(what);
    setFailed("");
    job()
      .catch((err: unknown) => setFailed(errorText(err)))
      .finally(() => setBusy(""));
  };
  const chooseTarget = () =>
    pickImage((file) =>
      run("image", async () => {
        if (file.size > MAX_IMAGE_BYTES) throw new Error("That image is over 6 MB.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!imageMime(bytes)) throw new Error("Use a JPEG, PNG, or WebP image.");
        await setTarget(project.id, bytes);
      }),
    );

  const missing = !shown.length ? "There is nothing in this project yet. Add something in the AR Engine, or ask me for it in the chat." : project.track === "image" && !project.target ? "Choose the picture your phone should look for." : "";

  return (
    <>
      <header className="pane-head">
        <View size={16} aria-hidden />
        <h2>View in AR</h2>
      </header>
      <div className="pane-body ar-link">
        <div className="ar-of">
          <strong className="truncate">{project.name}</strong>
          <span>{own ? "Arcanus, in your room" : `${shown.length} object${shown.length === 1 ? "" : "s"}`}</span>
        </div>
        <div className="ar-types" role="radiogroup" aria-label="Where your phone puts it">
          {TRACKS.map(({ track, title, detail }) => (
            <button key={track} type="button" role="radio" className="ar-type" aria-checked={project.track === track} disabled={!ready} onClick={() => project.track !== track && setTrack(project.id, track)}>
              {track === "image" ? <ScanLine size={16} aria-hidden /> : <Box size={16} aria-hidden />}
              <span>
                <strong>{title}</strong>
                <small>{detail}</small>
              </span>
            </button>
          ))}
        </div>
        {project.track === "image" ? (
          <div className="ar-target">
            {target ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={target} alt={`The picture ${project.name} stands on`} className="ar-marker" />
            ) : null}
            <div>
              <p>Print it, or leave it on another screen. A sharp picture with strong contrast tracks best.</p>
              <div className="row">
                <button type="button" className="btn" disabled={!!busy} onClick={chooseTarget}>
                  {project.target ? "Change picture" : "Choose picture"}
                </button>
                {target ? (
                  <a className="btn" href={target} download={`${project.name.replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "") || "target"}.jpg`}>
                    Save it
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        {failed ? (
          <p className="ar-warn" role="alert">
            {failed}
          </p>
        ) : null}
        {live !== "yes" ? (
          <div className="ar-put">
            <p role="status">{missing || (live === "older" ? "It changed since you put it on your phone." : "Save it for your phone, then scan its code.")}</p>
            <button type="button" className="btn btn-primary" disabled={!!busy || !!missing || !ready} onClick={() => run("publish", () => publish(project.id))}>
              {busy === "publish" ? "Saving…" : live === "older" ? "Update it" : "Put it on my phone"}
            </button>
          </div>
        ) : null}
        {live !== "no" ? (
          <div className="ar-share">
            <p>{project.track === "image" ? "Scan it with your phone, then point that camera at the picture." : own ? "Scan it with your phone's camera to put me in your room." : "Scan it with your phone's camera, then tap the floor or a table."}</p>
            {qr ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qr} alt={`QR code that opens ${project.name} in AR`} width={240} height={240} className="ar-qr" />
            ) : (
              <div className="ar-qr" style={{ width: 240, height: 240 }} />
            )}
            <input className="field" value={link} onChange={(event) => setLink(event.target.value)} aria-label="AR link" spellCheck={false} />
            {onThisDevice() && !own ? <p className="ar-warn">This server keeps no files, so the project opens only in this browser. Run Arcanus on your own computer to send it to a phone.</p> : local ? <p className="ar-warn">A phone can&apos;t open localhost. Use this computer&apos;s network address or a tunnel, over HTTPS.</p> : null}
            <div className="row">
              <a className="btn" href={link} target="_blank" rel="noreferrer">
                Open here
              </a>
              {own ? null : (
                <button type="button" className="btn" disabled={!!busy} onClick={() => run("off", () => unpublish(project.id))}>
                  {busy === "off" ? "Taking it off…" : "Take it off"}
                </button>
              )}
              {mobile ? (
                <Link href={own ? "/ar" : `/ar?e=${project.id}`} className="btn btn-primary">
                  Start AR
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
