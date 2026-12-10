// What a file really is, judged by its first bytes. The type a browser or a user claims is never trusted.

export type ImageFormat = "jpeg" | "png" | "webp";

export const IMAGE_MIME: Readonly<Record<ImageFormat, string>> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export const IMAGE_EXTENSION: Readonly<Record<ImageFormat, string>> = {
  jpeg: "jpg",
  png: "png",
  webp: "webp",
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(b: Uint8Array, at: number, bytes: readonly number[]): boolean {
  if (b.length < at + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) if (b[at + i] !== bytes[i]) return false;
  return true;
}

/** JPEG, PNG or WebP by signature; null for anything else (including empty and truncated files). */
export function sniffImage(b: Uint8Array): ImageFormat | null {
  if (startsWith(b, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(b, 0, PNG_SIGNATURE)) return "png";
  // WebP is a RIFF container: "RIFF", a 4-byte size, then "WEBP".
  if (startsWith(b, 0, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, 8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  return null;
}
