// Word, PowerPoint and Excel files as text you can edit, and back. A .docx or .pptx is a line per paragraph; an .xlsx is
// a line per row with tabs between cells. Saving changes only what you changed, in place in the file, so its styles,
// pictures and layout stay. OpenDocument (.odt, .ods, .odp) is read only. Pure, so office.check.ts runs it in Node.
// ponytail: the XML is read with patterns, not a parser (Node has none built in). Headers, footers, footnotes and
// speaker notes are left as they are and not shown; dates in a sheet show as Excel's day numbers.
import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from "fflate";
import type { OfficeKind } from "./file-kind.ts";

const unxml = (text: string) =>
  text.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" } as Record<string, string>)[e.toLowerCase()],
  );
const xml = (text: string) => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Edit = { from: number; to: number; with: string };
const applied = (text: string, edits: Edit[]) => {
  // Back to front, so earlier places stay where they are. Sorting is stable: things put at one place keep their order.
  const inOrder = [...edits].sort((a, b) => a.from - b.from || a.to - b.to);
  let out = "";
  let at = 0;
  for (const e of inOrder) {
    out += text.slice(at, e.from) + e.with;
    at = e.to;
  }
  return out + text.slice(at);
};

// ------------------------------------------------------------------ paragraphs: Word ("w") and PowerPoint ("a")

type Piece = { from: number; to: number; text: string; tag: "t" | "tab" | "br" };
type Para = { from: number; to: number; empty: boolean; nested: boolean; pieces: Piece[] };
/** A line break inside a paragraph (Shift+Enter in Word), as the editor shows it. */
const BR = "↵";

function paragraphs(doc: string, p: "w" | "a"): Para[] {
  const tags = new RegExp(`<mc:Fallback>|</mc:Fallback>|<${p}:p(?=[\\s/>])[^>]*?(/?)>|</${p}:p>|<${p}:t(?=[\\s/>])[^>]*?(?:/>|>([^<]*)</${p}:t>)|<${p}:(tab|br|cr)(?![\\w])([^>]*?)(?:/>|>)`, "g");
  const all: Para[] = [];
  const open: Para[] = [];
  let skip = 0; // inside a fallback: a copy of what the choice before it already holds
  for (const m of doc.matchAll(tags)) {
    const [tag, selfClosed, text, other, attrs] = m;
    const from = m.index;
    const to = from + tag.length;
    if (tag === "<mc:Fallback>") skip++;
    else if (tag === "</mc:Fallback>") skip--;
    else if (skip) continue;
    else if (tag === `</${p}:p>`) {
      const para = open.pop();
      if (para) para.to = to;
    } else if (selfClosed !== undefined) {
      if (open.length) open[open.length - 1].nested = true;
      const para: Para = { from, to, empty: !!selfClosed, nested: false, pieces: [] };
      all.push(para);
      if (!selfClosed) open.push(para);
    } else if (open.length) {
      const pieces = open[open.length - 1].pieces;
      if (!other) pieces.push({ from, to, text: unxml(text ?? ""), tag: "t" });
      // A tab stop's definition has a value, a page break its type: neither is a character to edit.
      else if (other === "tab" && p === "w" && !/w:(?:val|pos)=/.test(attrs)) pieces.push({ from, to, text: "\t", tag: "tab" });
      else if (other !== "tab" && !/type="(?:page|column)"/.test(attrs)) pieces.push({ from, to, text: BR, tag: "br" });
    }
  }
  return all;
}

const textOf = (para: Para) => para.pieces.map((x) => x.text).join("");

/** `text` as what goes inside a run: Word has elements of their own for a tab and a line break. */
function runText(text: string, p: "w" | "a") {
  if (p === "a") return text.split(BR).map((part) => `<a:t>${xml(part)}</a:t>`).join("</a:r><a:br/><a:r>");
  return text
    .split(/(\t|↵)/)
    .map((part) => (part === "\t" ? "<w:tab/>" : part === BR ? "<w:br/>" : part ? `<w:t xml:space="preserve">${xml(part)}</w:t>` : ""))
    .join("");
}

/** Give a paragraph new words. The runs outside what changed are untouched, so their bold and links stay. */
function rewrite(doc: string, para: Para, next: string, p: "w" | "a"): Edit[] {
  const old = textOf(para);
  if (old === next) return [];
  if (!para.pieces.length) {
    const run = `<${p}:r>${runText(next, p)}</${p}:r>`;
    if (para.empty) return [{ from: para.from, to: para.to, with: `${doc.slice(para.from, para.to - 2)}>${run}</${p}:p>` }];
    const end = doc.slice(para.from, para.to).search(p === "a" ? /<a:endParaRPr|<\/a:p>$/ : /<\/w:p>$/) + para.from;
    return [{ from: end, to: end, with: run }];
  }
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const added = next.slice(head, next.length - tail);
  const until = old.length - tail;
  let at = 0;
  const spans = para.pieces.map((piece) => ({ piece, from: at, to: (at += piece.text.length) }));
  // Words that replace others take their formatting; words only added take that of the run they follow.
  const holds = (s: (typeof spans)[number]) => (until > head ? s.from <= head && head < s.to : s.from <= head && head <= s.to);
  const target = spans.find((s) => s.piece.tag === "t" && holds(s)) ?? spans.find((s) => s.piece.tag === "t") ?? spans[0];
  return spans.flatMap((s) => {
    const clamp = (n: number) => Math.max(0, Math.min(n - s.from, s.piece.text.length));
    const left = s.piece.text.slice(0, clamp(head));
    const right = s.piece.text.slice(clamp(until));
    const text = left + (s === target ? added : "") + right;
    if (text === s.piece.text) return [];
    const whole = s.piece.tag === "t" ? runText(text, p) || `<${p}:t></${p}:t>` : p === "w" ? runText(text, p) : text ? doc.slice(s.piece.from, s.piece.to) : "";
    return [{ from: s.piece.from, to: s.piece.to, with: whole }];
  });
}

/** A new paragraph that looks like `like`: its paragraph style and its first run's. */
function fresh(doc: string, like: Para | undefined, text: string, p: "w" | "a") {
  const source = like ? doc.slice(like.from, like.to) : "";
  const element = (name: string, within: string) => new RegExp(`<${p}:${name}(?:\\s[^>]*)?/>|<${p}:${name}(?:\\s[^>]*)?>[\\s\\S]*?</${p}:${name}>`).exec(within)?.[0] ?? "";
  const props = element("pPr", source);
  const run = element("rPr", source.replace(props, ""));
  return `<${p}:p>${props.replace(/<w:sectPr[\s\S]*?(?:<\/w:sectPr>|\/>)/g, "")}<${p}:r>${run}${runText(text, p)}</${p}:r></${p}:p>`;
}

/** Which old lines stay as they are: pairs of [old, new] places, by longest common subsequence. */
function kept(a: string[], b: string[]): [number, number][] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const pairs: [number, number][] = [];
  for (let i = 0; i < head; i++) pairs.push([i, i]);
  const [n, m] = [a.length - head - tail, b.length - head - tail];
  // ponytail: past four million comparisons the middle is taken line for line.
  if (n && m && n * m <= 4_000_000) {
    const best = new Int32Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        best[i * (m + 1) + j] = a[head + i] === b[head + j] ? best[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(best[(i + 1) * (m + 1) + j], best[i * (m + 1) + j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[head + i] === b[head + j]) pairs.push([head + i++, head + j++]);
      else if (best[(i + 1) * (m + 1) + j] >= best[i * (m + 1) + j + 1]) i++;
      else j++;
    }
  }
  for (let i = tail; i > 0; i--) pairs.push([a.length - i, b.length - i]);
  return pairs;
}

/** One XML part with its paragraphs given `lines`. */
function editParagraphs(doc: string, lines: string[], p: "w" | "a") {
  const paras = paragraphs(doc, p);
  const old = paras.map(textOf);
  const edits: Edit[] = [];
  let i = 0;
  let j = 0;
  for (const [a, b] of [...kept(old, lines), [old.length, lines.length]]) {
    const both = Math.min(a - i, b - j);
    for (let k = 0; k < both; k++) edits.push(...rewrite(doc, paras[i + k], lines[j + k], p));
    for (let k = i + both; k < a; k++) {
      const para = paras[k];
      // A paragraph that holds a section, a picture or another paragraph stays, emptied.
      if (para.nested || /<w:(?:sectPr|drawing|pict|object|fldChar)/.test(doc.slice(para.from, para.to))) edits.push(...rewrite(doc, para, "", p));
      else edits.push({ from: para.from, to: para.to, with: "" });
    }
    const after = paras[i + both - 1] ?? paras[i - 1];
    for (let k = j + both; k < b; k++) {
      if (after) edits.push({ from: after.to, to: after.to, with: fresh(doc, after, lines[k], p) });
      else if (paras[0]) edits.push({ from: paras[0].from, to: paras[0].from, with: fresh(doc, paras[0], lines[k], p) });
      else edits.push(...[doc.search(/<w:sectPr|<\/w:body>/)].filter((at) => at >= 0).map((at) => ({ from: at, to: at, with: fresh(doc, undefined, lines[k], p) })));
    }
    i = a + 1;
    j = b + 1;
  }
  const out = applied(doc, edits);
  // A table cell and a slide's text box must keep a paragraph.
  return p === "w" ? out.replace(/(<\/w:tcPr>|<w:tc>)(?=<\/w:tc>)/g, "$1<w:p/>") : out.replace(/(<\/a:lstStyle>|<a:lstStyle\/>)(?=<\/(?:p|a):txBody>)/g, "$1<a:p/>");
}

// ------------------------------------------------------------------ sheets

const column = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const letters = (n: number): string => (n < 26 ? "" : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
const inner = (element: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(element)?.[1];
const allText = (element: string) => [...element.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join("");
const CELL = /<c(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
const ROW = /<row(?=[\s/>])[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
const attr = (element: string, name: string) => new RegExp(`^<[^>]*?\\s${name}="([^"]*)"`).exec(element)?.[1];
/** A tab or a new line inside a cell, so a row stays a line and a cell stays between its tabs. */
const flat = (text: string) => text.replace(/\r?\n/g, BR).replace(/\t/g, "⇥");

function sheets(zip: Unzipped) {
  const part = (name: string) => (zip[name] ? strFromU8(zip[name]) : "");
  const targets = new Map([...part("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\s[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target") ?? ""]));
  return [...part("xl/workbook.xml").matchAll(/<sheet\s[^>]*>/g)].flatMap((m) => {
    const target = targets.get(attr(m[0], "r:id"));
    const file = target?.startsWith("/") ? target.slice(1) : `xl/${target}`;
    return zip[file] ? [{ name: unxml(attr(m[0], "name") ?? "Sheet"), file }] : [];
  });
}

/** A sheet's cells as they read, row by row from A1. A formula reads as itself. */
function grid(sheet: string, shared: string[]) {
  const rows: string[][] = [];
  let r = 0;
  for (const [row] of sheet.matchAll(ROW)) {
    r = Number(attr(row, "r") ?? r + 1);
    let c = -1;
    for (const [cell] of row.matchAll(CELL)) {
      const at = attr(cell, "r");
      c = at ? column(at.replace(/\d+$/, "")) : c + 1;
      const type = attr(cell, "t");
      const formula = inner(cell, "f");
      const value = inner(cell, "v") ?? "";
      const text = formula ? `=${unxml(formula)}` : type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? allText(cell) : type === "b" ? (value === "1" ? "TRUE" : "FALSE") : unxml(value);
      if (text) (rows[r - 1] ??= [])[c] = flat(text);
    }
  }
  return Array.from(rows, (row) => Array.from(row ?? [], (cell) => cell ?? ""));
}

function cellXml(at: string, style: string | undefined, text: string) {
  const s = style ? ` s="${style}"` : "";
  if (!text) return style ? `<c r="${at}"${s}/>` : "";
  if (text.startsWith("=") && text.length > 1) return `<c r="${at}"${s}><f>${xml(text.slice(1))}</f></c>`;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text) && text.replace(/\D/g, "").length <= 15) return `<c r="${at}"${s}><v>${text}</v></c>`;
  return `<c r="${at}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(text.replaceAll(BR, "\n").replaceAll("⇥", "\t"))}</t></is></c>`;
}

/** The sheet with the cells that differ from how it reads now written in. */
function editSheet(sheet: string, shared: string[], lines: string[]) {
  const before = grid(sheet, shared);
  const changes = new Map<number, Map<number, string>>();
  for (let r = 0; r < Math.max(before.length, lines.length); r++) {
    const now = lines[r]?.split("\t") ?? [];
    for (let c = 0; c < Math.max(before[r]?.length ?? 0, now.length); c++) {
      if ((before[r]?.[c] ?? "") === (now[c] ?? "")) continue;
      if (!changes.has(r + 1)) changes.set(r + 1, new Map());
      changes.get(r + 1)!.set(c, now[c] ?? "");
    }
  }
  if (!changes.size) return sheet;
  const rows = new Map([...sheet.matchAll(ROW)].map((m, i) => [Number(attr(m[0], "r") ?? i + 1), m[0]]));
  for (const [r, cells] of changes) {
    const row = rows.get(r) ?? `<row r="${r}"/>`;
    const had = new Map([...row.matchAll(CELL)].map((m, i) => [column((attr(m[0], "r") ?? `${letters(i)}${r}`).replace(/\d+$/, "")), m[0]]));
    for (const [c, text] of cells) {
      const old = had.get(c);
      if (old && /<f\s[^>]*t="shared"[^>]*ref=/.test(old)) throw new Error(`${letters(c)}${r} holds a formula other cells share, so change it in a spreadsheet app.`);
      had.set(c, cellXml(`${letters(c)}${r}`, old && attr(old, "s"), text));
    }
    const open = /^<row[^>]*?(?=\/?>)/.exec(row)![0].replace(/\sspans="[^"]*"/, "");
    rows.set(r, `${open}>${[...had].sort((a, b) => a[0] - b[0]).map(([, xml]) => xml).join("")}</row>`);
  }
  const data = `<sheetData>${[...rows].sort((a, b) => a[0] - b[0]).map(([, row]) => row).join("")}</sheetData>`;
  return sheet.replace(/<sheetData\s*\/>|<sheetData>[\s\S]*<\/sheetData>/, () => data);
}

// ------------------------------------------------------------------ whole files

const MARK = /^=== (?:Slide|Sheet): .* ===$/;
const slideNumber = (name: string) => Number(/\d+/.exec(name)?.[0]);
const slides = (zip: Unzipped) => Object.keys(zip).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => slideNumber(a) - slideNumber(b));
const sharedStrings = (zip: Unzipped) => (zip["xl/sharedStrings.xml"] ? [...strFromU8(zip["xl/sharedStrings.xml"]).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => allText(m[1] ?? "")) : []);

function unzip(bytes: Uint8Array): Unzipped {
  try {
    return unzipSync(bytes);
  } catch {
    throw new Error("This isn't a document I can open: it is damaged, locked with a password, or another kind of file.");
  }
}

/** The parts of a document that hold its words, each with the name its marker line says. */
function parts(zip: Unzipped, kind: "pptx" | "xlsx") {
  return kind === "pptx" ? slides(zip).map((file, i) => ({ file, mark: `=== Slide: ${i + 1} ===` })) : sheets(zip).map((s) => ({ file: s.file, mark: `=== Sheet: ${s.name} ===` }));
}

export function officeText(bytes: Uint8Array, kind: OfficeKind): string {
  if (!bytes.length) return "";
  const zip = unzip(bytes);
  if (kind === "docx") return zip["word/document.xml"] ? paragraphs(strFromU8(zip["word/document.xml"]), "w").map(textOf).join("\n") : "";
  if (kind === "odt") {
    const content = zip["content.xml"] ? strFromU8(zip["content.xml"]) : "";
    const body = content.slice(Math.max(0, content.indexOf("<office:body>")));
    return unxml(body.replace(/<text:tab\/>/g, "\t").replace(/<text:line-break\/>/g, "\n").replace(/<\/table:table-cell>/g, "\t").replace(/<\/text:[ph]>(?!<\/table:table-cell>)|<text:p\/>|<\/table:table-row>/g, "\n").replace(/<[^>]*>/g, "")).replace(/\t+\n/g, "\n").trim();
  }
  const shared = kind === "xlsx" ? sharedStrings(zip) : [];
  const found = parts(zip, kind).map(({ file, mark }) => ({
    mark,
    text: kind === "pptx" ? paragraphs(strFromU8(zip[file]), "a").map(textOf).join("\n") : grid(strFromU8(zip[file]), shared).map((row) => row.join("\t")).join("\n"),
  }));
  return found.length === 1 ? found[0].text : found.map((f) => `${f.mark}\n${f.text}`).join("\n");
}

/** The document with `text` as its words. `bytes` empty: a new one is made. */
export function officeSave(bytes: Uint8Array, kind: OfficeKind, text: string): Uint8Array {
  if (kind === "odt") throw new Error("OpenDocument files open for reading only. Copy the text into a .docx to edit it.");
  if (!bytes.length) bytes = blank(kind);
  const zip = unzip(bytes);
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (kind === "docx") {
    const name = "word/document.xml";
    if (!zip[name]) throw new Error("This Word file has no text part.");
    const doc = strFromU8(zip[name]);
    // An empty file has no line at all, not one empty one.
    const next = editParagraphs(doc, !paragraphs(doc, "w").length && !text ? [] : lines, "w");
    if (next === doc) return bytes;
    zip[name] = strToU8(next);
    return zipSync(zip);
  }
  const all = parts(zip, kind);
  if (!all.length) throw new Error("This file has nothing to write into.");
  const chunks: string[][] = all.length === 1 ? [lines] : [];
  if (all.length > 1) {
    for (const line of lines) {
      if (MARK.test(line) && line === all[chunks.length]?.mark) chunks.push([]);
      else chunks.at(-1)?.push(line);
    }
    if (chunks.length !== all.length || lines[0] !== all[0].mark) throw new Error('Keep the "=== … ===" lines as they are: they say which slide or sheet the text belongs to.');
  }
  const shared = kind === "xlsx" ? sharedStrings(zip) : [];
  let changed = false;
  all.forEach(({ file }, i) => {
    const doc = strFromU8(zip[file]);
    const next = kind === "pptx" ? editParagraphs(doc, chunks[i], "a") : editSheet(doc, shared, chunks[i]);
    if (next === doc) return;
    zip[file] = strToU8(next);
    changed = true;
  });
  if (!changed) return bytes;
  // Excel works the formulas out again, so their stored results can't be stale.
  if (kind === "xlsx" && zip["xl/workbook.xml"]) zip["xl/workbook.xml"] = strToU8(strFromU8(zip["xl/workbook.xml"]).replace(/<calcPr(?![^>]*fullCalcOnLoad)/, '<calcPr fullCalcOnLoad="1"'));
  return zipSync(zip);
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (type: string, target: string) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE_REL}/${type}" Target="${target}"/></Relationships>`;
const types = (parts: [string, string][]) =>
  `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([name, type]) => `<Override PartName="${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join("")}</Types>`;

/** An empty Word or Excel file. */
function blank(kind: "docx" | "pptx" | "xlsx"): Uint8Array {
  if (kind === "pptx") throw new Error("I can't make a new PowerPoint file yet. Import one, and you can edit its text.");
  const files: Record<string, string> =
    kind === "docx"
      ? {
          "[Content_Types].xml": types([["/word/document.xml", "wordprocessingml.document.main"]]),
          "_rels/.rels": rels("officeDocument", "word/document.xml"),
          "word/document.xml": `${HEAD}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
        }
      : {
          "[Content_Types].xml": types([["/xl/workbook.xml", "spreadsheetml.sheet.main"], ["/xl/worksheets/sheet1.xml", "spreadsheetml.worksheet"]]),
          "_rels/.rels": rels("officeDocument", "xl/workbook.xml"),
          "xl/workbook.xml": `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${OFFICE_REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
          "xl/_rels/workbook.xml.rels": rels("worksheet", "worksheets/sheet1.xml"),
          "xl/worksheets/sheet1.xml": `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>`,
        };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, body]) => [name, strToU8(body)])));
}
