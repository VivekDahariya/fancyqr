import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (p: string) => readFile(p, "utf8");

test("edit wiring: saving an edit uses the session's owner, never one from the form, and redirects only after the cleanup", async () => {
  const text = await read("src/app/actions/deck-surprises.ts");
  const body = text.slice(text.indexOf("export async function updateDeckSurpriseAction"));
  assert.match(body, /getCurrentUser\(\)/);
  assert.match(body, /updateDeckSurprise\(db, user\.id, id, deckSurpriseInputFromForm\(formData\)\)/);
  assert.doesNotMatch(body, /get\("(owner|ownerId|userId|shareToken|scansUsed)"\)/);
  assert.match(body, /removeUnusedMedia\(db, getStorage\(\), user\.id, result\.value\.released\)/);
  assert.ok(body.indexOf("} catch {") < body.indexOf("redirect(`/dashboard/"), "redirect() comes after the try/catch, not inside it");
});

test("edit wiring: replacing a QR uses the session's owner and the replace service", async () => {
  const text = await read("src/app/actions/qr.ts");
  const body = text.slice(text.indexOf("export async function replaceQrAction"));
  assert.match(body, /getCurrentUser\(\)/);
  assert.match(body, /replaceSurpriseQr\(await getDb\(\), user\.id, id, formData\.get\("drawing"\)\)/);
  assert.doesNotMatch(body, /get\("(owner|ownerId|userId|shareToken)"\)/);
  assert.doesNotMatch(body, /redirect\(`/, "a soft redirect to the same page left the old QR on screen beside the new one");
  assert.match(body, /return \{ done: true \};/);
  const board = await read("src/app/ui/drawing-board.tsx");
  assert.match(board, /window\.location\.assign\(new URL\(`\/dashboard\/\$\{encodeURIComponent\(surpriseId\)\}\/qr`, window\.location\.origin\)\.href\)/, "the replaced QR is shown by a full page load");
});

test("edit wiring: the edit page loads only the owner's surprise, answers 404 for others, and never hands the editor a token or drawing", async () => {
  const text = await read("src/app/dashboard/[id]/edit/page.tsx");
  assert.match(text, /getOwnedDeck\(db, user\.id, id\)/);
  assert.match(text, /if \(!owned\) notFound\(\)/);
  assert.match(text, /if \(!user\) redirect\("\/login"\)/);
  assert.doesNotMatch(text, /getOwnedQr|shareToken|drawing/);
  assert.match(text, /robots: \{ index: false \}/);
});

test("edit wiring: the editor in edit mode keeps its surprise, hides 'Start over', and says the count restarts", async () => {
  const text = await read("src/app/ui/deck-editor.tsx");
  assert.match(text, /existing \? updateDeckSurpriseAction : createDeckSurpriseAction/);
  assert.match(text, /\{existing \? <input type="hidden" name="id" value=\{existing\.id\} \/> : null\}/);
  assert.match(text, /\{existing \? null : pending === "reset" \?/);
  assert.match(text, /data-testid="edit-reset-notice"/);
  assert.match(text, /Saving starts the count again/);
  assert.match(text, /useState\(String\(existing\?\.maxScans \?\? 10\)\)/);
});

test("edit wiring: replacing a QR needs a second, explicit confirmation, and a new drawing cancels it", async () => {
  const text = await read("src/app/ui/drawing-board.tsx");
  assert.match(text, /mode === "replace" \? replaceQrAction : saveDrawingAction/);
  assert.match(text, /const confirming = mode === "replace" && confirmedFor === text;/);
  assert.match(text, /onClick=\{\(\) => setConfirmedFor\(text\)\}/);
  const replaceBlock = text.slice(text.indexOf('mode === "replace" ? ('), text.indexOf(') : (\n          <>\n            <p>Saving makes this drawing the QR for this surprise.'));
  assert.equal((replaceBlock.match(/type="submit"/g) ?? []).length, 1, "only the confirm button submits");
  assert.ok(replaceBlock.indexOf('type="submit"') > replaceBlock.indexOf("confirming ? ("), "and it exists only while confirming");
  const q = await read("src/app/ui/replace-qr.tsx");
  assert.match(q, /useState\(false\)/, "the replace screen starts closed");
});

test("edit wiring: the links to edit are on the dashboard and on the QR page", async () => {
  assert.match(await read("src/app/dashboard/page.tsx"), /href=\{`\/dashboard\/\$\{s\.id\}\/edit`\}/);
  const qr = await read("src/app/dashboard/[id]/qr/page.tsx");
  assert.match(qr, /href=\{`\/dashboard\/\$\{qr\.id\}\/edit`\}/);
  // both are keyed by the secret, with different prefixes (sibling elements must not share a key)
  assert.match(qr, /<ReplaceQr key=\{`replace-\$\{qr\.shareToken\}`\} surpriseId=\{qr\.id\} \/>/, "the replace screen closes itself when the QR changes");
  assert.match(qr, /<QrExport key=\{`export-\$\{qr\.shareToken\}`\} /, "the QR image is rebuilt when the QR changes");
});
