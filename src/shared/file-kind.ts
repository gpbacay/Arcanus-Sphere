// What a file is, by its name alone: it decides how the code editor shows it, and how fs.ts reads and writes it.
// Anything not listed is taken for text; fs.ts finds out on reading when it isn't. No imports but media-kind, so Node
// can run what uses it (office.check.ts, workspace/disk.ts).
import { mediaKind } from "./media-kind.ts";

/** Documents whose text Arcanus takes out of a zip of XML (office.ts). */
export type OfficeKind = "docx" | "pptx" | "xlsx" | "odt";
export type FileKind = "picture" | "video" | "audio" | "pdf" | OfficeKind | "binary" | "text";

const AUDIO = /\.(?:mp3|wav|ogg|oga|m4a|aac|flac|opus|weba)$/i;
const OFFICE = /\.(docx|docm|dotx|pptx|pptm|xlsx|xlsm|odt|ods|odp)$/i;
const BINARY =
  /\.(?:zip|7z|rar|gz|bz2|xz|tar|tgz|exe|dll|msi|bin|iso|img|dmg|apk|jar|class|o|obj|so|dylib|wasm|onnx|gguf|safetensors|pyc|woff2?|ttf|otf|eot|sqlite3?|db|dat|pak|doc|xls|ppt|rtfd|heic|heif|tiff?|psd|ai|sketch|fig|glb|fbx|blend|3ds|avi|wmv|flv|mpe?g|3gp|wma|aiff?|mid|midi|epub|mobi)$/i;

export function fileKind(path: string): FileKind {
  const media = mediaKind(path);
  if (media) return media;
  if (/\.ico$/i.test(path)) return "picture";
  if (AUDIO.test(path)) return "audio";
  if (/\.pdf$/i.test(path)) return "pdf";
  const office = OFFICE.exec(path)?.[1].toLowerCase();
  if (office) return office.startsWith("doc") || office === "dotx" ? "docx" : office.startsWith("ppt") ? "pptx" : office.startsWith("xls") ? "xlsx" : "odt";
  return BINARY.test(path) ? "binary" : "text";
}

export const isOffice = (kind: FileKind): kind is OfficeKind => kind === "docx" || kind === "pptx" || kind === "xlsx" || kind === "odt";
/** Whether a file has words to read: to search, to hand to Arcanus, to show as text. */
export const readable = (path: string) => {
  const kind = fileKind(path);
  return kind === "text" || kind === "pdf" || isOffice(kind);
};

const TYPES: Record<string, string> = {
  pdf: "application/pdf", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", ogv: "video/ogg", mkv: "video/x-matroska",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", opus: "audio/ogg", weba: "audio/webm",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
export const mimeOf = (path: string) => TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** A file's bytes as text, or null when they aren't text: a zero byte, or not UTF-8 (or UTF-16 with its mark). Saving
 *  such a file as text would ruin it. */
export function decodeText(bytes: Uint8Array): string | null {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "";
  if (!utf16 && bytes.includes(0)) return null;
  try {
    return new TextDecoder(utf16 || "utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
