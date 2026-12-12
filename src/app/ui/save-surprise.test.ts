import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

// Source guards for the "save the whole surprise" button (the behavior itself is checked in a real browser).

const src = await readFile("src/app/ui/save-surprise.tsx", "utf8");

test("save: the only thing it asks the website for is the existing, metered download address of each file", () => {
  const fetches = src.match(/fetch\(([^)]*)\)/g) ?? [];
  assert.equal(fetches.length, 2, "the media files and the fonts, nothing else");
  assert.ok(fetches.some((f) => f.includes("`/api/media/${id}/download`")));
  assert.ok(fetches.some((f) => f.includes("absolute.href")), "fonts only from this site (the origin is checked above it)");
  assert.match(src, /absolute\.origin !== location\.origin/);
  assert.match(src, /new URL\(url, base\)/, "a font's address is relative to its style sheet, not to the page");
  assert.match(src, /embedded\(rule\.cssText, sheet\.href \?\? location\.href\)/);
  assert.doesNotMatch(src, /https?:\/\//, "no website is named");
  assert.doesNotMatch(src, /XMLHttpRequest|sendBeacon|WebSocket/);
});

test("save: a refused or missing file means no file at all, with a message that says why", () => {
  assert.match(src, /res\.status === 429[^\n]*Wait a few minutes/);
  assert.match(src, /!res\.ok\) throw new SaveError\("This surprise can no longer be saved\./);
  assert.match(src, /MAX_SAVE_MEDIA_BYTES/);
  // the download only starts after the whole file was built
  const build = src.indexOf("await buildSavedSurprise(deck)");
  const click = src.indexOf("a.click()");
  assert.ok(build > 0 && click > build);
  assert.match(src, /catch \(e\) \{\s*setState\(\{ kind: "failed"/);
});

test("save: the slides are drawn by the same component the viewer uses, and the heavy renderer is loaded only when asked for", () => {
  assert.match(src, /createElement\(SlideCanvas, \{ deck, slide, mediaSrc/);
  assert.match(src, /playable: true, lowPriority: true/, "no preload links in the markup");
  assert.match(src, /await import\("react-dom\/server"\)/);
  assert.doesNotMatch(src, /^import .*react-dom\/server/m);
});

test("save: it is one button, with a status line for success and an alert for a failure", () => {
  assert.match(src, /Save the whole surprise/);
  assert.match(src, /role="status"/);
  assert.match(src, /role="alert"/);
  assert.match(src, /if \(busy\.current\) return;\s*busy\.current = true;/, "a second press while working does nothing");
  assert.match(src, /finally \{\s*busy\.current = false;/, "and the button works again afterwards");
});
