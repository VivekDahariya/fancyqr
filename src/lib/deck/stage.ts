import type { FontId, Ratio, Transition } from "./config.ts";
import type { Background } from "./types.ts";

/** Pure helpers for showing a deck: sizes, fonts, backgrounds and swipe/tap decisions. */

const RATIO_SIZES: Record<Ratio, { w: number; h: number }> = {
  "1:1": { w: 1, h: 1 },
  "9:16": { w: 9, h: 16 },
  "16:9": { w: 16, h: 9 },
};

/** Width divided by height of the stage. */
export function aspectOf(ratio: Ratio): number {
  const s = RATIO_SIZES[ratio];
  return s.w / s.h;
}

/**
 * Font size, in percent of the stage width, for an emoji that fills its box (w and h are fractions
 * of the stage width and height). The box is measured in stage-width units, then the emoji is made a
 * little smaller than the shorter side so it never touches the edge.
 */
export function emojiSizeCqw(w: number, h: number, ratio: Ratio): number {
  const widthUnits = w * 100;
  const heightUnits = (h * 100) / aspectOf(ratio);
  return Math.round(Math.min(widthUnits, heightUnits) * 0.85 * 1000) / 1000;
}

// The font files themselves are added later; until then each id falls back to a similar system font.
export const FONT_STACKS: Record<FontId, string> = {
  poppins: '"Poppins", system-ui, -apple-system, "Segoe UI", sans-serif',
  playfair: '"Playfair Display", Georgia, "Times New Roman", serif',
  pacifico: '"Pacifico", "Brush Script MT", "Segoe Script", cursive',
  caveat: '"Caveat", "Comic Sans MS", "Bradley Hand", cursive',
  bebas: '"Bebas Neue", Impact, "Arial Narrow", sans-serif',
  merriweather: '"Merriweather", Georgia, "Times New Roman", serif',
};

/** What shows behind a picture background until the picture has loaded (or if it cannot be loaded). */
export const PICTURE_BACKDROP = "#1f2937";

export function slideBackgroundCss(bg: Background): string {
  if (bg.kind === "image") return PICTURE_BACKDROP;
  return bg.kind === "solid" ? bg.color : `linear-gradient(${bg.angle}deg, ${bg.from}, ${bg.to})`;
}

/** How a deck moves between slides. Surprises saved before transitions existed have none. */
export function transitionOf(deck: { transition?: Transition }): Transition {
  return deck.transition ?? "none";
}

/** The animation the slide that arrives gets, or null when slides simply switch. */
export type Entrance = "fade" | "slide-next" | "slide-prev" | "zoom";
export function entranceFor(transition: Transition, direction: "next" | "prev"): Entrance | null {
  if (transition === "fade") return "fade";
  if (transition === "zoom") return "zoom";
  if (transition === "slide") return direction === "next" ? "slide-next" : "slide-prev";
  return null;
}

/** Slide navigation never wraps and never leaves 0..count-1. */
export function stepIndex(index: number, direction: "next" | "prev", count: number): number {
  const target = direction === "next" ? index + 1 : index - 1;
  return Math.max(0, Math.min(count - 1, target));
}

export type Gesture = "next" | "prev" | null;

export const SWIPE_MIN_PX = 40;
export const TAP_MAX_MOVE_PX = 10;
export const TAP_MAX_MS = 500;
/** A tap in the left third goes back, anywhere else goes forward. */
export const TAP_BACK_ZONE = 1 / 3;

/**
 * What a finger or mouse did, as a navigation decision.
 * dx/dy: how far the pointer moved. elapsedMs: how long it was down.
 * startFraction: where it started across the stage (0 = left edge, 1 = right edge).
 */
export function decideGesture(input: { dx: number; dy: number; elapsedMs: number; startFraction: number }): Gesture {
  const { dx, dy, elapsedMs, startFraction } = input;
  if (![dx, dy, elapsedMs, startFraction].every(Number.isFinite)) return null;
  if (Math.abs(dx) >= SWIPE_MIN_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) return dx < 0 ? "next" : "prev";
  if (Math.abs(dx) <= TAP_MAX_MOVE_PX && Math.abs(dy) <= TAP_MAX_MOVE_PX && elapsedMs <= TAP_MAX_MS) {
    return startFraction < TAP_BACK_ZONE ? "prev" : "next";
  }
  return null;
}
