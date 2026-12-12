import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// The create and edit screen is a studio that fits one screen: the title, the name and the way on in one row; the slide in the
// middle with its slides and the storage under it; the shapes, the slide's settings and the list of what is on the slide in a rail
// on its left; what to add and the selected element in a rail on its right. Who can open it is a second step on the same page.
// These keep that arrangement (and the things it depends on) from being undone by accident.
const read = (p: string) => readFile(p, "utf8");

/** The declarations of the first rule whose selector text is exactly `selector`, or null. */
function block(css: string, selector: string): string | null {
  const start = css.search(new RegExp(`(^|\\n)[ \\t]*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  if (start < 0) return null;
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

test("studio: the pages use the studio width and the editor draws its own head, the scan page is centered", async () => {
  for (const file of ["src/app/dashboard/new/page.tsx", "src/app/dashboard/[id]/edit/page.tsx"]) {
    const src = await read(file);
    assert.match(src, /<main id="main" className="fq-page fq-page-studio">/, file);
    assert.doesNotMatch(src, /<h1/, `${file}: the one title is in the editor (or in PageHead, for a page with no editor)`);
    assert.match(src, /<PageHead kind="(new|edit)" \/>/, `${file}: a page with no editor still has its title`);
  }
  const editor = await read("src/app/ui/deck-editor.tsx");
  assert.equal((editor.match(/<h1 /g) ?? []).length, 1, "one title in the studio");
  assert.match(editor, /<PageHead kind=\{existing \? "edit" : "new"\} \/>/, "the chooser keeps the big head");
  assert.match(editor, /<DashboardBack \/>/, "the way back stays");
  assert.match(await read("src/app/ui/page-head.tsx"), /className="fq-back"/, "the way back is the lilac button");
  assert.match(await read("src/app/scan/page.tsx"), /<main id="main" className="fq-page fq-page-center">/);
  const css = await read("src/app/globals.css");
  assert.match(block(css, ".fq-page-center") ?? "", /text-align:\s*center/);
  assert.match(block(await read("src/app/ui/qr-scanner.module.css"), ".scan") ?? "", /margin-inline:\s*auto/, "the two ways in sit in the middle");
});

test("studio: the first step reads slide first, then what to add, then the settings and shapes, then the way on", async () => {
  const src = await read("src/app/ui/deck-editor.tsx");
  const at = (needle: string) => {
    const i = src.indexOf(needle);
    assert.ok(i > 0, needle);
    return i;
  };
  const order = [at('id="title"'), at("styles.stageCol"), at('data-testid="editor-stage"'), at('id="slides-label"'), at("<StorageMeter usage={usage} />\n            </div>"), at('data-side="right"'), at("<AddTools"), at("<Inspector"), at('data-side="left"'), at("<SlideSettings"), at("<ShapeTools"), at("<ElementList"), at("styles.next}")];
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "tab order follows the reading order");
  assert.equal(src.match(/type="submit"/g)?.length, 1, "one button saves");
  assert.ok(at('type="submit"') > at('id="maxScans"'), "and it is on the second step, with the limits");
  // a second thing labelled "Name" would be found instead of the name box
  assert.doesNotMatch(src, /aria-label="Name\b/);
  assert.match(src, /<label htmlFor="title">Name<\/label>/);
});

test("studio: on a wide screen it is one fixed-height grid with a rail each side, on a phone it is one column", async () => {
  const css = await read("src/app/ui/deck-editor.module.css");
  assert.match(block(css, ".workspace") ?? "", /flex-direction:\s*column/, "one column by default");
  const wide = css.slice(css.indexOf("@media (min-width: 62rem)"));
  const grid = block(wide, '.workspace[data-step="design"]') ?? "";
  assert.match(grid, /display:\s*grid/);
  assert.match(grid, /grid-template-columns:\s*clamp\([^)]*\) minmax\(0, 1fr\) clamp\([^)]*\)/, "left rail, slide, right rail");
  assert.match(grid, /"head head next"\s*"left stage right"/, "the way on is at the top right");
  assert.match(grid, /height:\s*calc\(100dvh - [0-9.]+rem\)/, "as tall as the window, so nothing needs scrolling to work");
  assert.match(block(wide, ".stage") ?? "", /min\(calc\(100cqw - [0-9.]+rem\), calc\(\(100cqh - [0-9.]+rem\) \* var\(--ar\)\)\)/, "the slide is as large as the room allows, in its shape");
  assert.match(block(wide, ".stageWrap") ?? "", /container-type:\s*size/);
  const rails = (block(wide, ".listPanel,\n  .inspectorPanel") ?? "") + (block(wide, ".listPanel,\n.inspectorPanel") ?? "");
  assert.match(rails, /overflow-y:\s*auto/, "the long lists scroll inside their own card");
  assert.match(block(wide, ".toolGroup") ?? "", /flex-direction:\s*column/, "the tools are vertical in a rail");
  assert.match(block(wide, ".popover") ?? "", /position:\s*absolute/, "the settings open beside the rail, not inside it");
});

test("studio: who can open it is a second step on the same page, and nothing is saved before it", async () => {
  const src = await read("src/app/ui/deck-editor.tsx");
  assert.match(src, /useState<"design" \| "privacy">\("design"\)/);
  assert.match(src, /if \(step === "design"\) \{\s*goNext\(\);\s*return;\s*\}/, "Enter in the name box only goes on to the next step");
  assert.match(src, /if \(problem !== null \|\| drawing !== null \|\| uploading !== null\) return;/, "not while something is unfinished");
  assert.match(src, /titleInput\.current\.reportValidity\(\)/, "the name is asked for before going on");
  assert.match(src, /type="button" className=\{styles\.nextButton\}/);
  const first = src.slice(src.indexOf('step === "design" ? ('), src.indexOf("<div className={styles.privacy}>"));
  for (const field of ["maxScans", "maxScansPerDevice", "maxViewers", "allowDownload"]) assert.ok(!first.includes(`id="${field}"`), `${field} is not on the first step`);
  const second = src.slice(src.indexOf("<div className={styles.privacy}>"));
  for (const field of ["maxScans", "maxScansPerDevice", "maxViewers", "allowDownload"]) assert.ok(second.includes(`id="${field}"`), `${field} is on the second`);
  assert.match(second, /Back to the slides/, "and the way back keeps everything");
  assert.match(src, /name="deck" value=\{JSON\.stringify\(deck\)\}/, "the slides travel with the form on both steps");
});

test("studio: the slide settings are three buttons that open a panel each, and the panel closes the way people expect", async () => {
  const src = await read("src/app/ui/slide-settings.tsx");
  for (const label of ["Slide animation", "Slide shape", "Slide background"]) assert.ok(src.includes(`label: "${label}"`), label);
  assert.match(src, /aria-expanded=\{shown === item\.key\}/);
  assert.match(src, /e\.key === "Escape"/, "Escape closes it");
  assert.match(src, /addEventListener\("pointerdown"/, "pressing anywhere else closes it");
  assert.match(src, /const shown = disabled \? null : open;/, "nothing stays open while drawing");
  assert.match(src, /buttons\.current\[shown\]\?\.focus\(\)/, "and the keyboard goes back to the button");
  const editor = await read("src/app/ui/deck-editor.tsx");
  assert.match(editor, /<SlideSettings\s+disabled=\{drawing !== null\}/);
  assert.match(editor, /data-testid="transition-choice"/);
  assert.match(editor, /<BackgroundPanel /);
});

test("studio: the page does not become a scroll container of its own", async () => {
  const css = await read("src/app/globals.css");
  assert.match(css, /@supports \(overflow: clip\) \{\s*body \{\s*overflow-x: clip;/);
});
