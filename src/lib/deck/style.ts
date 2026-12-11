import { ALIGNS, FONT_IDS, GEOMETRY, type Align, type FontId } from "./config.ts";
import type { Background, Deck, TextElement } from "./types.ts";
import { isMediaId } from "./validate.ts";

/**
 * Colors, fonts and backgrounds: the look of a surprise, as pure functions on the deck.
 * Every function returns a new deck, or null when the value is not allowed or nothing would change.
 */

const HEX = /^#[0-9a-fA-F]{6}$/;

/** The sixteen colors offered everywhere, as stored (lowercase #rrggbb). Any other color comes from the custom picker. */
export const PALETTE: readonly { name: string; hex: string }[] = [
  { name: "Black", hex: "#111827" },
  { name: "Gray", hex: "#6b7280" },
  { name: "White", hex: "#ffffff" },
  { name: "Cream", hex: "#fff7ed" },
  { name: "Red", hex: "#ef4444" },
  { name: "Orange", hex: "#f97316" },
  { name: "Amber", hex: "#f59e0b" },
  { name: "Yellow", hex: "#facc15" },
  { name: "Lime", hex: "#84cc16" },
  { name: "Green", hex: "#22c55e" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Sky", hex: "#0ea5e9" },
  { name: "Blue", hex: "#2563eb" },
  { name: "Indigo", hex: "#4f46e5" },
  { name: "Purple", hex: "#a855f7" },
  { name: "Pink", hex: "#ec4899" },
];

export const FONT_NAMES: Record<FontId, string> = {
  poppins: "Poppins",
  playfair: "Playfair Display",
  pacifico: "Pacifico",
  caveat: "Caveat",
  bebas: "Bebas Neue",
  merriweather: "Merriweather",
};

/** Font sizes offered by the editor, as a percentage of the slide width. */
export const SIZE_MIN_PERCENT = 2;
export const SIZE_MAX_PERCENT = 30;

export function normaliseColor(v: unknown): string | null {
  return typeof v === "string" && HEX.test(v) ? v.toLowerCase() : null;
}

export type TextStyle = { font: FontId; size: number; color: string; bold: boolean; italic: boolean; align: Align };

function validStyle(patch: Partial<TextStyle>): Partial<TextStyle> | null {
  const out: Partial<TextStyle> = {};
  for (const [key, value] of Object.entries(patch) as [keyof TextStyle, unknown][]) {
    switch (key) {
      case "font":
        if (typeof value !== "string" || !(FONT_IDS as readonly string[]).includes(value)) return null;
        out.font = value as FontId;
        break;
      case "align":
        if (typeof value !== "string" || !(ALIGNS as readonly string[]).includes(value)) return null;
        out.align = value as Align;
        break;
      case "size":
        if (typeof value !== "number" || !Number.isFinite(value) || value < GEOMETRY.fontSizeMin || value > GEOMETRY.fontSizeMax) return null;
        out.size = Math.round(value * 1e5) / 1e5;
        break;
      case "color": {
        const c = normaliseColor(value);
        if (!c) return null;
        out.color = c;
        break;
      }
      case "bold":
      case "italic":
        if (typeof value !== "boolean") return null;
        out[key] = value;
        break;
      default:
        return null;
    }
  }
  return out;
}

/** Changes the font, size, color, bold, italic or alignment of one text box. */
export function setTextStyle(deck: Deck, slideIndex: number, id: string, patch: Partial<TextStyle>): Deck | null {
  const slide = deck.slides[slideIndex];
  if (!slide) return null;
  const index = slide.elements.findIndex((e) => e.id === id);
  if (index < 0) return null;
  const el = slide.elements[index];
  if (el.type !== "text") return null;
  const clean = validStyle(patch);
  if (!clean) return null;
  const keys = Object.keys(clean) as (keyof TextStyle)[];
  if (keys.length === 0 || keys.every((k) => el[k] === clean[k])) return null;
  const next: TextElement = { ...el, ...clean };
  const elements = slide.elements.map((e, i) => (i === index ? next : e));
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, elements } : s)) };
}

export function cleanBackground(bg: unknown): Background | null {
  if (typeof bg !== "object" || bg === null) return null;
  const b = bg as Record<string, unknown>;
  if (b.kind === "solid") {
    const color = normaliseColor(b.color);
    return color ? { kind: "solid", color } : null;
  }
  if (b.kind === "gradient") {
    const from = normaliseColor(b.from);
    const to = normaliseColor(b.to);
    const angle = b.angle;
    if (!from || !to || typeof angle !== "number" || !Number.isFinite(angle) || angle < 0 || angle > 360) return null;
    return { kind: "gradient", from, to, angle: Math.round(angle * 1e5) / 1e5 };
  }
  if (b.kind === "image") return isMediaId(b.mediaId) ? { kind: "image", mediaId: b.mediaId } : null;
  return null;
}

function sameBackground(a: Background, b: Background): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Sets the background of one slide. */
export function setBackground(deck: Deck, slideIndex: number, bg: Background): Deck | null {
  const slide = deck.slides[slideIndex];
  const clean = cleanBackground(bg);
  if (!slide || !clean || sameBackground(slide.background, clean)) return null;
  return { ...deck, slides: deck.slides.map((s, i) => (i === slideIndex ? { ...s, background: clean } : s)) };
}

/** Gives every slide the same background. Null if they all have it already. */
export function setBackgroundAll(deck: Deck, bg: Background): Deck | null {
  const clean = cleanBackground(bg);
  if (!clean || deck.slides.every((s) => sameBackground(s.background, clean))) return null;
  return { ...deck, slides: deck.slides.map((s) => ({ ...s, background: clean })) };
}

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** How light a color looks, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const f = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${f(ar, br)}${f(ag, bg)}${f(ab, bb)}`;
}

/** The gradient offered when someone switches a solid background to a gradient: the same color fading towards white or black. */
export function toGradient(bg: Background): Background {
  if (bg.kind === "gradient") return bg;
  if (bg.kind === "image") return toGradient(toSolid(bg));
  const to = mix(bg.color, luminance(bg.color) > 0.5 ? "#000000" : "#ffffff", 0.45);
  return { kind: "gradient", from: bg.color, to, angle: 135 };
}

/** The solid color offered when someone switches a gradient to a solid background: its first color. */
export function toSolid(bg: Background): Background {
  if (bg.kind === "image") return { kind: "solid", color: "#ffffff" };
  return bg.kind === "solid" ? bg : { kind: "solid", color: bg.from };
}
