// Every limit and every allowed value of a surprise "deck" lives here, in one place.
// Changing a number here changes the validator, the editor and the viewer together.

export const DECK_VERSION = 1;

export const RATIOS = ["1:1", "9:16", "16:9"] as const;
export type Ratio = (typeof RATIOS)[number];
export const DEFAULT_RATIO: Ratio = "1:1";

// Six curated, free, self-hosted fonts. The ids are stored in documents; the font files come later.
export const FONT_IDS = ["poppins", "playfair", "pacifico", "caveat", "bebas", "merriweather"] as const;
export type FontId = (typeof FONT_IDS)[number];

// How the viewer moves from one slide to the next. One setting for the whole surprise. A surprise saved before this
// existed has none, which means "none": slides simply switch.
export const TRANSITIONS = ["none", "fade", "slide", "zoom"] as const;
export type Transition = (typeof TRANSITIONS)[number];
export const DEFAULT_TRANSITION: Transition = "fade";
/** How long the entering slide takes to arrive, in milliseconds. */
export const TRANSITION_MS = 450;

export const ALIGNS = ["left", "center", "right"] as const;
export type Align = (typeof ALIGNS)[number];

export const SHAPE_KINDS = ["rect", "circle", "triangle", "heart", "star", "line", "arrow"] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];
/** Shapes with no inside: they are drawn from their border only. */
export const LINE_SHAPES: readonly ShapeKind[] = ["line", "arrow"];

export const LIMITS = {
  slides: 5,
  elementsPerSlide: 20,
  textCharsPerBox: 500,
  totalTextChars: 5_000,
  strokesPerDrawing: 50,
  pointsPerStroke: 500,
  totalDrawingPoints: 20_000,
  images: 5,
  videos: 2,
  documentBytes: 256 * 1024,
} as const;

/** Sanity bounds for geometry. Positions and sizes are fractions of the stage (0..1 = the stage). */
export const GEOMETRY = {
  posMin: -0.5,
  posMax: 1.5,
  sizeMin: 0.01,
  sizeMax: 2,
  rotationMin: -360,
  rotationMax: 360,
  fontSizeMin: 0.01,
  fontSizeMax: 0.5,
  shapeStrokeMax: 0.1,
  penWidthMin: 0.002,
  penWidthMax: 0.2,
} as const;
