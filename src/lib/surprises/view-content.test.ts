import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { loadDeckForView, loadViewContent } from "./content.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { revokeOwnedSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
});
after(async () => cleanup());

const input = { title: "t", maxScans: 5, maxScansPerDevice: 2, maxViewers: 2, allowDownload: false, deckJson: JSON.stringify(buildTemplate("title-message")) };

test("view content: gives the surprise id together with its deck", async () => {
  const r = await createDeckSurprise(db, owner, input);
  assert.ok(r.ok);
  if (!r.ok) return;
  const c = await loadViewContent(db, r.value.shareToken);
  assert.ok(c);
  assert.equal(c.id, r.value.id);
  assert.equal(c.deck?.slides.length, buildTemplate("title-message")!.slides.length);
  assert.deepEqual(await loadDeckForView(db, r.value.shareToken), c.deck, "the older function still gives the same deck");
});

test("view content: unknown, malformed and revoked give null", async () => {
  const r = await createDeckSurprise(db, owner, input);
  assert.ok(r.ok);
  if (!r.ok) return;
  for (const t of [undefined, null, 5, "", "nope", "a".repeat(200)]) assert.equal(await loadViewContent(db, t), null);
  assert.equal(await revokeOwnedSurprise(db, owner, r.value.id), true);
  assert.equal(await loadViewContent(db, r.value.shareToken), null);
  assert.equal(await loadDeckForView(db, r.value.shareToken), null);
});
