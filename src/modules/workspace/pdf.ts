"use client";

// PDFs: pdf.js reads and draws them, pdf-lib changes their pages. Both are fetched when a PDF is first touched, and
// ship with the app, so they work offline.
import { pdfText } from "@/shared/pdf-text";

let loading: Promise<typeof import("pdfjs-dist")> | null = null;
// The legacy build: the other one needs browser features only the newest have.
export const pdfjs = () =>
  (loading ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return lib as unknown as typeof import("pdfjs-dist");
  }));

export const textOfPdf = async (bytes: Uint8Array) => pdfText(await pdfjs(), bytes);

const load = async (bytes: Uint8Array) => (await import("pdf-lib")).PDFDocument.load(bytes);

/** A new PDF of A4 pages with `text` on them: one blank page for no text. Its font has Latin letters only; others
 *  become "?". */
export async function newPdf(text: string): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const [width, height, margin, size, lead] = [595, 842, 56, 11, 15];
  const has = new Set(font.getCharacterSet());
  const lines = text.replace(/\t/g, "    ").split(/\r?\n/).flatMap((line) => {
    const out = [""];
    for (const word of [...line].map((c) => (has.has(c.codePointAt(0)!) ? c : "?")).join("").split(/(?<= )/)) {
      for (const bit of word.match(/.{1,80}/g) ?? []) {
        if (out[out.length - 1] && font.widthOfTextAtSize(out[out.length - 1] + bit, size) > width - margin * 2) out.push("");
        out[out.length - 1] += bit;
      }
    }
    return out;
  });
  const perPage = Math.floor((height - margin * 2) / lead);
  for (let at = 0; at === 0 || at < lines.length; at += perPage) {
    const page = doc.addPage([width, height]);
    lines.slice(at, at + perPage).forEach((line, i) => line && page.drawText(line, { x: margin, y: height - margin - size - i * lead, size, font }));
  }
  return doc.save();
}

/** Turn page `index` a quarter turn clockwise. */
export async function rotatePage(bytes: Uint8Array, index: number) {
  const { degrees } = await import("pdf-lib");
  const doc = await load(bytes);
  const page = doc.getPage(index);
  page.setRotation(degrees((page.getRotation().angle + 90) % 360));
  return doc.save();
}

export async function removePage(bytes: Uint8Array, index: number) {
  const doc = await load(bytes);
  if (doc.getPageCount() < 2) throw new Error("A PDF keeps at least one page. Delete the file instead.");
  doc.removePage(index);
  return doc.save();
}

/** Every page of `more`, added after the pages of `bytes`. */
export async function appendPdf(bytes: Uint8Array, more: Uint8Array) {
  const [doc, other] = await Promise.all([load(bytes), load(more)]);
  for (const page of await doc.copyPages(other, other.getPageIndices())) doc.addPage(page);
  return doc.save();
}
