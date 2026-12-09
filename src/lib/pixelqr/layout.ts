// FORMAT VERSION 1
//
// The image is a GRID_SIZE x GRID_SIZE grid of cells (72 x 72):
//   ring 0        solid black frame, one cell wide. The decoder finds the code from it.
//   rings 1..3    the "band": machine-readable cells (804 of them).
//   rings 4..35   the 64 x 64 drawing, 8 colors, entirely the owner's. Row by row, x fastest.
//
// The band's cells are visited in a fixed scattered order ("slots", see slotCell). Slots hold:
//   header   24 bits (16-bit magic + 8-bit version), every bit stored 3 times, black = 1, white = 0
//   key      the 128-bit share token + its CRC-16 (144 bits), stored 5 times, black = 1, white = 0
//   spare    the remaining cells, white
// Header and key cells are only black or white, so reading them never depends on telling colors apart.
// Colors of the drawing are read against two references that are always present and reliable:
// the solid black frame and the white cells of the band (see decode.ts).

export const DRAWING_SIZE = 64;
export const DRAWING_CELLS = DRAWING_SIZE * DRAWING_SIZE;
export const BORDER = 4;
export const GRID_SIZE = DRAWING_SIZE + 2 * BORDER;

export const KEY_BYTES = 16;
export const KEY_BITS = KEY_BYTES * 8;
export const CRC_BITS = 16;
export const KEY_COPY_BITS = KEY_BITS + CRC_BITS;
export const KEY_COPIES = 5;

export const MAGIC = 0xf1a5;
export const FORMAT_VERSION = 1;
export const HEADER_BITS = 24;
export const HEADER_COPIES = 3;
export const HEADER_VALUE = (MAGIC << 8) | FORMAT_VERSION;

const KEY_SLOT = HEADER_BITS * HEADER_COPIES;
export const USED_SLOTS = KEY_SLOT + KEY_COPIES * KEY_COPY_BITS;

/** Distance of a cell from the nearest edge of the grid: 0 for the frame, 1..3 for the band. */
export function ringOf(x: number, y: number): number {
  return Math.min(x, y, GRID_SIZE - 1 - x, GRID_SIZE - 1 - y);
}

function cellsWhere(test: (ring: number) => boolean): number[] {
  const cells: number[] = [];
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      if (test(ringOf(x, y))) cells.push(y * GRID_SIZE + x);
    }
  }
  return cells;
}

export const FRAME_CELLS: readonly number[] = cellsWhere((r) => r === 0);
export const BAND_CELLS: readonly number[] = cellsWhere((r) => r >= 1 && r < BORDER);
export const SLOT_COUNT = BAND_CELLS.length;

// 7 and 804 share no factor, so this visits every band cell exactly once and spreads neighbouring
// slots across the band: damage in one spot hits different bits, not all copies of one bit.
const SLOT_STRIDE = 7;

/** Grid cell index (y * GRID_SIZE + x) of a slot. */
export function slotCell(slot: number): number {
  return BAND_CELLS[(slot * SLOT_STRIDE) % SLOT_COUNT];
}

export function headerSlot(bit: number, copy: number): number {
  return bit + HEADER_BITS * copy;
}

export function keySlot(copy: number, bit: number): number {
  return KEY_SLOT + copy * KEY_COPY_BITS + bit;
}
