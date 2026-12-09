import test from "node:test";
import assert from "node:assert/strict";
import { crc16 } from "./crc.ts";
import { decodeImage } from "./decode.ts";
import { buildGrid } from "./encode.ts";
import {
  BAND_CELLS,
  BORDER,
  DRAWING_CELLS,
  FRAME_CELLS,
  GRID_SIZE,
  HEADER_BITS,
  KEY_COPIES,
  KEY_COPY_BITS,
  SLOT_COUNT,
  USED_SLOTS,
  headerSlot,
  keySlot,
  ringOf,
  slotCell,
} from "./layout.ts";
import { BLACK, COLOR_COUNT, PALETTE, WHITE } from "./palette.ts";
import { gridToRgba, type Rgba } from "./raster.ts";
import type { Result } from "./result.ts";
import { bytesToToken, tokenToBytes } from "./token.ts";

// ---------- helpers ----------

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

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function randomDrawing(rng: () => number): Uint8Array {
  const d = new Uint8Array(DRAWING_CELLS);
  for (let i = 0; i < d.length; i++) d[i] = Math.floor(rng() * COLOR_COUNT);
  return d;
}

function randomKey(rng: () => number): Uint8Array {
  return Uint8Array.from({ length: 16 }, () => Math.floor(rng() * 256));
}

function fixedKey(): Uint8Array {
  return Uint8Array.from({ length: 16 }, (_, i) => (i * 37 + 11) & 0xff);
}

// A red heart on white, plus one row sweeping through all 8 colors.
function heartDrawing(): Uint8Array {
  const d = new Uint8Array(DRAWING_CELLS);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const px = (x - 31.5) / 24;
      const py = (32 - y) / 24;
      const f = Math.pow(px * px + py * py - 1, 3) - px * px * Math.pow(py, 3);
      d[y * 64 + x] = f <= 0 ? 2 : 0;
    }
  }
  for (let x = 0; x < 64; x++) d[60 * 64 + x] = x % COLOR_COUNT;
  return d;
}

function render(drawing: Uint8Array, key: Uint8Array, cellPx = 12, margin = 1): Rgba {
  return gridToRgba(unwrap(buildGrid(drawing, key)), cellPx, margin);
}

function diffCells(a: Uint8Array, b: Uint8Array): number {
  assert.equal(a.length, b.length);
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++;
  return n;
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

function axisWeights(src: number, dst: number): { idx: number[]; w: number[] }[] {
  const scale = src / dst;
  const out: { idx: number[]; w: number[] }[] = [];
  for (let d = 0; d < dst; d++) {
    const s0 = d * scale;
    const s1 = (d + 1) * scale;
    const idx: number[] = [];
    const w: number[] = [];
    for (let s = Math.floor(s0); s < Math.min(src, Math.ceil(s1)); s++) {
      const overlap = Math.min(s + 1, s1) - Math.max(s, s0);
      if (overlap > 0) {
        idx.push(s);
        w.push(overlap / scale);
      }
    }
    out.push({ idx, w });
  }
  return out;
}

// Area-averaging resize (what a decent image resizer does when shrinking).
function resizeArea(img: Rgba, newW: number, newH: number): Rgba {
  const wx = axisWeights(img.width, newW);
  const wy = axisWeights(img.height, newH);
  const tmp = new Float32Array(newW * img.height * 4);
  for (let y = 0; y < img.height; y++) {
    for (let dx = 0; dx < newW; dx++) {
      const { idx, w } = wx[dx];
      for (let c = 0; c < 4; c++) {
        let acc = 0;
        for (let k = 0; k < idx.length; k++) acc += w[k] * img.data[(y * img.width + idx[k]) * 4 + c];
        tmp[(y * newW + dx) * 4 + c] = acc;
      }
    }
  }
  const out = new Uint8ClampedArray(newW * newH * 4);
  for (let dy = 0; dy < newH; dy++) {
    const { idx, w } = wy[dy];
    for (let x = 0; x < newW; x++) {
      for (let c = 0; c < 4; c++) {
        let acc = 0;
        for (let k = 0; k < idx.length; k++) acc += w[k] * tmp[(idx[k] * newW + x) * 4 + c];
        out[(dy * newW + x) * 4 + c] = acc;
      }
    }
  }
  return { width: newW, height: newH, data: out };
}

function boxBlur3(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r === 0) return src;
  const n = 2 * r + 1;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let a = 0;
        for (let d = -r; d <= r; d++) a += src[(y * w + Math.min(w - 1, Math.max(0, x + d))) * 3 + c];
        tmp[(y * w + x) * 3 + c] = a / n;
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        let a = 0;
        for (let d = -r; d <= r; d++) a += tmp[(Math.min(h - 1, Math.max(0, y + d)) * w + x) * 3 + c];
        out[(y * w + x) * 3 + c] = a / n;
      }
    }
  }
  return out;
}

function gauss(rng: () => number): number {
  const u = 1 - rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

type Damage = {
  noise: number; // per-pixel Gaussian noise (standard deviation, 0-255 scale)
  blur: number; // box blur radius in pixels, all channels
  chroma: number; // extra blur on color only (like JPEG chroma subsampling), radius in pixels
  gain: [number, number, number]; // per-channel color cast
  contrast: number;
  offset: number;
};

function degrade(img: Rgba, rng: () => number, d: Damage): Rgba {
  const { width: w, height: h } = img;
  let rgb: Float32Array = new Float32Array(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    rgb[i * 3] = img.data[i * 4];
    rgb[i * 3 + 1] = img.data[i * 4 + 1];
    rgb[i * 3 + 2] = img.data[i * 4 + 2];
  }
  rgb = boxBlur3(rgb, w, h, d.blur);
  if (d.chroma > 0) {
    const luma = new Float32Array(w * h);
    const chroma = new Float32Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      const y = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2];
      luma[i] = y;
      for (let c = 0; c < 3; c++) chroma[i * 3 + c] = rgb[i * 3 + c] - y;
    }
    const blurred = boxBlur3(chroma, w, h, d.chroma);
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = luma[i] + blurred[i * 3 + c];
  }
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) {
      let v = rgb[i * 3 + c] * d.gain[c];
      v = (v - 128) * d.contrast + 128 + d.offset;
      v += gauss(rng) * d.noise;
      out[i * 4 + c] = v;
    }
    out[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data: out };
}

function toggle(grid: Uint8Array, slot: number): void {
  const c = slotCell(slot);
  grid[c] = grid[c] === BLACK ? WHITE : BLACK;
}

const MODERATE: Damage = { noise: 10, blur: 1, chroma: 2, gain: [1, 0.97, 1.04], contrast: 0.9, offset: 8 };
const HARSH: Damage = { noise: 30, blur: 1, chroma: 1, gain: [1.05, 0.95, 1], contrast: 0.85, offset: -10 };

// ---------- tests ----------

test("pixelqr: CRC-16/CCITT-FALSE matches the published check value", () => {
  assert.equal(crc16(Uint8Array.from(Buffer.from("123456789", "ascii"))), 0x29b1);
});

test("pixelqr: token <-> bytes matches Node's base64url for 200 random keys", () => {
  const rng = rngFrom(1);
  for (let i = 0; i < 200; i++) {
    const key = randomKey(rng);
    const token = bytesToToken(key);
    assert.equal(token, Buffer.from(key).toString("base64url"));
    assert.match(token ?? "", /^[A-Za-z0-9_-]{22}$/);
    assert.deepEqual(Array.from(tokenToBytes(token) ?? []), Array.from(key));
  }
});

test("pixelqr: malformed tokens and keys are rejected", () => {
  const good = bytesToToken(fixedKey()) as string;
  assert.equal(tokenToBytes(good) !== null, true);
  assert.equal(tokenToBytes(""), null);
  assert.equal(tokenToBytes(good.slice(1)), null);
  assert.equal(tokenToBytes(good + "A"), null);
  assert.equal(tokenToBytes(good.slice(0, 21) + "+"), null);
  assert.equal(tokenToBytes(good.slice(0, 21) + "B"), null); // not the canonical last character
  for (const bad of [null, undefined, 42, {}, []]) assert.equal(tokenToBytes(bad), null);
  assert.equal(bytesToToken(new Uint8Array(15)), null);
  assert.equal(bytesToToken(new Uint8Array(17)), null);
});

test("pixelqr: the palette has 8 distinct colors with white first and black second", () => {
  assert.equal(PALETTE.length, 8);
  assert.deepEqual(Array.from(PALETTE[WHITE]), [255, 255, 255]);
  assert.deepEqual(Array.from(PALETTE[BLACK]), [0, 0, 0]);
  const seen = new Set(PALETTE.map((c) => c.join(",")));
  assert.equal(seen.size, 8);
});

test("pixelqr: layout - 72x72 grid, 284 frame cells, 804 band cells visited once each, format fits", () => {
  assert.equal(GRID_SIZE, 72);
  assert.equal(BORDER, 4);
  assert.equal(FRAME_CELLS.length, 284);
  assert.equal(SLOT_COUNT, 804);
  assert.ok(USED_SLOTS <= SLOT_COUNT);
  const cells = new Set<number>();
  for (let s = 0; s < SLOT_COUNT; s++) cells.add(slotCell(s));
  assert.equal(cells.size, SLOT_COUNT);
  for (const c of cells) {
    const ring = ringOf(c % GRID_SIZE, Math.floor(c / GRID_SIZE));
    assert.ok(ring >= 1 && ring <= 3, `cell ${c} is in ring ${ring}`);
  }
  assert.equal(BAND_CELLS.length, SLOT_COUNT);
});

test("pixelqr: buildGrid puts the frame, drawing and spare cells where the format says", () => {
  const rng = rngFrom(2);
  const drawing = randomDrawing(rng);
  const grid = unwrap(buildGrid(drawing, fixedKey()));
  assert.equal(grid.length, GRID_SIZE * GRID_SIZE);
  for (const c of FRAME_CELLS) assert.equal(grid[c], BLACK);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      assert.equal(grid[(y + BORDER) * GRID_SIZE + x + BORDER], drawing[y * 64 + x]);
    }
  }
  for (let s = USED_SLOTS; s < SLOT_COUNT; s++) assert.equal(grid[slotCell(s)], WHITE);
  // band cells (header, key, spare) are only ever black or white
  for (const c of BAND_CELLS) assert.ok(grid[c] === BLACK || grid[c] === WHITE);
});

test("pixelqr: buildGrid rejects a wrong-size drawing, an out-of-palette value and a wrong-size key", () => {
  const key = fixedKey();
  assert.equal(buildGrid(new Uint8Array(4095), key).ok, false);
  assert.equal(buildGrid(new Uint8Array(4097), key).ok, false);
  const bad = new Uint8Array(DRAWING_CELLS);
  bad[100] = 8;
  assert.equal(buildGrid(bad, key).ok, false);
  assert.equal(buildGrid(new Uint8Array(DRAWING_CELLS), new Uint8Array(15)).ok, false);
  assert.equal(buildGrid(new Uint8Array(DRAWING_CELLS), new Uint8Array(17)).ok, false);
  assert.equal(buildGrid(new Uint8Array(DRAWING_CELLS), new Uint8Array(16)).ok, true);
});

test("pixelqr: a clean image round-trips exactly (random art, blank, all black, all colors, heart)", () => {
  const rng = rngFrom(3);
  const drawings: Uint8Array[] = [];
  for (let i = 0; i < 12; i++) drawings.push(randomDrawing(rng));
  drawings.push(new Uint8Array(DRAWING_CELLS)); // all white
  drawings.push(new Uint8Array(DRAWING_CELLS).fill(BLACK)); // all black
  for (let color = 2; color < COLOR_COUNT; color++) drawings.push(new Uint8Array(DRAWING_CELLS).fill(color));
  drawings.push(heartDrawing());
  for (const drawing of drawings) {
    const key = randomKey(rng);
    const got = unwrap(decodeImage(render(drawing, key)));
    assert.equal(diffCells(got.drawing, drawing), 0);
    assert.deepEqual(Array.from(got.key), Array.from(key));
    assert.equal(got.ambiguousCells, 0);
  }
});

test("pixelqr: the decoded key turns back into the exact share token string", () => {
  const token = bytesToToken(fixedKey()) as string;
  const key = tokenToBytes(token) as Uint8Array;
  const got = unwrap(decodeImage(render(heartDrawing(), key)));
  assert.equal(bytesToToken(got.key), token);
});

test("pixelqr: a rotated image (90, 180, 270 degrees) still decodes", () => {
  const rng = rngFrom(4);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);
  let img = render(drawing, key);
  for (let turns = 1; turns <= 3; turns++) {
    img = rotate90(img);
    const got = unwrap(decodeImage(img));
    assert.equal(diffCells(got.drawing, drawing), 0, `after ${turns} turn(s)`);
    assert.deepEqual(Array.from(got.key), Array.from(key));
  }
});

test("pixelqr: any white margin (even none) and any reasonable scale still decode exactly", () => {
  const rng = rngFrom(5);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);
  for (const margin of [0, 1, 6]) {
    const base = render(drawing, key, 12, margin);
    for (const scale of [1, 0.75, 0.5, 1.37]) {
      const img =
        scale === 1 ? base : resizeArea(base, Math.round(base.width * scale), Math.round(base.height * scale));
      const got = unwrap(decodeImage(img));
      assert.equal(diffCells(got.drawing, drawing), 0, `margin ${margin}, scale ${scale}`);
      assert.deepEqual(Array.from(got.key), Array.from(key));
    }
  }
});

test("pixelqr: moderate blur, noise, color cast and chroma smear still decode exactly (random art)", () => {
  for (let seed = 1; seed <= 6; seed++) {
    const rng = rngFrom(100 + seed);
    const drawing = randomDrawing(rng);
    const key = randomKey(rng);
    const damaged = degrade(render(drawing, key), rng, MODERATE);
    const small = resizeArea(damaged, 444, 444);
    const got = unwrap(decodeImage(small));
    assert.equal(diffCells(got.drawing, drawing), 0, `seed ${seed}`);
    assert.deepEqual(Array.from(got.key), Array.from(key));
  }
});

test("pixelqr: moderate damage decodes a heart exactly", () => {
  const rng = rngFrom(200);
  const drawing = heartDrawing();
  const key = randomKey(rng);
  const got = unwrap(decodeImage(resizeArea(degrade(render(drawing, key), rng, MODERATE), 444, 444)));
  assert.equal(diffCells(got.drawing, drawing), 0);
  assert.deepEqual(Array.from(got.key), Array.from(key));
});

test("pixelqr: harsh damage at 4 pixels per cell - the key must survive; drawing errors are measured", (t) => {
  let randomErrors = 0;
  let heartErrors = 0;
  const trials = 6;
  for (let seed = 1; seed <= trials; seed++) {
    const rng = rngFrom(300 + seed);
    const key = randomKey(rng);
    const random = randomDrawing(rng);
    const heart = heartDrawing();
    for (const [drawing, isHeart] of [
      [random, false],
      [heart, true],
    ] as const) {
      const small = resizeArea(render(drawing, key), 296, 296); // 4 pixels per cell
      const got = unwrap(decodeImage(degrade(small, rng, HARSH)));
      assert.deepEqual(Array.from(got.key), Array.from(key), `key lost, seed ${seed}`);
      const errors = diffCells(got.drawing, drawing);
      if (isHeart) heartErrors += errors;
      else randomErrors += errors;
    }
  }
  const total = trials * DRAWING_CELLS;
  t.diagnostic(
    `MEASURED harsh (4 px/cell, noise 30, chroma smear): random-art cell errors ${randomErrors}/${total} (${((100 * randomErrors) / total).toFixed(2)}%), heart cell errors ${heartErrors}/${total} (${((100 * heartErrors) / total).toFixed(2)}%)`,
  );
});

test("pixelqr: two destroyed key copies cost nothing (the vote still wins)", () => {
  const rng = rngFrom(6);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);
  const grid = unwrap(buildGrid(drawing, key));
  for (const copy of [0, 1]) for (let j = 0; j < KEY_COPY_BITS; j++) toggle(grid, keySlot(copy, j));
  const got = unwrap(decodeImage(gridToRgba(grid, 12, 1)));
  assert.deepEqual(Array.from(got.key), Array.from(key));
  assert.equal(diffCells(got.drawing, drawing), 0);
});

test("pixelqr: even with the vote wrong, one intact key copy is enough (checksum fallback)", () => {
  const rng = rngFrom(7);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);
  const grid = unwrap(buildGrid(drawing, key));
  for (const copy of [0, 1, 2]) for (let j = 0; j < KEY_COPY_BITS; j++) toggle(grid, keySlot(copy, j));
  const got = unwrap(decodeImage(gridToRgba(grid, 12, 1)));
  assert.deepEqual(Array.from(got.key), Array.from(key));
});

test("pixelqr: with every key copy destroyed the image is rejected, not misread", () => {
  const rng = rngFrom(8);
  const grid = unwrap(buildGrid(randomDrawing(rng), randomKey(rng)));
  for (let copy = 0; copy < KEY_COPIES; copy++) {
    for (let j = 0; j < KEY_COPY_BITS; j++) toggle(grid, keySlot(copy, j));
  }
  assert.equal(decodeImage(gridToRgba(grid, 12, 1)).ok, false);
});

test("pixelqr: header - one bad copy per bit is outvoted; two bad copies of one bit reject the image", () => {
  const rng = rngFrom(9);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);

  const oneBad = unwrap(buildGrid(drawing, key));
  for (let i = 0; i < HEADER_BITS; i++) toggle(oneBad, headerSlot(i, 0));
  const got = unwrap(decodeImage(gridToRgba(oneBad, 12, 1)));
  assert.deepEqual(Array.from(got.key), Array.from(key));

  const twoBad = unwrap(buildGrid(drawing, key));
  toggle(twoBad, headerSlot(5, 0));
  toggle(twoBad, headerSlot(5, 1));
  assert.equal(decodeImage(gridToRgba(twoBad, 12, 1)).ok, false);
});

test("pixelqr: a few scattered damaged cells in the band are corrected", () => {
  const rng = rngFrom(10);
  const drawing = randomDrawing(rng);
  const key = randomKey(rng);
  const grid = unwrap(buildGrid(drawing, key));
  const slots = new Set<number>();
  while (slots.size < 6) {
    const s = Math.floor(rng() * USED_SLOTS);
    slots.add(s);
  }
  for (const s of slots) toggle(grid, s);
  const got = unwrap(decodeImage(gridToRgba(grid, 12, 1)));
  assert.deepEqual(Array.from(got.key), Array.from(key));
  assert.equal(diffCells(got.drawing, drawing), 0);
});

test("pixelqr: garbage, blank and malformed images are rejected without throwing", () => {
  const rng = rngFrom(11);
  const solid = (w: number, h: number, v: number): Rgba => ({
    width: w,
    height: h,
    data: new Uint8ClampedArray(w * h * 4).fill(v),
  });
  const noise = (w: number, h: number): Rgba => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < data.length; i++) data[i] = i % 4 === 3 ? 255 : Math.floor(rng() * 256);
    return { width: w, height: h, data };
  };
  const gradient = (w: number, h: number): Rgba => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        data[p] = data[p + 1] = data[p + 2] = Math.floor((255 * x) / w);
        data[p + 3] = 255;
      }
    }
    return { width: w, height: h, data };
  };
  const cases: Array<[string, Parameters<typeof decodeImage>[0]]> = [
    ["noise 300x300", noise(300, 300)],
    ["noise 500x400", noise(500, 400)],
    ["noise 900x900", noise(900, 900)],
    ["all white", solid(400, 400, 255)],
    ["all black", solid(400, 400, 0)],
    ["gradient", gradient(400, 400)],
    ["too small", solid(10, 10, 255)],
    ["data length mismatch", { width: 300, height: 300, data: new Uint8ClampedArray(10) }],
    ["NaN width", { width: Number.NaN, height: 300, data: new Uint8ClampedArray(0) }],
    ["zero width", { width: 0, height: 300, data: new Uint8ClampedArray(0) }],
  ];
  for (const [name, img] of cases) {
    const r = decodeImage(img);
    assert.equal(r.ok, false, name);
  }
});

test("pixelqr: a frame with no key inside is rejected", () => {
  const grid = new Uint8Array(GRID_SIZE * GRID_SIZE);
  for (const c of FRAME_CELLS) grid[c] = BLACK;
  assert.equal(decodeImage(gridToRgba(grid, 12, 1)).ok, false);
});
