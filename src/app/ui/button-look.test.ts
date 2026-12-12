import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Three small looks that are easy to undo by accident: the header links are real buttons like Log out, "Back to ..." is a
// lilac button, and the button on each starting point sits at the foot of its card so they line up across a row.
const read = (p: string) => readFile(p, "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`, or null. */
function block(css: string, selector: string): string | null {
  const start = css.search(new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

test("header: Scan a QR, Dashboard and Log in have the same button look as Log out (only Sign up is the filled one)", async () => {
  const src = await read("src/app/ui/site-header.tsx");
  assert.ok(!src.includes("fq-btn-quiet"), "no header link is the borderless quiet kind");
  const classes = [...src.matchAll(/className="(fq-btn[^"]*)"/g)].map((m) => m[1]);
  assert.equal(classes.length, 5, "Scan a QR, Dashboard, Log out, Log in and Sign up");
  assert.equal(classes.filter((c) => c === "fq-btn fq-btn-small").length, 4);
  assert.equal(classes.filter((c) => c === "fq-btn fq-btn-primary fq-btn-small").length, 1);
});

test("back links: a lilac button with the ink outline and the offset shadow, a full thumb tall on touch", async () => {
  const css = await read("src/app/globals.css");
  assert.match(block(css, ":root") ?? "", /--lilac:\s*#[0-9a-f]{6}/i);
  const back = block(css, ".fq-back") ?? "";
  assert.match(back, /background:\s*var\(--lilac\)/);
  assert.match(back, /border:\s*2px solid var\(--edge\)/);
  assert.match(back, /box-shadow:\s*var\(--shadow-sm\)/);
  assert.match(block(css, ".fq-back:active") ?? "", /translate\(2px, 2px\)/);
  const coarse = css.slice(css.indexOf("@media (pointer: coarse)"));
  assert.match(block(coarse, ".fq-back") ?? "", /min-height:\s*2\.75rem/);
});

test("starting points: the button is pushed to the foot of the card", async () => {
  const css = await read("src/app/ui/deck-editor.module.css");
  assert.match(block(css, ".card > button") ?? "", /margin-top:\s*auto/);
});

test("header: the buttons keep their words on one line, and shrink a little on a narrow phone", async () => {
  const css = await read("src/app/ui/site-header.module.css");
  assert.match(block(css, ".nav :global(.fq-btn)") ?? "", /white-space:\s*nowrap/);
  const narrow = css.slice(css.indexOf("@media (max-width: 30rem)"));
  assert.match(block(narrow, ".nav :global(.fq-btn)") ?? "", /padding-inline:/);
});
