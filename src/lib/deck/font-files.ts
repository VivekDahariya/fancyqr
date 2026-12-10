import type { FontId } from "./config.ts";

/**
 * The font files behind each font id. They come from the free, open-licence (SIL OFL) @fontsource packages and are
 * served from this site itself, so showing a surprise never contacts another website. Each stylesheet lists every
 * language subset with its own unicode-range, so a browser downloads only the pieces the text really needs.
 * A font that has no bold or no italic file is bold or slanted by the browser instead.
 *
 * src/app/ui/fonts.ts must import exactly these stylesheets (a test checks that), because a bundler needs
 * the import lines written out.
 */
export type FontFiles = {
  /** The npm package. */
  pkg: string;
  /** The font-family name in the stylesheets; it is also the first name of the font's stack in stage.ts. */
  family: string;
  /** Stylesheets inside the package, one per weight and style. */
  sheets: readonly string[];
};

export const FONT_FILES: Record<FontId, FontFiles> = {
  poppins: { pkg: "@fontsource/poppins", family: "Poppins", sheets: ["400.css", "700.css", "400-italic.css", "700-italic.css"] },
  playfair: { pkg: "@fontsource/playfair-display", family: "Playfair Display", sheets: ["400.css", "700.css", "400-italic.css", "700-italic.css"] },
  pacifico: { pkg: "@fontsource/pacifico", family: "Pacifico", sheets: ["400.css"] },
  caveat: { pkg: "@fontsource/caveat", family: "Caveat", sheets: ["400.css", "700.css"] },
  bebas: { pkg: "@fontsource/bebas-neue", family: "Bebas Neue", sheets: ["400.css"] },
  merriweather: { pkg: "@fontsource/merriweather", family: "Merriweather", sheets: ["400.css", "700.css", "400-italic.css", "700-italic.css"] },
};

/** Every stylesheet specifier, e.g. "@fontsource/poppins/400.css". */
export function allFontSheets(): string[] {
  return Object.values(FONT_FILES).flatMap((f) => f.sheets.map((s) => `${f.pkg}/${s}`));
}
