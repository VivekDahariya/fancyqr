import type { Rgba } from "./raster.ts";

// Test helpers: what a phone camera does to a QR image (scaling, blur, noise, color cast). Copied unchanged from
// pixelqr.test.ts, which keeps its own copy so that file stays as it was.

export function rngFrom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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
export function resizeArea(img: Rgba, newW: number, newH: number): Rgba {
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

export function boxBlur3(src: Float32Array, w: number, h: number, r: number): Float32Array {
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

export function gauss(rng: () => number): number {
  const u = 1 - rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export type Damage = {
  noise: number; // per-pixel Gaussian noise (standard deviation, 0-255 scale)
  blur: number; // box blur radius in pixels, all channels
  chroma: number; // extra blur on color only (like JPEG chroma subsampling), radius in pixels
  gain: [number, number, number]; // per-channel color cast
  contrast: number;
  offset: number;
};

export function degrade(img: Rgba, rng: () => number, d: Damage): Rgba {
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

export const MODERATE: Damage = { noise: 10, blur: 1, chroma: 2, gain: [1, 0.97, 1.04], contrast: 0.9, offset: 8 };
export const HARSH: Damage = { noise: 30, blur: 1, chroma: 1, gain: [1.05, 0.95, 1], contrast: 0.85, offset: -10 };
