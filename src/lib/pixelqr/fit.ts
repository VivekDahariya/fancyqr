/**
 * Shrinks a picture's size, keeping its shape, until it has at most maxPixels pixels in total.
 * A picture that is already small enough keeps its size. Used before reading a big photo into
 * memory, so a 50-megapixel photo cannot exhaust a phone's memory.
 */
export function fitWithin(width: number, height: number, maxPixels: number): { width: number; height: number } {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError("width and height must be whole numbers >= 1");
  }
  if (!Number.isFinite(maxPixels) || maxPixels < 1) throw new RangeError("maxPixels must be >= 1");
  if (width * height <= maxPixels) return { width, height };
  const scale = Math.sqrt(maxPixels / (width * height));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}
