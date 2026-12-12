import { DRAWING_CELLS, DRAWING_SIZE } from "./layout.ts";
import { PALETTE } from "./palette.ts";
import type { Rgba } from "./raster.ts";

// Turning a picture into a drawing: the 64 x 64 cells of the board, each one of the 8 colors.
//
//   1. crop    A square part of the picture, chosen by a zoom and a position (cropRect).
//   Then, depending on the look:
//
//   "smooth"  (voteCells) Every picture pixel inside a cell is first matched to its closest of the 8 colors, as the eye
//             sees color (Lab), after brightness, contrast and color strength are applied to that pixel. The cell takes
//             the color that most of its area voted for (pixels cut by a cell border count by the part inside). Nothing
//             is blended, so edges stay sharp and small saturated details survive: good for logos and drawings.
//             A tie goes to the lower color number (white first).
//   "dotted"  (averageCells, adjustCells, quantize) Every cell is the exact area-weighted average of its pixels in linear
//             light, adjusted the same way, and the leftover error of each cell is spread onto its neighbours
//             (Floyd-Steinberg, left to right and back), so a color the palette lacks (a grey, a skin tone) appears as a
//             pattern of the colors it has: good for photos. This needs the average tone of a cell, so it does not vote.
//             Which color a dotted cell takes depends on the cell: near greys use the Lab match, so a grey becomes
//             white and black dots; colored cells use the closest in linear light, the space the error is carried in,
//             so a muted blue or teal can mix the saturated colors it needs. (Measured on 11 typical colors, after
//             blurring the result like an eye does: average color error 8.4 against 12.1 for Lab alone and 10.0 for
//             linear light alone, with greys and skin tones no worse than with Lab alone.)
//
// Everything here is plain arithmetic on arrays, so the same picture and settings always give the same drawing.

export type PhotoView = {
  /** 1 = the whole short side of the picture, 4 = a quarter of it. */
  zoom: number;
  /** 0..1: where the square sits along the picture's long side (0 = left or top edge, 1 = right or bottom edge). */
  x: number;
  y: number;
};

export type PhotoLook = {
  mode: "smooth" | "dotted";
  /** Added to lightness, -40..40. */
  brightness: number;
  /** Multiplies the distance from mid lightness, 0.5..2. */
  contrast: number;
  /** Multiplies how colorful every color is, 0..3. 1 = as it is. */
  color: number;
};

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const BRIGHTNESS_RANGE = [-40, 40] as const;
export const CONTRAST_RANGE = [0.5, 2] as const;
export const COLOR_RANGE = [0, 3] as const;

export const DEFAULT_VIEW: PhotoView = { zoom: 1, x: 0.5, y: 0.5 };
export const DEFAULT_LOOK: PhotoLook = { mode: "smooth", brightness: 0, contrast: 1, color: 1 };

/** Pictures larger than this are refused before anything is decoded (it protects the visitor's own browser). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_SOURCE_PIXELS = 100_000_000;
/** The picture is shrunk until its short side is this long before it is averaged: 64 cells with 24 pixels each at zoom 1. */
export const WORKING_SHORT_SIDE = 1536;

function clamp(v: number, lo: number, hi: number, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(hi, Math.max(lo, v));
}

/** The size the picture should be shrunk to before averaging (never enlarged). */
export function workingSize(width: number, height: number): { width: number; height: number } {
  const short = Math.min(width, height);
  if (short <= WORKING_SHORT_SIDE) return { width, height };
  const f = WORKING_SHORT_SIDE / short;
  return { width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)) };
}

/** The square (in picture pixels) that a view selects. */
export function cropRect(width: number, height: number, view: PhotoView): { left: number; top: number; side: number } {
  const zoom = clamp(view.zoom, ZOOM_MIN, ZOOM_MAX, 1);
  const px = clamp(view.x, 0, 1, 0.5);
  const py = clamp(view.y, 0, 1, 0.5);
  const side = Math.min(width, height) / zoom;
  return { left: px * (width - side), top: py * (height - side), side };
}

// ---------- color math ----------

const SRGB_TO_LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
});

const XN = 0.95047;
const ZN = 1.08883;
const EPS = 0.008856;

function labF(t: number): number {
  return t > EPS ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}
function labFInv(t: number): number {
  const t3 = t * t * t;
  return t3 > EPS ? t3 : (t - 16 / 116) / 7.787;
}

/** Linear-light RGB (0..1) to Lab (D65). */
export function linearToLab(r: number, g: number, b: number): [number, number, number] {
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / XN;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / ZN;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Lab (D65) to linear-light RGB, each channel clipped to 0..1. */
export function labToLinear(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const x = XN * labFInv(fy + a / 500);
  const y = labFInv(fy);
  const z = ZN * labFInv(fy - b / 200);
  const r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z;
  const g = -0.969266 * x + 1.8760108 * y + 0.041556 * z;
  const bl = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z;
  return [Math.min(1, Math.max(0, r)), Math.min(1, Math.max(0, g)), Math.min(1, Math.max(0, bl))];
}

const PALETTE_LINEAR: ReadonlyArray<readonly [number, number, number]> = PALETTE.map(
  (c) => [SRGB_TO_LINEAR[c[0]], SRGB_TO_LINEAR[c[1]], SRGB_TO_LINEAR[c[2]]] as const,
);
const PALETTE_LAB: ReadonlyArray<readonly [number, number, number]> = PALETTE_LINEAR.map((c) => linearToLab(c[0], c[1], c[2]));

/** Index of the palette color closest to this linear-light color in linear RGB (used where error is carried, see quantize). */
export function nearestLinear(r: number, g: number, b: number): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < PALETTE_LINEAR.length; i++) {
    const p = PALETTE_LINEAR[i];
    const d = (r - p[0]) * (r - p[0]) + (g - p[1]) * (g - p[1]) + (b - p[2]) * (b - p[2]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Below this chroma (distance from grey in Lab) a dotted cell is matched in Lab, above it in linear RGB. */
export const DOTTED_NEUTRAL_CHROMA = 20;

/** The palette color a dotted cell takes (see the header comment). */
export function nearestForDither(r: number, g: number, b: number): number {
  const lab = linearToLab(r, g, b);
  return Math.hypot(lab[1], lab[2]) < DOTTED_NEUTRAL_CHROMA ? nearestColor(r, g, b) : nearestLinear(r, g, b);
}

/** Index of the palette color closest to this linear-light color, by distance in Lab. Ties go to the lower index. */
export function nearestColor(r: number, g: number, b: number): number {
  const [L, A, B] = linearToLab(r, g, b);
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < PALETTE_LAB.length; i++) {
    const p = PALETTE_LAB[i];
    const d = (L - p[0]) * (L - p[0]) + (A - p[1]) * (A - p[1]) + (B - p[2]) * (B - p[2]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// ---------- 2. average ----------

// For one axis: for every one of the 64 cells, the picture pixels it covers and how much of each (the shares add up to 1).
function axisShares(start: number, side: number, limit: number): { first: number; weights: Float64Array }[] {
  const cell = side / DRAWING_SIZE;
  const out: { first: number; weights: Float64Array }[] = [];
  for (let c = 0; c < DRAWING_SIZE; c++) {
    const s0 = start + c * cell;
    const s1 = s0 + cell;
    const first = Math.min(limit - 1, Math.max(0, Math.floor(s0)));
    const last = Math.min(limit - 1, Math.max(first, Math.ceil(s1) - 1));
    const weights = new Float64Array(last - first + 1);
    let total = 0;
    for (let p = first; p <= last; p++) {
      const overlap = Math.min(p + 1, s1) - Math.max(p, s0);
      const w = overlap > 0 ? overlap / cell : 0;
      weights[p - first] = w;
      total += w;
    }
    if (total > 0) for (let i = 0; i < weights.length; i++) weights[i] /= total;
    else weights[0] = 1;
    out.push({ first, weights });
  }
  return out;
}

/**
 * The 4096 cells (row by row) as linear-light RGB, 3 numbers each, 0..1: the exact area-weighted average of the picture
 * pixels inside every cell. Transparent parts of the picture count as white.
 */
export function averageCells(src: Rgba, view: PhotoView): Float32Array {
  const { width, height, data } = src;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new RangeError("The picture has no size.");
  if (data.length !== width * height * 4) throw new RangeError("The picture's pixels do not match its size.");
  const { left, top, side } = cropRect(width, height, view);
  const xs = axisShares(left, side, width);
  const ys = axisShares(top, side, height);
  const out = new Float32Array(DRAWING_CELLS * 3);
  for (let cy = 0; cy < DRAWING_SIZE; cy++) {
    const ry = ys[cy];
    for (let cx = 0; cx < DRAWING_SIZE; cx++) {
      const rx = xs[cx];
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < ry.weights.length; j++) {
        const row = (ry.first + j) * width;
        const wy = ry.weights[j];
        for (let i = 0; i < rx.weights.length; i++) {
          const p = (row + rx.first + i) * 4;
          const w = wy * rx.weights[i];
          const a = data[p + 3] / 255;
          r += w * (SRGB_TO_LINEAR[data[p]] * a + (1 - a));
          g += w * (SRGB_TO_LINEAR[data[p + 1]] * a + (1 - a));
          b += w * (SRGB_TO_LINEAR[data[p + 2]] * a + (1 - a));
        }
      }
      const o = (cy * DRAWING_SIZE + cx) * 3;
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
    }
  }
  return out;
}

// ---------- 3. adjust ----------

/** The three adjustment settings, each brought back into its range (a number that is missing or not finite becomes neutral). */
function adjustments(look: PhotoLook): { brightness: number; contrast: number; color: number } {
  return {
    brightness: clamp(look.brightness, BRIGHTNESS_RANGE[0], BRIGHTNESS_RANGE[1], 0),
    contrast: clamp(look.contrast, CONTRAST_RANGE[0], CONTRAST_RANGE[1], 1),
    color: clamp(look.color, COLOR_RANGE[0], COLOR_RANGE[1], 1),
  };
}

/** The averaged cells with brightness, contrast and color strength applied (a new array; the input is left alone). */
export function adjustCells(cells: Float32Array, look: PhotoLook): Float32Array {
  const { brightness, contrast, color } = adjustments(look);
  const out = new Float32Array(cells.length);
  if (brightness === 0 && contrast === 1 && color === 1) {
    out.set(cells);
    return out;
  }
  for (let i = 0; i < cells.length; i += 3) {
    const [L, a, b] = linearToLab(cells[i], cells[i + 1], cells[i + 2]);
    const L2 = Math.min(100, Math.max(0, (L - 50) * contrast + 50 + brightness));
    const [r, g, bl] = labToLinear(L2, a * color, b * color);
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = bl;
  }
  return out;
}

// ---------- smooth: vote ----------

/** A picture as Lab numbers, one L, a and b per pixel (see-through parts over white), made once per picture. */
export type LabImage = { width: number; height: number; L: Float32Array; a: Float32Array; b: Float32Array };

/** Converts every pixel to Lab, once, so that moving the sliders only has to vote. */
export function prepareLab(src: Rgba): LabImage {
  const { width, height, data } = src;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new RangeError("The picture has no size.");
  if (data.length !== width * height * 4) throw new RangeError("The picture's pixels do not match its size.");
  const n = width * height;
  const L = new Float32Array(n);
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const al = data[p + 3] / 255;
    const lab = linearToLab(
      SRGB_TO_LINEAR[data[p]] * al + (1 - al),
      SRGB_TO_LINEAR[data[p + 1]] * al + (1 - al),
      SRGB_TO_LINEAR[data[p + 2]] * al + (1 - al),
    );
    L[i] = lab[0];
    a[i] = lab[1];
    b[i] = lab[2];
  }
  return { width, height, L, a, b };
}

const PAL_L = Float64Array.from(PALETTE_LAB, (c) => c[0]);
const PAL_A = Float64Array.from(PALETTE_LAB, (c) => c[1]);
const PAL_B = Float64Array.from(PALETTE_LAB, (c) => c[2]);

/**
 * The 4096 cells (row by row, digits 0..7) for the "smooth" look: every pixel votes for its closest palette color after
 * the adjustments, and each cell takes the color with the most area. Ties go to the lower color number.
 */
export function voteCells(lab: LabImage, view: PhotoView, look: PhotoLook): Uint8Array {
  const { width, height, L, a, b } = lab;
  const { brightness, contrast, color } = adjustments(look);
  const { left, top, side } = cropRect(width, height, view);
  const xs = axisShares(left, side, width);
  const ys = axisShares(top, side, height);
  const out = new Uint8Array(DRAWING_CELLS);
  const votes = new Float64Array(PALETTE.length);
  for (let cy = 0; cy < DRAWING_SIZE; cy++) {
    const ry = ys[cy];
    for (let cx = 0; cx < DRAWING_SIZE; cx++) {
      const rx = xs[cx];
      votes.fill(0);
      for (let j = 0; j < ry.weights.length; j++) {
        const row = (ry.first + j) * width + rx.first;
        const wy = ry.weights[j];
        for (let i = 0; i < rx.weights.length; i++) {
          const k = row + i;
          const l2 = Math.min(100, Math.max(0, (L[k] - 50) * contrast + 50 + brightness));
          const a2 = a[k] * color;
          const b2 = b[k] * color;
          let best = 0;
          let bestD = Infinity;
          for (let c = 0; c < PAL_L.length; c++) {
            const dl = l2 - PAL_L[c];
            const da = a2 - PAL_A[c];
            const db = b2 - PAL_B[c];
            const d = dl * dl + da * da + db * db;
            if (d < bestD) {
              bestD = d;
              best = c;
            }
          }
          votes[best] += wy * rx.weights[i];
        }
      }
      let win = 0;
      for (let c = 1; c < votes.length; c++) if (votes[c] > votes[win]) win = c;
      out[cy * DRAWING_SIZE + cx] = win;
    }
  }
  return out;
}

// ---------- 4. match (dotted) ----------

const CARRY_MIN = -0.5;
const CARRY_MAX = 1.5;

/**
 * Every cell takes the closest of the 8 colors to its average ("smooth"), or the colors are mixed in a pattern ("dotted").
 * The app's Smooth look does not use the "smooth" branch (it votes, see voteCells); it stays for comparing.
 */
export function quantize(cells: Float32Array, mode: PhotoLook["mode"]): Uint8Array {
  if (cells.length !== DRAWING_CELLS * 3) throw new RangeError("Expected 4096 cells.");
  const out = new Uint8Array(DRAWING_CELLS);
  if (mode !== "dotted") {
    for (let i = 0; i < DRAWING_CELLS; i++) out[i] = nearestColor(cells[i * 3], cells[i * 3 + 1], cells[i * 3 + 2]);
    return out;
  }
  // Floyd-Steinberg in linear light, alternating direction on every row. The leftover of each cell goes 7/16 to the
  // next cell in the walking direction and 3/16, 5/16, 1/16 to the row below. A cell's carried value may leave 0..1 by
  // up to half a step either way (clamping at 0..1 itself threw away error and made dark colors too light); beyond that
  // it is cut off so the error cannot run away. The color is chosen from the value cut to 0..1.
  const work = Float32Array.from(cells);
  const N = DRAWING_SIZE;
  const give = (x: number, y: number, e0: number, e1: number, e2: number, share: number) => {
    if (x < 0 || x >= N || y >= N) return;
    const o = (y * N + x) * 3;
    work[o] += e0 * share;
    work[o + 1] += e1 * share;
    work[o + 2] += e2 * share;
  };
  for (let y = 0; y < N; y++) {
    const leftToRight = y % 2 === 0;
    const dir = leftToRight ? 1 : -1;
    for (let k = 0; k < N; k++) {
      const x = leftToRight ? k : N - 1 - k;
      const o = (y * N + x) * 3;
      const r = Math.min(CARRY_MAX, Math.max(CARRY_MIN, work[o]));
      const g = Math.min(CARRY_MAX, Math.max(CARRY_MIN, work[o + 1]));
      const b = Math.min(CARRY_MAX, Math.max(CARRY_MIN, work[o + 2]));
      const idx = nearestForDither(Math.min(1, Math.max(0, r)), Math.min(1, Math.max(0, g)), Math.min(1, Math.max(0, b)));
      out[y * N + x] = idx;
      const p = PALETTE_LINEAR[idx];
      const e0 = r - p[0];
      const e1 = g - p[1];
      const e2 = b - p[2];
      give(x + dir, y, e0, e1, e2, 7 / 16);
      give(x - dir, y + 1, e0, e1, e2, 3 / 16);
      give(x, y + 1, e0, e1, e2, 5 / 16);
      give(x + dir, y + 1, e0, e1, e2, 1 / 16);
    }
  }
  return out;
}

/** The whole conversion: a picture, a view and a look in; 4096 cells (digits 0..7, row by row) out. */
export function photoToDrawing(src: Rgba, view: PhotoView, look: PhotoLook): Uint8Array {
  if (look.mode === "dotted") return quantize(adjustCells(averageCells(src, view), look), "dotted");
  return voteCells(prepareLab(src), view, look);
}
