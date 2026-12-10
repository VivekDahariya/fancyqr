import { DECK_VERSION, DEFAULT_RATIO } from "./config.ts";
import { blankSlide } from "./edit.ts";
import { newElementId } from "./ids.ts";
import type { Deck, TextElement } from "./types.ts";

// The starting points offered before the first slide is edited. Everything after that is free placement.
// Each build returns a brand-new deck with brand-new element ids, so two surprises never share ids.

export type TemplateId = "blank" | "title-message" | "photo-caption" | "photo-collage" | "big-wish";

export type Template = { id: TemplateId; name: string; description: string; available: boolean };

type TextOptions = Pick<TextElement, "x" | "y" | "w" | "h" | "text" | "font" | "size" | "color" | "bold" | "italic" | "align">;

function text(o: TextOptions): TextElement {
  return { id: newElementId(), type: "text", rotation: 0, ...o };
}

const BUILDERS: Partial<Record<TemplateId, () => Deck>> = {
  blank: () => ({ v: DECK_VERSION, ratio: DEFAULT_RATIO, slides: [blankSlide()] }),

  "title-message": () => ({
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    slides: [
      {
        background: { kind: "solid", color: "#fff7ed" },
        elements: [
          text({ x: 0.1, y: 0.16, w: 0.8, h: 0.22, text: "Your title", font: "playfair", size: 0.09, color: "#1f2937", bold: true, italic: false, align: "center" }),
          text({ x: 0.12, y: 0.44, w: 0.76, h: 0.38, text: "Write your message here", font: "poppins", size: 0.045, color: "#374151", bold: false, italic: false, align: "center" }),
        ],
      },
    ],
  }),

  "big-wish": () => ({
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    slides: [
      {
        background: { kind: "gradient", from: "#f97316", to: "#ec4899", angle: 135 },
        elements: [
          { id: newElementId(), type: "emoji", x: 0.4, y: 0.1, w: 0.2, h: 0.2, rotation: 0, emoji: "🎉" },
          text({ x: 0.08, y: 0.34, w: 0.84, h: 0.4, text: "Your big wish", font: "pacifico", size: 0.11, color: "#ffffff", bold: false, italic: false, align: "center" }),
        ],
      },
    ],
  }),
  // "photo-caption" and "photo-collage" need uploaded pictures; they are added with photo upload.
};

export const TEMPLATES: readonly Template[] = [
  { id: "blank", name: "Blank", description: "An empty slide. Add anything you like.", available: "blank" in BUILDERS },
  { id: "title-message", name: "Title and message", description: "A heading with a message under it.", available: "title-message" in BUILDERS },
  { id: "photo-caption", name: "Photo with caption", description: "One big photo with a line of text.", available: "photo-caption" in BUILDERS },
  { id: "photo-collage", name: "Photo collage of 3", description: "Three photos side by side.", available: "photo-collage" in BUILDERS },
  { id: "big-wish", name: "Big wish on a gradient", description: "One big wish over a colorful gradient.", available: "big-wish" in BUILDERS },
];

/** A fresh deck for the template, or null when the template is not available yet (or the id is unknown). */
export function buildTemplate(id: unknown): Deck | null {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  const build = BUILDERS[id as TemplateId];
  return build ? build() : null;
}
