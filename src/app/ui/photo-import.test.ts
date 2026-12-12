import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const panel = () => readFile("src/app/ui/photo-import.tsx", "utf8");
const board = () => readFile("src/app/ui/drawing-board.tsx", "utf8");

test("photo import: the picture never leaves the browser (no network call, no form field, no server action)", async () => {
  const text = await panel();
  const code = text.replace(/\/\/.*$/gm, "");
  for (const bad of [/\bfetch\s*\(/, /XMLHttpRequest/, /sendBeacon/, /WebSocket/, /new FormData/, /FileReader/, /\/api\//, /actions\//, /name="drawing"/, /type="hidden"/, /<form/, /\.toDataURL\(/, /\.toBlob\(/, /localStorage|sessionStorage|indexedDB/]) {
    assert.doesNotMatch(code, bad, String(bad));
  }
  assert.match(text, /import \{[^}]*\} from "\.\.\/\.\.\/lib\/pixelqr\/photo\.ts"/);
});

test("photo import: size limits are checked before decoding, and an unreadable file gives a plain message", async () => {
  const text = await panel();
  assert.match(text, /file\.size > MAX_FILE_BYTES/);
  assert.ok(text.indexOf("file.size > MAX_FILE_BYTES") < text.indexOf("createImageBitmap(file)"), "the size is checked before the picture is decoded");
  assert.match(text, /bitmap\.width \* bitmap\.height > MAX_SOURCE_PIXELS/);
  assert.match(text, /This browser cannot open that file as a picture\. Try a JPG, PNG or WebP picture\./);
  assert.match(text, /finally \{\s*bitmap\.close\(\);/, "the decoded picture is released");
  assert.match(text, /role="alert" className="fq-error"/);
});

test("photo import: every button is type=button (the panel sits next to a form), and Use puts a copy on the board then closes", async () => {
  const text = await panel();
  const opened = (text.match(/<button\b/g) ?? []).length;
  const typed = (text.match(/<button(\s+type="button"|\s*\n\s*type="button")/g) ?? []).length;
  assert.ok(opened >= 5, `found ${opened} buttons`);
  assert.equal(typed, opened, "every button says type=button, so none can submit the save form");
  assert.match(text, /onUse\(drawing\.slice\(\)\);\s*close\(\);/);
  assert.match(text, /latest\.current\+\+; \/\/ a picture still being read is dropped/, "closing drops a picture still being read");
  assert.match(text, /const next = await readPicture\(file\);\s*if \(mine !== latest\.current\) return;\s*setLoaded\(next\);/, "a slower, older file never replaces a newer choice");
  assert.match(text, /catch \(e\) \{\s*if \(mine !== latest\.current\) return;/, "nor does its error message");
});

test("photo import: the board takes the picture as one undoable change, and the picture drawing is saved like any other", async () => {
  const text = await board();
  assert.match(text, /import \{ PhotoImport \} from "\.\/photo-import\.tsx";/);
  assert.match(text, /<PhotoImport onUse=\{usePicture\} \/>/);
  assert.match(text, /function usePicture\(next: Uint8Array\) \{\s*pushHistory\(\);\s*setCells\(next\);\s*\}/);
  const form = text.slice(text.indexOf("<form"));
  assert.doesNotMatch(form, /PhotoImport/, "the panel is outside the save form");
  assert.match(text, /<input type="hidden" name="drawing" value=\{text\} \/>/, "still only the drawing text is submitted");
});

test("photo import: the privacy page says the picture is processed in the browser and not uploaded", async () => {
  const text = await readFile("src/app/privacy/page.tsx", "utf8");
  assert.match(text, /Pictures you turn into a QR drawing/);
  assert.match(text, /inside\s+your browser\. The picture itself is not uploaded/);
});
