import type { Storage } from "../storage/types.ts";
import { attachmentDisposition } from "./download-name.ts";
import { parseRange } from "./range.ts";

/**
 * Headers for every stored file that is sent out. The type is the one recorded when the file was checked,
 * never sniffed again by the browser; the sandbox policy stops anything from running if someone opens the
 * address directly; nothing is cached by shared caches or kept on disk.
 */
export function mediaHeaders(mime: string, filename?: string): Record<string, string> {
  return {
    "Content-Type": mime,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control": "private, no-store",
    "Content-Disposition": filename === undefined ? "inline" : attachmentDisposition(filename),
    "Accept-Ranges": "bytes",
  };
}

/**
 * The response for a stored file, honouring a Range header. A file missing from storage is a 404.
 * With a filename the browser is told to save the file under that name instead of showing it.
 */
export async function serveStoredFile(storage: Storage, key: string, mime: string, rangeHeader: string | null, options: { filename?: string } = {}): Promise<Response> {
  const stat = await storage.stat(key);
  if (!stat) return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const headers = mediaHeaders(mime, options.filename);
  const r = parseRange(rangeHeader, stat.size);
  if (r.kind === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${stat.size}` } });
  if (r.kind === "partial") {
    const body = await storage.read(key, r.range);
    if (!body) return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
    return new Response(body, { status: 206, headers: { ...headers, "Content-Range": `bytes ${r.range.start}-${r.range.end}/${stat.size}`, "Content-Length": String(r.range.end - r.range.start + 1) } });
  }
  const body = await storage.read(key);
  if (!body) return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new Response(body, { status: 200, headers: { ...headers, "Content-Length": String(stat.size) } });
}
