import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PALETTE } from "../../lib/pixelqr/palette.ts";

const art = await readFile("src/app/ui/pixel-art.tsx", "utf8");
const css = await readFile("src/app/globals.css", "utf8");
const layout = await readFile("src/app/layout.tsx", "utf8");

const hex = ([r, g, b]: readonly [number, number, number]) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;

test("brand: the colors of the pictures and the page decorations are the eight colors of the QR", () => {
  const listed = /const PALETTE = \[([^\]]*)\]/.exec(art)?.[1].match(/#[0-9a-f]{6}/g) ?? [];
  assert.deepEqual(listed, PALETTE.map(hex), "the strip of squares in the footer lists the QR palette in order");
  const names: Record<string, number> = { red: 2, orange: 5, yellow: 6, green: 3, blue: 4, violet: 7 };
  for (const [name, index] of Object.entries(names)) {
    const m = new RegExp(`--px-${name}:\\s*(#[0-9a-f]{6})\\s*;`).exec(css);
    assert.ok(m, `--px-${name} is defined`);
    assert.equal(m[1], hex(PALETTE[index]), `--px-${name} is the QR's ${name}`);
  }
});

test("brand: the gift picture is a 24 by 24 grid that only uses known colors", () => {
  const grid = [...art.matchAll(/^ {2}"([.A-Z]{24})",$/gm)].map((m) => m[1]);
  const gift = grid.slice(0, 24);
  assert.equal(gift.length, 24, "24 rows");
  const keys = /const COLORS[^=]*= \{([^}]*)\}/.exec(art)?.[1].match(/^\s*([A-Z]):/gm)?.map((k) => k.trim()[0]) ?? [];
  assert.ok(keys.length >= 8);
  for (const row of gift) for (const c of row) assert.ok(c === "." || keys.includes(c), `unknown color ${c}`);
});

test("brand: the three fonts are loaded in the layout under the names the stylesheet uses", () => {
  for (const [face, variable] of [["Figtree", "--font-ui"], ["Fraunces", "--font-display"], ["Silkscreen", "--font-pixel"]]) {
    assert.match(layout, new RegExp(`${face}\\(\\{[^}]*variable: "${variable}"`), `${face} sets ${variable}`);
    assert.ok(css.includes(`var(${variable})`), `${variable} is used`);
  }
  assert.doesNotMatch(layout, /Geist/, "the old font is gone");
});

test("brand: the icons and the share picture use the gift, not the old purple tile", async () => {
  for (const file of ["icon.tsx", "apple-icon.tsx", "opengraph-image.tsx"]) {
    const source = await readFile(`src/app/${file}`, "utf8");
    assert.doesNotMatch(source, /#6a35e8|#a58bff/i, file);
    assert.match(source, /viewBox="3 3 18 20"/, `${file} draws the gift`);
  }
});

test("brand: all decorative pictures are hidden from screen readers", () => {
  const svgs = art.match(/<svg[^>]*>/g) ?? [];
  assert.ok(svgs.length >= 1);
  for (const tag of svgs) assert.match(tag, /aria-hidden="true"/);
  assert.match(art, /<span className=\{className\} aria-hidden="true">/);
});
