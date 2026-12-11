import type { Deck } from "./types.ts";

export type SaveableFile = { id: string; kind: "image" | "video"; label: string };

/**
 * The pictures and videos a viewer may be offered to save: each uploaded file once, in the order it first appears
 * (slide by slide, back to front, a background picture first), numbered separately for pictures and videos. The slide number is only
 * mentioned when there is more than one slide. Text, shapes and drawings are not files and are not listed.
 */
export function saveableFiles(deck: Deck): SaveableFile[] {
  const out: SaveableFile[] = [];
  const seen = new Set<string>();
  let pictures = 0;
  let videos = 0;
  deck.slides.forEach((slide, s) => {
    const where = deck.slides.length > 1 ? ` (slide ${s + 1})` : "";
    // A picture used as the background is the furthest back, so it comes first on its slide.
    if (slide.background.kind === "image" && !seen.has(slide.background.mediaId)) {
      seen.add(slide.background.mediaId);
      out.push({ id: slide.background.mediaId, kind: "image", label: `picture ${++pictures}${where}` });
    }
    for (const el of slide.elements) {
      if ((el.type !== "image" && el.type !== "video") || seen.has(el.mediaId)) continue;
      seen.add(el.mediaId);
      if (el.type === "image") out.push({ id: el.mediaId, kind: "image", label: `picture ${++pictures}${where}` });
      else out.push({ id: el.mediaId, kind: "video", label: `video ${++videos}${where}` });
    }
  });
  return out;
}
