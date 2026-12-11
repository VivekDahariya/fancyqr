import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MSG_UPLOAD_FAILED, MSG_UPLOAD_LOGIN, MSG_UPLOAD_NETWORK, checkPictureFile, uploadPicture, type UploadedPicture } from "./client-upload.ts";
import { MSG_VIDEO_UPLOAD_FAILED, checkVideoFile, uploadVideoFile, type UploadedVideo } from "./client-video.ts";

// Runs in the browser. Sends a file straight to the storage bucket instead of through this site (a host like Vercel
// refuses request bodies over about 4.5 MB):
//   1. ask the site for a signed address (the site reserves room and checks the account);
//   2. PUT the file to that address (this is the part that shows progress);
//   3. tell the site it has arrived, so it can check the file and keep it.
// When the site says this storage cannot take files from a browser (the local folder used in development), the
// ordinary upload is used instead. Every failure comes back as words for the maker; nothing throws.

export type UploadTarget = { url: string; method: "PUT"; headers: Record<string, string> };
/** Sends the file to the target. Resolves with the HTTP status, or null when it could not be sent at all. */
export type PutFile = (target: UploadTarget, file: Blob, onProgress?: (fraction: number) => void) => Promise<number | null>;
export type DirectOptions = {
  fetchFn?: typeof fetch;
  put?: PutFile;
  /** Called with 0..1 while the file is being sent. */
  onProgress?: (fraction: number) => void;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_HEADERS = 4;

/** The browser's own way of sending a file with progress (fetch cannot report how much has been sent). Never sends cookies. */
export const xhrPut: PutFile = (target, file, onProgress) =>
  new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open(target.method, target.url);
    xhr.withCredentials = false;
    for (const [name, value] of Object.entries(target.headers)) xhr.setRequestHeader(name, value);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, Math.max(0, e.loaded / e.total)));
      };
    }
    xhr.onload = () => resolve(xhr.status);
    xhr.onerror = () => resolve(null);
    xhr.onabort = () => resolve(null);
    xhr.ontimeout = () => resolve(null);
    xhr.send(file);
  });

async function readRecord(response: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The site's own words when it gave some (short ones only), the login message for 401, otherwise the usual failure. */
function wordsFor(status: number, record: Record<string, unknown>, generic: string): string {
  if (typeof record.error === "string" && record.error.length > 0 && record.error.length <= 200) return record.error;
  if (status === 401) return MSG_UPLOAD_LOGIN;
  return generic;
}

/** The address to send to, or null unless it is exactly what the site promises: a plain PUT to an http(s) address. */
function targetFrom(record: Record<string, unknown>): { uploadId: string; target: UploadTarget } | null {
  const { direct, uploadId, url, method, headers } = record;
  if (direct !== true || typeof uploadId !== "string" || !UUID.test(uploadId)) return null;
  if (method !== "PUT" || typeof url !== "string") return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  } catch {
    return null;
  }
  if (typeof headers !== "object" || headers === null || Array.isArray(headers)) return null;
  const entries = Object.entries(headers);
  if (entries.length > MAX_HEADERS || !entries.every(([, v]) => typeof v === "string")) return null;
  return { uploadId, target: { url, method: "PUT", headers: Object.fromEntries(entries) as Record<string, string> } };
}

type Outcome = { kind: "unavailable" } | { kind: "failed"; message: string } | { kind: "done"; status: number; record: Record<string, unknown> };

async function sendDirect(kind: "image" | "video", file: File, generic: string, options: DirectOptions): Promise<Outcome> {
  const fetchFn = options.fetchFn ?? fetch;
  const put = options.put ?? xhrPut;

  let start: Response;
  try {
    start = await fetchFn("/api/media/direct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, size: file.size }),
      credentials: "same-origin",
    });
  } catch {
    return { kind: "failed", message: MSG_UPLOAD_NETWORK };
  }
  const started = await readRecord(start);
  if (start.status === 200 && started.direct === false) return { kind: "unavailable" };
  if (start.status !== 201) return { kind: "failed", message: wordsFor(start.status, started, generic) };
  const plan = targetFrom(started);
  if (!plan) return { kind: "failed", message: generic };

  const finishUrl = `/api/media/direct/${plan.uploadId}/finish`;
  const status = await put(plan.target, file, options.onProgress);
  if (status !== 200) {
    // Give the reserved room back right away instead of leaving it held for an hour. Whatever this answers is not needed.
    try {
      await fetchFn(finishUrl, { method: "POST", credentials: "same-origin" });
    } catch {
      /* the reservation expires by itself */
    }
    return { kind: "failed", message: status === null ? MSG_UPLOAD_NETWORK : generic };
  }
  options.onProgress?.(1);

  let finish: Response;
  try {
    finish = await fetchFn(finishUrl, { method: "POST", credentials: "same-origin" });
  } catch {
    return { kind: "failed", message: MSG_UPLOAD_NETWORK };
  }
  return { kind: "done", status: finish.status, record: await readRecord(finish) };
}

/** Uploads one picture straight to storage (or through the site when storage cannot take it). Never throws. */
export async function uploadPictureDirect(file: File, options: DirectOptions = {}): Promise<Result<UploadedPicture>> {
  const problem = checkPictureFile(file);
  if (problem) return fail(problem);
  const out = await sendDirect("image", file, MSG_UPLOAD_FAILED, options);
  if (out.kind === "unavailable") return uploadPicture(file, options.fetchFn ?? fetch);
  if (out.kind === "failed") return fail(out.message);
  if (out.status === 201) {
    const { id, width, height } = out.record;
    if (typeof id === "string" && UUID.test(id) && Number.isInteger(width) && Number.isInteger(height) && (width as number) > 0 && (height as number) > 0) {
      return ok({ id, width: width as number, height: height as number });
    }
    return fail(MSG_UPLOAD_FAILED);
  }
  return fail(wordsFor(out.status, out.record, MSG_UPLOAD_FAILED));
}

/** Uploads one video straight to storage (or through the site when storage cannot take it). Never throws. */
export async function uploadVideoDirect(file: File, options: DirectOptions = {}): Promise<Result<UploadedVideo>> {
  const problem = checkVideoFile(file);
  if (problem) return fail(problem);
  const out = await sendDirect("video", file, MSG_VIDEO_UPLOAD_FAILED, options);
  if (out.kind === "unavailable") return uploadVideoFile(file, options.fetchFn ?? fetch);
  if (out.kind === "failed") return fail(out.message);
  if (out.status === 201) {
    const { id, kind } = out.record;
    if (typeof id === "string" && UUID.test(id) && kind === "video") return ok({ id });
    return fail(MSG_VIDEO_UPLOAD_FAILED);
  }
  return fail(wordsFor(out.status, out.record, MSG_VIDEO_UPLOAD_FAILED));
}
