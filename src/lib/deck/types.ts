import type { Align, FontId, Ratio, ShapeKind, Transition } from "./config.ts";

/** A surprise is a small deck of slides. It is stored as JSON and rendered from data, never as HTML. */

/** image: one of the maker's own uploaded pictures, filling the whole slide (cropped, never stretched), behind everything else. */
export type Background =
  | { kind: "solid"; color: string }
  | { kind: "gradient"; from: string; to: string; angle: number }
  | { kind: "image"; mediaId: string };

/**
 * Position and size are fractions of the stage: x/w of its width, y/h of its height, from the
 * top-left corner. Rotation is in degrees around the element's centre. Layering is the order of
 * the elements array (the last one is on top), so there is no separate layer number to disagree.
 */
type Box = { id: string; x: number; y: number; w: number; h: number; rotation: number };

export type TextElement = Box & {
  type: "text";
  text: string;
  font: FontId;
  /** Font size as a fraction of the stage width. */
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: Align;
};

export type ShapeElement = Box & {
  type: "shape";
  shape: ShapeKind;
  /** null = no fill. */
  fill: string | null;
  /** null = no border. Lines and arrows must have a border. */
  stroke: string | null;
  /** Border width as a fraction of the stage width. */
  strokeWidth: number;
};

export type EmojiElement = Box & { type: "emoji"; emoji: string };

export type Stroke = {
  color: string;
  /** Pen width as a fraction of the drawing's own width. */
  width: number;
  /** Flat x,y pairs, each 0..1 inside the drawing's own box. */
  points: number[];
};
export type DrawElement = Box & { type: "draw"; strokes: Stroke[] };

/** mediaId points at an uploaded file. Whether it exists and belongs to the owner is checked later. */
export type ImageElement = Box & { type: "image"; mediaId: string };
export type VideoElement = Box & { type: "video"; mediaId: string };

export type DeckElement = TextElement | ShapeElement | EmojiElement | DrawElement | ImageElement | VideoElement;

export type Slide = { background: Background; elements: DeckElement[] };

/** transition: how the viewer moves between slides; absent (surprises saved before it existed) means none. */
export type Deck = { v: 1; ratio: Ratio; slides: Slide[]; transition?: Transition };
