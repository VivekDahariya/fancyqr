import { GEOMETRY, LIMITS, type Ratio } from "./config.ts";
import { newElementId } from "./ids.ts";
import { MIN_SIZE } from "./geometry.ts";
import { aspectOf } from "./stage.ts";
import { normaliseColor } from "./style.ts";
import type { Deck, DrawElement, Stroke } from "./types.ts";

/**
 * Freehand drawing, as pure functions.
 *
 * While the maker draws, strokes live in "stage coordinates": x and y are fractions of the slide's width and
 * height, and the pen width is a fraction of the slide's width. When the maker is done, the strokes become one
 * drawing element: a box that is just big enough for them, with the points re-measured inside that box so the
 * drawing can be moved, resized, turned and layered like anything else.
 */

/** A stroke while drawing, in stage coordinates. */
export type PenStroke = { color: string; width: number; points: number[] };

/** Pen widths offered, as a percentage of the slide width. */
export const PEN_MIN_PERCENT = 0.4;
export const PEN_MAX_PERCENT = 5;
export const DEFAULT_PEN_PERCENT = 1;
export const DEFAULT_PEN_COLOR = "#ef4444";

/** Points closer together than this (in slide widths) are dropped while drawing. */
export const MIN_POINT_GAP = 0.002;
/** How far (in slide widths) a simplified line may stray from the drawn line. */
export const SIMPLIFY_TOLERANCE = 0.0015;

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function clampPen(percent: number): number {
  if (!Number.isFinite(percent)) return DEFAULT_PEN_PERCENT;
  return Math.min(PEN_MAX_PERCENT, Math.max(PEN_MIN_PERCENT, percent));
}

/** Adds a point to a stroke being drawn unless it is too close to the last one. Returns a new array, or the same one if nothing was added. */
export function addPoint(points: number[], x: number, y: number, aspect: number): number[] {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return points;
  x = clamp01(x);
  y = clamp01(y);
  if (points.length >= 2) {
    const dx = x - points[points.length - 2];
    const dy = (y - points[points.length - 1]) / aspect;
    if (Math.hypot(dx, dy) < MIN_POINT_GAP) return points;
  }
  return [...points, x, y];
}

/** Removes points that barely change the line (Douglas-Peucker). Keeps the first and last point. */
export function simplify(points: number[], aspect: number, tolerance: number): number[] {
  const n = points.length / 2;
  if (n <= 2) return [...points];
  const X = (i: number) => points[i * 2];
  const Y = (i: number) => points[i * 2 + 1] / aspect;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let at = -1;
    const abx = X(b) - X(a);
    const aby = Y(b) - Y(a);
    const len = Math.hypot(abx, aby);
    for (let i = a + 1; i < b; i++) {
      const d = len === 0 ? Math.hypot(X(i) - X(a), Y(i) - Y(a)) : Math.abs((X(i) - X(a)) * aby - (Y(i) - Y(a)) * abx) / len;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(X(i), points[i * 2 + 1]);
  return out;
}

/**
 * Makes a finished stroke small enough to store: simplified, rounded, with at most `maxPoints` points
 * (the tolerance grows until it fits). A single tap stays as one dot.
 */
export function fitStroke(points: number[], aspect: number, maxPoints: number): number[] | null {
  if (points.length < 2 || points.length % 2 !== 0 || maxPoints < 1) return null;
  let tolerance = SIMPLIFY_TOLERANCE;
  let out = simplify(points, aspect, tolerance);
  for (let i = 0; out.length / 2 > maxPoints && i < 60; i++) {
    tolerance *= 1.5;
    out = simplify(points, aspect, tolerance);
  }
  if (out.length / 2 > maxPoints) return null;
  const rounded: number[] = [];
  for (let i = 0; i < out.length; i += 2) {
    const x = r5(clamp01(out[i]));
    const y = r5(clamp01(out[i + 1]));
    const n = rounded.length;
    if (n >= 2 && rounded[n - 2] === x && rounded[n - 1] === y) continue;
    rounded.push(x, y);
  }
  return rounded;
}

/** Points already used by all the drawings in the deck. */
export function usedPoints(deck: Deck): number {
  let n = 0;
  for (const s of deck.slides) for (const e of s.elements) if (e.type === "draw") for (const st of e.strokes) n += st.points.length / 2;
  return n;
}

export function pointsInStrokes(strokes: readonly { points: number[] }[]): number {
  let n = 0;
  for (const s of strokes) n += s.points.length / 2;
  return n;
}

/** Why drawing cannot start on this slide, or null. */
export function canStartDrawing(deck: Deck, slideIndex: number): string | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return "That slide does not exist.";
  if (slide.elements.length >= LIMITS.elementsPerSlide) return `A slide can have at most ${LIMITS.elementsPerSlide} elements.`;
  if (usedPoints(deck) >= LIMITS.totalDrawingPoints) return "The drawings in this surprise are as detailed as they can be.";
  return null;
}

/** How many points a stroke may still use, given the deck and the strokes drawn in this session. */
export function pointsLeft(deck: Deck, session: readonly { points: number[] }[]): number {
  return Math.max(0, LIMITS.totalDrawingPoints - usedPoints(deck) - pointsInStrokes(session));
}

/** Why one more stroke cannot be added to this session, or null. */
export function canAddStroke(deck: Deck, session: readonly { points: number[] }[]): string | null {
  if (session.length >= LIMITS.strokesPerDrawing) return `A drawing can have at most ${LIMITS.strokesPerDrawing} strokes. Press Done, then draw another.`;
  if (pointsLeft(deck, session) < 1) return "The drawings in this surprise are as detailed as they can be.";
  return null;
}

/** Turns a finished pen path into a stroke ready for the session (or null when nothing can be stored). */
export function finishStroke(deck: Deck, session: readonly PenStroke[], color: string, widthPercent: number, raw: number[], ratio: Ratio): PenStroke | null {
  if (canAddStroke(deck, session) !== null) return null;
  const c = normaliseColor(color);
  if (!c) return null;
  const maxPoints = Math.min(LIMITS.pointsPerStroke, pointsLeft(deck, session));
  const points = fitStroke(raw, aspectOf(ratio), maxPoints);
  if (!points) return null;
  return { color: c, width: r5(clampPen(widthPercent) / 100), points };
}

/**
 * Wraps the strokes of a session into one drawing element, centred on what was drawn. The box leaves room for
 * half the pen on every side and is never smaller than the editor's minimum or so small that the pen would be
 * wider than a fifth of it (the saved format's limit). Null when there is nothing to build or the result would
 * not be valid (no points, points outside the slide, a box or pen outside what the saved format allows).
 */
export function buildDrawing(strokes: readonly PenStroke[], ratio: Ratio): DrawElement | null {
  if (strokes.length === 0 || strokes.length > LIMITS.strokesPerDrawing) return null;
  const aspect = aspectOf(ratio);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, pen = 0;
  for (const s of strokes) {
    if (s.points.length < 2 || s.points.length % 2 !== 0 || s.points.length / 2 > LIMITS.pointsPerStroke) return null;
    pen = Math.max(pen, s.width);
    for (let i = 0; i < s.points.length; i += 2) {
      const x = s.points[i];
      const y = s.points[i + 1];
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const penLimit = GEOMETRY.penWidthMax * 0.95;
  const minW = Math.max(MIN_SIZE, pen / penLimit, maxX - minX + pen);
  const minH = Math.max(MIN_SIZE, (maxY - minY) + pen * aspect, MIN_SIZE);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const w = r5(minW);
  const h = r5(minH);
  const x = r5(cx - w / 2);
  const y = r5(cy - h / 2);
  if (w < GEOMETRY.sizeMin || w > GEOMETRY.sizeMax || h < GEOMETRY.sizeMin || h > GEOMETRY.sizeMax) return null;
  if (x < GEOMETRY.posMin || x > GEOMETRY.posMax || y < GEOMETRY.posMin || y > GEOMETRY.posMax) return null;
  const out: Stroke[] = [];
  for (const s of strokes) {
    const pts: number[] = [];
    for (let i = 0; i < s.points.length; i += 2) {
      pts.push(r5(clamp01((s.points[i] - x) / w)), r5(clamp01((s.points[i + 1] - y) / h)));
    }
    const width = r5(s.width / w);
    if (width < GEOMETRY.penWidthMin || width > GEOMETRY.penWidthMax) return null;
    out.push({ color: s.color, width, points: pts });
  }
  return { id: newElementId(), type: "draw", x, y, w, h, rotation: 0, strokes: out };
}

/** Changes the color of every stroke in a drawing. Null when it is not a drawing, the color is bad, or nothing changes. */
export function setDrawColor(deck: Deck, slideIndex: number, id: string, color: string): Deck | null {
  const slide = deck.slides[slideIndex];
  const c = normaliseColor(color);
  if (!slide || !c) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const el = slide.elements[index];
  if (el.type !== "draw" || el.strokes.every((s) => s.color === c)) return null;
  const next: DrawElement = { ...el, strokes: el.strokes.map((s) => ({ ...s, color: c })) };
  const elements = slide.elements.map((e, i) => (i === index ? next : e));
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}

/** The one color of a drawing, or null if its strokes have different colors. */
export function drawColor(el: DrawElement): string | null {
  const first = el.strokes[0]?.color ?? null;
  return first !== null && el.strokes.every((s) => s.color === first) ? first : null;
}
