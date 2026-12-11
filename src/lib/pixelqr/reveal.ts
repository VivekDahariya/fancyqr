// The animation shown while a scanned code opens its surprise: the code's own drawing blooms in from the middle, holds
// while the surprise is fetched, then dissolves outward. This file holds only the timing and the shapes of the motion
// (no drawing code), so it can be tested.

export const SIDE = 64;
export const CELLS = SIDE * SIDE;
export const INTRO_MS = 900; // every cell has appeared by then
export const EXIT_MS = 550; // every cell has gone by then
export const MIN_SHOW_MS = 1500; // the drawing stays on screen at least this long before it dissolves

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** 0 in the middle of the drawing to 1 in its corners. */
function distance(index: number): number {
  const x = (index % SIDE) + 0.5 - SIDE / 2;
  const y = Math.floor(index / SIDE) + 0.5 - SIDE / 2;
  return Math.hypot(x, y) / ((SIDE / 2) * Math.SQRT2);
}

/** How far cell `index` has bloomed in, 0 to 1, `t` milliseconds after the start. Cells nearer the middle start first. */
export function introProgress(index: number, t: number): number {
  return clamp01((t / INTRO_MS - distance(index) * 0.65) / 0.35);
}

/** How far cell `index` has dissolved, 0 (still there) to 1 (gone), `t` milliseconds after the dissolve began. */
export function exitProgress(index: number, t: number): number {
  return clamp01((t / EXIT_MS - distance(index) * 0.5) / 0.5);
}

/** Slight overshoot, then settle: used for the size of a cell as it blooms in. */
export function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const p = clamp01(x) - 1;
  return 1 + c3 * p * p * p + c1 * p * p;
}

/** The 4096 cell values (0-7) of a drawing string, or null when it is not a valid drawing. */
export function drawingCells(drawing: unknown): Uint8Array | null {
  if (typeof drawing !== "string" || drawing.length !== CELLS || !/^[0-7]+$/.test(drawing)) return null;
  const out = new Uint8Array(CELLS);
  for (let i = 0; i < CELLS; i++) out[i] = drawing.charCodeAt(i) - 48;
  return out;
}

/** How long to wait, after the surprise came back, before the dissolve may begin. */
export function holdRemaining(elapsedMs: number): number {
  return Math.max(0, MIN_SHOW_MS - elapsedMs);
}
