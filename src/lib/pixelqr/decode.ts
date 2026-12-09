import { crc16 } from "./crc.ts";
import {
  BAND_CELLS,
  BORDER,
  CRC_BITS,
  DRAWING_CELLS,
  DRAWING_SIZE,
  FRAME_CELLS,
  GRID_SIZE,
  HEADER_BITS,
  HEADER_COPIES,
  HEADER_VALUE,
  KEY_BITS,
  KEY_BYTES,
  KEY_COPIES,
  KEY_COPY_BITS,
  headerSlot,
  keySlot,
  slotCell,
} from "./layout.ts";
import { COLOR_COUNT, PALETTE } from "./palette.ts";
import { fail, ok, type Result } from "./result.ts";

/** Pixels as the browser's ImageData gives them: RGBA, 4 numbers per pixel, row by row. */
export type ImageLike = { width: number; height: number; data: ArrayLike<number> };

export type Decoded = {
  drawing: Uint8Array; // 4096 palette indexes, row by row
  key: Uint8Array; // the 16-byte share token
  ambiguousCells: number; // drawing cells whose color was a close call (0 for a clean image)
};

const MIN_CELL_PX = 4;
const MAX_PIXELS = 36_000_000;
const NOT_FOUND = "No FancyQR code was found in this image.";

function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = q * total;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= target) return v;
  }
  return 255;
}

function keyFromBits(bits: number[]): Uint8Array | null {
  const bytes = new Uint8Array(KEY_BYTES);
  for (let i = 0; i < KEY_BITS; i++) {
    if (bits[i]) bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  let crc = 0;
  for (let i = 0; i < CRC_BITS; i++) crc = (crc << 1) | bits[KEY_BITS + i];
  return crc16(bytes) === crc ? bytes : null;
}

/**
 * Reads a FancyQR image: finds the black frame, samples every cell, tries the four rotations until
 * the header and the key's checksum validate, then reads the drawing against the image's own black and white references.
 * Never throws for bad input; returns { ok: false } instead.
 */
export function decodeImage(img: ImageLike): Result<Decoded> {
  const { width, height, data } = img;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !data ||
    data.length !== width * height * 4
  ) {
    return fail("The image data is not valid.");
  }
  if (width * height > MAX_PIXELS) return fail("The image is too large.");
  if (width < GRID_SIZE * MIN_CELL_PX || height < GRID_SIZE * MIN_CELL_PX) {
    return fail("The image is too small to read.");
  }

  // 1. Brightness of every pixel, and the darkest/brightest levels in the picture.
  const pixels = width * height;
  const lum = new Uint8Array(pixels);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < pixels; i++, p += 4) {
    const l = ((299 * data[p] + 587 * data[p + 1] + 114 * data[p + 2]) / 1000) | 0;
    lum[i] = l;
    hist[l]++;
  }
  const lo = percentile(hist, pixels, 0.005);
  const hi = percentile(hist, pixels, 0.995);
  if (hi - lo < 80) return fail(NOT_FOUND);
  const darkLimit = lo + 0.4 * (hi - lo);

  // 2. The frame is the outermost run of dark rows/columns: find the code's bounding box.
  const rowDark = new Uint32Array(height);
  const colDark = new Uint32Array(width);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (lum[y * width + x] < darkLimit) {
        rowDark[y]++;
        colDark[x]++;
      }
    }
  }
  let maxRow = 0;
  for (let y = 0; y < height; y++) if (rowDark[y] > maxRow) maxRow = rowDark[y];
  let maxCol = 0;
  for (let x = 0; x < width; x++) if (colDark[x] > maxCol) maxCol = colDark[x];
  if (maxRow === 0 || maxCol === 0) return fail(NOT_FOUND);
  // Half-way point of the darkest row/column: a blurred or noisy frame edge counts from where it is
  // half dark, which does not bias the box inward the way a stricter cut-off would.
  const rowLimit = 0.5 * maxRow;
  const colLimit = 0.5 * maxCol;
  let top = 0;
  while (top < height && rowDark[top] < rowLimit) top++;
  let bottom = height - 1;
  while (bottom >= 0 && rowDark[bottom] < rowLimit) bottom--;
  let left = 0;
  while (left < width && colDark[left] < colLimit) left++;
  let right = width - 1;
  while (right >= 0 && colDark[right] < colLimit) right--;
  const boxW = right - left + 1;
  const boxH = bottom - top + 1;
  // The box is measured, so allow a little measurement error below the exact minimum.
  const minBox = GRID_SIZE * MIN_CELL_PX * 0.95;
  if (boxW < minBox || boxH < minBox) return fail(NOT_FOUND);
  if (Math.abs(boxW - boxH) > 0.03 * Math.max(boxW, boxH)) return fail(NOT_FOUND);

  // 3. Average color of the middle half of every cell.
  const cw = boxW / GRID_SIZE;
  const ch = boxH / GRID_SIZE;
  const cellRgb = new Float32Array(GRID_SIZE * GRID_SIZE * 3);
  const cellLum = new Float32Array(GRID_SIZE * GRID_SIZE);
  for (let gy = 0; gy < GRID_SIZE; gy++) {
    const ya = Math.round(top + (gy + 0.25) * ch);
    const yb = Math.max(ya + 1, Math.round(top + (gy + 0.75) * ch));
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const xa = Math.round(left + (gx + 0.25) * cw);
      const xb = Math.max(xa + 1, Math.round(left + (gx + 0.75) * cw));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let py = ya; py < yb; py++) {
        for (let px = xa; px < xb; px++) {
          const p = (py * width + px) * 4;
          r += data[p];
          g += data[p + 1];
          b += data[p + 2];
          n++;
        }
      }
      const o = gy * GRID_SIZE + gx;
      cellRgb[o * 3] = r / n;
      cellRgb[o * 3 + 1] = g / n;
      cellRgb[o * 3 + 2] = b / n;
      cellLum[o] = (299 * r + 587 * g + 114 * b) / (1000 * n);
    }
  }

  // 4. Black level = the frame (known black). White level = bright end of the band (it is about half white).
  let blackSum = 0;
  for (const c of FRAME_CELLS) blackSum += cellLum[c];
  const blackRef = blackSum / FRAME_CELLS.length;
  const bandLum = BAND_CELLS.map((c) => cellLum[c]).sort((a, b) => a - b);
  const whiteRef = bandLum[Math.floor(0.9 * (bandLum.length - 1))];
  if (whiteRef - blackRef < 60) return fail(NOT_FOUND);
  const threshold = (blackRef + whiteRef) / 2;
  let brightFrameCells = 0;
  for (const c of FRAME_CELLS) if (cellLum[c] > threshold) brightFrameCells++;
  if (brightFrameCells > 0.05 * FRAME_CELLS.length) return fail(NOT_FOUND);

  // 5. Try the four rotations; the right one is where the header and the key checksum are valid.
  for (let k = 0; k < 4; k++) {
    const physical = (canonicalIndex: number): number => {
      let x = canonicalIndex % GRID_SIZE;
      let y = (canonicalIndex - x) / GRID_SIZE;
      for (let i = 0; i < k; i++) {
        const nx = GRID_SIZE - 1 - y;
        y = x;
        x = nx;
      }
      return y * GRID_SIZE + x;
    };
    const bitAt = (slot: number): number => (cellLum[physical(slotCell(slot))] < threshold ? 1 : 0);

    let header = 0;
    for (let i = 0; i < HEADER_BITS; i++) {
      let ones = 0;
      for (let c = 0; c < HEADER_COPIES; c++) ones += bitAt(headerSlot(i, c));
      header = (header << 1) | (ones * 2 > HEADER_COPIES ? 1 : 0);
    }
    if (header !== HEADER_VALUE) continue;

    const copies: number[][] = [];
    for (let c = 0; c < KEY_COPIES; c++) {
      const bits: number[] = [];
      for (let j = 0; j < KEY_COPY_BITS; j++) bits.push(bitAt(keySlot(c, j)));
      copies.push(bits);
    }
    const voted: number[] = [];
    for (let j = 0; j < KEY_COPY_BITS; j++) {
      let ones = 0;
      for (let c = 0; c < KEY_COPIES; c++) ones += copies[c][j];
      voted.push(ones * 2 > KEY_COPIES ? 1 : 0);
    }
    let key = keyFromBits(voted);
    if (!key) {
      for (const bits of copies) {
        key = keyFromBits(bits);
        if (key) break;
      }
    }
    if (!key) continue;

    // 6. Predict how this image shows each palette color from its black and white references
    //    (per channel, so a color cast, contrast change or brightness shift is corrected), then
    //    name every drawing cell by the nearest predicted color.
    const blackRgb = [0, 0, 0];
    for (const c of FRAME_CELLS) for (let ch3 = 0; ch3 < 3; ch3++) blackRgb[ch3] += cellRgb[c * 3 + ch3] / FRAME_CELLS.length;
    const whiteRgb = [0, 0, 0];
    for (let ch3 = 0; ch3 < 3; ch3++) {
      const values: number[] = [];
      for (const c of BAND_CELLS) if (cellLum[c] > threshold) values.push(cellRgb[c * 3 + ch3]);
      if (values.length < 20) return fail(NOT_FOUND);
      values.sort((a, b) => a - b);
      whiteRgb[ch3] = values[values.length >> 1]; // median: a few colored cells cannot pull it
      if (whiteRgb[ch3] - blackRgb[ch3] < 60) return fail(NOT_FOUND);
    }
    const refs: number[][] = PALETTE.map((nominal) =>
      nominal.map((v, ch3) => blackRgb[ch3] + ((whiteRgb[ch3] - blackRgb[ch3]) * v) / 255),
    );
    const drawing = new Uint8Array(DRAWING_CELLS);
    let ambiguous = 0;
    for (let y = 0; y < DRAWING_SIZE; y++) {
      for (let x = 0; x < DRAWING_SIZE; x++) {
        const o = physical((y + BORDER) * GRID_SIZE + (x + BORDER));
        const r = cellRgb[o * 3];
        const g = cellRgb[o * 3 + 1];
        const b = cellRgb[o * 3 + 2];
        let best = 0;
        let bestD = Infinity;
        let second = Infinity;
        for (let i = 0; i < COLOR_COUNT; i++) {
          const d = (r - refs[i][0]) ** 2 + (g - refs[i][1]) ** 2 + (b - refs[i][2]) ** 2;
          if (d < bestD) {
            second = bestD;
            bestD = d;
            best = i;
          } else if (d < second) {
            second = d;
          }
        }
        drawing[y * DRAWING_SIZE + x] = best;
        if (bestD > 0.36 * second) ambiguous++;
      }
    }
    return ok({ drawing, key, ambiguousCells: ambiguous });
  }
  return fail(NOT_FOUND);
}
