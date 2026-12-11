// Test helpers: puts a FancyQR image into a synthetic "camera frame" (rotated, seen from an angle, with a background,
// blur, noise and a brightness change) so the locator can be tested without a camera.
import type { ImageLike } from "./decode.ts";

export type Pt = { x: number; y: number };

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

function solve8(m: number[][]): number[] {
  for (let col = 0; col < 8; col++) {
    let piv = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 9; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[8] / row[i]);
}

/** Perspective map taking the four `from` points to the four `to` points. */
export function homographyOf(from: Pt[], to: Pt[]): number[] {
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = from[i];
    const { x, y } = to[i];
    m.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    m.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }
  return solve8(m);
}

export type Background = "light" | "dark" | "texture" | "bezel";

export type SceneOptions = {
  width: number;
  height: number;
  /** Width of the QR image (including its white margin) in the scene, in pixels, before tilt. */
  size: number;
  /** Rotation in the picture, degrees. */
  rotate: number;
  /** Tilt around the vertical and horizontal axes, degrees (camera not facing the code squarely). */
  tiltX: number;
  tiltY: number;
  background: Background;
  blur: number; // box-blur radius in pixels (0 = none)
  noise: number; // standard deviation of the noise, in levels
  gain: number; // brightness multiplier
  offset: number; // brightness shift
  cast: [number, number, number]; // per-channel multiplier (color cast)
  /** Where the code's center is, as a fraction of the picture. */
  cx?: number;
  cy?: number;
  seed: number;
};

/** A picture plus where a point of the QR image (in its own pixels) ended up in it. */
export type Scene = ImageLike & { project: (sx: number, sy: number) => Pt };

export function renderScene(qr: ImageLike, o: SceneOptions): Scene {
  const rnd = rngFrom(o.seed);
  const { width: W, height: H } = o;
  const cx = (o.cx ?? 0.5) * W;
  const cy = (o.cy ?? 0.5) * H;
  // The code's four corners in 3D (a square in the z = 0 plane), rotated, then projected.
  const half = o.size / 2;
  const rad = (d: number) => (d * Math.PI) / 180;
  const corners3: [number, number][] = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  const camera = o.size * 3; // distance of the camera: the farther, the weaker the perspective
  const quad: Pt[] = corners3.map(([px, py]) => {
    // in-plane rotation, then tilt around y (X depends on Z) and x
    let x = px * Math.cos(rad(o.rotate)) - py * Math.sin(rad(o.rotate));
    let y = px * Math.sin(rad(o.rotate)) + py * Math.cos(rad(o.rotate));
    let z = 0;
    const ty = rad(o.tiltY);
    const x1 = x * Math.cos(ty) + z * Math.sin(ty);
    z = -x * Math.sin(ty) + z * Math.cos(ty);
    x = x1;
    const tx = rad(o.tiltX);
    const y1 = y * Math.cos(tx) - z * Math.sin(tx);
    z = y * Math.sin(tx) + z * Math.cos(tx);
    y = y1;
    const s = camera / (camera + z);
    return { x: cx + x * s, y: cy + y * s };
  });
  const srcCorners: Pt[] = [
    { x: 0, y: 0 },
    { x: qr.width, y: 0 },
    { x: qr.width, y: qr.height },
    { x: 0, y: qr.height },
  ];
  const toSource = homographyOf(quad, srcCorners);
  const toScene = homographyOf(srcCorners, quad);
  const project = (sx: number, sy: number): Pt => {
    const d = toScene[6] * sx + toScene[7] * sy + 1;
    return { x: (toScene[0] * sx + toScene[1] * sy + toScene[2]) / d, y: (toScene[3] * sx + toScene[4] * sy + toScene[5]) / d };
  };

  // Background pieces
  const blocks: { x: number; y: number; w: number; h: number; c: [number, number, number] }[] = [];
  if (o.background === "texture") {
    for (let i = 0; i < 90; i++) {
      const v = Math.floor(rnd() * 255);
      blocks.push({
        x: rnd() * W,
        y: rnd() * H,
        w: 15 + rnd() * 90,
        h: 15 + rnd() * 90,
        c: [v, Math.floor(rnd() * 255), Math.floor(rnd() * 255)],
      });
    }
  }
  const raw = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Positions are continuous: pixel (x, y) is the square from (x, y) to (x + 1, y + 1), sampled at its center.
      const d = toSource[6] * (x + 0.5) + toSource[7] * (y + 0.5) + 1;
      const cxs = (toSource[0] * (x + 0.5) + toSource[1] * (y + 0.5) + toSource[2]) / d;
      const cys = (toSource[3] * (x + 0.5) + toSource[4] * (y + 0.5) + toSource[5]) / d;
      const sx = cxs - 0.5; // as a pixel index of the QR image
      const sy = cys - 0.5;
      const o3 = (y * W + x) * 3;
      if (sx >= 0 && sy >= 0 && sx < qr.width - 1 && sy < qr.height - 1) {
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        for (let c = 0; c < 3; c++) {
          const a = qr.data[(y0 * qr.width + x0) * 4 + c] * (1 - fx) + qr.data[(y0 * qr.width + x0 + 1) * 4 + c] * fx;
          const b = qr.data[((y0 + 1) * qr.width + x0) * 4 + c] * (1 - fx) + qr.data[((y0 + 1) * qr.width + x0 + 1) * 4 + c] * fx;
          raw[o3 + c] = a * (1 - fy) + b * fy;
        }
        continue;
      }
      let bg: [number, number, number];
      if (o.background === "light") {
        const t = 200 + (60 * x) / W;
        bg = [t, t - 8, t - 20];
      } else if (o.background === "dark") {
        const t = 25 + (30 * y) / H;
        bg = [t, t, t + 6];
      } else if (o.background === "bezel" && sx > -0.1 * qr.width && sy > -0.1 * qr.height && sx < 1.1 * qr.width && sy < 1.1 * qr.height) {
        bg = [14, 14, 16];
      } else if (o.background === "bezel") {
        bg = [120, 100, 80];
      } else {
        bg = [150, 150, 150];
        for (const b of blocks) {
          if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) bg = b.c;
        }
      }
      raw[o3] = bg[0];
      raw[o3 + 1] = bg[1];
      raw[o3 + 2] = bg[2];
    }
  }

  // Blur (box, separable), then brightness, color cast and noise.
  let cur = raw;
  if (o.blur > 0) {
    const r = o.blur;
    const tmp = new Float32Array(W * H * 3);
    const out = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -r; k <= r; k++) {
            const xx = Math.min(W - 1, Math.max(0, x + k));
            s += cur[(y * W + xx) * 3 + c];
            n++;
          }
          tmp[(y * W + x) * 3 + c] = s / n;
        }
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let n = 0;
          for (let k = -r; k <= r; k++) {
            const yy = Math.min(H - 1, Math.max(0, y + k));
            s += tmp[(yy * W + x) * 3 + c];
            n++;
          }
          out[(y * W + x) * 3 + c] = s / n;
        }
      }
    }
    cur = out;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    for (let c = 0; c < 3; c++) {
      // sum of three uniforms is a cheap stand-in for a normal distribution
      const n = o.noise === 0 ? 0 : (rnd() + rnd() + rnd() - 1.5) * 2 * o.noise;
      data[i * 4 + c] = cur[i * 3 + c] * o.gain * o.cast[c] + o.offset + n;
    }
    data[i * 4 + 3] = 255;
  }
  return { width: W, height: H, data, project };
}

/** Paints a filled rectangle onto a picture (a stand-in for other things in a camera frame). */
export function paintRect(img: ImageLike, x: number, y: number, w: number, h: number, color: [number, number, number]): void {
  for (let yy = Math.max(0, y); yy < Math.min(img.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(img.width, x + w); xx++) {
      const p = (yy * img.width + xx) * 4;
      (img.data as Uint8ClampedArray)[p] = color[0];
      (img.data as Uint8ClampedArray)[p + 1] = color[1];
      (img.data as Uint8ClampedArray)[p + 2] = color[2];
    }
  }
}

/** Paints an empty square outline (a thick frame with nothing in it). */
export function paintRing(img: ImageLike, x: number, y: number, side: number, thick: number, color: [number, number, number]): void {
  paintRect(img, x, y, side, thick, color);
  paintRect(img, x, y + side - thick, side, thick, color);
  paintRect(img, x, y, thick, side, color);
  paintRect(img, x + side - thick, y, thick, side, color);
}
