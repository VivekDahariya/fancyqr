import type { Ratio } from "./config.ts";
import { addSlide, removeSlide } from "./edit.ts";
import { changeRatio } from "./ratio.ts";
import type { Deck } from "./types.ts";

// Switching to a shorter slide shape shrinks the content to fit, and shrinking cannot be undone by
// switching back. So the editor remembers the deck as it was in each shape it has visited, and
// switching to one of those shapes brings back exactly that version.
//
// Invariant: every remembered version has the same slides as the current deck, in the same order -
// only element sizes and positions differ. Adding or removing a slide is therefore applied to all of
// them. Any other change to what is on a slide must drop the memory (use an empty object), because
// the remembered versions would no longer match.

export type Variants = Partial<Record<Ratio, Deck>>;

export function switchRatio(deck: Deck, variants: Variants, to: Ratio): { deck: Deck; variants: Variants } {
  if (to === deck.ratio) return { deck, variants };
  const next = variants[to] ?? changeRatio(deck, to);
  return { deck: next, variants: { ...variants, [deck.ratio]: deck } };
}

/** Adds a blank slide to the deck and to every remembered version. Null once the maximum is reached. */
export function addSlideEverywhere(deck: Deck, variants: Variants): { deck: Deck; variants: Variants; index: number } | null {
  const added = addSlide(deck);
  if (!added) return null;
  const next: Variants = {};
  for (const [ratio, v] of Object.entries(variants) as [Ratio, Deck][]) {
    const a = addSlide(v);
    if (a) next[ratio] = a.deck;
  }
  return { deck: added.deck, variants: next, index: added.index };
}

/** Removes the slide from the deck and from every remembered version. Null when it cannot be removed. */
export function removeSlideEverywhere(deck: Deck, variants: Variants, index: number): { deck: Deck; variants: Variants; index: number } | null {
  const removed = removeSlide(deck, index);
  if (!removed) return null;
  const next: Variants = {};
  for (const [ratio, v] of Object.entries(variants) as [Ratio, Deck][]) {
    const r = removeSlide(v, index);
    if (r) next[ratio] = r.deck;
  }
  return { deck: removed.deck, variants: next, index: removed.index };
}
