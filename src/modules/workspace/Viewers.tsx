"use client";

// How the code editor shows what isn't edited as text: a PDF's pages, a Word file as it looks, and the bytes of any
// other file. A chunk of its own, fetched when such a file is first opened.
import { Download, FilePlus2, FileText, Minus, Plus, RotateCw, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { mimeOf } from "@/shared/file-kind";
import { errorText } from "@/shared/store";
import { list, readBlob, readBytes, write, writeBytes } from "./fs";
import { download, openFile, refreshTab } from "./ide";
import { appendPdf, pdfjs, removePage, rotatePage } from "./pdf";

type Doc = Awaited<ReturnType<Awaited<ReturnType<typeof pdfjs>>["getDocument"]>["promise"]>;

/** One page, drawn once it is near the screen. */
function Page({ doc, n, zoom, width, children }: { doc: Doc; n: number; zoom: number; width: number; children: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "600px" });
    seen.observe(canvas.current!);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!near || !width) return;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;
    let live = true;
    void doc.getPage(n).then((page) => {
      if (!live) return;
      const fit = (width / page.getViewport({ scale: 1 }).width) * zoom;
      const viewport = page.getViewport({ scale: fit * window.devicePixelRatio });
      const el = canvas.current!;
      el.width = viewport.width;
      el.height = viewport.height;
      el.style.width = `${viewport.width / window.devicePixelRatio}px`;
      task = page.render({ canvas: el, viewport });
      task.promise.catch(() => undefined); // cancelled by a new zoom
    });
    return () => {
      live = false;
      task?.cancel();
    };
  }, [doc, n, zoom, width, near]);
  return (
    <figure className="pdf-page">
      <canvas ref={canvas} aria-label={`Page ${n}`} />
      <figcaption>
        <span>Page {n}</span>
        {children}
      </figcaption>
    </figure>
  );
}

export function PdfView({ path, rev }: { path: string; rev: number }) {
  const [doc, setDoc] = useState<Doc | null>(null);
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const [busy, setBusy] = useState(false);
  const room = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sized = new ResizeObserver(([entry]) => setWidth(Math.floor(entry.contentRect.width)));
    sized.observe(room.current!);
    return () => sized.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    let task: { destroy(): Promise<void> } | null = null;
    void (async () => {
      const [lib, bytes] = [await pdfjs(), await readBytes(path)];
      if (!live) return;
      if (!bytes?.length) throw new Error(bytes ? "This PDF is empty." : "It isn't there any more.");
      const loading = lib.getDocument({ data: bytes, verbosity: 0 });
      task = loading;
      const opened = await loading.promise;
      if (live) {
        setError("");
        setDoc(opened);
      }
    })().catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
      void task?.destroy();
    };
  }, [path, rev]);

  /** Change the file's pages, then read it again. */
  async function change(edit: (bytes: Uint8Array) => Promise<Uint8Array>) {
    setBusy(true);
    try {
      const bytes = await readBytes(path);
      if (!bytes) throw new Error("It isn't there any more.");
      await writeBytes(path, await edit(bytes));
      setDoc(null);
      await refreshTab(path);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  /** The words into a Word file beside this one, which can be edited. */
  async function toWord() {
    try {
      const folder = path.split("/").slice(0, -1).join("/");
      const stem = path.split("/").pop()!.replace(/\.pdf$/i, "");
      const taken = new Set((await list(folder)).map((e) => e.name.toLowerCase()));
      let name = `${stem}.docx`;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}.docx`;
      const to = [folder, name].filter(Boolean).join("/");
      const { textOfPdf } = await import("./pdf");
      await write(to, await textOfPdf((await readBytes(path))!));
      await openFile(to);
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="doc-view">
      <div className="doc-bar" role="toolbar" aria-label="PDF">
        <span>{doc ? `${doc.numPages} ${doc.numPages === 1 ? "page" : "pages"}` : "PDF"}</span>
        <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => z - 0.25)}>
          <Minus size={15} />
        </button>
        <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((z) => z + 0.25)}>
          <Plus size={15} />
        </button>
        <button type="button" className="icon-btn" aria-label="Add pages from a PDF" title="Add the pages of another PDF at the end" disabled={!doc || busy} onClick={() => more.current?.click()}>
          <FilePlus2 size={15} />
        </button>
        <button type="button" className="icon-btn" aria-label="Copy the text to a Word file" title="Copy the text into a new Word file, to edit it" disabled={!doc || busy} onClick={() => void toWord()}>
          <FileText size={15} />
        </button>
        <input
          ref={more}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void change(async (bytes) => appendPdf(bytes, new Uint8Array(await file.arrayBuffer())));
          }}
        />
      </div>
      {error ? (
        <p className="pane-note" role="alert">
          {error}
        </p>
      ) : null}
      <div ref={room} className="pdf-pages" tabIndex={0} aria-label={`Pages of ${path.split("/").pop()}`}>
        {doc
          ? Array.from({ length: doc.numPages }, (_, i) => (
              <Page key={`${rev}-${i}`} doc={doc} n={i + 1} zoom={zoom} width={width}>
                <button type="button" className="icon-btn" aria-label={`Rotate page ${i + 1}`} title="Rotate this page" disabled={busy} onClick={() => void change((bytes) => rotatePage(bytes, i))}>
                  <RotateCw size={14} />
                </button>
                <button type="button" className="icon-btn" aria-label={`Delete page ${i + 1}`} title="Delete this page" disabled={busy || doc.numPages < 2} onClick={() => window.confirm(`Delete page ${i + 1}? This can't be undone.`) && void change((bytes) => removePage(bytes, i))}>
                  <Trash2 size={14} />
                </button>
              </Page>
            ))
          : null}
      </div>
    </div>
  );
}

/** A Word file laid out as it looks, from the saved file. In a shadow root, so its styles stay inside. */
export function DocView({ path, stale }: { path: string; stale: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    void (async () => {
      const [{ renderAsync }, blob] = await Promise.all([import("docx-preview"), readBlob(path)]);
      if (!blob) throw new Error("It isn't there any more.");
      const styles = document.createElement("div");
      const page = document.createElement("div");
      // No altChunks: a document could carry a web page in one, and it would run here.
      if (blob.size) await renderAsync(blob, page, styles, { renderAltChunks: false, useBase64URL: true });
      // A document's links are its writer's: only ones that open a web page or a message are left working.
      for (const link of page.querySelectorAll("a[href]")) {
        if (!/^(?:https?:|mailto:|#)/i.test(link.getAttribute("href")!)) link.removeAttribute("href");
        else if (!link.getAttribute("href")!.startsWith("#")) Object.assign(link, { target: "_blank", rel: "noopener noreferrer" });
      }
      if (live) {
        setError("");
        root.replaceChildren(styles, page);
      }
    })().catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [path, stale]);
  return (
    <div className="doc-view">
      {stale ? <p className="pane-note">This shows the saved file. Save to see your edits here.</p> : null}
      {error ? (
        <p className="pane-note" role="alert">
          {error}
        </p>
      ) : null}
      <div ref={host} className="docx-host" tabIndex={0} aria-label={`Preview of ${path.split("/").pop()}`} />
    </div>
  );
}

/** A file with no view of its own: its size, its first bytes, and a copy to take away. */
export function Bytes({ path, rev }: { path: string; rev: number }) {
  const [found, setFound] = useState<{ size: number; dump: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      const blob = await readBlob(path);
      if (!blob) throw new Error("It isn't there any more.");
      const head = new Uint8Array(await blob.slice(0, 2048).arrayBuffer());
      const rows = [];
      for (let at = 0; at < head.length; at += 16) {
        const row = [...head.subarray(at, at + 16)];
        rows.push(`${at.toString(16).padStart(6, "0")}  ${row.map((b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47)}  ${row.map((b) => (b > 31 && b < 127 ? String.fromCharCode(b) : ".")).join("")}`);
      }
      if (live) setFound({ size: blob.size, dump: rows.join("\n") });
    })().catch((err) => live && setError(errorText(err)));
    return () => {
      live = false;
    };
  }, [path, rev]);
  return (
    <div className="doc-view">
      <div className="doc-bar">
        <span>{error || (found ? `${found.size.toLocaleString()} bytes · ${mimeOf(path)} · shown as bytes, since it has no editor here` : "Reading…")}</span>
        <button type="button" className="icon-btn" aria-label="Download" title="Download a copy" onClick={() => void download(path).catch((err) => setError(errorText(err)))}>
          <Download size={15} />
        </button>
      </div>
      {found?.dump ? (
        <pre className="hex" tabIndex={0} aria-label="First bytes">
          {found.dump}
        </pre>
      ) : null}
    </div>
  );
}
