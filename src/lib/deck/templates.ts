import { DECK_VERSION, DEFAULT_RATIO, DEFAULT_TRANSITION } from "./config.ts";
import { blankSlide } from "./edit.ts";
import { newElementId } from "./ids.ts";
import type { Deck, ImageElement, TextElement } from "./types.ts";

// The starting points offered before the first slide is edited. Everything after that is free placement.
// Each build returns a brand-new deck with brand-new element ids, so two surprises never share ids.

export type TemplateId = "blank" | "title-message" | "photo-caption" | "photo-collage" | "big-wish";

/** photos: how many of the maker's own pictures the template is built around (0 = none needed). */
export type Template = { id: TemplateId; name: string; description: string; photos: number };

type TextOptions = Pick<TextElement, "x" | "y" | "w" | "h" | "text" | "font" | "size" | "color" | "bold" | "italic" | "align">;

function text(o: TextOptions): TextElement {
  return { id: newElementId(), type: "text", rotation: 0, ...o };
}

function picture(mediaId: string, x: number, y: number, w: number, h: number): ImageElement {
  return { id: newElementId(), type: "image", rotation: 0, x, y, w, h, mediaId };
}

// Every builder gets the ids of the pictures it was promised (see PHOTOS) and ignores them if it needs none.
const BUILDERS: Record<TemplateId, (photos: readonly string[]) => Deck> = {
  blank: () => ({ v: DECK_VERSION, ratio: DEFAULT_RATIO, transition: DEFAULT_TRANSITION, slides: [blankSlide()] }),

  "title-message": () => ({
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    transition: DEFAULT_TRANSITION,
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
    transition: DEFAULT_TRANSITION,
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

  "photo-caption": ([photo]) => ({
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    transition: DEFAULT_TRANSITION,
    slides: [
      {
        background: { kind: "solid", color: "#fffbeb" },
        elements: [
          picture(photo, 0.07, 0.07, 0.86, 0.68),
          text({ x: 0.1, y: 0.79, w: 0.8, h: 0.14, text: "Write a caption", font: "poppins", size: 0.06, color: "#374151", bold: false, italic: false, align: "center" }),
        ],
      },
    ],
  }),

  "photo-collage": ([a, b, c]) => ({
    v: DECK_VERSION,
    ratio: DEFAULT_RATIO,
    transition: DEFAULT_TRANSITION,
    slides: [
      {
        background: { kind: "solid", color: "#f0f9ff" },
        elements: [
          text({ x: 0.1, y: 0.08, w: 0.8, h: 0.14, text: "Our moments", font: "playfair", size: 0.07, color: "#1f2937", bold: true, italic: false, align: "center" }),
          picture(a, 0.035, 0.28, 0.29, 0.6),
          picture(b, 0.355, 0.28, 0.29, 0.6),
          picture(c, 0.675, 0.28, 0.29, 0.6),
        ],
      },
    ],
  }),
};

const PHOTOS: Record<TemplateId, number> = { blank: 0, "title-message": 0, "photo-caption": 1, "photo-collage": 3, "big-wish": 0 };

export const TEMPLATES: readonly Template[] = [
  { id: "blank", name: "Blank", description: "An empty slide. Add anything you like.", photos: PHOTOS.blank },
  { id: "title-message", name: "Title and message", description: "A heading with a message under it.", photos: PHOTOS["title-message"] },
  { id: "photo-caption", name: "Photo with caption", description: "One big photo with a line of text.", photos: PHOTOS["photo-caption"] },
  { id: "photo-collage", name: "Photo collage of 3", description: "Three photos side by side.", photos: PHOTOS["photo-collage"] },
  { id: "big-wish", name: "Big wish on a gradient", description: "One big wish over a colorful gradient.", photos: PHOTOS["big-wish"] },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * A fresh deck for the template, or null for an unknown id, or when the pictures are not exactly what the template
 * needs: the right number, each a file id, no file twice. Templates without photos ignore the second argument.
 */
export function buildTemplate(id: unknown, photos: unknown = []): Deck | null {
  if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(BUILDERS, id)) return null;
  const template = id as TemplateId;
  const need = PHOTOS[template];
  if (need > 0) {
    if (!Array.isArray(photos) || photos.length !== need) return null;
    if (!photos.every((p): p is string => typeof p === "string" && UUID.test(p)) || new Set(photos).size !== need) return null;
  }
  return BUILDERS[template](need > 0 ? (photos as string[]) : []);
}

/** The template as a thumbnail: the same layout, with stand-ins where the maker's pictures will go. */
export function buildTemplatePreview(id: TemplateId): Deck | null {
  const stand = Array.from({ length: PHOTOS[id] }, (_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`);
  return buildTemplate(id, stand);
}
