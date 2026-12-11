import type { MediaKind } from "./config.ts";

// The name a saved file gets on the viewer's device, and the header that makes the browser save it.
// Both are built here from the file's kind, its recorded type and a few characters of its id, never from anything
// the maker typed or the browser sent, so no name can carry a path, a quote or a line break.

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export function downloadFilename(kind: MediaKind, mime: string, id: string): string {
  const ext = Object.prototype.hasOwnProperty.call(EXTENSIONS, mime) ? EXTENSIONS[mime] : "bin";
  const tag = id.replace(/[^0-9a-f]/gi, "").slice(0, 8).toLowerCase() || "file";
  return `fancyqr-${kind === "video" ? "video" : "picture"}-${tag}.${ext}`;
}

const SAFE_NAME = /^[A-Za-z0-9._-]{1,80}$/;

/** The Content-Disposition value that saves a file under this name. A name with anything unusual in it is replaced, not escaped. */
export function attachmentDisposition(filename: string): string {
  return `attachment; filename="${SAFE_NAME.test(filename) ? filename : "fancyqr-download"}"`;
}
