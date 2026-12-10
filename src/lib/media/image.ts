import sharp from "sharp";
import { fail, ok, type Result } from "../pixelqr/result.ts";
import { MEDIA_LIMITS } from "./config.ts";
import { MSG_BAD_IMAGE, MSG_EMPTY_FILE, MSG_IMAGE_TOO_BIG, MSG_IMAGE_TYPE } from "./messages.ts";
import { IMAGE_MIME, sniffImage, type ImageFormat } from "./sniff.ts";

/** Longest side of a stored picture, in pixels. A slide is never shown larger than a screen, so more is wasted bytes. */
export const IMAGE_MAX_SIDE = 2400;
/** Refuse to even decode pictures with more pixels than this (a small file can hold a huge picture). */
export const IMAGE_MAX_INPUT_PIXELS = 50_000_000;

export type ProcessedImage = { data: Uint8Array; format: ImageFormat; mime: string; width: number; height: number };

/**
 * Turns an uploaded picture into the file that is stored. The picture is decoded and written again, so
 * everything that is not pixels is gone: EXIF (camera, date, GPS position), comments, thumbnails and any
 * data hidden after the image. A phone photo keeps its upright orientation. Animated files keep their
 * first frame. The format is the one the bytes really are, never the one claimed.
 */
export async function processImage(input: Uint8Array): Promise<Result<ProcessedImage>> {
  if (input.length === 0) return fail(MSG_EMPTY_FILE);
  if (input.length > MEDIA_LIMITS.imageBytes) return fail(MSG_IMAGE_TOO_BIG);
  const format = sniffImage(input);
  if (format === null) return fail(MSG_IMAGE_TYPE);
  try {
    let img = sharp(input, { limitInputPixels: IMAGE_MAX_INPUT_PIXELS, failOn: "error", sequentialRead: true })
      .rotate() // applies the EXIF orientation to the pixels; the tag itself is dropped below
      .resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: "inside", withoutEnlargement: true });
    // No withMetadata(): sharp then writes none of the input's metadata.
    img = format === "jpeg" ? img.jpeg({ quality: 85 }) : format === "png" ? img.png({ compressionLevel: 9 }) : img.webp({ quality: 85 });
    const { data, info } = await img.toBuffer({ resolveWithObject: true });
    if (data.length === 0) return fail(MSG_BAD_IMAGE);
    if (data.length > MEDIA_LIMITS.imageBytes) return fail(MSG_IMAGE_TOO_BIG);
    if (!(info.width > 0 && info.height > 0)) return fail(MSG_BAD_IMAGE);
    return ok({ data: new Uint8Array(data.buffer, data.byteOffset, data.length), format, mime: IMAGE_MIME[format], width: info.width, height: info.height });
  } catch {
    return fail(MSG_BAD_IMAGE);
  }
}
