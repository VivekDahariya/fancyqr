import { GEOMETRY } from "./config.ts";
import type { Deck, DeckElement } from "./types.ts";

/**
 * Moving, resizing and rotating an element, as pure functions. Everything that depends on the screen
 * works in pixels of the stage (`stage` = its width and height on screen) and is converted back to
 * the stored fractions at the end, so a drag looks the same in every slide shape and on every screen.
 * Each drag is computed from the box as it was when the drag started, never step by step, so it cannot drift.
 */

export type Box = { x: number; y: number; w: number; h: number; rotation: number };
export type Stage = { width: number; height: number };
export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const HANDLES: readonly Handle[] = ["n", "ne", "e", "se", "s", "sw", "w", "nw"];

/** Smallest an element can be made by hand, as a fraction of the stage width (in both directions). */
export const MIN_SIZE = 0.03;
/** An element's centre always stays inside the stage, so it can never be lost off the edge. */
const CENTRE_MIN = 0;
const CENTRE_MAX = 1;
/** Rotation snaps to every 45 degrees when this close (a drag), and to every 15 with Shift. */
const SNAP_NEAR = 3;
const SNAP_EVERY = 45;
const SNAP_SHIFT = 15;

const SIGNS: Record<Handle, { sx: -1 | 0 | 1; sy: -1 | 0 | 1 }> = {
  n: { sx: 0, sy: -1 },
  ne: { sx: 1, sy: -1 },
  e: { sx: 1, sy: 0 },
  se: { sx: 1, sy: 1 },
  s: { sx: 0, sy: 1 },
  sw: { sx: -1, sy: 1 },
  w: { sx: -1, sy: 0 },
  nw: { sx: -1, sy: -1 },
};

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function boxOf(el: Box): Box {
  return { x: el.x, y: el.y, w: el.w, h: el.h, rotation: el.rotation };
}

/** Rotation as an angle in (-180, 180]. */
export function normaliseRotation(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return r1(d) === 0 ? 0 : r1(d);
}

/** Puts the box together from a centre and size in pixels, keeping the centre inside the stage. */
function fromPixels(cx: number, cy: number, wPx: number, hPx: number, rotation: number, stage: Stage): Box {
  const w = clamp(wPx / stage.width, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const h = clamp(hPx / stage.height, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const fx = clamp(cx / stage.width, CENTRE_MIN, CENTRE_MAX);
  const fy = clamp(cy / stage.height, CENTRE_MIN, CENTRE_MAX);
  // A very large element may not reach every edge: its corner must also stay within the stored bounds.
  const x = clamp(fx - w / 2, GEOMETRY.posMin, GEOMETRY.posMax);
  const y = clamp(fy - h / 2, GEOMETRY.posMin, GEOMETRY.posMax);
  return { x: r5(x), y: r5(y), w: r5(w), h: r5(h), rotation: normaliseRotation(rotation) };
}

function centreOf(b: Box, stage: Stage): { cx: number; cy: number } {
  return { cx: (b.x + b.w / 2) * stage.width, cy: (b.y + b.h / 2) * stage.height };
}

/** Drag the whole element by a pointer movement of (dx, dy) pixels. */
export function moveBox(start: Box, dx: number, dy: number, stage: Stage): Box {
  const { cx, cy } = centreOf(start, stage);
  return fromPixels(cx + dx, cy + dy, start.w * stage.width, start.h * stage.height, start.rotation, stage);
}

/**
 * Drag a handle by a pointer movement of (dx, dy) pixels. The side or corner opposite the handle stays
 * where it is on the screen, also when the element is rotated.
 */
export function resizeBox(start: Box, handle: Handle, dx: number, dy: number, stage: Stage): Box {
  const { sx, sy } = SIGNS[handle];
  const theta = (start.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  // The pointer movement as the element sees it (turned back by its own rotation).
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const w0 = start.w * stage.width;
  const h0 = start.h * stage.height;
  const minPx = MIN_SIZE * stage.width;
  const w1 = sx === 0 ? w0 : clamp(w0 + sx * lx, minPx, GEOMETRY.sizeMax * stage.width);
  const h1 = sy === 0 ? h0 : clamp(h0 + sy * ly, minPx, GEOMETRY.sizeMax * stage.height);
  // The centre moves half as far as the edge, in the element's own directions.
  const shiftX = (sx * (w1 - w0)) / 2;
  const shiftY = (sy * (h1 - h0)) / 2;
  const { cx, cy } = centreOf(start, stage);
  return fromPixels(cx + shiftX * cos - shiftY * sin, cy + shiftX * sin + shiftY * cos, w1, h1, start.rotation, stage);
}

/**
 * Turn the element so that it follows the pointer around its centre. `from` is where the pointer was
 * when the drag started and `to` where it is now (both in pixels, relative to the stage's top left).
 */
export function rotateBox(start: Box, from: { x: number; y: number }, to: { x: number; y: number }, stage: Stage, shift = false): Box {
  const { cx, cy } = centreOf(start, stage);
  const a0 = Math.atan2(from.y - cy, from.x - cx);
  const a1 = Math.atan2(to.y - cy, to.x - cx);
  let rotation = start.rotation + ((a1 - a0) * 180) / Math.PI;
  const step = shift ? SNAP_SHIFT : SNAP_EVERY;
  const nearest = Math.round(rotation / step) * step;
  if (shift || Math.abs(rotation - nearest) <= SNAP_NEAR) rotation = nearest;
  return { ...boxOf(start), rotation: normaliseRotation(rotation) };
}

export type TransformMove = "left" | "right" | "up" | "down" | "rotate-left" | "rotate-right" | "smaller" | "larger";

export const NUDGE = 0.01;
export const ROTATE_STEP = 15;
export const SCALE_STEP = 1.1;

/** The same changes as dragging, for buttons: one small step. */
export function transformBox(start: Box, move: TransformMove, stage: Stage): Box {
  switch (move) {
    case "left":
      return moveBox(start, -NUDGE * stage.width, 0, stage);
    case "right":
      return moveBox(start, NUDGE * stage.width, 0, stage);
    case "up":
      return moveBox(start, 0, -NUDGE * stage.height, stage);
    case "down":
      return moveBox(start, 0, NUDGE * stage.height, stage);
    case "rotate-left":
      return { ...boxOf(start), rotation: normaliseRotation(start.rotation - ROTATE_STEP) };
    case "rotate-right":
      return { ...boxOf(start), rotation: normaliseRotation(start.rotation + ROTATE_STEP) };
    case "smaller":
    case "larger": {
      const f = move === "larger" ? SCALE_STEP : 1 / SCALE_STEP;
      const { cx, cy } = centreOf(start, stage);
      const minW = MIN_SIZE * stage.width;
      const k = Math.max(f, minW / (start.w * stage.width), minW / (start.h * stage.height));
      return fromPixels(cx, cy, start.w * stage.width * k, start.h * stage.height * k, start.rotation, stage);
    }
  }
}

/** Replaces an element's position, size and rotation. Null if the element is missing or the numbers are not acceptable. */
export function setBox(deck: Deck, slideIndex: number, id: string, box: Box): Deck | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const nums = [box.x, box.y, box.w, box.h, box.rotation];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (box.x < GEOMETRY.posMin || box.x > GEOMETRY.posMax || box.y < GEOMETRY.posMin || box.y > GEOMETRY.posMax) return null;
  if (box.w < GEOMETRY.sizeMin || box.w > GEOMETRY.sizeMax || box.h < GEOMETRY.sizeMin || box.h > GEOMETRY.sizeMax) return null;
  if (box.rotation < GEOMETRY.rotationMin || box.rotation > GEOMETRY.rotationMax) return null;
  const el = slide.elements[index];
  if (el.x === box.x && el.y === box.y && el.w === box.w && el.h === box.h && el.rotation === box.rotation) return null;
  const next: DeckElement = { ...el, x: box.x, y: box.y, w: box.w, h: box.h, rotation: box.rotation };
  const elements = slide.elements.map((e, i) => (i === index ? next : e));
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}
