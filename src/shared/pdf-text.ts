// A PDF's words, page by page, with pdf.js. The library is handed in: the browser loads it with its worker (workspace/
// pdf.ts), Node without one (workspace/disk.ts). A scanned page is a picture and has none.
type Item = { str?: string; hasEOL?: boolean };
type Pdfjs = {
  getDocument(source: object): { promise: Promise<{ numPages: number; getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }> }>; destroy(): Promise<void> };
};

export async function pdfText(lib: Pdfjs, bytes: Uint8Array): Promise<string> {
  if (!bytes.length) return "";
  // A copy: pdf.js takes the bytes it is given for itself. Verbosity 0: errors only.
  const task = lib.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const { items } = await (await doc.getPage(n)).getTextContent();
      pages.push((items as Item[]).map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : "")).join("").trim());
    }
    return pages.join("\n\n").trim();
  } finally {
    await task.destroy();
  }
}
