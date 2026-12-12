import test from "node:test";
import assert from "node:assert/strict";
import { drawingToString } from "./codec.ts";
import { decodeImage } from "./decode.ts";
import { buildGrid } from "./encode.ts";
import { DRAWING_CELLS, DRAWING_SIZE } from "./layout.ts";
import { PALETTE } from "./palette.ts";
import {
  DEFAULT_LOOK,
  DEFAULT_VIEW,
  WORKING_SHORT_SIDE,
  adjustCells,
  averageCells,
  cropRect,
  labToLinear,
  linearToLab,
  nearestColor,
  nearestForDither,
  nearestLinear,
  DOTTED_NEUTRAL_CHROMA,
  photoToDrawing,
  quantize,
  workingSize,
  type PhotoLook,
  type PhotoView,
} from "./photo.ts";
import { gridToRgba, type Rgba } from "./raster.ts";
import { MODERATE, degrade, resizeArea, rngFrom } from "./test-damage.ts";
import { parseDrawing } from "../surprises/drawing.ts";

// ---------- helpers ----------

function image(width: number, height: number, pixel: (x: number, y: number) => [number, number, number, number]): Rgba {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      data.set([r, g, b, a], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
const solid = (w: number, h: number, c: [number, number, number], a = 255) => image(w, h, () => [c[0], c[1], c[2], a]);
const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
const smooth = (over: Partial<PhotoLook> = {}): PhotoLook => ({ ...DEFAULT_LOOK, ...over });
const dotted = (over: Partial<PhotoLook> = {}): PhotoLook => ({ ...DEFAULT_LOOK, mode: "dotted", ...over });
const count = (d: Uint8Array, v: number) => d.reduce((n, x) => n + (x === v ? 1 : 0), 0);
const near = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

// A photo-like picture: sky gradient, a sun, a green hill, stripes of a shirt, and some noise.
function fakePhoto(w: number, h: number, seed: number): Rgba {
  const rng = rngFrom(seed);
  return image(w, h, (x, y) => {
    const fx = x / w;
    const fy = y / h;
    let c: [number, number, number] = [90 + 100 * fy, 140 + 80 * fy, 235 - 40 * fy];
    if ((fx - 0.7) ** 2 + (fy - 0.25) ** 2 < 0.02) c = [255, 220, 60];
    if (fy > 0.6 + 0.1 * Math.sin(fx * 6)) c = [40 + 30 * fx, 150, 60];
    if (fx > 0.15 && fx < 0.4 && fy > 0.35 && fy < 0.85) c = Math.floor(fy * 24) % 2 === 0 ? [200, 30, 40] : [240, 240, 240];
    const n = (rng() - 0.5) * 20;
    return [c[0] + n, c[1] + n, c[2] + n, 255];
  });
}

// ---------- crop ----------

test("photo: the crop is a square on the short side; the position slides it along the long side; zoom shrinks it", () => {
  assert.deepEqual(cropRect(1080, 1920, DEFAULT_VIEW), { left: 0, top: 420, side: 1080 });
  assert.deepEqual(cropRect(1080, 1920, { zoom: 1, x: 0, y: 0 }), { left: 0, top: 0, side: 1080 });
  assert.deepEqual(cropRect(1080, 1920, { zoom: 1, x: 1, y: 1 }), { left: 0, top: 840, side: 1080 });
  assert.deepEqual(cropRect(1920, 1080, { zoom: 1, x: 1, y: 0 }), { left: 840, top: 0, side: 1080 });
  assert.deepEqual(cropRect(500, 500, DEFAULT_VIEW), { left: 0, top: 0, side: 500 });
  assert.deepEqual(cropRect(1000, 1000, { zoom: 2, x: 0.5, y: 0.5 }), { left: 250, top: 250, side: 500 });
  assert.deepEqual(cropRect(1000, 1000, { zoom: 4, x: 1, y: 0 }), { left: 750, top: 0, side: 250 });
});

test("photo: a zoom or position outside its range, or not a number, is brought back into range", () => {
  assert.equal(cropRect(1000, 1000, { zoom: 0.2, x: 0.5, y: 0.5 }).side, 1000);
  assert.equal(cropRect(1000, 1000, { zoom: 99, x: 0.5, y: 0.5 }).side, 250);
  assert.equal(cropRect(1000, 1000, { zoom: NaN, x: 0.5, y: 0.5 }).side, 1000);
  const r = cropRect(1000, 2000, { zoom: 1, x: -5, y: 7 });
  assert.deepEqual([r.left, r.top], [0, 1000]);
  const n = cropRect(1000, 2000, { zoom: 1, x: Infinity, y: NaN });
  assert.ok(Number.isFinite(n.left) && Number.isFinite(n.top));
  for (const [w, h] of [[1080, 1920], [3, 3], [64, 10]] as const) {
    for (const zoom of [1, 1.7, 4]) for (const p of [0, 0.3, 1]) {
      const c = cropRect(w, h, { zoom, x: p, y: p });
      assert.ok(c.left >= -1e-9 && c.top >= -1e-9 && c.left + c.side <= w + 1e-9 && c.top + c.side <= h + 1e-9, `${w}x${h} z${zoom} p${p}`);
    }
  }
});

test("photo: big pictures are shrunk to a short side of 1536 before averaging, small ones are left alone", () => {
  assert.deepEqual(workingSize(1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(workingSize(3024, 4032), { width: 1536, height: 2048 });
  assert.deepEqual(workingSize(8000, 100), { width: 8000, height: 100 });
  assert.deepEqual(workingSize(6000, 6000), { width: WORKING_SHORT_SIDE, height: WORKING_SHORT_SIDE });
});

// ---------- averaging ----------

test("photo: each cell is the exact average of the pixels inside it (left half red, right half blue)", () => {
  const img = image(128, 128, (x) => (x < 64 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const cells = averageCells(img, DEFAULT_VIEW);
  assert.equal(cells.length, DRAWING_CELLS * 3);
  for (let y = 0; y < DRAWING_SIZE; y++) {
    for (let x = 0; x < DRAWING_SIZE; x++) {
      const o = (y * DRAWING_SIZE + x) * 3;
      const want = x < 32 ? [1, 0, 0] : [0, 0, 1];
      assert.deepEqual([cells[o], cells[o + 1], cells[o + 2]].map((v) => Math.round(v * 1e6) / 1e6), want, `cell ${x},${y}`);
    }
  }
});

test("photo: a cell that straddles two pixels takes a share of each, by area", () => {
  // 96 pixels across 64 cells: every cell is 1.5 pixels wide. Pixels alternate black and white by column.
  const img = image(96, 96, (x) => (x % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const cells = averageCells(img, DEFAULT_VIEW);
  // cell 0 covers pixel 0 (black, 1.0) and half of pixel 1 (white, 0.5): 1/3 white
  near(cells[0], 1 / 3, 1e-6, "cell 0");
  // cell 1 covers the other half of pixel 1 (white, 0.5) and pixel 2 (black, 1.0): 1/3 white
  near(cells[3], 1 / 3, 1e-6, "cell 1");
  // cell 2 covers pixel 3 (white, 1.0) and half of pixel 4 (black 0.5): 2/3 white
  near(cells[6], 2 / 3, 1e-6, "cell 2");
});

test("photo: a flat picture stays exactly flat whatever its size, zoom and position (no weight is lost at the edges)", () => {
  for (const [w, h] of [[100, 100], [77, 131], [1080, 1920], [65, 64], [64, 64], [3, 3], [1, 1]] as const) {
    for (const view of [DEFAULT_VIEW, { zoom: 3.3, x: 0, y: 1 }, { zoom: 4, x: 1, y: 0 }] as PhotoView[]) {
      const cells = averageCells(solid(w, h, [200, 100, 50]), view);
      for (let i = 0; i < cells.length; i += 3) {
        assert.ok(Math.abs(cells[i] - lin(200)) < 1e-5 && Math.abs(cells[i + 1] - lin(100)) < 1e-5 && Math.abs(cells[i + 2] - lin(50)) < 1e-5, `${w}x${h} ${JSON.stringify(view)} cell ${i / 3}`);
      }
    }
  }
});

test("photo: blending is done in linear light, so black and white pixels make a mid grey that is not 128", () => {
  const checker = image(128, 128, (x, y) => ((x + y) % 2 === 0 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const cells = averageCells(checker, DEFAULT_VIEW);
  for (let i = 0; i < cells.length; i++) near(cells[i], 0.5, 1e-6);
  // 0.5 linear light is about 188 in sRGB numbers; the plain average of 0 and 255 (128) would be much too dark
  const srgb = 255 * (1.055 * Math.pow(0.5, 1 / 2.4) - 0.055);
  assert.ok(srgb > 185 && srgb < 190, String(srgb));
});

test("photo: the crop picks the part asked for (landscape picture: left, middle, right squares)", () => {
  const img = image(200, 100, (x) => (x < 100 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
  const at = (x: number) => averageCells(img, { zoom: 1, x, y: 0.5 });
  const red = (c: Float32Array, i: number) => c[i * 3];
  assert.ok([0, 63, 32 * 64 + 10].every((i) => red(at(0), i) === 1), "x=0 is all red");
  assert.ok([0, 63, 4095].every((i) => red(at(1), i) === 0), "x=1 is all blue");
  const mid = at(0.5);
  assert.equal(red(mid, 31), 1);
  assert.equal(red(mid, 32), 0);
});

test("photo: zooming in shows only the middle of the picture", () => {
  const img = image(256, 256, (x, y) => (x >= 112 && x < 144 && y >= 112 && y < 144 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  const wide = averageCells(img, DEFAULT_VIEW);
  const tight = averageCells(img, { zoom: 8, x: 0.5, y: 0.5 }); // clamped to 4 -> side 64 -> centre 64 pixels
  const whiteCells = (c: Float32Array) => { let n = 0; for (let i = 0; i < c.length; i += 3) if (c[i] > 0.99) n++; return n; };
  // 32 of 256 pixels is 8 of 64 cells in each direction: 64 cells (a few more at the edges are partly white)
  assert.ok(whiteCells(wide) >= 36 && whiteCells(wide) <= 100, `${whiteCells(wide)}`);
  // zoom 4: 64 pixels across 64 cells, so the 32 x 32 white square fills about 32 x 32 cells
  assert.ok(whiteCells(tight) >= 900 && whiteCells(tight) <= 1100, `${whiteCells(tight)}`);
});

test("photo: see-through parts count as white, half see-through black is half way", () => {
  const clear = averageCells(solid(64, 64, [0, 0, 0], 0), DEFAULT_VIEW);
  for (const v of clear) assert.equal(v, 1);
  const half = averageCells(solid(64, 64, [0, 0, 0], 128), DEFAULT_VIEW);
  near(half[0], 1 - 128 / 255, 1e-6);
});

test("photo: a picture that does not fit its own size, or has no size, is refused", () => {
  assert.throws(() => averageCells({ width: 10, height: 10, data: new Uint8ClampedArray(10) }, DEFAULT_VIEW), RangeError);
  assert.throws(() => averageCells({ width: 0, height: 5, data: new Uint8ClampedArray(0) }, DEFAULT_VIEW), RangeError);
  assert.throws(() => averageCells({ width: 2.5, height: 2, data: new Uint8ClampedArray(20) }, DEFAULT_VIEW), RangeError);
  assert.throws(() => quantize(new Float32Array(10), "smooth"), RangeError);
});

// ---------- color matching ----------

test("photo: every palette color, as a picture, becomes exactly that palette color, in both modes", () => {
  PALETTE.forEach((c, i) => {
    const img = solid(80, 80, [c[0], c[1], c[2]]);
    for (const look of [smooth(), dotted()]) {
      const d = photoToDrawing(img, DEFAULT_VIEW, look);
      assert.equal(count(d, i), DRAWING_CELLS, `${i} ${look.mode}`);
    }
  });
});

test("photo: colors are matched by how they look: a dark red is red not black, a light grey is white, a dark grey is black", () => {
  const nearestOf = (rgb: [number, number, number]) => photoToDrawing(solid(64, 64, rgb), DEFAULT_VIEW, smooth())[0];
  assert.equal(nearestOf([180, 20, 20]), 2);
  assert.equal(nearestOf([200, 200, 200]), 0);
  assert.equal(nearestOf([40, 40, 40]), 1);
  assert.equal(nearestOf([250, 200, 30]), 6);
  assert.equal(nearestOf([30, 30, 220]), 4);
  assert.equal(nearestOf([60, 60, 200]), 7); // a bluish purple really is closer to violet than to pure blue
  assert.equal(nearestOf([240, 150, 20]), 5);
  assert.equal(nearestOf([140, 60, 200]), 7);
  assert.equal(nearestOf([30, 170, 40]), 3);
});

test("photo: Lab conversion round-trips, and white/black land where they should", () => {
  const [Lw] = linearToLab(1, 1, 1);
  const [Lb] = linearToLab(0, 0, 0);
  near(Lw, 100, 0.01);
  near(Lb, 0, 0.01);
  for (const c of [[0.2, 0.5, 0.7], [1, 0, 0], [0.01, 0.02, 0.9], [0.5, 0.5, 0.5]] as const) {
    const [L, a, b] = linearToLab(c[0], c[1], c[2]);
    const back = labToLinear(L, a, b);
    for (let k = 0; k < 3; k++) near(back[k], c[k], 1e-4, `channel ${k}`);
  }
  assert.equal(nearestColor(1, 1, 1), 0);
  assert.equal(nearestColor(0, 0, 0), 1);
});

// ---------- the two looks ----------

test("photo: smooth keeps flat colors flat; dotted mixes white and black to make a grey, keeping the brightness", () => {
  const grey = solid(128, 128, [188, 188, 188]); // half way in linear light
  const s = photoToDrawing(grey, DEFAULT_VIEW, smooth());
  assert.ok(count(s, 0) === DRAWING_CELLS || count(s, 1) === DRAWING_CELLS, "smooth is one flat color");
  const d = photoToDrawing(grey, DEFAULT_VIEW, dotted());
  const whites = count(d, 0);
  const blacks = count(d, 1);
  assert.ok(whites + blacks > DRAWING_CELLS * 0.9, `mostly white and black: ${whites}+${blacks}`);
  assert.ok(whites > DRAWING_CELLS * 0.35 && whites < DRAWING_CELLS * 0.65, `about half white: ${whites}`);
  // every 8 x 8 block is also about half way, not only the whole picture
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
    let w = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (d[(by * 8 + y) * 64 + bx * 8 + x] === 0) w++;
    assert.ok(w > 12 && w < 52, `block ${bx},${by}: ${w}/64 white`);
  }
});

test("photo: on a smooth gradient, dotted gets the average of each small patch closer to the picture than smooth does", () => {
  const gradient = image(256, 256, (x, y) => [x, 255 - y, 128 + (x - y) / 4, 255]);
  const target = adjustCells(averageCells(gradient, DEFAULT_VIEW), DEFAULT_LOOK);
  const error = (d: Uint8Array) => {
    let total = 0;
    for (let by = 0; by < 16; by++) for (let bx = 0; bx < 16; bx++) {
      const m = [0, 0, 0];
      const t = [0, 0, 0];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const i = (by * 4 + y) * 64 + bx * 4 + x;
        for (let k = 0; k < 3; k++) {
          m[k] += lin(PALETTE[d[i]][k]) / 16;
          t[k] += target[i * 3 + k] / 16;
        }
      }
      total += Math.hypot(m[0] - t[0], m[1] - t[1], m[2] - t[2]);
    }
    return total / 256;
  };
  const smoothError = error(quantize(target, "smooth"));
  const dottedError = error(quantize(target, "dotted"));
  assert.ok(dottedError < smoothError * 0.7, `dotted ${dottedError.toFixed(4)} vs smooth ${smoothError.toFixed(4)}`);
});

// An independent, plainly written Floyd-Steinberg (rows alternate direction), used to pin the real one exactly.
function referenceDither(cells: Float32Array): Uint8Array {
  const N = 64;
  const rows: number[][][] = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => [cells[(y * N + x) * 3], cells[(y * N + x) * 3 + 1], cells[(y * N + x) * 3 + 2]]));
  const out = new Uint8Array(N * N);
  const palLinear = PALETTE.map((c) => [lin(c[0]), lin(c[1]), lin(c[2])]);
  for (let y = 0; y < N; y++) {
    const xs = Array.from({ length: N }, (_, i) => i);
    if (y % 2 === 1) xs.reverse();
    const step = y % 2 === 1 ? -1 : 1;
    for (const x of xs) {
      const px = rows[y][x].map((v) => Math.min(1.5, Math.max(-0.5, v)));
      const c = px.map((v) => Math.min(1, Math.max(0, v)));
      const lab = linearToLab(c[0], c[1], c[2]);
      const k = Math.hypot(lab[1], lab[2]) < 20 ? nearestColor(c[0], c[1], c[2]) : nearestLinear(c[0], c[1], c[2]);
      out[y * N + x] = k;
      const err = px.map((v, c) => v - palLinear[k][c]);
      const spread = (dx: number, dy: number, share: number) => {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || nx >= N || ny >= N) return;
        for (let c = 0; c < 3; c++) rows[ny][nx][c] += err[c] * share;
      };
      spread(step, 0, 7 / 16); spread(-step, 1, 3 / 16); spread(0, 1, 5 / 16); spread(step, 1, 1 / 16);
    }
  }
  return out;
}

test("photo: dotted mode is exactly Floyd-Steinberg with alternating rows (checked against a separate plain implementation)", () => {
  for (const seed of [11, 12, 13]) {
    const rng = rngFrom(seed);
    const cells = new Float32Array(DRAWING_CELLS * 3);
    for (let i = 0; i < cells.length; i++) {
      const r = rng();
      cells[i] = seed === 13 ? (r < 0.5 ? 0 : 1) : r; // seed 13: only extreme values, so carried error runs far out of range
    }
    assert.deepEqual(Array.from(quantize(cells, "dotted")), Array.from(referenceDither(cells)), `seed ${seed}`);
  }
});

test("photo: dotted cells near grey are matched like smooth ones (Lab), colored cells in linear light", () => {
  assert.equal(DOTTED_NEUTRAL_CHROMA, 20);
  for (const v of [0.05, 0.2, 0.5, 0.8]) assert.equal(nearestForDither(v, v, v), nearestColor(v, v, v), `grey ${v}`);
  assert.ok([0, 1].includes(nearestForDither(0.5, 0.5, 0.5)), "a mid grey is white or black, never a colored dot");
  for (const c of [[0.2, 0.3, 0.6], [0.05, 0.25, 0.3], [0.9, 0.2, 0.2]] as const) assert.equal(nearestForDither(c[0], c[1], c[2]), nearestLinear(c[0], c[1], c[2]), c.join(","));
});

test("photo: dotted mode keeps the overall brightness of flat colors (the error is passed on in full)", () => {
  for (const c of [[0.1, 0.1, 0.1], [0.3, 0.3, 0.3], [0.5, 0.5, 0.5], [0.8, 0.8, 0.8], [0.6, 0.15, 0.1], [0.2, 0.3, 0.6], [0.4, 0.25, 0.15], [0.7, 0.5, 0.4], [0.02, 0.02, 0.02]] as const) {
    const cells = new Float32Array(DRAWING_CELLS * 3);
    for (let i = 0; i < DRAWING_CELLS; i++) cells.set(c, i * 3);
    const d = quantize(cells, "dotted");
    const mean = [0, 0, 0];
    for (const k of d) for (let ch = 0; ch < 3; ch++) mean[ch] += lin(PALETTE[k][ch]) / DRAWING_CELLS;
    for (let ch = 0; ch < 3; ch++) near(mean[ch], c[ch], 0.015, `${c.join(",")} channel ${ch}`);
  }
});

test("photo: the same picture and settings always give the same drawing, and nothing passed in is changed", () => {
  const img = fakePhoto(300, 400, 5);
  const copy = Uint8ClampedArray.from(img.data);
  const view: PhotoView = { zoom: 1.5, x: 0.3, y: 0.8 };
  const look = dotted({ brightness: 5, contrast: 1.2, color: 1.4 });
  const a = photoToDrawing(img, view, look);
  const b = photoToDrawing(img, view, look);
  assert.deepEqual(Array.from(a), Array.from(b));
  assert.deepEqual(Array.from(img.data), Array.from(copy));
  assert.deepEqual(view, { zoom: 1.5, x: 0.3, y: 0.8 });
  const cells = averageCells(img, view);
  const keep = Float32Array.from(cells);
  adjustCells(cells, look);
  quantize(cells, "dotted");
  assert.deepEqual(Array.from(cells), Array.from(keep), "the averaged cells are not changed by adjust or quantize");
});

test("photo: the drawing is always 4096 digits from 0 to 7 that the surprise code accepts", () => {
  for (const look of [smooth(), dotted()]) {
    for (const seed of [1, 2, 3]) {
      const d = photoToDrawing(fakePhoto(200 + seed * 17, 150 + seed * 31, seed), { zoom: 1 + seed / 2, x: 0.2 * seed, y: 0.4 }, look);
      assert.equal(d.length, 4096);
      assert.ok(d.every((v) => v >= 0 && v <= 7 && Number.isInteger(v)));
      const text = drawingToString(d);
      assert.ok(text.ok);
      assert.ok(parseDrawing(text.ok ? text.value : "").ok);
    }
  }
});

// ---------- brightness, contrast, color ----------

test("photo: brightness lightens or darkens, and a neutral setting changes nothing", () => {
  const mid = solid(64, 64, [130, 130, 130]);
  const base = photoToDrawing(mid, DEFAULT_VIEW, dotted());
  const lighter = photoToDrawing(mid, DEFAULT_VIEW, dotted({ brightness: 30 }));
  const darker = photoToDrawing(mid, DEFAULT_VIEW, dotted({ brightness: -30 }));
  assert.ok(count(lighter, 0) > count(base, 0) && count(base, 0) > count(darker, 0), `${count(lighter, 0)} > ${count(base, 0)} > ${count(darker, 0)}`);
  const cells = averageCells(fakePhoto(100, 100, 9), DEFAULT_VIEW);
  assert.deepEqual(Array.from(adjustCells(cells, DEFAULT_LOOK)), Array.from(cells));
});

test("photo: contrast pushes light parts lighter and dark parts darker (more white dots on the light half, fewer on the dark half)", () => {
  const half = image(128, 128, (x) => (x < 64 ? [160, 160, 160, 255] : [100, 100, 100, 255]));
  const whiteShare = (d: Uint8Array, side: "left" | "right") => {
    let n = 0;
    for (let y = 0; y < 64; y++) for (let x = side === "left" ? 0 : 32; x < (side === "left" ? 32 : 64); x++) if (d[y * 64 + x] === 0) n++;
    return n / (64 * 32);
  };
  const plain = photoToDrawing(half, DEFAULT_VIEW, dotted({ contrast: 1 }));
  const strong = photoToDrawing(half, DEFAULT_VIEW, dotted({ contrast: 2 }));
  const weak = photoToDrawing(half, DEFAULT_VIEW, dotted({ contrast: 0.5 }));
  assert.ok(whiteShare(strong, "left") > whiteShare(plain, "left") + 0.1, `light half: ${whiteShare(strong, "left")} vs ${whiteShare(plain, "left")}`);
  assert.ok(whiteShare(strong, "right") < whiteShare(plain, "right") - 0.03, `dark half: ${whiteShare(strong, "right")} vs ${whiteShare(plain, "right")}`);
  assert.ok(whiteShare(weak, "left") < whiteShare(plain, "left") && whiteShare(weak, "right") > whiteShare(plain, "right"), "less contrast moves both halves toward the middle");
});

test("photo: a stronger color setting turns a washed out red into red, and zero turns everything grey", () => {
  const dull = solid(64, 64, [200, 120, 120]);
  assert.notEqual(photoToDrawing(dull, DEFAULT_VIEW, smooth())[0], 2);
  assert.equal(photoToDrawing(dull, DEFAULT_VIEW, smooth({ color: 3 }))[0], 2);
  const grey = photoToDrawing(solid(64, 64, [255, 0, 0]), DEFAULT_VIEW, smooth({ color: 0 }));
  assert.ok(grey[0] === 0 || grey[0] === 1, `no color left: ${grey[0]}`);
});

test("photo: settings outside their range or not numbers are brought back into range, never producing garbage", () => {
  const img = fakePhoto(120, 120, 4);
  const odd = photoToDrawing(img, DEFAULT_VIEW, { mode: "dotted", brightness: NaN, contrast: Infinity, color: -9 });
  assert.equal(odd.length, 4096);
  assert.ok(odd.every((v) => v >= 0 && v <= 7));
  assert.deepEqual(Array.from(photoToDrawing(img, DEFAULT_VIEW, { mode: "smooth", brightness: 1000, contrast: 1, color: 1 })), Array.from(photoToDrawing(img, DEFAULT_VIEW, smooth({ brightness: 40 }))));
  assert.deepEqual(Array.from(photoToDrawing(img, DEFAULT_VIEW, { mode: "other" as never, brightness: 0, contrast: 1, color: 1 })), Array.from(photoToDrawing(img, DEFAULT_VIEW, smooth())));
});

// ---------- the QR still reads ----------

function diffCells(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
}

test("photo: a QR made from a photo reads back exactly when clean, and keeps its key under camera damage (both looks)", (t) => {
  const report: string[] = [];
  for (const look of [smooth(), dotted()]) {
    for (let seed = 1; seed <= 4; seed++) {
      const photo = fakePhoto(360 + seed * 20, 480, seed);
      const drawing = photoToDrawing(photo, { zoom: 1 + (seed - 1) * 0.4, x: 0.5, y: 0.4 }, look);
      const rng = rngFrom(900 + seed);
      const key = Uint8Array.from({ length: 16 }, () => Math.floor(rng() * 256));
      const built = buildGrid(drawing, key);
      assert.ok(built.ok, "the grid is built");
      const grid = built.ok ? built.value : new Uint8Array();
      const clean = decodeImage(gridToRgba(grid, 12, 1));
      assert.ok(clean.ok, "clean image decodes");
      if (clean.ok) {
        assert.equal(diffCells(clean.value.drawing, drawing), 0, `${look.mode} seed ${seed} clean`);
        assert.deepEqual(Array.from(clean.value.key), Array.from(key));
      }
      const damaged = decodeImage(resizeArea(degrade(gridToRgba(grid, 12, 1), rng, MODERATE), 444, 444));
      assert.ok(damaged.ok, `${look.mode} seed ${seed}: damaged image still decodes`);
      if (damaged.ok) {
        assert.deepEqual(Array.from(damaged.value.key), Array.from(key), `${look.mode} seed ${seed}: key survives`);
        report.push(`${look.mode} seed ${seed}: ${diffCells(damaged.value.drawing, drawing)} of 4096 cells misread`);
      }
    }
  }
  t.diagnostic(`MEASURED under moderate camera damage: ${report.join("; ")}`);
});
