import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";

// Runs in the browser. These checks only save a pointless upload: the server checks everything again
// from the real bytes and is the only authority.

export const PICTURE_ACCEPT = "image/jpeg,image/png,image/webp";
const ALLOWED_TYPES = new Set(PICTURE_ACCEPT.split(","));

export type UploadedPicture = { id: string; width: number; height: number };

export const MSG_UPLOAD_NETWORK = "The upload did not go through. Check your connection and try again.";
export const MSG_UPLOAD_FAILED = "The picture could not be uploaded. Please try again.";
export const MSG_UPLOAD_LOGIN = "Please log in again to upload pictures.";

/** Why this file is not worth sending, or null. An empty type is let through: the server decides from the bytes. */
export function checkPictureFile(file: { size: number; type: string }): string | null {
  if (file.size === 0) return MSG_EMPTY_FILE;
  if (file.size > MEDIA_LIMITS.imageBytes) return MSG_IMAGE_TOO_BIG;
  if (file.type !== "" && !ALLOWED_TYPES.has(file.type)) return MSG_IMAGE_TYPE;
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Sends one picture to /api/media. Never throws: every failure comes back as words for the maker. */
export async function uploadPicture(file: File, fetchFn: typeof fetch = fetch): Promise<Result<UploadedPicture>> {
  const problem = checkPictureFile(file);
  if (problem) return fail(problem);

  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await fetchFn("/api/media", { method: "POST", body: form, credentials: "same-origin" });
  } catch {
    return fail(MSG_UPLOAD_NETWORK);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // not JSON: handled below by status
  }
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

  if (response.status === 201) {
    const { id, width, height } = record;
    if (typeof id === "string" && UUID.test(id) && Number.isInteger(width) && Number.isInteger(height) && (width as number) > 0 && (height as number) > 0) {
      return ok({ id, width: width as number, height: height as number });
    }
    return fail(MSG_UPLOAD_FAILED);
  }
  if (typeof record.error === "string" && record.error.length > 0 && record.error.length <= 200) return fail(record.error);
  if (response.status === 401) return fail(MSG_UPLOAD_LOGIN);
  return fail(MSG_UPLOAD_FAILED);
}
