import { crc16 } from "./crc.ts";
import {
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
import { BLACK, COLOR_COUNT, WHITE } from "./palette.ts";
import { fail, ok, type Result } from "./result.ts";

/**
 * Builds the full 72 x 72 grid (one palette index 0-7 per cell) from the owner's 64 x 64 drawing
 * (4096 palette indexes, row by row) and the 16-byte share token.
 */
export function buildGrid(drawing: Uint8Array, key: Uint8Array): Result<Uint8Array> {
  if (!(drawing instanceof Uint8Array) || drawing.length !== DRAWING_CELLS) {
    return fail("The drawing must have exactly 4096 cells.");
  }
  for (let i = 0; i < DRAWING_CELLS; i++) {
    if (drawing[i] >= COLOR_COUNT) return fail("The drawing can only use the 8 palette colors.");
  }
  if (!(key instanceof Uint8Array) || key.length !== KEY_BYTES) {
    return fail("The key must be exactly 16 bytes.");
  }

  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE); // every cell starts white
  for (const cell of FRAME_CELLS) grid[cell] = BLACK;

  for (let y = 0; y < DRAWING_SIZE; y++) {
    for (let x = 0; x < DRAWING_SIZE; x++) {
      grid[(y + BORDER) * GRID_SIZE + (x + BORDER)] = drawing[y * DRAWING_SIZE + x];
    }
  }

  const put = (slot: number, value: number) => {
    grid[slotCell(slot)] = value;
  };

  for (let i = 0; i < HEADER_BITS; i++) {
    const bit = (HEADER_VALUE >> (HEADER_BITS - 1 - i)) & 1;
    for (let c = 0; c < HEADER_COPIES; c++) put(headerSlot(i, c), bit ? BLACK : WHITE);
  }

  const bits: number[] = [];
  for (let i = 0; i < KEY_BITS; i++) bits.push((key[i >> 3] >> (7 - (i & 7))) & 1);
  const crc = crc16(key);
  for (let i = 0; i < CRC_BITS; i++) bits.push((crc >> (CRC_BITS - 1 - i)) & 1);
  for (let c = 0; c < KEY_COPIES; c++) {
    for (let j = 0; j < KEY_COPY_BITS; j++) put(keySlot(c, j), bits[j] ? BLACK : WHITE);
  }

  return ok(grid);
}
