import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { buildTemplate } from "../deck/templates.ts";
import { createDeckSurprise } from "./deck-service.ts";
import { getOwnedDeck } from "./owned-deck.ts";
import { createSurprise, viewSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;
let other: string;
before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  other = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
  await db.insert(users).values({ id: other, email: "p@example.com", passwordHash: "x" });
});
after(async () => cleanup());

test("owned deck: the owner gets the deck, the limits and how much has been used - and no secrets", async () => {
  const deck = buildTemplate("big-wish")!;
  const r = await createDeckSurprise(db, owner, { title: "Wish", maxScans: 9, maxScansPerDevice: 4, maxViewers: 5, allowDownload: true, deckJson: JSON.stringify(deck) });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal((await viewSurprise(db, r.value.shareToken, "dev")).status, "ok");
  const got = await getOwnedDeck(db, owner, r.value.id);
  assert.deepEqual(got, {
    status: "ok", id: r.value.id, title: "Wish", maxScans: 9, maxViewers: 5, maxScansPerDevice: 4, allowDownload: true,
    scansUsed: 1, viewersUsed: 1, revoked: false, deck,
  });
  assert.doesNotMatch(JSON.stringify(got), new RegExp(r.value.shareToken), "the token never leaves");
});

test("owned deck: someone else's id and a missing id are both null", async () => {
  const r = await createDeckSurprise(db, owner, { title: "x", maxScans: 1, maxScansPerDevice: 1, maxViewers: 1, allowDownload: false, deckJson: JSON.stringify(buildTemplate("title-message")) });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(await getOwnedDeck(db, other, r.value.id), null);
  assert.equal(await getOwnedDeck(db, owner, "nope"), null);
});

test("owned deck: an old-form surprise, and a stored deck that fails the validator, are not editable", async () => {
  const legacy = await createSurprise(db, owner, { title: "Old", textBody: "Hi", maxScans: 5, maxViewers: 3 });
  assert.ok(legacy.ok);
  if (!legacy.ok) return;
  assert.deepEqual(await getOwnedDeck(db, owner, legacy.value.id), { status: "not_editable" });
  const r = await createDeckSurprise(db, owner, { title: "x", maxScans: 1, maxScansPerDevice: 1, maxViewers: 1, allowDownload: false, deckJson: JSON.stringify(buildTemplate("title-message")) });
  assert.ok(r.ok);
  if (!r.ok) return;
  await db.update(surprises).set({ content: '{"slides":"broken"}' }).where(eq(surprises.id, r.value.id));
  assert.deepEqual(await getOwnedDeck(db, owner, r.value.id), { status: "not_editable" });
});
