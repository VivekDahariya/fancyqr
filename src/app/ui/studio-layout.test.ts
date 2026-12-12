import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The create and edit screen is a studio: the name on top, the slide beside the controls that shape it, then the limits beside
// the save button. These keep that arrangement (and the things it depends on) from being undone by accident.
const read = (p: string) => readFile(p, "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`, or null. */
function block(css: string, selector: string): string | null {
  const start = css.search(new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

test("studio: the create and edit pages use the studio width and the page head, the scan page is centered", async () => {
  for (const file of ["src/app/dashboard/new/page.tsx", "src/app/dashboard/[id]/edit/page.tsx"]) {
    const src = await read(file);
    assert.match(src, /<main id="main" className="fq-page fq-page-studio">/, file);
    assert.match(src, /className="fq-pagehead"/, file);
    assert.match(src, /className="fq-back"/, `${file}: the way back is kept`);
  }
  assert.match(await read("src/app/scan/page.tsx"), /<main id="main" className="fq-page fq-page-center">/);
  const css = await read("src/app/globals.css");
  assert.match(block(css, ".fq-page-center") ?? "", /text-align:\s*center/);
  assert.match(block(await read("src/app/ui/qr-scanner.module.css"), ".scan") ?? "", /margin-inline:\s*auto/, "the two ways in sit in the middle");
});

test("studio: the editor reads in one order - name, then the slide and its controls, then the limits and the save button", async () => {
  const src = await read("src/app/ui/deck-editor.tsx");
  const at = (needle: string) => {
    const i = src.indexOf(needle);
    assert.ok(i > 0, needle);
    return i;
  };
  const order = [at('id="title"'), at("styles.workspace"), at("styles.stageCol"), at('data-testid="editor-stage"'), at('id="slides-label"'), at("styles.controlsCol"), at("<ElementPanel"), at("<BackgroundPanel"), at("styles.finish"), at('id="maxScans"'), at('type="submit"')];
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "tab order follows the picture");
  assert.equal(src.match(/type="submit"/g)?.length, 1, "one button saves");
  // a second thing labelled "Name" would be found instead of the name box
  assert.doesNotMatch(src, /aria-label="Name\b/);
});

test("studio: on a wide screen the slide stays in view under the header, on a phone it is one column", async () => {
  const css = await read("src/app/ui/deck-editor.module.css");
  assert.match(block(css, ".workspace") ?? "", /grid-template-columns:\s*minmax\(0, 1fr\)/, "one column by default");
  const wide = css.slice(css.indexOf("@media (min-width: 62rem)"));
  assert.match(block(wide, ".workspace") ?? "", /grid-template-columns:\s*minmax\(0, 30rem\) minmax\(0, 1fr\)/);
  const sticky = block(wide, ".stageCol") ?? "";
  assert.match(sticky, /position:\s*sticky/);
  const header = block(await read("src/app/ui/site-header.module.css"), ".header") ?? block(await read("src/app/ui/site-header.module.css"), "header") ?? "";
  assert.match(header + (await read("src/app/ui/site-header.module.css")), /position:\s*sticky/, "the header is the thing the slide must stay below");
  const top = /top:\s*([0-9.]+)rem/.exec(sticky);
  assert.ok(top && Number(top[1]) >= 3.75, "below the header's height (3.75rem)");
  assert.match(block(wide, ".finish") ?? "", /grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 24rem\)/, "limits beside the save card");
});

test("studio: the page does not become a scroll container of its own, or the slide could not stay in view", async () => {
  const css = await read("src/app/globals.css");
  assert.match(css, /@supports \(overflow: clip\) \{\s*body \{\s*overflow-x: clip;/);
});
