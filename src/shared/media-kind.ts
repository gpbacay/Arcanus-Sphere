// Whether a file is a picture or a video, by its name alone: asked by the server, the File System, the chat and what
// looks at them (modules/vision). Only the kinds a browser can open. No imports, so Node can run what uses it.
const PICTURE = /\.(?:png|jpe?g|jfif|webp|gif|bmp|avif)$/i;
const VIDEO = /\.(?:mp4|m4v|webm|mov|ogv|mkv)$/i;

export type MediaKind = "picture" | "video";
/** Null for any other file. */
export const mediaKind = (path: string): MediaKind | null => (PICTURE.test(path) ? "picture" : VIDEO.test(path) ? "video" : null);
