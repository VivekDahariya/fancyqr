import { and, eq, isNull, lt } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media, surprises } from "../../db/schema.ts";
import { deleteOwnedSurprise } from "../surprises/service.ts";
import type { Storage } from "../storage/types.ts";
import { deleteOwnedMedia } from "./service.ts";

/**
 * Deletes the owner's uploads that no saved surprise uses and that are older than `olderThanSec`
 * (unix seconds). Each file goes first, then its row. Returns how many were removed.
 */
export async function sweepUnusedMedia(db: Db, storage: Storage, ownerId: string, olderThanSec: number): Promise<number> {
  const rows = await db
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.ownerId, ownerId), isNull(media.surpriseId), lt(media.createdAt, new Date(olderThanSec * 1000))));
  let removed = 0;
  for (const r of rows) if (await deleteOwnedMedia(db, storage, ownerId, r.id)) removed++;
  return removed;
}

/**
 * Deletes one of the owner's surprises together with every file it uses. The files go first: if removing
 * one fails, this throws and the surprise stays, so the owner can try again and nothing is left behind
 * without an owner. Returns false (and touches nothing) when the surprise is not theirs.
 * This is the only way a surprise should be deleted: deleteOwnedSurprise alone leaves its files in storage.
 */
export async function deleteSurpriseWithFiles(db: Db, storage: Storage, ownerId: string, surpriseId: string): Promise<boolean> {
  // A stranger's id must not even probe storage.
  const owned = await db.select({ id: surprises.id }).from(surprises).where(and(eq(surprises.id, surpriseId), eq(surprises.ownerId, ownerId))).limit(1);
  if (owned.length === 0) return false;
  const files = await db.select({ key: media.storageKey }).from(media).where(eq(media.surpriseId, surpriseId));
  for (const f of files) await storage.remove(f.key);
  return deleteOwnedSurprise(db, ownerId, surpriseId);
}
