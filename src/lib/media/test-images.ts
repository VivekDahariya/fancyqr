// Pictures made on the fly for tests (not shipped to users).
import { crc32 } from "node:zlib";
import sharp from "sharp";

export const SECRET = "SECRET-LOCATION-12345";

export async function jpeg(width: number, height: number, opts: { exif?: boolean; orientation?: number } = {}): Promise<Uint8Array> {
  let img = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } });
  if (opts.exif) img = img.withExif({ IFD0: { ImageDescription: SECRET, Copyright: SECRET }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 34/1 56/1", GPSLongitudeRef: "E", GPSLongitude: "77/1 35/1 12/1" } });
  if (opts.orientation) img = img.withMetadata({ orientation: opts.orientation });
  return new Uint8Array(await img.jpeg().toBuffer());
}

export async function png(width: number, height: number, alpha = false): Promise<Uint8Array> {
  const img = sharp({ create: { width, height, channels: alpha ? 4 : 3, background: alpha ? { r: 10, g: 200, b: 10, alpha: 0.4 } : { r: 10, g: 200, b: 10 } } });
  return new Uint8Array(await img.png().toBuffer());
}

export async function webp(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: { r: 20, g: 20, b: 220 } } }).webp().toBuffer());
}

/** A PNG with a text chunk (where cameras and editors leave notes) inserted right after the header. */
export function pngWithTextChunk(data: Uint8Array, text: string): Uint8Array {
  const body = new TextEncoder().encode(`Comment\0${text}`);
  const type = new TextEncoder().encode("tEXt");
  const chunk = new Uint8Array(12 + body.length);
  new DataView(chunk.buffer).setUint32(0, body.length);
  chunk.set(type, 4);
  chunk.set(body, 8);
  new DataView(chunk.buffer).setUint32(8 + body.length, crc32(chunk.subarray(4, 8 + body.length)));
  const at = 8 + 25; // signature + the 25-byte IHDR chunk
  return new Uint8Array([...data.subarray(0, at), ...chunk, ...data.subarray(at)]);
}

export const containsText = (data: Uint8Array, text: string) => Buffer.from(data).includes(Buffer.from(text));
