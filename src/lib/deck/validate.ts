import { fail, ok, type Result } from "../pixelqr/result.ts";
import {
  ALIGNS,
  DECK_VERSION,
  DEFAULT_RATIO,
  DEFAULT_TRANSITION,
  FONT_IDS,
  GEOMETRY,
  LIMITS,
  LINE_SHAPES,
  RATIOS,
  SHAPE_KINDS,
  TRANSITIONS,
} from "./config.ts";
import type { Background, Deck, DeckElement, Slide, Stroke } from "./types.ts";

// The document comes from the browser, so nothing in it is trusted. parseDeck builds a brand-new
// object from only the fields it knows, rejects anything unknown or out of range, and returns that.
// The result is what gets stored and what viewers get - never the raw input.

export function emptyDeck(): Deck {
  return {
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    transition: DEFAULT_TRANSITION,
    slides: [{ background: { kind: "solid", color: "#ffffff" }, elements: [] }],
  };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[A-Za-z0-9_-]{1,36}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONTROL = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/;
const BIDI = /[‪-‮⁦-⁩]/;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** All of the required keys, any of the optional ones, nothing else. */
function hasKeys(o: Obj, required: readonly string[], optional: readonly string[]): boolean {
  const own = Object.keys(o);
  return required.every((k) => Object.prototype.hasOwnProperty.call(o, k)) && own.every((k) => required.includes(k) || optional.includes(k));
}

/** Exactly these keys, no more and no fewer. */
function hasExactly(o: Obj, keys: readonly string[]): boolean {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(o, k));
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

function num(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? round5(v) : null;
}

function color(v: unknown): string | null {
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null;
}

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | null {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;
}

function codePoints(s: string): number {
  return Array.from(s).length;
}

function cleanText(raw: string): string {
  return raw.replace(/\r\n?/g, "\n");
}

type Counters = {
  totalText: number;
  totalPoints: number;
  imageIds: Set<string>;
  videoIds: Set<string>;
  ids: Set<string>;
};

/** The shape of an uploaded file's id. Whether the file exists and is the owner's is checked where the database is. */
export function isMediaId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

function parseBackground(v: unknown, where: string, c: Counters): Result<Background> {
  if (!isObj(v)) return fail(`${where}: invalid background.`);
  if (v.kind === "solid") {
    if (!hasExactly(v, ["kind", "color"])) return fail(`${where}: invalid background.`);
    const c = color(v.color);
    return c ? ok({ kind: "solid", color: c }) : fail(`${where}: invalid background color.`);
  }
  if (v.kind === "gradient") {
    if (!hasExactly(v, ["kind", "from", "to", "angle"])) return fail(`${where}: invalid background.`);
    const from = color(v.from);
    const to = color(v.to);
    const angle = num(v.angle, 0, 360);
    if (!from || !to || angle === null) return fail(`${where}: invalid gradient background.`);
    return ok({ kind: "gradient", from, to, angle });
  }
  if (v.kind === "image") {
    if (!hasExactly(v, ["kind", "mediaId"])) return fail(`${where}: invalid background.`);
    if (!isMediaId(v.mediaId)) return fail(`${where}: invalid file reference.`);
    // A picture used as a background is a picture like any other: it counts towards the same limit, once however often it is used.
    c.imageIds.add(v.mediaId);
    if (c.imageIds.size > LIMITS.images) return fail(`A surprise can use at most ${LIMITS.images} images.`);
    return ok({ kind: "image", mediaId: v.mediaId });
  }
  return fail(`${where}: invalid background.`);
}

function parseStrokes(v: unknown, where: string, c: Counters): Result<Stroke[]> {
  if (!Array.isArray(v)) return fail(`${where}: invalid drawing.`);
  if (v.length > LIMITS.strokesPerDrawing) return fail(`${where}: a drawing can have at most ${LIMITS.strokesPerDrawing} strokes.`);
  const out: Stroke[] = [];
  for (const s of v) {
    if (!isObj(s) || !hasExactly(s, ["color", "width", "points"])) return fail(`${where}: invalid stroke.`);
    const col = color(s.color);
    const width = num(s.width, GEOMETRY.penWidthMin, GEOMETRY.penWidthMax);
    if (!col || width === null) return fail(`${where}: invalid stroke.`);
    if (!Array.isArray(s.points) || s.points.length < 2 || s.points.length % 2 !== 0) return fail(`${where}: invalid stroke points.`);
    const n = s.points.length / 2;
    if (n > LIMITS.pointsPerStroke) return fail(`${where}: a stroke can have at most ${LIMITS.pointsPerStroke} points.`);
    c.totalPoints += n;
    if (c.totalPoints > LIMITS.totalDrawingPoints) return fail(`The drawings are too detailed (at most ${LIMITS.totalDrawingPoints} points in total).`);
    const points: number[] = [];
    for (const p of s.points) {
      const x = num(p, 0, 1);
      if (x === null) return fail(`${where}: invalid stroke points.`);
      points.push(x);
    }
    out.push({ color: col, width, points });
  }
  return ok(out);
}

function parseElement(v: unknown, where: string, c: Counters): Result<DeckElement> {
  if (!isObj(v)) return fail(`${where}: invalid element.`);
  const type = v.type;
  const boxKeys = ["id", "type", "x", "y", "w", "h", "rotation"];
  const extra: Record<string, string[]> = {
    text: ["text", "font", "size", "color", "bold", "italic", "align"],
    shape: ["shape", "fill", "stroke", "strokeWidth"],
    emoji: ["emoji"],
    draw: ["strokes"],
    image: ["mediaId"],
    video: ["mediaId"],
  };
  if (typeof type !== "string" || !Object.prototype.hasOwnProperty.call(extra, type)) return fail(`${where}: unknown element type.`);
  if (!hasExactly(v, [...boxKeys, ...extra[type]])) return fail(`${where}: invalid element.`);

  if (typeof v.id !== "string" || !ID.test(v.id)) return fail(`${where}: invalid element id.`);
  if (c.ids.has(v.id)) return fail(`${where}: duplicate element id.`);
  c.ids.add(v.id);
  const x = num(v.x, GEOMETRY.posMin, GEOMETRY.posMax);
  const y = num(v.y, GEOMETRY.posMin, GEOMETRY.posMax);
  const w = num(v.w, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const h = num(v.h, GEOMETRY.sizeMin, GEOMETRY.sizeMax);
  const rotation = num(v.rotation, GEOMETRY.rotationMin, GEOMETRY.rotationMax);
  if (x === null || y === null || w === null || h === null || rotation === null) return fail(`${where}: invalid position or size.`);
  const box = { id: v.id, x, y, w, h, rotation };

  switch (type) {
    case "text": {
      if (typeof v.text !== "string") return fail(`${where}: invalid text.`);
      if (LONE_SURROGATE.test(v.text) || BIDI.test(v.text)) return fail(`${where}: the text contains characters that are not allowed.`);
      const text = cleanText(v.text);
      if (CONTROL.test(text)) return fail(`${where}: the text contains characters that are not allowed.`);
      if (text.trim().length === 0) return fail(`${where}: a text box cannot be empty.`);
      const len = codePoints(text);
      if (len > LIMITS.textCharsPerBox) return fail(`${where}: text is too long (at most ${LIMITS.textCharsPerBox} characters per box).`);
      c.totalText += len;
      if (c.totalText > LIMITS.totalTextChars) return fail(`The surprise has too much text (at most ${LIMITS.totalTextChars} characters in total).`);
      const font = oneOf(v.font, FONT_IDS);
      const size = num(v.size, GEOMETRY.fontSizeMin, GEOMETRY.fontSizeMax);
      const col = color(v.color);
      const align = oneOf(v.align, ALIGNS);
      if (!font || size === null || !col || !align || typeof v.bold !== "boolean" || typeof v.italic !== "boolean") return fail(`${where}: invalid text style.`);
      return ok({ ...box, type: "text", text, font, size, color: col, bold: v.bold, italic: v.italic, align });
    }
    case "shape": {
      const shape = oneOf(v.shape, SHAPE_KINDS);
      const fill = v.fill === null ? null : color(v.fill);
      const stroke = v.stroke === null ? null : color(v.stroke);
      const strokeWidth = num(v.strokeWidth, 0, GEOMETRY.shapeStrokeMax);
      if (!shape || (v.fill !== null && fill === null) || (v.stroke !== null && stroke === null) || strokeWidth === null) return fail(`${where}: invalid shape.`);
      if (LINE_SHAPES.includes(shape) && (stroke === null || strokeWidth <= 0)) return fail(`${where}: a line or arrow needs a visible border.`);
      return ok({ ...box, type: "shape", shape, fill, stroke, strokeWidth });
    }
    case "emoji": {
      const e = v.emoji;
      if (typeof e !== "string" || e.length === 0 || e.length > 32 || LONE_SURROGATE.test(e) || !EMOJI.test(e)) return fail(`${where}: invalid emoji.`);
      const parts = Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(e));
      if (parts.length !== 1) return fail(`${where}: an emoji element holds exactly one emoji.`);
      return ok({ ...box, type: "emoji", emoji: e });
    }
    case "draw": {
      const strokes = parseStrokes(v.strokes, where, c);
      if (!strokes.ok) return strokes;
      if (strokes.value.length === 0) return fail(`${where}: a drawing cannot be empty.`);
      return ok({ ...box, type: "draw", strokes: strokes.value });
    }
    default: {
      // image or video
      if (typeof v.mediaId !== "string" || !UUID.test(v.mediaId)) return fail(`${where}: invalid file reference.`);
      const set = type === "image" ? c.imageIds : c.videoIds;
      set.add(v.mediaId);
      if (type === "image" && set.size > LIMITS.images) return fail(`A surprise can use at most ${LIMITS.images} images.`);
      if (type === "video" && set.size > LIMITS.videos) return fail(`A surprise can use at most ${LIMITS.videos} videos.`);
      return ok(type === "image" ? { ...box, type: "image", mediaId: v.mediaId } : { ...box, type: "video", mediaId: v.mediaId });
    }
  }
}

function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}

export const MSG_DECK_TOO_BIG = `The surprise is too large (at most ${LIMITS.documentBytes / 1024} KB of content, not counting uploaded files).`;
export const MSG_DECK_INVALID = "The surprise content is not valid.";

/** Validates an already-parsed value and returns a clean copy. Never mutates the input. */
export function parseDeck(input: unknown): Result<Deck> {
  if (!isObj(input) || !hasKeys(input, ["v", "ratio", "slides"], ["transition"])) return fail(MSG_DECK_INVALID);
  if (input.v !== DECK_VERSION) return fail(MSG_DECK_INVALID);
  const ratio = oneOf(input.ratio, RATIOS);
  if (!ratio) return fail("Choose one of the available slide shapes.");
  let transition: (typeof TRANSITIONS)[number] | undefined;
  if ("transition" in input) {
    transition = oneOf(input.transition, TRANSITIONS) ?? undefined;
    if (!transition) return fail("Choose one of the available slide changes.");
  }
  if (!Array.isArray(input.slides) || input.slides.length < 1) return fail("A surprise needs at least one slide.");
  if (input.slides.length > LIMITS.slides) return fail(`A surprise can have at most ${LIMITS.slides} slides.`);

  const c: Counters = { totalText: 0, totalPoints: 0, imageIds: new Set(), videoIds: new Set(), ids: new Set() };
  const slides: Slide[] = [];
  for (let i = 0; i < input.slides.length; i++) {
    const s = input.slides[i];
    const where = `Slide ${i + 1}`;
    if (!isObj(s) || !hasExactly(s, ["background", "elements"])) return fail(`${where}: invalid slide.`);
    const bg = parseBackground(s.background, where, c);
    if (!bg.ok) return bg;
    if (!Array.isArray(s.elements)) return fail(`${where}: invalid slide.`);
    if (s.elements.length > LIMITS.elementsPerSlide) return fail(`${where}: at most ${LIMITS.elementsPerSlide} elements per slide.`);
    const elements: DeckElement[] = [];
    for (let j = 0; j < s.elements.length; j++) {
      const el = parseElement(s.elements[j], `${where}, element ${j + 1}`, c);
      if (!el.ok) return el;
      elements.push(el.value);
    }
    slides.push({ background: bg.value, elements });
  }
  const deck: Deck = transition ? { v: DECK_VERSION, ratio, transition, slides } : { v: DECK_VERSION, ratio, slides };
  if (byteLength(JSON.stringify(deck)) > LIMITS.documentBytes) return fail(MSG_DECK_TOO_BIG);
  return ok(deck);
}

/** For text from the browser or the database: the size is checked BEFORE it is parsed. */
export function parseDeckJson(text: unknown): Result<Deck> {
  if (typeof text !== "string") return fail(MSG_DECK_INVALID);
  if (text.length > LIMITS.documentBytes * 2 || byteLength(text) > LIMITS.documentBytes * 2) return fail(MSG_DECK_TOO_BIG);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail(MSG_DECK_INVALID);
  }
  return parseDeck(parsed);
}

/** The uploaded files a deck points at. Existence and ownership are checked where the database is. */
export function mediaRefs(deck: Deck): { imageIds: string[]; videoIds: string[] } {
  const imageIds = new Set<string>();
  const videoIds = new Set<string>();
  for (const s of deck.slides) {
    if (s.background.kind === "image") imageIds.add(s.background.mediaId);
    for (const e of s.elements) {
      if (e.type === "image") imageIds.add(e.mediaId);
      if (e.type === "video") videoIds.add(e.mediaId);
    }
  }
  return { imageIds: [...imageIds], videoIds: [...videoIds] };
}
