import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ROUTE = "src/app/api/media/usage/route.ts";

test("usage route: only the logged-in owner, only their own numbers, nothing from the request", async () => {
  const text = await readFile(ROUTE, "utf8");
  assert.match(text, /getCurrentUser\(\)/);
  assert.match(text, /if \(!user\) return/);
  assert.match(text, /getStorageUsage\(await getDb\(\), user\.id\)/, "counted for the session's user");
  assert.doesNotMatch(text, /searchParams|request\.url|headers\.get|formData|json\(\)/, "no input from the request");
  assert.match(text, /export async function GET\(\)/, "no request is even read");
  assert.doesNotMatch(text, /export async function (POST|PUT|DELETE|PATCH)/);
  assert.match(text, /private, no-store/);
  assert.equal((text.match(/headers: NO_STORE/g) ?? []).length, 2, "both the answer and the refusal are marked as not to be cached");
});

test("usage: the editor page and the dashboard hand over the logged-in owner's numbers", async () => {
  const editor = await readFile("src/app/dashboard/new/deck/page.tsx", "utf8");
  assert.match(editor, /getStorageUsage\((?:await getDb\(\)|db), user\.id\)/);
  assert.match(editor, /storage=\{storage\}/);
  const dash = await readFile("src/app/dashboard/page.tsx", "utf8");
  assert.match(dash, /getStorageUsage\(db, user\.id\)/);
  assert.match(dash, /<StorageMeter usage=\{storage\} \/>/);
});

test("usage: the editor reads it again after every kind of upload", async () => {
  const text = await readFile("src/app/ui/deck-editor.tsx", "utf8");
  assert.equal((text.match(/void refreshUsage\(\)/g) ?? []).length, 4, "photos for a starting point, a picture, a background picture, a video");
  assert.equal((text.match(/<StorageMeter usage=\{usage\} \/>/g) ?? []).length, 2, "on the chooser and in the editor");
});
