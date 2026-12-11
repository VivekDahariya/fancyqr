import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { media, surprises } from "../../db/schema.ts";
import type { MediaRow } from "./service.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ViewableMediaRow = MediaRow & { surpriseId: string };

/**
 * A file that belongs to a surprise that is still open (not revoked). Says nothing about WHO may see it:
 * the caller must also check the viewer's ticket. Unused uploads (no surprise) and revoked surprises give null,
 * and so does anything malformed or unknown - the caller answers all of them the same way.
 */
export async function getViewableMedia(db: Db, id: string): Promise<ViewableMediaRow | null> {
  if (!UUID.test(id)) return null;
  const rows = await db
    .select({
      id: media.id,
      ownerId: media.ownerId,
      surpriseId: media.surpriseId,
      kind: media.kind,
      mime: media.mime,
      bytes: media.bytes,
      storageKey: media.storageKey,
    })
    .from(media)
    .innerJoin(surprises, eq(surprises.id, media.surpriseId))
    .where(and(eq(media.id, id), eq(surprises.revoked, false)))
    .limit(1);
  const row = rows[0];
  if (!row || row.surpriseId === null) return null;
  return { ...row, surpriseId: row.surpriseId };
}
