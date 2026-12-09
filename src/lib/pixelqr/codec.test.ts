import test from "node:test";
import assert from "node:assert/strict";
import { drawingFromString, drawingToString, partsFromImage, qrImageFromParts } from "./codec.ts";
import { DRAWING_CELLS, GRID_SIZE } from "./layout.ts";
import { COLOR_COUNT } from "./palette.ts";
import type { Rgba } from "./raster.ts";
import { bytesToToken } from "./token.ts";

function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomDrawingString(rng: () => number): string {
  let s = "";
  for (let i = 0; i < DRAWING_CELLS; i++) s += String(Math.floor(rng() * COLOR_COUNT));
  return s;
}

function randomToken(rng: () => number): string {
  const bytes = Uint8Array.from({ length: 16 }, () => Math.floor(rng() * 256));
  return bytesToToken(bytes) as string;
}

function unwrap<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function rotate90(img: Rgba): Rgba {
  const { width: w, height: h } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (y * w + x) * 4;
      const to = (x * h + (h - 1 - y)) * 4;
      for (let c = 0; c < 4; c++) out[to + c] = img.data[from + c];
    }
  }
  return { width: h, height: w, data: out };
}

// Average every 2x2 block of pixels: what shrinking an image to half size does.
function halve(img: Rgba): Rgba {
  const w = Math.floor(img.width / 2);
  const h = Math.floor(img.height / 2);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) sum += img.data[((2 * y + dy) * img.width + 2 * x + dx) * 4 + c];
        out[(y * w + x) * 4 + c] = sum / 4;
      }
    }
  }
  return { width: w, height: h, data: out };
}

test("codec: string <-> cells round-trips for random drawings and the extremes", () => {
  const rng = rngFrom(1);
  const samples = ["0".repeat(DRAWING_CELLS), "7".repeat(DRAWING_CELLS), randomDrawingString(rng), randomDrawingString(rng)];
  for (const s of samples) {
    const cells = unwrap(drawingFromString(s));
    assert.equal(cells.length, DRAWING_CELLS);
    assert.equal(unwrap(drawingToString(cells)), s);
  }
  const cells = unwrap(drawingFromString("01234567".repeat(512)));
  assert.deepEqual(Array.from(cells.slice(0, 10)), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1]);
});

test("codec: drawingFromString rejects wrong length, bad characters and non-strings", () => {
  const good = "3".repeat(DRAWING_CELLS);
  const bad: unknown[] = ["", good.slice(1), good + "3", "8" + good.slice(1), "/" + good.slice(1), ":" + good.slice(1), " " + good.slice(1), good.slice(0, 4095) + "٣", null, undefined, 5, {}, [], new Uint8Array(DRAWING_CELLS)];
  for (const b of bad) assert.equal(drawingFromString(b).ok, false);
});

test("codec: drawingToString rejects wrong size, out-of-palette values and non-arrays", () => {
  assert.equal(drawingToString(new Uint8Array(4095)).ok, false);
  assert.equal(drawingToString(new Uint8Array(4097)).ok, false);
  const bad = new Uint8Array(DRAWING_CELLS);
  bad[5] = 8;
  assert.equal(drawingToString(bad).ok, false);
  assert.equal(drawingToString([] as unknown as Uint8Array).ok, false);
  assert.equal(drawingToString(new Uint8Array(DRAWING_CELLS)).ok, true);
});

test("codec: qrImageFromParts -> partsFromImage returns the exact token and drawing string", () => {
  const rng = rngFrom(2);
  const drawings = [randomDrawingString(rng), randomDrawingString(rng), "0".repeat(DRAWING_CELLS), "1".repeat(DRAWING_CELLS), "01234567".repeat(512)];
  for (const drawing of drawings) {
    const token = randomToken(rng);
    const img = unwrap(qrImageFromParts(drawing, token));
    const parts = unwrap(partsFromImage(img));
    assert.equal(parts.token, token);
    assert.equal(parts.drawing, drawing);
  }
});

test("codec: default image size is (72 + 2 x 2 margin) x 16 pixels, and other sizes work", () => {
  const rng = rngFrom(3);
  const drawing = randomDrawingString(rng);
  const token = randomToken(rng);
  const img = unwrap(qrImageFromParts(drawing, token));
  assert.equal(img.width, (GRID_SIZE + 4) * 16);
  assert.equal(img.height, img.width);
  const small = unwrap(qrImageFromParts(drawing, token, 6, 1));
  assert.equal(small.width, (GRID_SIZE + 2) * 6);
  const parts = unwrap(partsFromImage(small));
  assert.equal(parts.drawing, drawing);
  assert.equal(parts.token, token);
});

test("codec: a rotated or half-size copy of the image still gives the exact token and drawing", () => {
  const rng = rngFrom(4);
  const drawing = randomDrawingString(rng);
  const token = randomToken(rng);
  const img = unwrap(qrImageFromParts(drawing, token));
  for (const variant of [rotate90(img), rotate90(rotate90(img)), halve(img), rotate90(halve(img))]) {
    const parts = unwrap(partsFromImage(variant));
    assert.equal(parts.token, token);
    assert.equal(parts.drawing, drawing);
  }
});

test("codec: qrImageFromParts rejects a bad drawing and a bad token", () => {
  const rng = rngFrom(5);
  const drawing = randomDrawingString(rng);
  const token = randomToken(rng);
  assert.equal(qrImageFromParts(drawing.slice(1), token).ok, false);
  assert.equal(qrImageFromParts("9".repeat(DRAWING_CELLS), token).ok, false);
  assert.equal(qrImageFromParts(drawing, token.slice(1)).ok, false);
  assert.equal(qrImageFromParts(drawing, null).ok, false);
  assert.equal(qrImageFromParts(drawing, token).ok, true);
});

test("codec: partsFromImage rejects an image that is not a FancyQR code", () => {
  const rng = rngFrom(6);
  const w = 400;
  const data = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : Math.floor(rng() * 256);
  assert.equal(partsFromImage({ width: w, height: w, data }).ok, false);
  assert.equal(partsFromImage({ width: w, height: w, data: new Uint8ClampedArray(w * w * 4).fill(255) }).ok, false);
});
