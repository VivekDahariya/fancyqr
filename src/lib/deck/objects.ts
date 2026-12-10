import { GEOMETRY, LIMITS, LINE_SHAPES, type Ratio, type ShapeKind } from "./config.ts";
import { newElementId } from "./ids.ts";
import { aspectOf } from "./stage.ts";
import type { Deck, DeckElement, EmojiElement, ShapeElement } from "./types.ts";
import { parseDeck } from "./validate.ts";

/**
 * Shapes and emoji stickers: making them and changing their look, as pure functions on the deck.
 * Moving, resizing, turning and layering work on every element alike (geometry.ts and elements.ts).
 */

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rect: "Rectangle",
  circle: "Circle",
  triangle: "Triangle",
  heart: "Heart",
  star: "Star",
  line: "Line",
  arrow: "Arrow",
};

export function isLineShape(kind: ShapeKind): boolean {
  return LINE_SHAPES.includes(kind);
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Border widths offered by the editor, as a percentage of the slide width. */
export const BORDER_MIN_PERCENT = 0.2;
export const BORDER_MAX_PERCENT = 6;

export const DEFAULT_FILL = "#ec4899";
export const DEFAULT_LINE = "#111827";
export const DEFAULT_BORDER_WIDTH = 0.01;
export const DEFAULT_EMOJI = "😊";

/** Why nothing more can be added to this slide, or null if something can. */
export function canAddElement(deck: Deck, slideIndex: number): string | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return "That slide does not exist.";
  if (slide.elements.length >= LIMITS.elementsPerSlide) return `A slide can have at most ${LIMITS.elementsPerSlide} elements.`;
  return null;
}

/** A new, centred shape. Shapes with an inside are as wide as they are tall on the screen; an arrow is twice as wide as tall; a line is thin. */
export function newShape(kind: ShapeKind, ratio: Ratio): ShapeElement {
  const aspect = aspectOf(ratio); // stage width / height
  let w: number;
  let h: number; // heights are widths times the stage's width/height, so the box is as tall as intended on the screen
  if (kind === "line") {
    w = 0.4;
    h = 0.06 * aspect;
  } else if (kind === "arrow") {
    w = 0.3;
    h = 0.15 * aspect;
  } else {
    w = 0.3;
    h = 0.3 * aspect;
  }
  const line = isLineShape(kind);
  return {
    id: newElementId(),
    type: "shape",
    shape: kind,
    x: r5(0.5 - w / 2),
    y: r5(0.5 - h / 2),
    w: r5(w),
    h: r5(h),
    rotation: 0,
    fill: line ? null : DEFAULT_FILL,
    stroke: line ? DEFAULT_LINE : null,
    strokeWidth: line ? 0.012 : DEFAULT_BORDER_WIDTH,
  };
}

/** A new, centred emoji sticker. */
export function newEmoji(ratio: Ratio, emoji: string = DEFAULT_EMOJI): EmojiElement {
  const aspect = aspectOf(ratio);
  const w = 0.25;
  const h = w * aspect; // as tall as wide on the screen; at most 0.25 * 16/9, so always inside the stage
  return { id: newElementId(), type: "emoji", emoji, x: r5(0.5 - w / 2), y: r5(0.5 - h / 2), w: r5(w), h: r5(h), rotation: 0 };
}

export type ShapeStyle = { fill: string | null; stroke: string | null; strokeWidth: number };

const HEX = /^#[0-9a-fA-F]{6}$/;

function cleanColorOrNull(v: unknown): string | null | undefined {
  if (v === null) return null;
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : undefined;
}

/** Changes the fill, border color or border width of a shape. Null when the value is not allowed or nothing changes. */
export function setShapeStyle(deck: Deck, slideIndex: number, id: string, patch: Partial<ShapeStyle>): Deck | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const el = slide.elements[index];
  if (el.type !== "shape") return null;
  const next: ShapeElement = { ...el };
  for (const [key, value] of Object.entries(patch)) {
    if (key === "fill" || key === "stroke") {
      const c = cleanColorOrNull(value);
      if (c === undefined) return null;
      next[key] = c;
    } else if (key === "strokeWidth") {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > GEOMETRY.shapeStrokeMax) return null;
      next.strokeWidth = r5(value);
    } else {
      return null;
    }
  }
  if (isLineShape(el.shape)) {
    // A line or arrow is all border: it needs a color and a width, and has no inside.
    if (next.stroke === null || next.strokeWidth <= 0 || next.fill !== null) return null;
  } else if (next.fill === null && (next.stroke === null || next.strokeWidth <= 0)) {
    return null; // would be invisible
  }
  if (next.fill === el.fill && next.stroke === el.stroke && next.strokeWidth === el.strokeWidth) return null;
  const elements = slide.elements.map((e, i) => (i === index ? next : e));
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}

/** True if this is exactly one emoji, by the same rules the saved deck is checked with. */
export function isValidEmoji(emoji: unknown): emoji is string {
  if (typeof emoji !== "string") return false;
  const probe: DeckElement = { id: "probe", type: "emoji", emoji, x: 0.4, y: 0.4, w: 0.2, h: 0.2, rotation: 0 };
  const result = parseDeck({ v: 1, ratio: "1:1", slides: [{ background: { kind: "solid", color: "#ffffff" }, elements: [probe] }] });
  return result.ok;
}

/** Changes which emoji a sticker shows. */
export function setEmoji(deck: Deck, slideIndex: number, id: string, emoji: string): Deck | null {
  const slide = deck.slides[slideIndex];
  if (!slide || !isValidEmoji(emoji)) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const el = slide.elements[index];
  if (el.type !== "emoji" || el.emoji === emoji) return null;
  const elements = slide.elements.map((e, i) => (i === index ? { ...el, emoji } : e));
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}

/** Emoji offered as one tap, in groups. Anything else can be typed or pasted. */
export const EMOJI_GROUPS: readonly { name: string; emoji: readonly string[] }[] = [
  { name: "Celebration", emoji: ["🎉", "🎊", "🎂", "🍰", "🎈", "🎁", "🥳", "✨", "🎆", "🎇", "🍾", "🥂", "🪅", "🏆"] },
  { name: "Love", emoji: ["❤️", "💖", "💕", "😍", "🥰", "😘", "💐", "🌹", "💌", "💝", "💞", "🫶"] },
  { name: "Faces", emoji: ["😀", "😂", "😊", "😎", "🤩", "😭", "🥹", "😇", "🤗", "😜", "😴", "🤭"] },
  { name: "Hands", emoji: ["👏", "🙌", "👍", "🙏", "💪", "🤝", "✌️", "👋"] },
  { name: "Nature and more", emoji: ["⭐", "🌟", "🌈", "☀️", "🌙", "🌸", "🌻", "🦋", "🐶", "🐱", "🐼", "🎵", "🎶", "👑", "💎", "🔥"] },
];
