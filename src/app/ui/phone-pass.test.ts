import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Source guards for the phone-size pass over the editor, the viewer and the scan screens. A browser check covers how it
// looks; these keep the promises that are easy to undo by accident (thumb-sized buttons, theme colors, one look).
const read = (p: string) => readFile(`src/app/ui/${p}`, "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`, or null. */
function block(css: string, selector: string): string | null {
  const start = css.search(new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

const BTN = ".editor button:where(:not(.swatch, .emojiButton, .hit, .handle, .rotateHandle))";

test("phone pass: the editor's buttons share one look and the ones that must stay special are left out", async () => {
  const css = await read("deck-editor.module.css");
  const base = block(css, BTN);
  assert.ok(base, "one rule styles every plain editor button");
  assert.match(base, /border-radius:\s*var\(--radius\)/);
  assert.match(base, /background:\s*var\(--surface\)/);
  assert.match(base, /color:\s*var\(--foreground\)/);
  // swatches, emoji and the handles on the slide keep their own looks
  for (const own of [".swatch", ".emojiButton", ".hit", ".handle", ".rotateHandle"]) assert.ok(css.includes(own), own);
  assert.ok(block(css, `${BTN}:disabled`)?.includes("opacity"), "a switched-off button looks switched off");
});

test("phone pass: on a touch screen the editor's buttons, colors and emoji are at least thumb size", async () => {
  const css = await read("deck-editor.module.css");
  const start = css.indexOf("@media (pointer: coarse)");
  assert.ok(start >= 0);
  const coarse = css.slice(start);
  const rem = (selector: string, prop: string) => {
    const b = block(coarse, selector);
    assert.ok(b, selector);
    const m = new RegExp(`${prop}:\\s*([0-9.]+)rem`).exec(b);
    assert.ok(m, `${selector} ${prop}`);
    return Number(m[1]);
  };
  assert.ok(rem(BTN, "min-height") >= 2.75, "buttons: 44 px");
  assert.ok(rem(".swatch", "width") >= 2.25 && rem(".swatch", "height") >= 2.25, "colors");
  assert.ok(rem(".emojiButton", "width") >= 2.75 && rem(".emojiButton", "height") >= 2.75, "emoji");
});

test("phone pass: fields, the save button, focus rings and the chosen state use the site's colors, in light and dark", async () => {
  const css = await read("deck-editor.module.css");
  assert.doesNotMatch(css, /#b91c1c/i, "the problem color comes from the theme, not a fixed red");
  assert.match(block(css, ".problem") ?? "", /color:\s*var\(--danger\)/);
  assert.match(block(css, ".hint") ?? "", /color:\s*var\(--muted\)/);
  const submit = block(css, '.editor button[type="submit"],\n.card button') ?? "";
  assert.match(submit, /background:\s*var\(--accent\)/);
  assert.match(submit, /color:\s*var\(--accent-fg\)/);
  assert.match(css, /\.editor button\[type="submit"\] \{\s*width: 100%;/, "the save button fills the width");
  assert.match(css, /select, textarea\) \{[^}]*min-height:\s*2\.75rem/, "text boxes, menus and text areas are 44 px tall");
  assert.match(css, /:focus-visible \{\s*outline:\s*3px solid var\(--accent\)/, "a visible focus ring");
  const chosen = block(css, '.segment button[aria-pressed="true"],\n.strip button[aria-current="true"],\n.elementList button[aria-current="true"]') ?? "";
  assert.match(chosen, /background:\s*var\(--sun\)/, "the chosen button is filled in sun yellow, like every other pressed button on the site");
  assert.match(block(css, ".limits") ?? "", /border:\s*2px solid var\(--edge\)/);
  assert.match(block(css, ".swatch") ?? "", /border:\s*2px solid var\(--edge\)/, "every color, even the darkest, has an ink outline");
});

test("phone pass: the site's small buttons are a full thumb tall on a touch screen", async () => {
  const css = await readFile("src/app/globals.css", "utf8");
  const start = css.indexOf("@media (pointer: coarse)");
  assert.ok(start >= 0);
  assert.match(block(css.slice(start), ".fq-btn-small") ?? "", /min-height:\s*2\.75rem/);
});

test("phone pass: the viewer's arrows and save button are thumb-sized and use the site's colors", async () => {
  const css = await read("deck-viewer.module.css");
  const arrows = block(css, ".nav button") ?? "";
  assert.match(arrows, /width:\s*2\.75rem/);
  assert.match(arrows, /height:\s*2\.75rem/);
  assert.match(arrows, /background:\s*var\(--surface\)/);
  assert.match(block(css, ".nav button:disabled") ?? "", /opacity/);
  const save = await read("save-surprise.tsx");
  assert.match(save, /<button type="button" className="fq-btn"/, "the save button has the site's button look, which is thumb-sized");
});

test("phone pass: every button on the scan screens has the site's button look, and no spacing is hard-coded inline", async () => {
  for (const file of ["qr-scanner.tsx", "camera-scanner.tsx"]) {
    const src = await read(file);
    const buttons = src.match(/<button\b[^>]*>/g) ?? [];
    assert.ok(buttons.length > 0, file);
    for (const b of buttons) assert.match(b, /className="fq-btn/, `${file}: ${b}`);
  }
  const scanner = await read("qr-scanner.tsx");
  assert.doesNotMatch(scanner, /style=\{\{ margin/, "spacing lives in the stylesheet");
  assert.match(scanner, /id="qr-file"/, "the file picker keeps its id");
  assert.match(scanner, /<p role="alert" className="fq-error">\{phase\.message\}<\/p>/, "a problem reading the picture is shown as an error box");
  const css = await read("qr-scanner.module.css");
  assert.match(block(css, ".scan") ?? "", /grid-template-columns:\s*minmax\(0, 1fr\)/, "the boxes can shrink to a narrow screen");
  assert.match(block(css, ".option") ?? "", /grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(block(css, ".option") ?? "", /border:\s*2px solid var\(--edge\)/, "each way in is a box with the site's outline");
  assert.ok(block(css, '.option input[type="file"]::file-selector-button')?.includes("min-height: 2.75rem"), "the file button is thumb-sized");
});
