// Run: node src/shared/office.check.ts
import assert from "node:assert/strict";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { decodeText, fileKind } from "./file-kind.ts";
import { officeSave, officeText } from "./office.ts";

assert.deepEqual(
  ["a.md", "a.PDF", "a.docx", "a.xlsm", "a.pptx", "a.odt", "a.png", "a.mp4", "a.mp3", "a.zip", "a.doc", "Makefile", "a.xyz"].map(fileKind),
  ["text", "pdf", "docx", "xlsx", "pptx", "odt", "picture", "video", "audio", "binary", "binary", "text", "text"],
);
assert.equal(decodeText(strToU8("héllo")), "héllo");
assert.equal(decodeText(new Uint8Array([1, 0, 2])), null);
assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 104, 0])), "h");
assert.equal(decodeText(new Uint8Array([0xc3, 0x28])), null);

// A new Word file takes text, and gives it back.
const words = "Title\nOne & <two>\n\nTab\there\nbreak↵here";
const made = officeSave(new Uint8Array(), "docx", words);
assert.equal(officeText(made, "docx"), words);

// An edit keeps the formatting around it, and everything else in the file.
const body = (xml: string) =>
  zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${xml}<w:sectPr/></w:body></w:document>`), "word/styles.xml": strToU8("<styles/>") });
const rich = body(
  `<w:p><w:pPr><w:pStyle w:val="H1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Hello </w:t></w:r><w:r><w:t>old world</w:t></w:r></w:p><w:p><w:r><w:t>Stays</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
);
assert.equal(officeText(rich, "docx"), "Hello old world\nStays\ncell");
const edited = officeSave(rich, "docx", "Hello new world\nStays\nAdded\ncell");
assert.equal(officeText(edited, "docx"), "Hello new world\nStays\nAdded\ncell");
const xml = strFromU8(unzipSync(edited)["word/document.xml"]);
assert.match(xml, /<w:pStyle w:val="H1"\/>/);
assert.match(xml, /<w:b\/><\/w:rPr><w:t>Hello <\/w:t>/);
assert.ok(unzipSync(edited)["word/styles.xml"]);
// Saving what was read changes nothing; a removed line goes; a cell keeps a paragraph.
assert.equal(officeSave(rich, "docx", officeText(rich, "docx")), rich);
const cut = officeSave(rich, "docx", "Stays");
assert.equal(officeText(cut, "docx"), "Stays\n");
assert.match(strFromU8(unzipSync(cut)["word/document.xml"]), /<w:tc><w:p\/><\/w:tc>/);

// Sheets: numbers, words, formulas, and a new cell in the middle of nowhere.
const table = "name\tqty\nnails\t12\n\n\t\t=B2*2";
const sheet = officeSave(new Uint8Array(), "xlsx", table);
assert.equal(officeText(sheet, "xlsx"), table);
const changed = officeSave(sheet, "xlsx", "name\tqty\nscrews\t12\t\textra\n\n\t\t=B2*3");
assert.equal(officeText(changed, "xlsx"), "name\tqty\nscrews\t12\t\textra\n\n\t\t=B2*3");

// Slides are marked, and the markers must stay.
const slide = (text: string) => strToU8(`<p:sld><p:txBody><a:bodyPr/><a:p><a:r><a:rPr b="1"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sld>`);
const deck = zipSync({ "ppt/slides/slide1.xml": slide("First"), "ppt/slides/slide2.xml": slide("Second") });
assert.equal(officeText(deck, "pptx"), "=== Slide: 1 ===\nFirst\n=== Slide: 2 ===\nSecond");
const talk = officeSave(deck, "pptx", "=== Slide: 1 ===\nFirst!\nMore\n=== Slide: 2 ===\nSecond");
assert.equal(officeText(talk, "pptx"), "=== Slide: 1 ===\nFirst!\nMore\n=== Slide: 2 ===\nSecond");
assert.throws(() => officeSave(deck, "pptx", "First"), /===/);
assert.throws(() => officeText(strToU8("not a zip"), "docx"), /can open/);

console.log("office ok");
