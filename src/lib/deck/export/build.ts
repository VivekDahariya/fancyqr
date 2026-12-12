import { MEDIA_TYPES } from "../../media/config.ts";
import type { Entrance } from "../stage.ts";
import type { Transition } from "../config.ts";
import { PLAYER_SOURCE } from "./player.ts";

// Putting a saved surprise together: one HTML file holding the slides, the styles, the fonts, the pictures and videos, and
// the small player program. Nothing here touches the page or the network; the browser part (src/app/ui/save-surprise.ts)
// gathers the pieces and this checks and joins them. A saved copy must stand alone, so anything that would still point
// back at the website (an address of a stored file, a link to a style sheet) is refused instead of being written out.

/** The address a slide's pictures and videos are given while the slides are drawn for saving. They are swapped for embedded files. */
export const MEDIA_PLACEHOLDER = "fq-media:";

export type SavedClasses = {
  viewer: string;
  stage: string;
  nav: string;
  dots: string;
  dot: string;
  dotActive: string;
  layer: string;
  top: string;
  below: string;
  off: string;
  enter: Record<Entrance, string>;
  playButton: string;
  playing: string;
  missing: string;
};

export type PlayerConfig = { count: number; transition: Transition; transitionMs: number; classes: SavedClasses };

/** One picture or video, ready to embed: its type and its bytes written as base64 text, in any number of pieces. */
export type EmbeddedMedia = { id: string; mime: string; base64: string[] };

export type SavedSurprise = {
  title: string;
  /** All the styles, with every font already embedded. */
  css: string;
  /** Width divided by height of the stage. */
  aspect: number;
  /** One piece of markup per slide, as drawn for saving (pictures and videos still carry the placeholder address). */
  slides: string[];
  config: PlayerConfig;
  media: EmbeddedMedia[];
};

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** JSON that is safe inside a <script> element: it can never close the element or start a comment. */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/**
 * Swaps every placeholder address in a slide's markup for a marker the player fills in from the embedded files,
 * and lists the files used, in the order they first appear. A picture or video that does not have a well-formed
 * placeholder is left as it is, and the final check then refuses the whole file.
 */
export function rewriteMediaRefs(slideHtml: string): { html: string; ids: string[] } {
  const ids: string[] = [];
  const re = new RegExp(` src="${MEDIA_PLACEHOLDER}(${UUID})(?:#[^"]*)?"`, "g");
  const html = slideHtml.replace(re, (_all, id: string) => {
    if (!ids.includes(id)) ids.push(id);
    return ` data-fq-media="${id}"`;
  });
  return { html, ids };
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** A tag attribute or a style that still points at a stored file's address or at an unconverted placeholder. */
const STILL_OUTSIDE = new RegExp(`\\s(?:src|href|poster|srcset|data|action)="(?:${MEDIA_PLACEHOLDER}|[^"]*/api/media)|url\\([^)]*/api/media`, "i");

function navHtml(count: number, c: SavedClasses): string {
  if (count <= 1) return "";
  const dots = Array.from({ length: count }, (_, i) => `<span data-fq-dot class="${i === 0 ? `${c.dot} ${c.dotActive}` : c.dot}"></span>`).join("");
  return (
    `<div class="${c.nav}">` +
    `<button type="button" data-fq-prev aria-label="Previous slide" disabled>\u2039</button>` +
    `<div class="${c.dots}" aria-hidden="true">${dots}</div>` +
    `<span role="status" data-fq-status>Slide 1 of ${count}</span>` +
    `<button type="button" data-fq-next aria-label="Next slide">\u203A</button>` +
    `</div>`
  );
}

// What the page around the viewer looks like when it is a file of its own: centered, in the site's colors (light or dark
// to match the device), in the device's own font.
const PAGE_CSS =
  "html{color-scheme:light dark}" +
  "body{margin:0;padding:1rem;min-height:100dvh;box-sizing:border-box;display:flex;justify-content:center;align-items:center;" +
  "background:var(--background);color:var(--foreground);font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}" +
  ".fq-saved{width:100%;max-width:56rem}";

/**
 * The pieces of the file, in order, ready for new Blob(parts). Throws, writing nothing, if anything is wrong:
 * the file is all of the surprise or it is not made.
 */
export function buildSurpriseParts(input: SavedSurprise): string[] {
  const { title, css, aspect, slides, config, media } = input;
  if (!Number.isFinite(aspect) || aspect <= 0) throw new Error("The slide shape is not valid");
  if (slides.length === 0 || slides.length !== config.count) throw new Error("The slide count does not match");
  if (/<\/style/i.test(css)) throw new Error("The styles contain a closing style tag");
  // Only embedded fonts (data:) and in-file references (#id) may be named in the styles; anything else would be loaded from the website.
  if (/@import/i.test(css) || /url\(\s*(?!["']?(?:data:|#))/i.test(css)) throw new Error("The styles point outside the file");

  const wanted: string[] = [];
  const bodies = slides.map((s, i) => {
    if (/<\/?script/i.test(s)) throw new Error(`Slide ${i + 1} contains a script tag`);
    const r = rewriteMediaRefs(s);
    for (const id of r.ids) if (!wanted.includes(id)) wanted.push(id);
    // Only real references count: a person's own text may well contain these words, and that is harmless.
    if (STILL_OUTSIDE.test(r.html) || /<(?:link|iframe|object|embed)\b/i.test(r.html)) {
      throw new Error(`Slide ${i + 1} still points outside the file`);
    }
    return r.html;
  });

  const seen = new Set<string>();
  for (const m of media) {
    if (!new RegExp(`^${UUID}$`).test(m.id)) throw new Error("A file has an invalid id");
    if (seen.has(m.id)) throw new Error("A file is embedded twice");
    seen.add(m.id);
    if (!Object.prototype.hasOwnProperty.call(MEDIA_TYPES, m.mime)) throw new Error("A file has a type that is not allowed");
    for (const piece of m.base64) if (!BASE64.test(piece)) throw new Error("A file is not valid base64");
  }
  for (const id of wanted) if (!seen.has(id)) throw new Error("A picture or video on a slide was not embedded");
  for (const id of seen) if (!wanted.includes(id)) throw new Error("A file is embedded that no slide uses");

  const c = config.classes;
  const parts: string[] = [];
  parts.push(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark">` +
      `<title>${escapeHtml(title)}</title><style>${css}${PAGE_CSS}</style></head><body>` +
      `<main class="fq-saved"><div class="${c.viewer}">` +
      `<div class="${c.stage}" style="--ar:${aspect}" role="group" aria-roledescription="carousel" aria-label="Surprise slides" tabindex="0" data-fq-stage data-testid="stage" data-transition="${escapeHtml(config.transition)}">` +
      bodies.map((b, i) => `<div class="${c.layer} ${i === 0 ? c.top : c.off}">${b}</div>`).join("") +
      `</div>` +
      navHtml(slides.length, c) +
      `</div></main>` +
      `<script type="application/json" id="fq-config">${jsonForScript(config)}</script>`,
  );
  for (const m of media) {
    parts.push(`<script type="text/plain" data-fq-media="${m.id}" data-type="${m.mime}">`);
    for (const piece of m.base64) parts.push(piece);
    parts.push(`</script>`);
  }
  parts.push(`<script>${PLAYER_SOURCE}</script></body></html>`);
  return parts;
}
