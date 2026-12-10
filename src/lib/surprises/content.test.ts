import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { surprises, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import { emptyDeck } from "../deck/validate.ts";
import { loadDeckForView } from "./content.ts";
import { createSurprise, revokeOwnedSurprise } from "./service.ts";

let db: Db;
let cleanup: () => Promise<void>;
let owner: string;

before(async () => {
  ({ db, cleanup } = await createTestDb());
  owner = newId();
  await db.insert(users).values({ id: owner, email: "o@example.com", passwordHash: "x" });
});
after(async () => {
  await cleanup();
});

async function make(content: string | null) {
  const s = await createSurprise(db, owner, { title: "t", textBody: "b", maxScans: 3, maxViewers: 3 });
  assert.ok(s.ok);
  if (!s.ok) throw new Error("setup");
  if (content !== null) await db.update(surprises).set({ content }).where(eq(surprises.id, s.value.id));
  return s.value;
}

test("content: a surprise with a valid deck returns the cleaned deck", async () => {
  const deck = emptyDeck();
  const s = await make(JSON.stringify(deck));
  assert.deepEqual(await loadDeckForView(db, s.shareToken), deck);
});

test("content: a surprise from before decks (no content) returns null", async () => {
  const s = await make(null);
  assert.equal(await loadDeckForView(db, s.shareToken), null);
});

test("content: unknown or malformed tokens return null", async () => {
  await make(JSON.stringify(emptyDeck()));
  for (const t of ["A".repeat(22), "short", "", null, undefined, 5, {}, "A".repeat(23)]) assert.equal(await loadDeckForView(db, t), null, String(t));
});

test("content: a revoked surprise returns null", async () => {
  const s = await make(JSON.stringify(emptyDeck()));
  assert.ok(await loadDeckForView(db, s.shareToken));
  await revokeOwnedSurprise(db, owner, s.id);
  assert.equal(await loadDeckForView(db, s.shareToken), null);
});

test("content: stored content that fails the strict validator is never returned", async () => {
  const bad = [
    "not json",
    "{}",
    "[]",
    "null",
    JSON.stringify({ v: 1, ratio: "1:1", slides: [] }),
    JSON.stringify({ ...emptyDeck(), extra: "<script>alert(1)</script>" }),
    JSON.stringify({ v: 1, ratio: "1:1", slides: [{ background: { kind: "solid", color: "red" }, elements: [] }] }),
  ];
  for (const content of bad) {
    const s = await make(content);
    assert.equal(await loadDeckForView(db, s.shareToken), null, content.slice(0, 40));
  }
});
