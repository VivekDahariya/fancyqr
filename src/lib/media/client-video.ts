import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MSG_UPLOAD_LOGIN, MSG_UPLOAD_NETWORK } from "./client-upload.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_EMPTY_FILE } from "./messages.ts";
import { MSG_VIDEO_TOO_BIG, MSG_VIDEO_TYPE } from "./video-messages.ts";

// Runs in the browser. These checks only save a pointless upload: the server checks everything again
// from the real bytes and is the only authority.

/** What the file chooser offers. The extensions help pickers that do not know the types. */
export const VIDEO_ACCEPT = "video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.m4v,.mov,.webm";
const ALLOWED_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm", "video/x-m4v"]);

export const MSG_VIDEO_UPLOAD_FAILED = "The video could not be uploaded. Please try again.";
export const MSG_VIDEO_UNPLAYABLE = "This browser cannot play that video. Export it as an H.264 MP4 and try again.";

/** What a video's box is sized from when the browser does not say in time. */
export const FALLBACK_VIDEO_SIZE = { width: 1920, height: 1080 } as const;
/** How long to wait for the browser to read the start of the video. */
export const METADATA_WAIT_MS = 4000;

export type VideoSize = { width: number; height: number };
export type UploadedVideo = { id: string };

/** Why this file is not worth sending, or null. An empty type is let through: the server decides from the bytes. */
export function checkVideoFile(file: { size: number; type: string }): string | null {
  if (file.size === 0) return MSG_EMPTY_FILE;
  if (file.size > MEDIA_LIMITS.videoBytes) return MSG_VIDEO_TOO_BIG;
  if (file.type !== "" && !ALLOWED_TYPES.has(file.type)) return MSG_VIDEO_TYPE;
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Sends one video to /api/media/video. Never throws: every failure comes back as words for the maker. */
export async function uploadVideoFile(file: File, fetchFn: typeof fetch = fetch): Promise<Result<UploadedVideo>> {
  const problem = checkVideoFile(file);
  if (problem) return fail(problem);

  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await fetchFn("/api/media/video", { method: "POST", body: form, credentials: "same-origin" });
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
    const { id, kind } = record;
    if (typeof id === "string" && UUID.test(id) && kind === "video") return ok({ id });
    return fail(MSG_VIDEO_UPLOAD_FAILED);
  }
  if (typeof record.error === "string" && record.error.length > 0 && record.error.length <= 200) return fail(record.error);
  if (response.status === 401) return fail(MSG_UPLOAD_LOGIN);
  return fail(MSG_VIDEO_UPLOAD_FAILED);
}

/** The part of the browser that reads a video's header. Injected so the logic can be tested without a browser. */
export type VideoEnv = {
  objectUrl: (file: Blob) => string;
  release: (url: string) => void;
  /** `done` settles once the browser has read the header (rejects if it cannot play the file); `cancel` stops loading. */
  loadMetadata: (url: string) => { done: Promise<VideoSize>; cancel: () => void };
};

export const browserVideoEnv: VideoEnv = {
  objectUrl: (file) => URL.createObjectURL(file),
  release: (url) => URL.revokeObjectURL(url),
  loadMetadata: (url) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    const done = new Promise<VideoSize>((resolve, reject) => {
      video.onloadedmetadata = () => resolve({ width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => reject(new Error("unplayable"));
    });
    video.src = url;
    return {
      done,
      cancel: () => {
        video.onloadedmetadata = null;
        video.onerror = null;
        video.removeAttribute("src");
        video.load(); // lets go of the file
      },
    };
  },
};

/**
 * The size of a video as the browser shows it (a phone video turned on its side already has width and height swapped).
 * A browser that cannot play the file at all is an error; one that is only slow gets the usual wide shape.
 */
export async function measureVideo(file: Blob, env: VideoEnv = browserVideoEnv, waitMs: number = METADATA_WAIT_MS): Promise<Result<VideoSize>> {
  let url: string;
  try {
    url = env.objectUrl(file);
  } catch {
    return ok({ ...FALLBACK_VIDEO_SIZE });
  }
  let handle: ReturnType<VideoEnv["loadMetadata"]> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    handle = env.loadMetadata(url);
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), waitMs);
    });
    const size = await Promise.race([handle.done, timeout]);
    if (size === null) return ok({ ...FALLBACK_VIDEO_SIZE });
    const { width, height } = size;
    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) return ok({ width, height });
    return ok({ ...FALLBACK_VIDEO_SIZE });
  } catch {
    return fail(MSG_VIDEO_UNPLAYABLE);
  } finally {
    clearTimeout(timer);
    handle?.cancel();
    env.release(url);
  }
}

/**
 * Checks a chosen video, makes sure this browser can play it, then uploads it (with `upload` when given, for example straight
 * to storage; otherwise through the site). Nothing is sent if the file
 * cannot work, so a bad file never costs an upload (or any of the account's space).
 */
export async function prepareVideo(
  file: File,
  deps: { fetchFn?: typeof fetch; env?: VideoEnv; waitMs?: number; upload?: (file: File) => Promise<Result<UploadedVideo>> } = {},
): Promise<Result<{ id: string } & VideoSize>> {
  const problem = checkVideoFile(file);
  if (problem) return fail(problem);
  const size = await measureVideo(file, deps.env ?? browserVideoEnv, deps.waitMs ?? METADATA_WAIT_MS);
  if (!size.ok) return fail(size.error);
  const uploaded = await (deps.upload ?? ((f: File) => uploadVideoFile(f, deps.fetchFn ?? fetch)))(file);
  if (!uploaded.ok) return fail(uploaded.error);
  return ok({ id: uploaded.value.id, width: size.value.width, height: size.value.height });
}
