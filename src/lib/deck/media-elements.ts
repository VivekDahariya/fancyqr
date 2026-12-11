import { LIMITS, type Ratio } from "./config.ts";
import { canAddElement } from "./objects.ts";
import { newElementId } from "./ids.ts";
import { aspectOf } from "./stage.ts";
import { setBackground } from "./style.ts";
import type { Deck, ImageElement, VideoElement } from "./types.ts";
import { mediaRefs } from "./validate.ts";

/** Pictures in the deck (each uploaded file counts once, however many times it is placed). */
export function pictureCount(deck: Deck): number {
  return mediaRefs(deck).imageIds.length;
}

/** Why no more pictures can be added to this slide, in words for the maker, or null if one can. */
export function canAddPicture(deck: Deck, slideIndex: number): string | null {
  const slideFull = canAddElement(deck, slideIndex);
  if (slideFull) return slideFull;
  if (pictureCount(deck) >= LIMITS.images) return `A surprise can use at most ${LIMITS.images} pictures.`;
  return null;
}

/**
 * Using an uploaded picture as the background of one slide: the new deck, or the reason it cannot be done. The picture
 * counts like any other against the picture limit (once, however many slides use it), and it is counted after the
 * change, so replacing the only use of one picture with another is always allowed.
 */
export function withPictureBackground(deck: Deck, slideIndex: number, mediaId: string): { deck: Deck } | { error: string } {
  const next = setBackground(deck, slideIndex, { kind: "image", mediaId });
  if (!next) return { deck };
  if (pictureCount(next) > LIMITS.images) return { error: `A surprise can use at most ${LIMITS.images} pictures.` };
  return { deck: next };
}

/** Videos in the deck (each uploaded file counts once, however many times it is placed). */
export function videoCount(deck: Deck): number {
  return mediaRefs(deck).videoIds.length;
}

/** Why no more videos can be added to this slide, in words for the maker, or null if one can. */
export function canAddVideo(deck: Deck, slideIndex: number): string | null {
  const slideFull = canAddElement(deck, slideIndex);
  if (slideFull) return slideFull;
  if (videoCount(deck) >= LIMITS.videos) return `A surprise can use at most ${LIMITS.videos} videos.`;
  return null;
}

/** How much of the slide a new picture or video may cover, in each direction. With the aspect limits below, the box is never smaller than about a quarter of the slide in one direction, so the allowed size range never matters. */
const MAX_SPAN = 0.7;
/** Very wide or very tall pictures are shown in a box this far from square at most; the rest is cropped to fill it. */
const ASPECT_MIN = 0.2;
const ASPECT_MAX = 5;

const r5 = (n: number) => Math.round(n * 1e5) / 1e5;

/**
 * The centred box for a file of this size: its proportions as they appear on the screen, so it is not
 * stretched. Box sizes are fractions of the stage, so the height is converted with the stage's
 * width/height. It is as large as fits inside MAX_SPAN of the slide in both directions.
 */
function centredBox(file: { width: number; height: number }, ratio: Ratio): { x: number; y: number; w: number; h: number } {
  const stage = aspectOf(ratio); // stage width / height
  const natural = file.width > 0 && file.height > 0 ? file.width / file.height : 1;
  const a = Math.min(ASPECT_MAX, Math.max(ASPECT_MIN, natural));
  // On the screen the box is w wide and h / stage tall (in stage widths): a = w / (h / stage), so h = w * stage / a.
  let w = MAX_SPAN;
  let h = (w * stage) / a;
  if (h > MAX_SPAN) {
    h = MAX_SPAN;
    w = (h * a) / stage;
  }
  return { x: r5(0.5 - w / 2), y: r5(0.5 - h / 2), w: r5(w), h: r5(h) };
}

/** A new, centred picture whose box has the picture's own proportions. */
export function newPicture(file: { id: string; width: number; height: number }, ratio: Ratio): ImageElement {
  return { id: newElementId(), type: "image", mediaId: file.id, ...centredBox(file, ratio), rotation: 0 };
}

/** A new, centred video whose box has the video's own proportions (as the browser measured them). */
export function newVideo(file: { id: string; width: number; height: number }, ratio: Ratio): VideoElement {
  return { id: newElementId(), type: "video", mediaId: file.id, ...centredBox(file, ratio), rotation: 0 };
}
