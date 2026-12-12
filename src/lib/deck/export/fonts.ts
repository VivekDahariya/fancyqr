import { FONT_FILES } from "../font-files.ts";
import type { Deck } from "../types.ts";

// Choosing which font files go into a saved copy of a surprise. The live page only downloads the font files its text
// really needs (each stylesheet lists one file per language subset, with a unicode-range). A saved copy does the same,
// so it looks the same and does not carry fonts nothing on the slides uses.

/** The font-family names (as written in the font stylesheets) of every font a deck's text uses. */
export function usedFontFamilies(deck: Deck): Set<string> {
  const out = new Set<string>();
  for (const slide of deck.slides) for (const el of slide.elements) if (el.type === "text") out.add(FONT_FILES[el.font].family);
  return out;
}

/** Every character (as a code point) of every text box in the deck. */
export function deckCodepoints(deck: Deck): Set<number> {
  const out = new Set<number>();
  for (const slide of deck.slides) for (const el of slide.elements) if (el.type === "text") for (const ch of el.text) out.add(ch.codePointAt(0) as number);
  return out;
}

/** "U+0900-097F, U+0131, U+4??" -> [[0x900, 0x97f], [0x131, 0x131], [0x400, 0x4ff]]. Anything not understood is skipped. */
export function parseUnicodeRange(value: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const raw of value.split(",")) {
    const part = raw.trim();
    const m = /^u\+([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?$/i.exec(part);
    if (!m) continue;
    if (m[1].includes("?")) {
      if (m[2] !== undefined) continue;
      out.push([parseInt(m[1].replaceAll("?", "0"), 16), parseInt(m[1].replaceAll("?", "f"), 16)]);
    } else if (m[2] !== undefined) {
      out.push([parseInt(m[1], 16), parseInt(m[2], 16)]);
    } else {
      const v = parseInt(m[1], 16);
      out.push([v, v]);
    }
  }
  return out;
}

export function rangesCover(ranges: Array<[number, number]>, codepoints: Set<number>): boolean {
  for (const cp of codepoints) for (const [lo, hi] of ranges) if (cp >= lo && cp <= hi) return true;
  return false;
}

/** The family and unicode-range written in one @font-face rule (as source text or as the browser prints it). */
export function describeFontFace(cssText: string): { family: string | null; unicodeRange: string | null } {
  const fam = /font-family:\s*(?:"([^"]+)"|'([^']+)'|([^;}"']+))/i.exec(cssText);
  const range = /unicode-range:\s*([^;}]+)/i.exec(cssText);
  const family = fam ? (fam[1] ?? fam[2] ?? fam[3] ?? "").trim() : "";
  return { family: family === "" ? null : family, unicodeRange: range ? range[1].trim() : null };
}

/** Whether this @font-face rule belongs in a saved copy: one of the deck's fonts, for a language the deck's text uses. */
export function wantFontFace(cssText: string, families: Set<string>, codepoints: Set<number>): boolean {
  const { family, unicodeRange } = describeFontFace(cssText);
  if (family === null || !families.has(family)) return false;
  if (unicodeRange === null) return true;
  return rangesCover(parseUnicodeRange(unicodeRange), codepoints);
}

/** The file a font rule loads: its woff2 file when it lists one (every browser that runs a saved copy reads woff2), else the first. */
export function pickFontUrl(cssText: string): string | null {
  const found: Array<{ url: string; format: string }> = [];
  const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)\s*(?:format\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\))?/gi;
  const src = /(?:^|[;{\s])src:\s*([^;}]+)/i.exec(cssText);
  if (!src) return null;
  for (const m of src[1].matchAll(re)) found.push({ url: m[1] ?? m[2] ?? m[3] ?? "", format: (m[4] ?? m[5] ?? m[6] ?? "").toLowerCase() });
  const pick = found.find((f) => f.format === "woff2") ?? found[0];
  return pick && pick.url !== "" ? pick.url : null;
}

/** The same rule, with its font file replaced by the file's own bytes (a data: address), so it needs nothing from the internet. */
export function embedFontSource(cssText: string, dataUrl: string): string {
  if (/[")\s]/.test(dataUrl.replace(/^data:[^,]*,/, ""))) throw new Error("A font data address must not contain quotes, brackets or spaces");
  return cssText.replace(/(^|[;{\s])src:\s*[^;}]+/i, (_all, lead: string) => `${lead}src: url("${dataUrl}") format("woff2")`);
}
