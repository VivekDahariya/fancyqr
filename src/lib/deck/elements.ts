import { LIMITS, type Ratio } from "./config.ts";
import { countElements } from "./edit.ts";
import { newElementId } from "./ids.ts";
import { aspectOf } from "./stage.ts";
import type { Deck, DeckElement, TextElement } from "./types.ts";
import { parseDeck } from "./validate.ts";

// Pure edits on the elements of one slide. Each returns a new deck and never changes its input, and
// returns null when the edit is not allowed (so the editor can disable the button that asked for it).
// The server validates everything again; these checks only keep the editor from building a deck that
// could not be saved.

export const MSG_EMPTY_DECK = "Add something to your surprise before saving it.";

export const DEFAULT_TEXT = "Your text";
/** Font size of a new text box, as a fraction of the stage width. */
export const NEW_TEXT_SIZE = 0.06;

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Length as the validator counts it: characters, not UTF-16 units. */
export function textLength(s: string): number {
  return Array.from(s).length;
}

export function totalTextChars(deck: Deck): number {
  let n = 0;
  for (const slide of deck.slides) for (const el of slide.elements) if (el.type === "text") n += textLength(el.text);
  return n;
}

function find(deck: Deck, slideIndex: number, id: string): { slide: number; index: number; el: DeckElement } | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  return index < 0 ? null : { slide: slideIndex, index, el: slide.elements[index] };
}

function withElements(deck: Deck, slideIndex: number, elements: DeckElement[]): Deck {
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}

export function findElement(deck: Deck, slideIndex: number, id: string): DeckElement | null {
  return find(deck, slideIndex, id)?.el ?? null;
}

/** How many characters this text box may hold: its own limit, and what is left of the whole surprise's. */
export function textBudget(deck: Deck, id: string): number {
  for (const slide of deck.slides) {
    for (const el of slide.elements) {
      if (el.id !== id || el.type !== "text") continue;
      const others = totalTextChars(deck) - textLength(el.text);
      return Math.max(0, Math.min(LIMITS.textCharsPerBox, LIMITS.totalTextChars - others));
    }
  }
  return 0;
}

/** Cuts text to at most `max` characters (code points, so an emoji is never split in half). */
export function clampText(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : chars.slice(0, Math.max(0, max)).join("");
}

/** A new, centred text box sized for two lines in the given stage shape. */
export function newTextElement(ratio: Ratio): TextElement {
  const stageHeight = 1 / aspectOf(ratio); // in stage-width units
  const h = Math.min(0.9, (NEW_TEXT_SIZE * 1.2 * 2) / stageHeight);
  return {
    id: newElementId(),
    type: "text",
    x: 0.1,
    y: r5(0.5 - h / 2),
    w: 0.8,
    h: r5(h),
    rotation: 0,
    text: DEFAULT_TEXT,
    font: "poppins",
    size: NEW_TEXT_SIZE,
    color: "#1f2937",
    bold: false,
    italic: false,
    align: "center",
  };
}

/** Why a new text box cannot be added to this slide, or null if it can. */
export function canAddText(deck: Deck, slideIndex: number): string | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return "That slide does not exist.";
  if (slide.elements.length >= LIMITS.elementsPerSlide) return `A slide can have at most ${LIMITS.elementsPerSlide} elements.`;
  if (totalTextChars(deck) + textLength(DEFAULT_TEXT) > LIMITS.totalTextChars) {
    return `There is too much text in this surprise (at most ${LIMITS.totalTextChars} characters).`;
  }
  return null;
}

function addBlockReason(deck: Deck, slideIndex: number, el: DeckElement): string | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return "That slide does not exist.";
  if (slide.elements.length >= LIMITS.elementsPerSlide) return `A slide can have at most ${LIMITS.elementsPerSlide} elements.`;
  if (deck.slides.some((s) => s.elements.some((e) => e.id === el.id))) return "That element already exists.";
  if (el.type === "text") {
    if (textLength(el.text) > LIMITS.textCharsPerBox) return "That text is too long.";
    if (totalTextChars(deck) + textLength(el.text) > LIMITS.totalTextChars) return "There is too much text in this surprise.";
  }
  return null;
}

/** Puts the element on top of the slide. Null if the slide is full, the id is taken or the text is over its limits. */
export function addElement(deck: Deck, slideIndex: number, el: DeckElement): Deck | null {
  if (addBlockReason(deck, slideIndex, el) !== null) return null;
  return withElements(deck, slideIndex, [...deck.slides[slideIndex].elements, el]);
}

/** Replaces the text of a text box. Empty is allowed while typing (saving is blocked until it is filled). */
export function setText(deck: Deck, slideIndex: number, id: string, text: string): Deck | null {
  if (typeof text !== "string") return null;
  const hit = find(deck, slideIndex, id);
  if (!hit || hit.el.type !== "text") return null;
  if (textLength(text) > textBudget(deck, id)) return null;
  const elements = deck.slides[slideIndex].elements.map((e, i) => (i === hit.index ? { ...(e as TextElement), text } : e));
  return withElements(deck, slideIndex, elements);
}

export function removeElement(deck: Deck, slideIndex: number, id: string): Deck | null {
  const hit = find(deck, slideIndex, id);
  if (!hit) return null;
  return withElements(deck, slideIndex, deck.slides[slideIndex].elements.filter((_, i) => i !== hit.index));
}

export type LayerMove = "forward" | "backward" | "front" | "back";

/** Layering is the order of the elements: the last one is on top. Null when it is already as far as it can go. */
export function moveLayer(deck: Deck, slideIndex: number, id: string, move: LayerMove): Deck | null {
  const hit = find(deck, slideIndex, id);
  if (!hit) return null;
  const list = deck.slides[slideIndex].elements;
  const last = list.length - 1;
  const target = move === "forward" ? hit.index + 1 : move === "backward" ? hit.index - 1 : move === "front" ? last : move === "back" ? 0 : -1;
  if (target < 0 || target > last || target === hit.index) return null;
  const next = list.filter((_, i) => i !== hit.index);
  next.splice(target, 0, hit.el);
  return withElements(deck, slideIndex, next);
}

/** A short name for the elements list. */
export function elementLabel(el: DeckElement): string {
  switch (el.type) {
    case "text": {
      const line = el.text.split("\n").find((l) => l.trim().length > 0)?.trim() ?? "";
      if (line === "") return "Text: (empty)";
      const chars = Array.from(line);
      return `Text: ${chars.length > 24 ? chars.slice(0, 24).join("") + "…" : line}`;
    }
    case "emoji":
      return `Emoji ${el.emoji}`;
    case "shape":
      return `Shape: ${el.shape}`;
    case "draw":
      return "Drawing";
    case "image":
      return "Picture";
    case "video":
      return "Video";
  }
}

/** Why this deck cannot be saved yet, in words for the maker, or null if it can. The server checks again. */
export function deckProblem(deck: Deck): string | null {
  const parsed = parseDeck(deck);
  if (!parsed.ok) return parsed.error;
  // A slide that is only a picture is a fine surprise, so a picture background counts as something.
  if (countElements(deck) === 0 && !deck.slides.some((s) => s.background.kind === "image")) return MSG_EMPTY_DECK;
  return null;
}
