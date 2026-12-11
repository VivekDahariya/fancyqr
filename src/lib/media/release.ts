import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media } from "../../db/schema.ts";
import type { Storage } from "../storage/types.ts";

/**
 * Removes files an edit has just released (they belong to no saved surprise any more): the stored file first, then its
 * row. Only files that are STILL unused are touched, so a file that has meanwhile been put back into a surprise is
 * left alone. A file that cannot be removed keeps its row and is reported, never thrown: the saved edit stays saved
 * and the old-uploads sweep takes the leftover later.
 */
export async function removeUnusedMedia(
  db: Db,
  storage: Storage,
  ownerId: string,
  ids: readonly string[],
): Promise<{ removed: number; failed: number }> {
  let removed = 0;
  let failed = 0;
  for (const id of ids) {
    const rows = await db
      .select({ key: media.storageKey })
      .from(media)
      .where(and(eq(media.id, id), eq(media.ownerId, ownerId), isNull(media.surpriseId)))
      .limit(1);
    if (rows.length === 0) continue;
    try {
      await storage.remove(rows[0].key);
      await db.delete(media).where(and(eq(media.id, id), eq(media.ownerId, ownerId), isNull(media.surpriseId)));
      removed++;
    } catch {
      failed++;
    }
  }
  return { removed, failed };
}
