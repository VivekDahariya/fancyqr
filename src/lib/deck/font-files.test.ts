import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { FONT_IDS } from "./config.ts";
import { FONT_FILES, allFontSheets } from "./font-files.ts";
import { FONT_STACKS } from "./stage.ts";

const require = createRequire(import.meta.url);

function packageDir(pkg: string): string {
  return dirname(require.resolve(`${pkg}/package.json`));
}

test("fonts: every font id has files, and no id is missing or extra", () => {
  assert.deepEqual(Object.keys(FONT_FILES).sort(), [...FONT_IDS].sort());
  for (const id of FONT_IDS) assert.ok(FONT_FILES[id].sheets.length >= 1, id);
});

test("fonts: the family name is the first name in the font's CSS stack", () => {
  for (const id of FONT_IDS) {
    const first = FONT_STACKS[id].split(",")[0].trim().replace(/^["']|["']$/g, "");
    assert.equal(first, FONT_FILES[id].family, id);
  }
});

test("fonts: the import lines in ui/fonts.ts are exactly the listed stylesheets", () => {
  const source = readFileSync(new URL("../../app/ui/fonts.ts", import.meta.url), "utf8");
  const imported = [...source.matchAll(/^import "([^"]+)";$/gm)].map((m) => m[1]).sort();
  assert.deepEqual(imported, allFontSheets().sort());
  assert.equal(new Set(imported).size, imported.length, "no duplicate imports");
  const other = source.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("//") && !/^import "[^"]+";$/.test(l));
  assert.deepEqual(other, [], "nothing but comments and imports");
});

test("fonts: each stylesheet is installed, is for the right family, weight and style, and its files exist", () => {
  for (const id of FONT_IDS) {
    const { pkg, family, sheets } = FONT_FILES[id];
    const dir = packageDir(pkg);
    for (const sheet of sheets) {
      const path = join(dir, sheet);
      assert.ok(existsSync(path), `${pkg}/${sheet} is not installed`);
      const css = readFileSync(path, "utf8");
      const m = /^(\d+)(-italic)?\.css$/.exec(sheet);
      assert.ok(m, `unexpected sheet name ${sheet}`);
      const faces = css.split("@font-face").slice(1);
      assert.ok(faces.length >= 1, `${sheet} has no font faces`);
      for (const face of faces) {
        assert.ok(face.includes(`font-family: '${family}'`), `${pkg}/${sheet}: family`);
        assert.ok(new RegExp(`font-weight: ${m[1]};`).test(face), `${pkg}/${sheet}: weight ${m[1]}`);
        assert.ok(face.includes(m[2] ? "font-style: italic;" : "font-style: normal;"), `${pkg}/${sheet}: style`);
        assert.ok(face.includes("font-display: swap;"), `${pkg}/${sheet}: text must show at once in a fallback font while the file loads`);
        assert.ok(face.includes("unicode-range:"), `${pkg}/${sheet}: every language subset needs its own unicode-range`);
        const urls = [...face.matchAll(/url\(([^)]+)\)/g)].map((u) => u[1]);
        assert.ok(urls.some((u) => u.endsWith(".woff2")), `${pkg}/${sheet}: a woff2 file`);
        for (const u of urls) {
          assert.ok(u.startsWith("./files/"), `${pkg}/${sheet}: ${u} must be a file of the package, not another website`);
          assert.ok(existsSync(join(dir, u)), `${pkg}/${sheet}: ${u} is missing`);
        }
      }
    }
  }
});

test("fonts: the regular weight exists for every font, and bold exists where the font family has one", () => {
  for (const id of FONT_IDS) assert.ok(FONT_FILES[id].sheets.includes("400.css"), id);
  // Fonts shipped with a real bold; the others (Pacifico, Bebas Neue) are drawn bold by the browser.
  for (const id of ["poppins", "playfair", "caveat", "merriweather"] as const) assert.ok(FONT_FILES[id].sheets.includes("700.css"), id);
  // Fonts shipped with a real italic.
  for (const id of ["poppins", "playfair", "merriweather"] as const) assert.ok(FONT_FILES[id].sheets.includes("400-italic.css"), id);
});

test("fonts: Poppins covers Devanagari (Hindi), so greetings in Hindi look the same everywhere", () => {
  const css = readFileSync(join(packageDir("@fontsource/poppins"), "400.css"), "utf8");
  assert.ok(/devanagari/.test(css));
});
