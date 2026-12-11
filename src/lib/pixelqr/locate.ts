import { decodeImage, type Decoded, type ImageLike } from "./decode.ts";
import { GRID_SIZE } from "./layout.ts";
import { fail, ok, type Result } from "./result.ts";

// Finds a FancyQR code inside a bigger picture (a camera frame, a screenshot of a chat) and straightens it,
// so the strict decoder in decode.ts can read it. decode.ts keeps every check it had: a candidate is only
// accepted when its header and the key's checksum validate, so a wrong guess here costs time, never a wrong answer.
//
// How it finds the code: the code has a solid black frame one cell wide. The picture is shrunk if it is big,
// pixels clearly darker than their surroundings are marked, touching dark pixels are grouped, and for each of the
// largest groups the four corners of its outline are found. The corners define a perspective warp that turns the
// tilted quadrilateral into a straight square, which is handed to decodeImage.

const NOT_FOUND = "No FancyQR code was found in this image.";
const WORK_MAX = 2048; // longest side, in pixels, the search works on
const OUT_CELL = 8; // pixels per cell in the straightened square
const OUT_SIZE = GRID_SIZE * OUT_CELL;
const MIN_SIDE = GRID_SIZE * 2.5; // the code must be at least this many pixels wide in the working picture
const MIN_COMPONENT = 1500; // pixels; smaller dark groups cannot be a frame
const MAX_CANDIDATES = 6;
const CONTRAST = 30; // a dark pixel must be at least this much darker than the average around it...
const RATIO = 0.7; // ...and at most this fraction of it

type Pt = { x: number; y: number };

/** A code that was found: what decodeImage read, plus where its four frame corners are in the picture (pixels). */
export type Located = Decoded & { corners: Pt[] };

/** Box-averages a big picture down by a whole factor so its longest side is at most WORK_MAX. Small pictures are returned unchanged. */
function shrink(img: ImageLike): { work: ImageLike; scale: number } {
  const s = Math.ceil(Math.max(img.width, img.height) / WORK_MAX);
  if (s <= 1) return { work: img, scale: 1 };
  const w = Math.floor(img.width / s);
  const h = Math.floor(img.height / s);
  const out = new Uint8ClampedArray(w * h * 4);
  const n = s * s;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < s; dy++) {
        let p = ((y * s + dy) * img.width + x * s) * 4;
        for (let dx = 0; dx < s; dx++, p += 4) {
          r += img.data[p];
          g += img.data[p + 1];
          b += img.data[p + 2];
        }
      }
      const o = (y * w + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = 255;
    }
  }
  return { work: { width: w, height: h, data: out }, scale: s };
}

/** Marks pixels that are clearly darker than the average of their neighbourhood. */
function darkMask(img: ImageLike): Uint8Array {
  const { width: w, height: h, data } = img;
  const lum = new Uint8Array(w * h);
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const l = (299 * data[p] + 587 * data[p + 1] + 114 * data[p + 2]) / 1000;
      lum[y * w + x] = l;
      rowSum += lum[y * w + x];
      integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + rowSum;
    }
  }
  const r = Math.max(8, Math.round(Math.min(w, h) / 16));
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const sum =
        integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      const l = lum[y * w + x];
      if (l < mean * RATIO && mean - l >= CONTRAST) mask[y * w + x] = 1;
    }
  }
  return mask;
}

/** Groups touching marked pixels (8 neighbours). Returns the group number of every pixel (0 = none) and each group's size. */
function groups(mask: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const sizes: number[] = [0];
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue;
    next++;
    let size = 0;
    let top = 0;
    stack[top++] = start;
    labels[start] = next;
    while (top > 0) {
      const i = stack[--top];
      size++;
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
          const j = ny * w + nx;
          if (mask[j] && !labels[j]) {
            labels[j] = next;
            stack[top++] = j;
          }
        }
      }
    }
    sizes.push(size);
  }
  return { labels, sizes };
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Pt[]): Pt[] {
  const p = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * The four corners of a tilted square-ish shape: for a sweep of directions, the hull point farthest along each of
 * four directions 90 degrees apart; the sweep step giving the largest quadrilateral wins. Corners come out in
 * clockwise order (on screen). Returns null when the shape is not a plausible square seen from an angle.
 */
function cornersOf(hull: Pt[]): Pt[] | null {
  if (hull.length < 4) return null;
  let best: Pt[] | null = null;
  let bestArea = 0;
  for (let deg = 0; deg < 90; deg += 3) {
    const quad: Pt[] = [];
    for (let k = 0; k < 4; k++) {
      const a = ((deg + 45 + 90 * k) * Math.PI) / 180;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let bestPt = hull[0];
      let bestDot = -Infinity;
      for (const q of hull) {
        const d = dx * q.x + dy * q.y;
        if (d > bestDot) {
          bestDot = d;
          bestPt = q;
        }
      }
      quad.push(bestPt);
    }
    let area = 0;
    for (let i = 0; i < 4; i++) area += quad[i].x * quad[(i + 1) % 4].y - quad[(i + 1) % 4].x * quad[i].y;
    area = Math.abs(area) / 2;
    if (area > bestArea) {
      bestArea = area;
      best = quad;
    }
  }
  if (!best) return null;

  // Plausibility: four distinct corners, every turn the same way, sides of similar length, angles near 90 degrees.
  const sides: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = best[i];
    const b = best[(i + 1) % 4];
    const c = best[(i + 2) % 4];
    if (cross(a, b, c) <= 0) return null; // not convex or not clockwise
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const vx = c.x - b.x;
    const vy = c.y - b.y;
    const lu = Math.hypot(ux, uy);
    const lv = Math.hypot(vx, vy);
    if (lu < MIN_SIDE || lv < MIN_SIDE) return null;
    if (Math.abs(ux * vx + uy * vy) / (lu * lv) > 0.6) return null; // corner angle outside about 53..127 degrees
    sides.push(lu);
  }
  if (Math.min(...sides) < 0.4 * Math.max(...sides)) return null;
  return best;
}

/** Solves for the 8 numbers of the perspective map taking the corners of the square [lo, hi] to the four corners. */
function homography(corners: Pt[], lo = 0, hi = OUT_SIZE): number[] | null {
  const from: Pt[] = [
    { x: lo, y: lo },
    { x: hi, y: lo },
    { x: hi, y: hi },
    { x: lo, y: hi },
  ];
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x: u, y: v } = from[i];
    const { x, y } = corners[i];
    m.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    m.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  }
  for (let col = 0; col < 8; col++) {
    let piv = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-9) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c < 9; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[8] / row[i]);
}

function applyMap(h: number[], u: number, v: number): Pt {
  const d = h[6] * u + h[7] * v + 1;
  return { x: (h[0] * u + h[1] * v + h[2]) / d, y: (h[3] * u + h[4] * v + h[5]) / d };
}

function warp(img: ImageLike, h: number[], size = OUT_SIZE): ImageLike {
  const { width: w, height: ht, data } = img;
  const out = new Uint8ClampedArray(size * size * 4);
  for (let oy = 0; oy < size; oy++) {
    const v = oy + 0.5;
    for (let ox = 0; ox < size; ox++) {
      const u = ox + 0.5;
      const d = h[6] * u + h[7] * v + 1;
      const sx = (h[0] * u + h[1] * v + h[2]) / d - 0.5;
      const sy = (h[3] * u + h[4] * v + h[5]) / d - 0.5;
      const x0 = Math.min(w - 1, Math.max(0, Math.floor(sx)));
      const y0 = Math.min(ht - 1, Math.max(0, Math.floor(sy)));
      const x1 = Math.min(w - 1, x0 + 1);
      const y1 = Math.min(ht - 1, y0 + 1);
      const fx = Math.min(1, Math.max(0, sx - x0));
      const fy = Math.min(1, Math.max(0, sy - y0));
      const o = (oy * size + ox) * 4;
      for (let c = 0; c < 3; c++) {
        const a = data[(y0 * w + x0) * 4 + c] * (1 - fx) + data[(y0 * w + x1) * 4 + c] * fx;
        const b = data[(y1 * w + x0) * 4 + c] * (1 - fx) + data[(y1 * w + x1) * 4 + c] * fx;
        out[o + c] = a * (1 - fy) + b * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { width: size, height: size, data: out };
}


// ---- Corner refinement -------------------------------------------------------------------------------------------
// The corners found from the outline are only pixel-accurate, and rounded by blur. A cell is read from the middle half
// of its square, so a corner that is a quarter of a cell off already damages the reading. So the picture is warped once
// with a one-cell margin, the exact position of each of the four frame edges is measured there (where the white margin
// turns to black, to a fraction of a pixel, along most of the edge), a straight line is fitted to each edge, and the
// intersections of the lines are the corners.

const MARGIN = OUT_CELL;
const REF_SIZE = OUT_SIZE + 2 * MARGIN;

type Line = { a: Pt; b: Pt };

/** Position in the margin warp of a point given as (distance along the side, distance in from the outside edge). */
function sidePoint(side: number, along: number, depth: number): Pt {
  const n = REF_SIZE;
  if (side === 0) return { x: along, y: depth };
  if (side === 1) return { x: n - depth, y: along };
  if (side === 2) return { x: n - along, y: n - depth };
  return { x: depth, y: n - along };
}

function fitSide(lum: Float32Array, side: number): Line | null {
  const n = REF_SIZE;
  const at = (along: number, depth: number): number => {
    const p = sidePoint(side, along + 0.5, depth + 0.5); // continuous position of that pixel's center
    return lum[Math.floor(p.y - 0.0001) * n + Math.floor(p.x - 0.0001)];
  };
  const pts: Pt[] = []; // x = along, y = depth, both continuous
  const first = Math.round(MARGIN + 0.12 * OUT_SIZE);
  const last = Math.round(MARGIN + 0.88 * OUT_SIZE);
  const reach = MARGIN + OUT_CELL + 2;
  for (let along = first; along <= last; along += 4) {
    const v = (d: number): number => (at(along - 1, d) + at(along, d) + at(along + 1, d)) / 3;
    let white = 0;
    for (let d = 0; d < MARGIN - 2; d++) white += v(d);
    white /= MARGIN - 2;
    let black = 255;
    for (let d = MARGIN - 2; d <= reach; d++) black = Math.min(black, v(d));
    if (white - black < 50) continue;
    const mid = (white + black) / 2;
    let prev = v(0);
    for (let d = 1; d <= reach; d++) {
      const cur = v(d);
      if (cur < mid && prev >= mid) {
        const f = d - 1 + (prev - mid) / (prev - cur);
        pts.push({ x: along + 0.5, y: f + 0.5 });
        break;
      }
      if (cur < mid) break; // already dark at the start: this sample is not usable
      prev = cur;
    }
  }
  let use = pts;
  let fit: { a: number; b: number } | null = null;
  for (let round = 0; round < 3; round++) {
    if (use.length < 12) return null;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (const p of use) {
      sx += p.x;
      sy += p.y;
      sxx += p.x * p.x;
      sxy += p.x * p.y;
    }
    const m = use.length;
    const den = m * sxx - sx * sx;
    if (Math.abs(den) < 1e-9) return null;
    const b = (m * sxy - sx * sy) / den;
    const a = (sy - b * sx) / m;
    fit = { a, b };
    use = pts.filter((p) => Math.abs(p.y - (a + b * p.x)) <= 1.5);
  }
  if (!fit || Math.abs(fit.b) > 0.1) return null;
  const ends = [0, n].map((x) => sidePoint(side, x, fit!.a + fit!.b * x));
  return { a: ends[0], b: ends[1] };
}

function intersect(l: Line, m: Line): Pt | null {
  const d1x = l.b.x - l.a.x;
  const d1y = l.b.y - l.a.y;
  const d2x = m.b.x - m.a.x;
  const d2y = m.b.y - m.a.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((m.a.x - l.a.x) * d2y - (m.a.y - l.a.y) * d2x) / den;
  return { x: l.a.x + t * d1x, y: l.a.y + t * d1y };
}

/** One refinement pass: returns improved corners (in the working picture) or null when an edge could not be measured. */
function refineCorners(work: ImageLike, quad: Pt[]): Pt[] | null {
  const map = homography(quad, MARGIN, MARGIN + OUT_SIZE);
  if (!map) return null;
  const warped = warp(work, map, REF_SIZE);
  const lum = new Float32Array(REF_SIZE * REF_SIZE);
  for (let i = 0; i < lum.length; i++) {
    lum[i] = (299 * warped.data[i * 4] + 587 * warped.data[i * 4 + 1] + 114 * warped.data[i * 4 + 2]) / 1000;
  }
  const lines: Line[] = [];
  for (let side = 0; side < 4; side++) {
    const l = fitSide(lum, side);
    if (!l) return null;
    lines.push(l);
  }
  const corners = [intersect(lines[0], lines[3]), intersect(lines[0], lines[1]), intersect(lines[2], lines[1]), intersect(lines[2], lines[3])];
  const out: Pt[] = [];
  for (const c of corners) {
    if (!c) return null;
    // A sane correction is small: the first guess was within a few pixels.
    if (c.x < MARGIN - OUT_CELL || c.x > MARGIN + OUT_SIZE + OUT_CELL || c.y < MARGIN - OUT_CELL || c.y > MARGIN + OUT_SIZE + OUT_CELL) return null;
    out.push(applyMap(map, c.x, c.y));
  }
  return out;
}

/**
 * Looks for a FancyQR code anywhere in a picture, at any rotation and seen from an angle, straightens it and reads it.
 * Never throws for bad input; returns { ok: false } instead. The code must be at least about 200 pixels wide in the
 * picture (pictures over 2048 pixels are first shrunk, which counts).
 */
export function locateAndDecode(img: ImageLike): Result<Located> {
  const { width, height, data } = img;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || !data || data.length !== width * height * 4) {
    return fail("The image data is not valid.");
  }
  if (width * height > 36_000_000) return fail("The image is too large.");
  const { work, scale } = shrink(img);
  const w = work.width;
  const h = work.height;
  if (w < MIN_SIDE || h < MIN_SIDE) return fail("The image is too small to read.");

  const mask = darkMask(work);
  const { labels, sizes } = groups(mask, w, h);
  const order: number[] = [];
  for (let id = 1; id < sizes.length; id++) if (sizes[id] >= MIN_COMPONENT) order.push(id);
  order.sort((a, b) => sizes[b] - sizes[a]);
  const chosen = order.slice(0, MAX_CANDIDATES);
  if (chosen.length === 0) return fail(NOT_FOUND);

  // Leftmost and rightmost marked pixel of every row, for each chosen group: enough to build its outline.
  const slot = new Int32Array(sizes.length).fill(-1);
  chosen.forEach((id, i) => (slot[id] = i));
  const left = new Int32Array(chosen.length * h).fill(w);
  const right = new Int32Array(chosen.length * h).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = labels[y * w + x];
      if (!id) continue;
      const k = slot[id];
      if (k < 0) continue;
      const o = k * h + y;
      if (x < left[o]) left[o] = x;
      if (x > right[o]) right[o] = x;
    }
  }

  for (let k = 0; k < chosen.length; k++) {
    const pts: Pt[] = [];
    for (let y = 0; y < h; y++) {
      const o = k * h + y;
      if (right[o] < 0) continue;
      pts.push({ x: left[o] + 0.5, y: y + 0.5 }, { x: right[o] + 0.5, y: y + 0.5 });
    }
    const corners = cornersOf(convexHull(pts));
    if (!corners) continue;
    // The corner pixels' centers lie a little inside the true corners: push each out by about a pixel.
    const cx = (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4;
    const cy = (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4;
    const pushed = corners.map((p) => {
      const d = Math.hypot(p.x - cx, p.y - cy) || 1;
      return { x: p.x + ((p.x - cx) / d) * 0.7, y: p.y + ((p.y - cy) / d) * 0.7 };
    });
    // Refine the corners (up to two passes); try the refined ones first and the plain ones as a fallback.
    const tries: Pt[][] = [];
    let current = pushed;
    for (let pass = 0; pass < 2; pass++) {
      const better = refineCorners(work, current);
      if (!better) break;
      current = better;
    }
    if (current !== pushed) tries.push(current);
    tries.push(pushed);
    for (const quadTry of tries) {
      const map = homography(quadTry);
      if (!map) continue;
      const decoded = decodeImage(warp(work, map));
      if (decoded.ok) {
        // Corners in the original picture's pixels, in clockwise order (which corner comes first depends on the rotation).
        return ok({ ...decoded.value, corners: quadTry.map((p) => ({ x: p.x * scale, y: p.y * scale })) });
      }
    }
  }
  return fail(NOT_FOUND);
}
