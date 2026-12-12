import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The editor and the surprise viewer share the site's handmade look. These keep the parts that are easy to undo by accident:
// every color comes from the site's colors, the chosen state is the same yellow as everywhere else, and the marks on a
// slide stay visible on a light slide and on a dark one.
const read = (p: string) => readFile(`src/app/ui/${p}`, "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`, or null. */
function block(css: string, selector: string): string | null {
  const start = css.search(new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

test("editor look: the editor and the viewer use no fixed colors, only the site's", async () => {
  for (const file of ["deck-editor.module.css", "deck-viewer.module.css"]) {
    const css = await read(file);
    assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i, `${file}: a fixed hex color`);
    assert.doesNotMatch(css, /rgba?\(\s*37\s*,\s*99\s*,\s*235/i, `${file}: the old fixed blue`);
  }
});

test("editor look: handles, the selected element and the drawing frame are ink with a yellow halo", async () => {
  const css = await read("deck-editor.module.css");
  const handles = block(css, ".handle,\n.rotateHandle") ?? "";
  assert.match(handles, /background:\s*var\(--sun\)/);
  assert.match(handles, /border:\s*2px solid var\(--edge\)/);
  const selected = block(css, ".hitSelected,\n.hitSelected:hover") ?? "";
  assert.match(selected, /outline:\s*2px solid var\(--edge\)/);
  assert.match(selected, /box-shadow:\s*0 0 0 4px var\(--sun\)/);
  assert.match(block(css, ".drawLayer") ?? "", /outline:\s*2px dashed var\(--edge\)/);
});

test("editor look: the stage has an ink ring and a hard shadow in the editor and in the viewer", async () => {
  for (const file of ["deck-editor.module.css", "deck-viewer.module.css"]) {
    const css = await read(file);
    assert.match(block(css, ".stage") ?? "", /box-shadow:\s*0 0 0 2px var\(--edge\), 6px 6px 0 var\(--shadow-ink\)/, file);
  }
});

test("editor look: the viewer's slide dots are pixel squares and the showing one is yellow", async () => {
  const css = await read("deck-viewer.module.css");
  const dot = block(css, ".dot") ?? "";
  assert.match(dot, /border-radius:\s*0/);
  assert.match(dot, /border:\s*2px solid var\(--edge\)/);
  assert.match(block(css, ".dotActive") ?? "", /background:\s*var\(--sun\)/);
});

test("editor look: plain editor buttons, emoji and the arrows press in like the site's buttons", async () => {
  const editor = await read("deck-editor.module.css");
  const BTN = ".editor button:where(:not(.swatch, .emojiButton, .hit, .handle, .rotateHandle))";
  assert.match(block(editor, BTN) ?? "", /border:\s*2px solid var\(--edge\)/);
  assert.match(block(editor, BTN) ?? "", /box-shadow:\s*var\(--shadow-sm\)/);
  assert.match(editor, /:active:not\(:disabled\)[^{]*\{[^}]*translate\(2px, 2px\)/);
  const viewer = await read("deck-viewer.module.css");
  assert.match(block(viewer, ".nav button") ?? "", /box-shadow:\s*var\(--shadow-sm\)/);
  assert.match(block(viewer, ".nav button:active:not(:disabled)") ?? "", /translate\(2px, 2px\)/);
  assert.match(block(editor, ".swatch[aria-pressed=\"true\"]") ?? "", /translate\(2px, 2px\)/, "the chosen color is pressed in");
});
