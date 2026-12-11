import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { createTestDb } from "../../db/test-utils.ts";
import type { Db } from "../../db/client.ts";
import { media, users } from "../../db/schema.ts";
import { newId } from "../auth/tokens.ts";
import type { Storage } from "../storage/types.ts";
import { buildTemplate } from "../deck/templates.ts";
import { createDeckSurprise } from "../surprises/deck-service.ts";
import { removeUnusedMedia } from "./release.ts";
import { registerMedia } from "./service.ts";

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

function memoryStorage() {
  const files = new Map<string, Uint8Array>();
  const s = {
    files,
    failFor: new Set<string>(),
    async put(key: string, data: Uint8Array) { files.set(key, data); },
    async stat(key: string) { const f = files.get(key); return f ? { size: f.length } : null; },
    async read() { return null; },
    async remove(key: string) { if (s.failFor.has(key)) throw new Error("disk error"); files.delete(key); },
  };
  return s satisfies Storage & { files: Map<string, Uint8Array>; failFor: Set<string> };
}
async function upload(ownerId: string, storage: ReturnType<typeof memoryStorage>): Promise<{ id: string; key: string }> {
  const id = newId();
  const key = `k-${id}`;
  const r = await registerMedia(db, ownerId, { id, mime: "image/png", bytes: 10, storageKey: key });
  assert.ok(r.ok);
  await storage.put(key, new Uint8Array(10));
  return { id, key };
}
const rowOf = async (id: string) => (await db.select().from(media).where(eq(media.id, id)))[0];

test("release: unused files are removed from storage and from the database", async () => {
  const st = memoryStorage();
  const a = await upload(owner, st);
  const b = await upload(owner, st);
  assert.deepEqual(await removeUnusedMedia(db, st, owner, [a.id, b.id]), { removed: 2, failed: 0 });
  assert.equal(st.files.size, 0);
  assert.equal(await rowOf(a.id), undefined);
});

test("release: a file that is part of a surprise is never touched, even if named", async () => {
  const st = memoryStorage();
  const f = await upload(owner, st);
  const deck = buildTemplate("title-message")!;
  deck.slides[0].elements.push({ id: "p", type: "image", mediaId: f.id, x: 0.5, y: 0.5, w: 0.3, h: 0.3, rotation: 0 } as never);
  assert.ok((await createDeckSurprise(db, owner, { title: "t", maxScans: 3, maxScansPerDevice: 1, maxViewers: 1, allowDownload: false, deckJson: JSON.stringify(deck) })).ok);
  assert.deepEqual(await removeUnusedMedia(db, st, owner, [f.id]), { removed: 0, failed: 0 });
  assert.ok(st.files.has(f.key));
  assert.ok(await rowOf(f.id));
});

test("release: another account's file, unknown ids and repeated ids are left alone or counted once", async () => {
  const st = memoryStorage();
  const theirs = await upload(other, st);
  const mine = await upload(owner, st);
  assert.deepEqual(await removeUnusedMedia(db, st, owner, [theirs.id, newId(), mine.id, mine.id]), { removed: 1, failed: 0 });
  assert.ok(st.files.has(theirs.key));
  assert.ok(await rowOf(theirs.id));
});

test("release: a file that cannot be removed keeps its row and is reported; the others still go", async () => {
  const st = memoryStorage();
  const bad = await upload(owner, st);
  const good = await upload(owner, st);
  st.failFor.add(bad.key);
  assert.deepEqual(await removeUnusedMedia(db, st, owner, [bad.id, good.id]), { removed: 1, failed: 1 });
  assert.ok(await rowOf(bad.id), "the row stays so the file is not lost track of");
  assert.equal(await rowOf(good.id), undefined);
  st.failFor.clear();
  assert.deepEqual(await removeUnusedMedia(db, st, owner, [bad.id]), { removed: 1, failed: 0 }, "and a later try works");
});
