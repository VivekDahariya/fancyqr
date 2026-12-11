import { GEOMETRY, type Ratio } from "./config.ts";
import { aspectOf } from "./stage.ts";
import type { Deck, DeckElement } from "./types.ts";

// Changing the slide shape keeps every element's own proportions and moves it to the same relative
// spot. Measured in stage-width units, a stage of aspect a is 1 wide and 1/a tall. Each element is
// scaled about its centre by s = min(1, newHeight/oldHeight):
//   - to a shorter stage everything shrinks by that factor, so the whole layout still fits and
//     nothing starts to overlap that did not before;
//   - to a taller stage nothing grows (the width is the limit), so elements keep their size and
//     the empty space appears between them.
// Switching back to a taller shape therefore does not enlarge what a shorter shape shrank.

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Smallest border a visible line or arrow may shrink to (a zero border would make it invalid). */
const MIN_VISIBLE_STROKE = 0.0001;

function mapElement(el: DeckElement, s: number, heightFactor: number): DeckElement {
  // heightFactor = oldHeight / newHeight, so a height fraction h becomes h * heightFactor * s.
  const w = clamp(el.w * s, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const h = clamp(el.h * heightFactor * s, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const cx = el.x + el.w / 2;
  const cy = el.y + el.h / 2;
  const box = {
    x: r5(clamp(cx - w / 2, GEOMETRY.posMin, GEOMETRY.posMax)),
    y: r5(clamp(cy - h / 2, GEOMETRY.posMin, GEOMETRY.posMax)),
    w: r5(w),
    h: r5(h),
  };
  switch (el.type) {
    case "text":
      return { ...el, ...box, size: r5(clamp(el.size * s, GEOMETRY.fontSizeMin, GEOMETRY.fontSizeMax)) };
    case "shape": {
      const scaled = r5(Math.min(el.strokeWidth * s, GEOMETRY.shapeStrokeMax));
      return { ...el, ...box, strokeWidth: el.strokeWidth > 0 ? Math.max(scaled, MIN_VISIBLE_STROKE) : 0 };
    }
    case "draw":
      return { ...el, ...box, strokes: el.strokes.map((st) => ({ ...st, points: [...st.points] })) };
    default:
      return { ...el, ...box };
  }
}

function scaling(from: Ratio, to: Ratio): { s: number; heightFactor: number } {
  const oldHeight = 1 / aspectOf(from);
  const newHeight = 1 / aspectOf(to);
  return { s: Math.min(1, newHeight / oldHeight), heightFactor: oldHeight / newHeight };
}

/** One element as it would be after the stage changed from one shape to another. The input is not changed. */
export function elementToRatio(el: DeckElement, from: Ratio, to: Ratio): DeckElement {
  if (from === to) return el;
  const { s, heightFactor } = scaling(from, to);
  return mapElement(el, s, heightFactor);
}

/** Returns a new deck in the new shape; the input is never changed. The same shape returns the same deck. */
export function changeRatio(deck: Deck, to: Ratio): Deck {
  if (deck.ratio === to) return deck;
  return {
    v: deck.v,
    ratio: to,
    ...(deck.transition ? { transition: deck.transition } : {}),
    slides: deck.slides.map((slide) => ({
      background: { ...slide.background },
      elements: slide.elements.map((el) => elementToRatio(el, deck.ratio, to)),
    })),
  };
}
