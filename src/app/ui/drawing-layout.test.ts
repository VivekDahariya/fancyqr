import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The drawing board puts the canvas on the left and the tools, the check and the Save button on the right when it has room,
// measured on the board itself (so it also works inside the "Replace this QR" card), and stays one column on a phone.
const read = (p: string) => readFile(p, "utf8");

test("drawing board: tools, canvas, then check and save, in that order in the page, so a phone reads them that way", async () => {
  const src = await read("src/app/ui/drawing-board.tsx");
  const at = (needle: string) => {
    const i = src.indexOf(needle);
    assert.ok(i > 0, needle);
    return i;
  };
  const order = [at("styles.controls"), at("<PhotoImport"), at('aria-label="Colors"'), at("styles.canvasBox"), at("<canvas"), at("styles.finish"), at("checkAvailability}"), at("<form")];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(src, /import styles from "\.\/drawing-board\.module\.css";/);
});

test("drawing board: two columns only when the board itself is wide enough, one column otherwise", async () => {
  const css = await read("src/app/ui/drawing-board.module.css");
  assert.match(css, /\.board\s*\{[^}]*container-type:\s*inline-size/);
  const base = css.slice(0, css.indexOf("@container"));
  assert.doesNotMatch(base, /display:\s*grid/, "the default is one column");
  const wide = css.slice(css.indexOf("@container (min-width: 46rem)"));
  assert.match(wide, /display:\s*grid/);
  assert.match(wide, /"canvas controls"\s*"canvas finish"/, "canvas on the left, tools over save on the right");
  assert.match(wide, /width:\s*min\(100%, 40rem, calc\(100dvh - [0-9.]+rem\)\)/, "the canvas is as large as fits the window");
});

test("photo import: the sliders go two to a row by the width of their own panel, not of the window", async () => {
  const css = await read("src/app/ui/photo-import.module.css");
  assert.match(css, /\.panel\s*\{[^}]*container-type:\s*inline-size/, "the panel measures itself");
  assert.doesNotMatch(css, /@media[^{]*min-width[^{]*\{\s*\.sliders/, "a window width said nothing about the room in a narrow column");
  assert.match(css, /@container \(min-width: 40rem\)\s*\{\s*\.sliders\s*\{[^}]*grid-template-columns:\s*1fr 1fr/);
  assert.match(css, /\.slider\s*\{[^}]*grid-template-columns:\s*7rem 1fr 3\.5rem/);
});
