import { GRID_SIZE } from "./layout.ts";
import { PALETTE } from "./palette.ts";

export type Rgba = { width: number; height: number; data: Uint8ClampedArray };

/**
 * Paints the grid as pixels: cellPx x cellPx pixels per cell, plus marginCells of white all around.
 * In the browser, wrap the result in new ImageData(...) and draw it on a canvas to get a PNG.
 */
export function gridToRgba(grid: Uint8Array, cellPx: number, marginCells: number): Rgba {
  if (grid.length !== GRID_SIZE * GRID_SIZE) throw new RangeError("grid must be 72 x 72 cells");
  if (!Number.isInteger(cellPx) || cellPx < 1) throw new RangeError("cellPx must be a whole number >= 1");
  if (!Number.isInteger(marginCells) || marginCells < 0) throw new RangeError("marginCells must be a whole number >= 0");

  const side = (GRID_SIZE + 2 * marginCells) * cellPx;
  const data = new Uint8ClampedArray(side * side * 4).fill(255); // white, opaque
  for (let cy = 0; cy < GRID_SIZE; cy++) {
    for (let cx = 0; cx < GRID_SIZE; cx++) {
      const color = PALETTE[grid[cy * GRID_SIZE + cx]];
      const x0 = (cx + marginCells) * cellPx;
      const y0 = (cy + marginCells) * cellPx;
      for (let y = y0; y < y0 + cellPx; y++) {
        for (let x = x0; x < x0 + cellPx; x++) {
          const p = (y * side + x) * 4;
          data[p] = color[0];
          data[p + 1] = color[1];
          data[p + 2] = color[2];
        }
      }
    }
  }
  return { width: side, height: side, data };
}
