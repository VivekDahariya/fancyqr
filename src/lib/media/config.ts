// Limits and allowed types for uploaded files, in one place.

const MB = 1024 * 1024;

export const MEDIA_LIMITS = {
  imageBytes: 5 * MB,
  videoBytes: 50 * MB,
  /** Everything one account has uploaded, across all its surprises and unused uploads. */
  accountBytes: 150 * MB,
} as const;

export type MediaKind = "image" | "video";

export const MEDIA_TYPES: Readonly<Record<string, MediaKind>> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/webp": "image",
  "video/mp4": "video",
  "video/webm": "video",
};

export function mediaKindFor(mime: unknown): MediaKind | null {
  return typeof mime === "string" && Object.prototype.hasOwnProperty.call(MEDIA_TYPES, mime) ? MEDIA_TYPES[mime] : null;
}
