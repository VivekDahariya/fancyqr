import { decodeImage, type Decoded, type ImageLike } from "./decode.ts";
import { buildGrid } from "./encode.ts";
import { DRAWING_CELLS } from "./layout.ts";
import { locateAndDecode } from "./locate.ts";
import { COLOR_COUNT } from "./palette.ts";
import { gridToRgba, type Rgba } from "./raster.ts";
import { fail, ok, type Result } from "./result.ts";
import { bytesToToken, tokenToBytes } from "./token.ts";

// The drawing travels and is stored as a string of 4096 digits (0-7), row by row. The pixel code
// works on a Uint8Array of the same values. These functions convert between the two and wire the
// whole chain together. Nothing here touches the browser or the server: they are plain functions.

const BAD_DRAWING = "The drawing is not valid.";
const BAD_TOKEN = "The secret key is not valid.";

/** "0123..." (4096 digits 0-7) -> cells. Rejects anything else, including look-alike characters. */
export function drawingFromString(text: unknown): Result<Uint8Array> {
  if (typeof text !== "string" || text.length !== DRAWING_CELLS) return fail(BAD_DRAWING);
  const cells = new Uint8Array(DRAWING_CELLS);
  for (let i = 0; i < DRAWING_CELLS; i++) {
    const code = text.charCodeAt(i) - 48; // "0" is 48
    if (code < 0 || code >= COLOR_COUNT) return fail(BAD_DRAWING);
    cells[i] = code;
  }
  return ok(cells);
}

/** cells -> "0123...". The reverse of drawingFromString. */
export function drawingToString(cells: Uint8Array): Result<string> {
  if (!(cells instanceof Uint8Array) || cells.length !== DRAWING_CELLS) return fail(BAD_DRAWING);
  let text = "";
  for (let i = 0; i < DRAWING_CELLS; i++) {
    if (cells[i] >= COLOR_COUNT) return fail(BAD_DRAWING);
    text += String.fromCharCode(48 + cells[i]);
  }
  return ok(text);
}

/**
 * The QR image for a surprise: its drawing string and secret token, painted as pixels.
 * cellPx pixels per cell (16 gives a 1184 px image with the default margin), marginCells of white
 * around it. Put the result on a canvas (new ImageData) to export a PNG.
 */
export function qrImageFromParts(
  drawing: unknown,
  token: unknown,
  cellPx = 16,
  marginCells = 2,
): Result<Rgba> {
  const cells = drawingFromString(drawing);
  if (!cells.ok) return cells;
  const key = tokenToBytes(token);
  if (key === null) return fail(BAD_TOKEN);
  const grid = buildGrid(cells.value, key);
  if (!grid.ok) return grid;
  return ok(gridToRgba(grid.value, cellPx, marginCells));
}

/** What a scanner sends to the server: the secret token and the drawing string. */
export type QrParts = { token: string; drawing: string };

function partsFromDecoded(decoded: Result<Decoded>): Result<QrParts> {
  if (!decoded.ok) return decoded;
  const token = bytesToToken(decoded.value.key);
  if (token === null) return fail("No FancyQR code was found in this image.");
  const drawing = drawingToString(decoded.value.drawing);
  if (!drawing.ok) return drawing;
  return ok({ token, drawing: drawing.value });
}

/** Reads a QR image's pixels (as given by a canvas) back into token + drawing string. */
export function partsFromImage(img: ImageLike): Result<QrParts> {
  return partsFromDecoded(decodeImage(img));
}

/**
 * Reads a code out of a photo or a screenshot: the code may be small, rotated, seen from an angle, with other things
 * around it. A picture that is just the code is read straight away (tryDirect, the default); otherwise, or if that
 * fails, the code is searched for and straightened first. A live camera loop passes tryDirect: false.
 */
export function partsFromPhoto(img: ImageLike, options: { tryDirect?: boolean } = {}): Result<QrParts> {
  if (options.tryDirect !== false) {
    const direct = partsFromDecoded(decodeImage(img));
    if (direct.ok) return direct;
  }
  return partsFromDecoded(locateAndDecode(img));
}

/** A code read out of one camera frame, with where its four frame corners are in that frame (pixels). */
export type FrameParts = QrParts & { corners: { x: number; y: number }[] };

/** Reads one live camera frame: always searches for the code (a frame is never just the code). */
export function partsFromFrame(img: ImageLike): Result<FrameParts> {
  const located = locateAndDecode(img);
  if (!located.ok) return located;
  const parts = partsFromDecoded(located);
  if (!parts.ok) return parts;
  return ok({ ...parts.value, corners: located.value.corners });
}
