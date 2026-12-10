import { LIMITS } from "./config.ts";
import type { Deck, Slide } from "./types.ts";

// Pure edits on a deck: each returns a new deck and never changes its input.

export function blankSlide(): Slide {
  return { background: { kind: "solid", color: "#ffffff" }, elements: [] };
}

/** Adds a blank slide at the end and says which slide is now the last. Null once the maximum is reached. */
export function addSlide(deck: Deck): { deck: Deck; index: number } | null {
  if (deck.slides.length >= LIMITS.slides) return null;
  return { deck: { ...deck, slides: [...deck.slides, blankSlide()] }, index: deck.slides.length };
}

/**
 * Removes one slide and says which slide to show next (the one that took its place, or the new last
 * one). Null when it would leave no slide or the index is not a slide.
 */
export function removeSlide(deck: Deck, index: number): { deck: Deck; index: number } | null {
  if (deck.slides.length <= 1) return null;
  if (!Number.isInteger(index) || index < 0 || index >= deck.slides.length) return null;
  const slides = deck.slides.filter((_, i) => i !== index);
  return { deck: { ...deck, slides }, index: Math.min(index, slides.length - 1) };
}

export function countElements(deck: Deck): number {
  let n = 0;
  for (const s of deck.slides) n += s.elements.length;
  return n;
}
