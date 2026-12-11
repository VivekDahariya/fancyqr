import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// Saving the first drawing used to redirect to the page that was already open. Next.js then kept the old screen, so the
// drawing board stayed up although the QR was saved. Saving now answers { done: true } and the browser loads the page again.

test("first save: saving a drawing answers done and does not redirect to the page it is already on", async () => {
  const actions = await readFile("src/app/actions/qr.ts", "utf8");
  const start = actions.indexOf("export async function saveDrawingAction");
  const end = actions.indexOf("export async function replaceQrAction");
  assert.ok(start > 0 && end > start);
  const body = actions.slice(start, end);
  assert.match(body, /setSurpriseDrawing\(await getDb\(\), user\.id, id, formData\.get\("drawing"\)\)/);
  assert.match(body, /if \(!result\.ok\) return \{ error: result\.error \};\n[^]*return \{ done: true \};/, "an error (for example a drawing already taken) is shown, and only a success says done");
  assert.doesNotMatch(body, /redirect\(`/);
  assert.match(body, /if \(!user\) redirect\("\/login"\)/, "signing in is still required");
});

test("first save: the board loads the QR page again after either kind of save, and the button cannot be pressed twice", async () => {
  const board = await readFile("src/app/ui/drawing-board.tsx", "utf8");
  assert.match(board, /const replaced = saveState\?\.done === true;/);
  assert.match(board, /window\.location\.assign\(new URL\(`\/dashboard\/\$\{encodeURIComponent\(surpriseId\)\}\/qr`, window\.location\.origin\)\.href\)/);
  assert.match(board, /disabled=\{saving \|\| replaced \|\| text === ""\} className="fq-btn fq-btn-primary"/);
});
